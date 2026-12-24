// Player physics. Hands are truth: while a hand grips, the body moves opposite to it 1:1, and a pendulum
// rides on top so pumping your arms builds real swing energy that carries into the release.
import * as THREE from 'three';
import { V, clamp, lerp, smooth, damp } from './util.js';
import { BarRig, Pendulum, Slider } from './holds.js';
const G = 9.81, Y = V(0, 1, 0), _p = V(), _q = V(), _r = V(), _s = V(), _loc = V();
export const DIFF = {
  rookie: { name: 'Rookie', grab: .24, assist: 2.6, blend: 1, drain: .3, sticky: true, respawns: Infinity, arc: true, limit: 2, salmon: .13 },
  pro: { name: 'Pro', grab: .17, assist: 1.3, blend: .85, drain: .8, sticky: true, respawns: 3, arc: false, limit: 1.25, salmon: .07 },
  elite: { name: 'Elite', grab: .13, assist: .5, blend: .5, drain: 1.25, sticky: false, respawns: 0, arc: false, limit: 1, salmon: .03 },
};
export const BODY = .62; // center of mass below the eyes
export class Player {
  constructor() {
    this.pos = V(); this.vel = V(); this.yaw = 0; this.state = 'ground'; this.diff = DIFF.rookie; this.yOff = 0;
    this.th = { x: 0, z: 0, vx: 0, vz: 0 }; this.e = V(); this.sag = 0; this.sagV = 0; this.ev = () => { }; this.frozen = false; this.time = 0;
    this.head = V(0, 1.65, 0); this.headQ = new THREE.Quaternion(); this.fwd = V(0, 0, -1);
    this.hands = [0, 1].map(i => ({ i, loc: V(i ? .22 : -.22, 1.15, -.3), prev: V(), world: V(), last: V(), rel: V(), relPrev: V(), hold: null, anchor: V(), A: V(), stam: 1, grip: false, gripAt: -9, cool: 0, vel: V(), trig: false, near: null, slide: 0, lastHold: null, relAt: -9 }));
    this.jumpArm = false; this.jumpPeak = 0; this.jumpVec = V(); this.charge = 0; this.friT = 0; this.world = { holds: [], plats: [], mechs: [], waterY: -99, ramp: null };
  }
  setWorld(w) { this.world = w; }
  spawn(p, yaw = 0) {
    for (const h of this.hands) { if (h.hold) this.release(h, true); h.stam = 1; h.cool = 0; h.gripAt = -9; h.jump = false; }
    this.yaw = yaw; this.pos.copy(p); const o = _p.copy(this.head).setY(0).applyAxisAngle(Y, yaw); this.pos.x -= o.x; this.pos.z -= o.z; this.vel.set(0, 0, 0); this.e.set(0, 0, 0); this.sag = this.sagV = 0; this.th.x = this.th.z = this.th.vx = this.th.vz = 0;
    this.state = 'ground'; this.plat = this.footing(.3); this.platN = null; this.run = null; this.mt = null; this.pull = 0; this.lastWant = null; this.arm = 0; this.charge = 0; this.jumpArm = false; this.tiltT = 0;
  }
  toWorld(l, out) { return out.copy(l).setY(l.y + this.yOff).applyAxisAngle(Y, this.yaw).add(this.pos); }
  body(out) { return this.toWorld(this.head, out).setY(this.pos.y); } // feet under the head
  get holding() { return this.hands.filter(h => h.hold); }
  footing(tol = .05, margin = .06) { const b = this.body(_q.clone()); let best = null, by = -1e9; for (const p of this.world.plats) { const t = p.topAt(b, margin); if (t !== null && Math.abs(t - b.y) < tol && t > by - (p.runway ? .02 : 0)) { best = p; by = t; } } return best; }
  // input: {head:{p,q}, hands:[{p,grip,trig}], move:{x,y}, jump:bool, turn}
  update(inp, dt) {
    dt = clamp(dt, 1e-4, .05); const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n; this.dt = dt;
    const hp = this.head.clone(); this.headQ.copy(inp.head.q);
    this.fwd.set(0, 0, -1).applyQuaternion(inp.head.q); this.fwd.y = 0; if (this.fwd.lengthSq() < .02) this.fwd.set(0, 0, -1); this.fwd.normalize().applyAxisAngle(Y, this.yaw);
    if (inp.turn) this.snapTurn(inp.turn);
    for (const H of this.hands) { const src = inp.hands[H.i]; H.prev.copy(H.loc); H.target = src.p; if (src.grip && !H.grip) { H.gripAt = this.time; } H.grip = src.grip; H.trig = src.trig; }
    for (let k = 1; k <= n; k++) {
      const t = k / n; this.time += h; this.head.lerpVectors(hp, inp.head.p, t);
      for (const H of this.hands) { const o = _p.copy(H.loc); H.loc.lerpVectors(H.prev, H.target, t); const v = _q.copy(H.loc).sub(o).divideScalar(h); H.vel.lerp(v, damp(30, h)); }
      this.step(h, inp);
    }
  }
  snapTurn(a) { const b = this.body(V()); this.yaw += a; const c = this.body(V()); this.pos.x += b.x - c.x; this.pos.z += b.z - c.z; for (const H of this.hands) if (H.hold) this.e.set(0, 0, 0); if (this.holding.length) this.rebase(); }
  step(dt, inp) {
    const W = this.world;
    for (const H of this.hands) { H.last.copy(H.world); this.toWorld(H.loc, H.world); H.cool = Math.max(0, H.cool - dt); }
    const held = this.holding;
    for (const m of W.mechs) if (!(m instanceof Pendulum && m.held) && !(m instanceof BarRig)) m.step(dt, 0);
    // releases
    for (const H of held) if (!H.grip) this.release(H);
    if (this.frozen) { this.vel.set(0, 0, 0); return; }
    // grabs
    for (const H of this.hands) if (!H.hold) this.tryGrab(H);
    if (this.holding.length) this.hang(dt);
    else if (this.state === 'run') this.running(dt, inp);
    else if (this.state === 'ground') this.ground(dt, inp);
    else if (this.state === 'air') this.air(dt);
    this.stamina(dt);
    if (this.state !== 'water' && this.body(_p).y < W.waterY - .25) { this.state = 'water'; for (const H of this.hands) if (H.hold) this.release(H, true); this.ev('splash', _p.clone().setY(W.waterY), this.vel.length()); }
    if (this.state === 'water') { this.vel.multiplyScalar(Math.exp(-4 * dt)); this.vel.y = lerp(this.vel.y, -.35, damp(3, dt)); this.pos.addScaledVector(this.vel, dt); }
  }
  // ---------- gripping ----------
  tryGrab(H) {
    if (!H.grip || H.cool > 0 || this.state === 'water') { H.near = null; return; }
    const fresh = this.time - H.gripAt < .4; if (!fresh && !this.diff.sticky) return;
    let R = this.diff.grab * (this.state === 'air' ? 1.5 : 1), best = null, bd = 1e9; const mid = _r.copy(H.world).lerp(H.last, .5);
    for (const o of this.world.holds) {
      if (!o.enabled || (o === H.lastHold && this.time - H.relAt < .25)) continue; if (o.partner && o.partner()) continue;
      const rr = o.friction ? Math.min(R, .2) : R; const d = Math.min(o.nearest(H.world, _loc), this.state === 'air' ? o.nearest(mid, _loc) : 9);
      if (d < rr && d < bd) { bd = d; best = o; }
    }
    if (best) this.grab(H, best);
  }
  grab(H, o) {
    o.nearest(H.world, H.anchor); const first = !this.holding.length, m = o.mech; H.hold = o; H.lastHold = o; H.jump = false; H.slide = 0;
    if (m) m.held = (m.held || 0) + 1;
    if (first) {
      this.th.x = this.th.z = 0; const L = 1.3; const v = this.vel;
      if (m instanceof Pendulum) { const Le = m.len + L; if (m.axis !== 'z') m.vx = (m.vx * m.len * .1 + v.x) / Le; m.vz = (m.vz * m.len * .1 - v.z) / Le; this.th.vx = this.th.vz = 0; }
      else { const k = o.friction ? .1 : 1; this.th.vx = v.x / L * k; this.th.vz = -v.z / L * k; }
      if (this.state !== 'ground') { this.sag = 0; this.sagV = clamp(v.y, -5, 0); }
      this.state = 'hang'; this.run = null; this.friT = 0;
    }
    this.rebase(); this.ev('grab', H.i, o, this.vel.length());
  }
  release(H, silent) {
    const o = H.hold; if (!o) return; const m = o.mech; if (m) { m.held = Math.max(0, (m.held || 1) - 1); if (m instanceof BarRig && m.free && !m.held) { m.free = false; m.lost = true; } }
    H.hold = null; H.relAt = this.time; H.cool = .08;
    if (!this.holding.length) {
      if (m instanceof Pendulum) { this.th.x = m.x; this.th.z = m.z; }
      if (!silent && this.state === 'hang') { this.state = 'air'; this.airT = 0; this.from = o; if (o.friction) this.vel.addScaledVector(this.fwd, 2.5).setY(2.1); else this.kip(this.vel); this.aim('hold'); this.ev('release', H.i, o, this.vel.length()); }
    } else { if (m instanceof Pendulum && !(this.holding[0].hold.mech instanceof Pendulum)) { this.th.x = m.x; this.th.z = m.z; this.th.vx = m.vx; this.th.vz = m.vz; } this.rebase(); }
  }
  // Leg drive: a real lache gets much of its distance from the hips, which controllers cannot see.
  kip(v) { const s = Math.hypot(v.x, v.z); if (s > 1) { v.x *= 1.24; v.z *= 1.24; v.y += Math.min(1.3, s * .38); } return v; }
  // Mean anchor and mean hand offset. Fixed holds outvote hanging ones.
  frame() {
    const A = V(), h = V(); let w = 0; const hs = this.holding, anyFixed = hs.some(H => !(H.hold.mech instanceof Pendulum));
    for (const H of hs) { H.hold.world(H.anchor, H.A); H.A.y -= H.slide; H.rel.copy(H.loc).setY(H.loc.y + this.yOff).applyAxisAngle(Y, this.yaw); const k = anyFixed && H.hold.mech instanceof Pendulum ? .001 : 1; A.addScaledVector(H.A, k); h.addScaledVector(H.rel, k); w += k; }
    return { A: A.divideScalar(w), h: h.divideScalar(w) };
  }
  L(h) { return clamp(h.y - (this.head.y + this.yOff - BODY), .6, 1.7); }
  want(f, out) { const L = this.L(f.h), t = this.th; return out.copy(f.A).sub(f.h).add(_s.set(L * Math.sin(t.x), L * (2 - Math.cos(t.x) - Math.cos(t.z)), -L * Math.sin(t.z))); }
  rebase() { const f = this.frame(); this.syncTheta(); this.e.copy(this.pos).sub(this.want(f, _p)); this.e.y -= this.sag; if (this.e.length() > .9) this.e.setLength(.9); this.lastWant = null; }
  syncTheta() { const hs = this.holding, p = hs.filter(H => H.hold.mech instanceof Pendulum); if (p.length && p.length === hs.length) { let x = 0, z = 0; for (const H of p) { x += H.hold.mech.x; z += H.hold.mech.z; } this.th.x = x / p.length; this.th.z = z / p.length; } }
  hang(dt) {
    const hs = this.holding, rig = hs[0].hold.mech instanceof BarRig ? hs[0].hold.mech : null;
    if (rig && rig.free) return this.freeBar(rig, dt);
    const pend = [...new Set(hs.map(H => H.hold.mech).filter(m => m instanceof Pendulum))], allP = hs.every(H => H.hold.mech instanceof Pendulum), fric = hs.every(H => H.hold.friction);
    // pump: hand motion relative to the head-carrying rig, averaged
    const dh = V(); for (const H of hs) { H.rel.copy(H.loc).applyAxisAngle(Y, this.yaw); dh.addScaledVector(_p.copy(H.rel).sub(_q.copy(H.relPrev0 && H.pHold === H.hold ? H.relPrev0 : H.rel)), 1 / hs.length); H.relPrev0 = (H.relPrev0 || V()).copy(H.rel); H.pHold = H.hold; }
    const f0 = this.frame(), L = this.L(f0.h), t = this.th, pump = 1.15;
    if (allP) {
      for (const m of pend) {
        const Le = m.len + L; const pk = pump * 1.4; if (m.axis !== 'z') m.vx += -dh.x * pk / Le; m.vz += dh.z * pk / Le;
        if (pend.length > 1) { // tie paired rings together through the body, but let hands pull them apart
          const H = hs.find(q => q.hold.mech === m), ex = this.pos.x + H.rel.x - H.A.x - this.pairE(hs, 'x'), ez = this.pos.z + H.rel.z - H.A.z - this.pairE(hs, 'z');
          if (m.axis !== 'z') m.vx += clamp(ex, -.5, .5) * 60 / m.len * dt; m.vz -= clamp(ez, -.5, .5) * 60 / m.len * dt; const mx = pend.reduce((s, q) => s + q.vx, 0) / pend.length, mz = pend.reduce((s, q) => s + q.vz, 0) / pend.length, k = damp(7, dt); m.vx = lerp(m.vx, mx, k); m.vz = lerp(m.vz, mz, k);
        }
        m.step(dt, L);
      }
      this.syncTheta(); t.vx = pend.reduce((s, m) => s + m.vx, 0) / pend.length; t.vz = pend.reduce((s, m) => s + m.vz, 0) / pend.length;
    } else {
      for (const m of pend) { const H = hs.find(q => q.hold.mech === m); m.vz -= clamp(this.pos.z + H.rel.z - H.A.z, -.6, .6) * 90 / m.len * dt; m.vx += clamp(this.pos.x + H.rel.x - H.A.x, -.6, .6) * 90 / m.len * dt; m.vx *= Math.exp(-9 * dt); m.vz *= Math.exp(-9 * dt); m.step(dt, 0); }
      const w = G / L, big = Math.hypot(t.x, t.z), c = (fric ? 7 : hs.length > 1 && hs[0].hold !== hs[1].hold ? 1.1 : .32) + smooth(1, 1.35, big) * 3, sl = hs.map(H => H.hold.mech).find(m => m instanceof Slider);
      t.vx += (-dh.x * pump) / L + (-w * Math.sin(t.x) - c * t.vx) * dt; t.vz += dh.z * pump / L + (-w * Math.sin(t.z) - c * t.vz) * dt;
      if (sl && sl.kick) { t.vz += sl.kick / L * .8; sl.kick = 0; this.ev('clang', 1); }
      t.x = clamp(t.x + t.vx * dt, -1.35, 1.35); t.z = clamp(t.z + t.vz * dt, -1.35, 1.35);
    }
    if (fric) { if (hs.length < 2) { this.friT += dt; if (this.friT > .9) hs[0].slide += Math.min(3, (this.friT - .9) * 3) * dt; } else { this.friT = 0; } }
    this.sagV += (-170 * this.sag - 20 * this.sagV) * dt; this.sag += this.sagV * dt;
    const f = this.frame(), w = this.want(f, _r); this.e.multiplyScalar(Math.exp(-dt / .075));
    if (this.lastWant) { const v = _p.copy(w).sub(this.lastWant).divideScalar(dt); if (v.length() < 14) this.vel.lerp(v, damp(26, dt)); } this.lastWant = (this.lastWant || V()).copy(w);
    this.pos.copy(w).add(this.e); this.pos.y += this.sag;
    if (rig) this.watchPull(rig, hs, dt);
    // mantle: hands pressed below the chest on an edge that leads somewhere
    const mh = hs.find(H => H.hold.mantle); if (mh) { const b = this.toWorld(this.head, _p); if (b.y - BODY > mh.A.y - .12 || (b.y > mh.A.y + .22)) { const pl = mh.hold.mantle, tgt = V(); pl.center(tgt); const y = pl.topAt(tgt) ?? tgt.y; const bx = clamp(b.x, tgt.x - pl.hx + .3, tgt.x + pl.hx - .3); this.mantle(V(bx, y, mh.hold.mantleZ ?? tgt.z), pl); } }
  }
  pairE(hs, k) { let s = 0; for (const H of hs) s += this.pos[k] + H.rel[k] - H.A[k]; return s / hs.length; }
  mantle(to, pl) { for (const H of this.hands) if (H.hold) this.release(H, true); for (const H of this.hands) H.cool = .5; this.mt = { from: this.body(V()), to, t: 0 }; this.state = 'air'; this.vel.set(0, 0, 0); this.plat = pl; this.ev('mantle'); }
  // ---------- loose bar (Salmon Ladder, Flying Bar) ----------
  watchPull(rig, hs, dt) {
    if (hs.length < 2) { this.pull = 0; return; }
    const vy = -(hs[0].vel.y + hs[1].vel.y) / 2, up = hs[0].vel.y > -.25 || hs[1].vel.y > -.25; this.pull = Math.max((this.pull || 0) * Math.exp(-dt * 5), vy);
    // the launch uses the best forward speed of this swing, since the pull itself comes near the top of the arc
    this.swing = Math.max((this.swing || 0) * Math.exp(-dt * .9), this.th.vz * 1.3);
    if (!rig.vertical && this.th.z < .1) return;
    if (this.pull > 1.25 && vy < this.pull * .55 && rig.l < rig.slots.length - 1) {
      const v = rig.vertical ? clamp(this.pull * .95, 1.5, 2.7) : clamp(this.pull * .9, 1.6, 2.5);
      this.vel.y = v; if (rig.vertical) { this.vel.x = this.vel.z = 0; } else { this.vel.x = 0; this.vel.z = -Math.max(.5, this.swing || 0) - .35; const n = rig.slots[rig.l + 1], c = rig.slots[rig.l]; const need = (n.z - c.z) / .56; this.vel.z = lerp(this.vel.z, need, clamp(this.diff.assist * .45, 0, .95)); }
      rig.free = true; this.swing = 0; rig.t = 0; rig.maxL = rig.maxR = -1e9; this.pull = 0; this.base = V().copy(rig.node.position).sub(this.pos); this.hb = (hs[0].rel.y + hs[1].rel.y) / 2; this.tb = rig.node.rotation.z; this.th.vz = 0; this.ev('barup');
    }
  }
  freeBar(rig, dt) {
    const hs = this.holding; rig.t += dt; this.vel.y -= G * dt; this.pos.addScaledVector(this.vel, dt); this.e.multiplyScalar(.98); this.sag = this.sagV = 0;
    const [a, b] = this.hands, yl = a.loc.y, yr = b.loc.y, mid = (yl + yr) / 2, mean = this.pos.y + this.yOff + mid; const n = rig.node; const til = hs.length < 2 ? 0 : clamp((yr - yl), -.4, .4);
    n.position.y = lerp(n.position.y, mean, damp(35, dt)); n.position.z = rig.vertical ? rig.slots[0].z + .07 * Math.sin(Math.min(1, rig.t / .35) * Math.PI) : this.pos.z + this.base.z; n.rotation.z = til; n.updateMatrixWorld(true);
    const L = n.position.y - til * .5, R = n.position.y + til * .5; rig.maxL = Math.max(rig.maxL, L); rig.maxR = Math.max(rig.maxR, R); const tol = this.diff.salmon;
    let lock = false;
    if (rig.vertical) { if (rig.t > .2 && (this.vel.y < -.2 || rig.t > .5)) { const pick = (m, cur) => { let k = cur; for (let i = cur + 1; i < Math.min(rig.slots.length, cur + 2); i++) if (m + tol >= rig.slots[i].y) k = i; return k; }; rig.l = pick(rig.maxL, rig.l); rig.r = pick(rig.maxR, rig.r); if (Math.abs(rig.l - rig.r) > 1) rig.r = rig.l = Math.min(rig.l, rig.r); lock = true; } }
    else {
      const nx = rig.slots[rig.l + 1], tz = .2 + tol; if (nx && Math.abs(n.position.z - nx.z) < tz && this.vel.y < .3 && n.position.y > nx.y - .12 - tol && n.position.y < nx.y + .8) { rig.l = rig.r = rig.l + 1; lock = true; }
      else if (rig.t > 1.1 || (nx && n.position.z < nx.z - .5)) { this.ev('miss'); for (const H of hs) this.release(H, true); this.state = 'air'; this.from = null; rig.lost = true; rig.free = false; return; }
    }
    if (lock) { rig.free = false; const v = this.vel.clone(); rig.place(); this.th.x = 0; this.th.z = 0; this.th.vx = 0; this.th.vz = rig.vertical ? 0 : -v.z / 1.3 * .8; this.rebase(); this.sagV = clamp(v.y, -2.5, 0); this.ev('barlock', rig.l, rig.r, rig); }
  }
  // ---------- flight ----------
  air(dt) {
    if (this.mt) { const m = this.mt; m.t += dt / .55; const k = smooth(0, 1, m.t); _p.lerpVectors(m.from, m.to, k); _p.y += Math.sin(k * Math.PI) * .12; const o = this.body(_q); this.pos.add(_p.sub(o)); if (m.t >= 1) { this.mt = null; this.state = 'ground'; this.vel.set(0, 0, 0); this.land(this.plat, 0); } return; }
    this.airT = (this.airT || 0) + dt; const b0 = this.body(V()); this.vel.y -= G * dt; this.pos.addScaledVector(this.vel, dt); const b = this.body(V());
    if (this.world.ramp && this.vel.y <= 0) { const r = this.world.ramp, y = r.yAt(b.z); if (y !== null && Math.abs(b.x - r.x) < r.hw && b.y <= y && b.y > y - .6) { this.state = 'run'; this.run = { s: r.sAt(b.z), v: Math.max(0, -this.vel.z) * .8 }; return; } }
    for (const p of this.world.plats) {
      const t = p.topAt(b, .16); if (t === null) continue; const tuck = .42;
      if (this.vel.y <= 0 && b0.y >= t - tuck && b.y <= t) { this.pos.y += t - b.y; const v = -this.vel.y; if (p.type === 'tramp') { this.bounce(p, v); return; } this.vel.set(0, 0, 0); this.state = 'ground'; this.land(p, v); return; }
      if (b.y < t - tuck && b.y > t - 1.9 && p.type !== 'net') { // chest hits the edge
        p.local(b0, _p); if (_p.z > 0 && p.local(b, _p).z < p.hz + .16) { this.pos.z += (p.hz + .17 - _p.z); this.vel.z = Math.max(0, this.vel.z) + .25; }
      }
    }
  }
  bounce(p, v) { this.vel.y = p.power || 5.4; this.vel.x *= .3; this.vel.z = Math.min(this.vel.z * .6, -1.2); if (p.aim) { const A = p.aim, h = A.isHold ? 1.95 : 0; const c = A.center(V()); const b = this.body(V()); const dy = c.y - h - b.y, disc = this.vel.y ** 2 - 2 * G * dy, t = disc > 0 ? (this.vel.y + Math.sqrt(disc) * (A.isHold ? 0 : 1)) / G : this.vel.y / G; const k = this.diff.blend; this.vel.x = lerp(this.vel.x, (c.x - b.x) / t, k); this.vel.z = lerp(this.vel.z, (c.z + (A.reachZ ?? (A.isHold ? .4 : 0)) - b.z) / t, k); } this.airT = 0; this.from = null; this.ev('tramp'); }
  land(p, v) { this.plat = p; this.tiltT = 0; this.jumpArm = false; this.charge = 0; for (const H of this.hands) H.jump = false; this.platN = p ? p.node.matrixWorld.clone() : null; this.ev('land', p, v); }
  // Trajectory assist: find the nearest reachable target and nudge launch velocity toward it, within the difficulty's budget.
  aim(src) {
    const D = this.diff; if (this.noAssist || D.assist <= 0) return; const v = this.vel, b = this.body(V()), dir = _s.set(v.x, 0, v.z); if (dir.length() < .7) return; dir.normalize(); let best = null, bs = 1e9; const need = V(), c = V(), hh = this.reachPref || 1.98;
    const test = (tx, ty, tz, kind, ref) => { const dx = tx - b.x, dz = tz - b.z, dist = Math.hypot(dx, dz); if (dist < .5 || dist > 6) return; if ((dx * dir.x + dz * dir.z) / dist < .72) return; for (let t = .22; t < 1.25; t += .06) { if (ref.moving) { ref.moving.ahead(t, _q); need.set((_q.x - b.x) / t, (_q.y + .02 - b.y + .5 * G * t * t) / t, (_q.z - b.z) / t); } else need.set(dx / t, (ty - b.y + .5 * G * t * t) / t, dz / t); const vend = need.y - G * t; if (kind === 'p' && vend > -.8) continue; const dv = need.distanceTo(v), sc = dv + (kind === 'p' ? .15 : 0); if (dv < D.assist && sc < bs) { bs = sc; best = { v: need.clone(), ref }; } } };
    for (const o of this.world.holds) { if (!o.enabled || o === this.from || (this.from && o.group && o.group === this.from.group) || o.friction || o.edge) continue; o.center(c); if (c.z > b.z + .3) continue; if (o.a && o.kind !== 'rope') { c.x = clamp(b.x, Math.min(o.a.x, o.b.x) + (o.node ? o.node.position.x : 0) + .25, Math.max(o.a.x, o.b.x) + (o.node ? o.node.position.x : 0) - .25) || c.x; } if (o.kind === 'rope') { c.y = clamp(b.y + hh, Math.min(c.y - 1, c.y), c.y + 2); test(c.x, c.y - hh + .1, c.z + .35, 'h', o); } else test(c.x, c.y - hh, c.z + .33, 'h', o); }
    for (const p of this.world.plats) { if (p === this.plat && src === 'jump') continue; p.center(c); if (c.z > b.z + .3) continue; const tz = p.hz > .8 ? c.z + p.hz - .55 : c.z; test(p.hx > .8 ? clamp(b.x, c.x - p.hx + .3, c.x + p.hx - .3) : c.x, c.y + .02, tz, 'p', p); }
    if (best) { v.lerp(best.v, D.blend); this.aimed = best.ref; } else this.aimed = null;
  }
  // ---------- footing ----------
  ground(dt, inp) {
    const p = this.footing(.35, .22); if (!p) { this.state = 'air'; this.airT = 0; this.from = null; this.vel.set(0, 0, 0); this.ev('stepoff'); return; }
    if (p !== this.plat) { this.plat = p; this.platN = null; }
    if (this.platN && !p.node.matrixWorld.equals(this.platN)) { const b = this.body(V()), l = b.clone().applyMatrix4(this.platN.clone().invert()).applyMatrix4(p.node.matrixWorld); this.pos.add(l.sub(b)); }
    this.platN = (this.platN || new THREE.Matrix4()).copy(p.node.matrixWorld);
    const b = this.body(V());
    if (p.tilt) { this.tiltT = (this.tiltT || 0) + dt; const s = Math.max(0, this.tiltT - (this.diff === DIFF.rookie ? 3 : 1.4)); if (s > 0) this.pos.x += Math.sign(p.tilt) * -Math.min(2.2, s * 1.6) * dt; }
    const t = p.topAt(b, .3); if (t !== null) this.pos.y += t - b.y;
    const mx = Math.abs(inp.move.x) > .15 ? inp.move.x : 0, my = Math.abs(inp.move.y) > .15 ? inp.move.y : 0;
    if (mx || my) { const r = _r.copy(this.fwd).cross(Y).normalize(), sp = 1.7; const d = _p.set(0, 0, 0).addScaledVector(r, mx * sp * dt).addScaledVector(this.fwd, my * sp * dt); this.pos.add(d); const nb = this.body(_q); const nl = nb.clone(); if (!this.footing(.03, -.02) || this.footing(.03, -.02) === p) { p.local(nl, _s); const lx = clamp(_s.x, -p.hx + .1, p.hx - .1), lz = clamp(_s.z, -p.hz + .1, p.hz - .1); const ramp = this.world.ramp; if (!(ramp && p.runway)) { this.pos.x += lx - _s.x; this.pos.z += lz - _s.z; } else { this.pos.x += lx - _s.x; if (lz < _s.z) this.pos.z += lz - _s.z; } } }
    if (p.runway && this.world.ramp) { const sp = this.armRun(dt); if (sp > 1.1 || nbz(this, p)) { this.state = 'run'; this.run = { s: this.world.ramp.sAt(b.z), v: Math.max(.5, my * 1.7) }; return; } }
    this.jumpInput(dt, inp, p);
  }
  armRun(dt) { const v = Math.min(1, (Math.hypot(this.hands[0].vel.y, this.hands[0].vel.z) + Math.hypot(this.hands[1].vel.y, this.hands[1].vel.z)) / 2 / 2.7); const armed = this.hands.some(h => h.trig); this.arm = lerp(this.arm || 0, armed ? (this.arm || 0) : v * 7.3, damp(5, dt)); return this.arm; }
  running(dt, inp) {
    const R = this.world.ramp, r = this.run, my = clamp(inp.move.y, 0, 1); const arms = this.armRun(dt), want = r.back ? 0 : Math.max(arms, my * (this.diff === DIFF.rookie ? 6.6 : 5.2)), { z, y, a } = R.at(r.s); const flat = Math.cos(a);
    r.v += clamp(want - r.v, -5, 10) * flat * flat * dt * (want > r.v ? 1 : (a > .1 ? .15 : 1)); r.v -= G * (r.v > 0 && want > 2 ? (this.diff === DIFF.elite ? .52 : .44) : .78) * Math.sin(a) * dt; const prev = r.s; r.s += r.v * dt;
    if (r.s < 0) { r.s = 0; r.v = 0; } if (r.s > R.S) { r.s = R.S; r.v = 0; }
    const q = R.at(r.s), b = this.body(V()); this.pos.x += clamp(R.x - b.x, -1, 1) * Math.min(1, dt * (b.x < R.x - R.hw + .3 || b.x > R.x + R.hw - .3 ? 5 : .3)); this.pos.z += q.z + .3 * Math.sin(q.a) - b.z; this.pos.y += q.y - b.y; this.vel.set(0, r.v * Math.sin(q.a), -r.v * Math.cos(q.a)); this.stepD = (this.stepD || 0) + Math.abs(r.s - prev); if (this.stepD > (1.15)) { this.stepD = 0; this.ev('step', Math.abs(r.v)); }
    if (r.v < 0 && a > .25 && !r.back) { r.back = true; this.ev('wallmiss'); } if (r.s < R.flat) r.back = false;
    if (inp.jump && !this.jumpWas && a > .35) { this.state = 'air'; this.vel.y = Math.max(0, this.vel.y) + 1.9; this.vel.z *= .5; this.run = null; this.airT = 0; this.from = null; } this.jumpWas = inp.jump;
    if (Math.abs(r.v) < .15 && r.s < R.flat - .2 && want < .3) { this.state = 'ground'; this.vel.set(0, 0, 0); }
  }
  jumpInput(dt, inp, p) {
    // A) hold trigger(s) and throw the arms; launches when the throw peaks or the trigger opens.
    const hs = this.hands.filter(h => h.trig && !h.hold); this.jumpArm = hs.length > 0;
    if (hs.length) { let sp = 0; const v = V(); for (const h of hs) { const s = Math.hypot(h.vel.x, h.vel.y, h.vel.z); if (s > sp) sp = s; v.add(h.vel); } const up = v.y > -.2 || v.z < -.3; if (up && sp > this.jumpPeak) { this.jumpPeak = sp; this.jumpVec.copy(v).applyAxisAngle(Y, this.yaw); } this.wasArm = .12; if (this.jumpPeak > 2 && sp < this.jumpPeak * .72) return this.jump(smooth(1.4, 4.2, this.jumpPeak), this.jumpVec); if (!up || sp < .5) this.jumpPeak *= Math.exp(-4 * dt); }
    else { this.wasArm = (this.wasArm || 0) - dt; if (this.wasArm > 0 && this.jumpPeak > 1.3) return this.jump(smooth(1.4, 4.2, this.jumpPeak), this.jumpVec); this.jumpPeak = 0; }
    // B) hold and release the A button (or Space)
    if (inp.jump) { this.charge = Math.min(1, this.charge + dt / .7); } else if (this.charge > 0) { const c = this.charge; this.charge = 0; return this.jump(.15 + c * .85, null); }
  }
  launchVel(p, vec, out) { const d = _r.copy(this.fwd); if (vec) { _q.set(vec.x, 0, vec.z); if (_q.length() > .8) d.addScaledVector(_q.normalize(), .7).normalize(); } return out.copy(d).multiplyScalar(1.5 + p * 3.3).setY(2.5 + p * 1.2); }
  jump(p, vec) { this.launchVel(p, vec, this.vel); this.from = null; this.aim('jump'); this.state = 'air'; this.airT = 0; this.jumpPeak = 0; this.jumpArm = false; this.wasArm = 0; this.pos.y += .02; this.ev('jump', p); }
  stamina(dt) {
    const hs = this.holding, solo = hs.length === 1; let weak = 1;
    for (const H of this.hands) { if (H.hold) { H.stam -= dt * this.diff.drain * H.hold.drain * (solo ? 1 / 26 : 1 / 55); if (H.stam <= 0) { H.stam = 0; this.release(H); H.cool = 1.3; H.gripAt = -9; this.ev('slip', H.i); } } else H.stam = Math.min(1, H.stam + dt * (this.state === 'ground' ? .45 : .07)); weak = Math.min(weak, H.stam); }
    this.weak = weak;
  }
}
const nbz = (P, p) => { const b = P.body(_q); p.local(b, _s); return _s.z < -p.hz + .3; };
