// Turns controllers, or keyboard, mouse and touch, into skier commands.
import * as THREE from '../vendor/three.module.min.js';
import { clamp, smooth } from './noise.js';
import { POLE } from './player.js';

const q = new THREE.Quaternion(), v = new THREE.Vector3(), X = new THREE.Vector3(), D = new THREE.Vector3();
const DEG = Math.PI / 180;

const KEY_MOVES = ['safety', 'mute', 'tail', 'japan', 'truck', 'daffy', 'cross', 'scratch', 'eagle', 'twister'];
/** Dead zone, then a ramp to full. */
const ramp = (v, lo, hi) => Math.sign(v) * clamp((Math.abs(v) - lo) / (hi - lo), 0, 1);

export class Input {
  constructor(dom) {
    this.cmd = { lean: 0, tuck: 0, brake: 0 };
    this.trick = { throw: [0, 0, 0], tilt: [0, 0, 0], tight: 0, moves: [], reach: false }; this.air = false; this.nearLip = false; this.pitchBias = 0; this.touchFlip = 0; this.touchMove = 0;
    this.back = new THREE.Vector3(0, 0, 1); this.headV = new THREE.Vector3(); this.headP = null;
    this.plants = []; this.pop = 0; this.pushSpeed = 0; this.menu = false; this.recenter = false; this.click = null;
    this.hands = [0, 1].map(() => ({ ok: false, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), ray: new THREE.Vector3(), rayQ: new THREE.Quaternion(), vel: new THREE.Vector3(), prev: null, tipPrev: null, armed: true, cool: 0, btn: {}, src: null, anim: 9 }));
    this.rollBias = 0; this.keys = new Set(); this.look = { yaw: 0, pitch: 0 }; this.headVel = 0; this.headY = 1.65; this.standY = 1.65; this.touchLean = 0; this.popCool = 0;
    addEventListener('keydown', (e) => { if (e.target.closest?.('button,select,input') && (e.code === 'Space' || e.code === 'Enter')) return; if (/Arrow|Space/.test(e.code)) e.preventDefault(); if (e.repeat) return; this.keys.add(e.code); this.keyDown(e.code); });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
    let drag = null;
    dom.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch', id: e.pointerId }; });
    addEventListener('pointermove', (e) => { if (!drag || e.pointerId !== drag.id) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (drag.touch) { this.touchLean = clamp(dx / 90, -1, 1); this.touchFlip = clamp(dy / 90, -1, 1); } else { this.look.yaw = clamp(this.look.yaw - dx * 0.003, -1.6, 1.6); this.look.pitch = clamp(this.look.pitch - dy * 0.003, -0.9, 0.7); drag.x = e.clientX; drag.y = e.clientY; } });
    const up = (e) => { if (drag && e.pointerId === drag.id) { drag = null; this.touchLean = this.touchFlip = 0; } }; addEventListener('pointerup', up); addEventListener('pointercancel', up); this.dragging = () => !!drag;
  }
  keyDown(c) {
    if (c === 'KeyQ') this.keyPlant(0); if (c === 'KeyE') this.keyPlant(1); if (c === 'Space') this.pop = 2.4;
    if (c === 'Escape' || c === 'KeyM') this.menu = true;
  }
  keyPlant(i) { const h = this.hands[i]; if (h.cool > 0 || this.air) return; h.cool = 0.3; h.anim = 0; this.plants.push({ side: i ? 1 : -1, strength: 1 }); }

  updateDesktop(dt) {
    const k = this.keys, has = (...a) => a.some((c) => k.has(c)); const t = clamp((has('ArrowRight', 'KeyD') ? 1 : 0) - (has('ArrowLeft', 'KeyA') ? 1 : 0) + this.touchLean, -1, 1);
    const c = this.cmd; c.lean += clamp(t * 0.85 - c.lean, -dt * 3.2, dt * 3.2); c.tuck += ((has('ShiftLeft', 'ShiftRight', 'KeyF') ? 1 : 0) - c.tuck) * Math.min(1, dt * 7); c.brake += ((has('ArrowDown', 'KeyS') ? 1 : 0) - c.brake) * Math.min(1, dt * 7);
    this.pushSpeed = has('ArrowUp', 'KeyW') ? 1.7 : 0; if (!this.dragging()) { this.look.yaw *= Math.exp(-dt * 1.6); this.look.pitch *= Math.exp(-dt * 1.6); }
    for (const h of this.hands) { h.cool -= dt; h.anim += dt; }
    const m = this.trick; m.tilt = [clamp((has('ArrowDown', 'KeyS') ? 1 : 0) - (has('ArrowUp', 'KeyW') ? 1 : 0) + this.touchFlip, -1, 1), t, (has('KeyQ') ? 1 : 0) - (has('KeyE') ? 1 : 0)]; m.tight = c.tuck; m.moves = KEY_MOVES.filter((_, i) => k.has(`Digit${(i + 1) % 10}`)); if (this.touchMove) m.moves.push(KEY_MOVES[(this.touchMove - 1) % 10]); m.reach = false;
  }

  /** Read headset and controllers. `toWorld` maps tracking space to the world; `ground` returns snow height. */
  updateXR(frame, ref, session, dt, toWorld, ground, riding) {
    this.pushSpeed = 0; const c = this.cmd, inv = 1 / Math.max(dt, 1 / 200);
    const vp = frame.getViewerPose(ref);
    if (vp) { const p = vp.transform.position, y = p.y; this.head = p; this.headQ = vp.transform.orientation; this.headVel += ((y - (this.headPrev ?? y)) * inv - this.headVel) * Math.min(1, dt * 25); this.headPrev = y; this.headY = y; if (this.headP) { v.copy(p).sub(this.headP).multiplyScalar(inv); this.headV.lerp(v, Math.min(1, dt * 40)); } else this.headP = new THREE.Vector3(); this.headP.copy(p); }
    let rollSum = 0, pitchSum = 0, rolls = 0, stick = 0, tuckStick = 0, grips = 0; for (const h of this.hands) h.ok = false;
    for (const src of session.inputSources) {
      const i = src.handedness === 'left' ? 0 : src.handedness === 'right' ? 1 : -1; if (i < 0 || !src.gripSpace) continue;
      const gp = frame.getPose(src.gripSpace, ref), rp = frame.getPose(src.targetRaySpace, ref); if (!gp || !rp) continue;
      const h = this.hands[i], gt = gp.transform, rt = rp.transform; h.ok = true; h.src = src; h.cool -= dt;
      h.pos.copy(gt.position); h.quat.copy(gt.orientation); h.ray.copy(rt.position); h.rayQ.copy(rt.orientation);
      if (h.prev) { v.copy(h.pos).sub(h.prev).multiplyScalar(inv); if (v.length() < 12) h.vel.lerp(v, Math.min(1, dt * 40)); } else h.prev = new THREE.Vector3(); h.prev.copy(h.pos);

      // Roll of the hand about its pointing direction, independent of pitch and yaw. Right tilt is positive.
      q.copy(h.rayQ); X.set(1, 0, 0).applyQuaternion(q); D.set(0, 0, -1).applyQuaternion(q);
      const cp = Math.sqrt(Math.max(0.12, 1 - D.y * D.y)); rollSum += Math.asin(clamp(-X.y / cp, -1, 1)); pitchSum += Math.asin(clamp(D.y, -1, 1)); rolls++;

      const gpd = src.gamepad, b = gpd?.buttons ?? [], ax = gpd?.axes ?? [], was = h.btn, now = { trig: (b[0]?.value ?? 0) > 0.6, grip: b[1]?.value ?? 0, stick: !!b[3]?.pressed, a: !!b[4]?.pressed, b: !!b[5]?.pressed };
      const sx = ax[2] ?? ax[0] ?? 0, sy = ax[3] ?? ax[1] ?? 0; if (Math.abs(sx) > 0.15) stick += sx; if (sy < -0.4) tuckStick = 1; grips += now.grip;
      if (now.trig && !was.trig) this.click = i;
      if (now.b && !was.b && !this.air) this.menu = true; if (now.stick && !was.stick) this.recenter = true; if (now.a && !was.a && riding) this.pop = 2.4; h.btn = now;

      // Pole tip against the snow. A plant needs a deliberate downward stroke, then the tip must lift to re-arm.
      v.set(0, 0, POLE).applyQuaternion(h.quat).add(h.pos); h.tip = h.tip ?? new THREE.Vector3(); h.tipVel = h.tipVel ?? new THREE.Vector3();
      if (h.tipPrev) h.tipVel.lerp(X.copy(v).sub(h.tipPrev).multiplyScalar(inv), Math.min(1, dt * 40)); else h.tipPrev = new THREE.Vector3(); h.tipPrev.copy(v);
      h.tip.copy(v).applyMatrix4(toWorld); const clear = h.tip.y - ground(h.tip.x, h.tip.z); h.clear = clear;
      if ((clear > 0.07 && h.vel.y > -0.5) || h.vel.y > 0.3) h.armed = true;
      const touch = clear < 0.02 && h.tipVel.y < -0.45, jab = h.vel.y < -1.15, trig = now.trig && !was.trig;
      if (riding && !this.air && !this.nearLip && h.cool <= 0 && ((h.armed && (touch || jab)) || trig)) {
        h.armed = false; h.cool = 0.3; h.anim = 0; const sp = Math.max(-h.tipVel.y, -h.vel.y * 1.3);
        this.plants.push({ side: i ? 1 : -1, strength: trig ? 1 : clamp(0.75 + (sp - 0.5) * 0.075, 0.75, 1.15), hand: i });
      }
      // Pulling a planted pole back past the body drives the skier forward.
      if (clear < 0.10) { const back = this.backward ? h.vel.dot(this.backward) : h.vel.z; if (back > 0.4) this.pushSpeed += back * 0.5; }
    }
    if (rolls) {
      const [L, R] = this.hands; let roll = rollSum / rolls; if (!riding) this.rollBias += (clamp(roll, -0.25, 0.25) - this.rollBias) * Math.min(1, dt * 2); roll -= this.rollBias;
      if (L.ok && R.ok) roll += 0.4 * Math.atan2(L.pos.y - R.pos.y, Math.max(0.25, Math.hypot(L.pos.x - R.pos.x, L.pos.z - R.pos.z)));
      const a = Math.abs(roll), lean = Math.sign(roll) * clamp((a - 4 * DEG) / (36 * DEG), 0, 1); c.lean = clamp(lean + stick, -1, 1); this.rawLean = roll;
    } else c.lean = clamp(stick, -1, 1);
    this.readTrick(dt, rolls ? rollSum / rolls : 0, rolls ? pitchSum / rolls : 0);
    c.tuck = Math.max(tuckStick, smooth(0.10, 0.38, this.standY - this.headY)); c.brake = smooth(1.1, 1.8, grips);
    this.popCool -= dt; if (riding && this.popCool <= 0 && this.headVel > 0.95 && this.standY - this.headY > 0.04) { this.pop = clamp(this.headVel * 1.5, 1.4, 2.8); this.popCool = 0.8; }
  }
  /** Rotation and trick commands. Vectors are in the rider's frame: right, up, back. */
  readTrick(dt, roll, pitch) {
    const m = this.trick, [L, R] = this.hands, B = this.back, ok = L.ok && R.ok; m.throw = [0, 0, 0]; m.tilt = [0, 0, 0]; m.moves = [];
    if (!this.air) this.pitchBias += (clamp(pitch, -0.9, 0.9) - this.pitchBias) * Math.min(1, dt * 0.8);
    if (!ok || !this.head) return;
    // Angular momentum of the hands about the chest, relative to the head so that standing up fast is a pop, not a flip.
    let reach = 0; for (const h of [L, R]) {
      v.copy(h.pos).sub(this.head); v.y += 0.38; D.copy(h.vel).sub(this.headV); reach += v.length() / 2; X.crossVectors(v, D);
      m.throw[0] += X.x * B.z - X.z * B.x; m.throw[1] += X.y; m.throw[2] += X.x * B.x + X.z * B.z;
    }
    for (let i = 0; i < 3; i++) m.throw[i] *= 0.5;   // a brisk swing is one rotation off a big jump, a hard one is two
    m.tight = 1 - smooth(0.30, 0.55, reach);
    const b = [L.btn, R.btn], g = b.map((k) => (k.grip ?? 0) > 0.6), on = m.moves;
    if (b[0].trig && b[1].trig) on.push('truck'); else if (b[0].trig) on.push('safety'); else if (b[1].trig) on.push('mute');
    if (g[0]) on.push('japan'); if (g[1]) on.push('tail');
    if (b[0].a && b[1].a) on.push('twister'); else if (b[0].a) on.push('daffy'); else if (b[1].a) on.push('cross');
    if (b[0].b) on.push('scratch'); if (b[1].b) on.push('eagle');
    if (on.length) return;                           // reaching for a ski must not steer the rotation
    const across = Math.atan2(L.pos.y - R.pos.y, Math.max(0.25, Math.hypot(L.pos.x - R.pos.x, L.pos.z - R.pos.z)));
    m.tilt = [ramp(pitch - this.pitchBias, 14 * DEG, 48 * DEG), ramp(roll - this.rollBias, 12 * DEG, 45 * DEG), -ramp(across, 24 * DEG, 60 * DEG)];
  }
  haptic(i, strength, ms) { const a = this.hands[i].src?.gamepad?.hapticActuators?.[0]; try { a?.pulse?.(clamp(strength, 0, 1), ms); } catch { /* not supported */ } }
  endFrame() { this.plants.length = 0; this.pop = 0; this.menu = false; this.recenter = false; this.click = null; }
}
