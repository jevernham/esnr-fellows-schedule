// Stylized players: procedural run cycle, crouch, two-bone IK arms reaching for the real contact point.
import * as T from '../vendor/three.module.min.js';
import { Baker } from './env.js';

const V = (x, y, z) => new T.Vector3(x, y, z), UP = V(0, 1, 0);
const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
const L = { thigh: 0.43, shin: 0.45, upper: 0.29, fore: 0.27 };
export const LOOKS = [
  { skin: '#c98d63', shirt: '#12a594', trim: '#ffffff', shorts: '#183b4e', hair: '#2a1d16', cap: '#ffffff' },
  { skin: '#8d5a3b', shirt: '#12a594', trim: '#ffffff', shorts: '#183b4e', hair: '#17110e', cap: null },
  { skin: '#e3ae86', shirt: '#ff5a3c', trim: '#ffe1d8', shorts: '#30343c', hair: '#8a4b24', cap: '#30343c' },
  { skin: '#b67a50', shirt: '#ff5a3c', trim: '#ffe1d8', shorts: '#30343c', hair: '#1d1512', cap: null },
];

function mesh(b) { const m = b.mesh(mat); m.castShadow = true; return m; }
/** Limb segment pointing from the origin down -Y. */
function limb(len, r0, r1, color, extra) {
  const b = new Baker();
  b.bone(V(0, 0, 0), V(0, -len, 0), r0, r1, color, 10); b.ball(V(0, 0, 0), r0 * 1.02, color); b.ball(V(0, -len, 0), r1 * 1.02, color);
  extra?.(b); return mesh(b);
}

export class Athlete {
  constructor(look, height) {
    const k = height / 1.78, c = look; this.k = k;
    this.group = new T.Group(); this.group.scale.setScalar(k);
    const t = new Baker();                                 // pelvis at the origin
    t.ball(V(0, 0.02, 0), 0.155, c.shorts, V(1.08, 0.85, 0.8), 14);
    t.add(new T.CylinderGeometry(0.205, 0.15, 0.42, 16, 1).scale(1, 1, 0.6), c.shirt, new T.Matrix4().makeTranslation(0, 0.28, 0));
    t.ball(V(0, 0.47, 0), 0.205, c.shirt, V(1, 0.45, 0.62), 16);
    t.add(new T.CylinderGeometry(0.187, 0.177, 0.05, 16, 1, true).scale(1.02, 1, 0.63), c.trim, new T.Matrix4().makeTranslation(0, 0.27, 0));
    t.bone(V(0, 0.5, 0), V(0, 0.64, 0.015), 0.055, 0.05, c.skin, 10);
    this.torso = mesh(t);
    const h = new Baker();                                 // faces +Z
    h.ball(V(0, 0.1, 0.01), 0.108, c.skin, V(0.86, 1.12, 0.98), 18);
    h.ball(V(0, 0.09, 0.115), 0.018, c.skin, V(0.8, 1.2, 1), 8);
    for (const s of [-1, 1]) {
      h.ball(V(s * 0.095, 0.09, 0), 0.024, c.skin, V(0.5, 1.1, 0.8), 8);
      h.ball(V(s * 0.037, 0.118, 0.098), 0.015, '#ffffff', V(1, 0.9, 0.6), 8); h.ball(V(s * 0.037, 0.117, 0.107), 0.0075, '#1c1713', V(1, 1, 0.6), 8);
      h.bone(V(s * 0.02, 0.153, 0.103), V(s * 0.056, 0.147, 0.093), 0.005, 0.004, c.hair, 5);
    }
    h.bone(V(-0.013, 0.043, 0.103), V(0.013, 0.043, 0.103), 0.0055, 0.0055, '#8a3d33', 6);
    for (const s of [-1, 1]) h.bone(V(s * 0.013, 0.043, 0.103), V(s * 0.03, 0.053, 0.096), 0.0055, 0.0035, '#8a3d33', 6);
    h.add(new T.SphereGeometry(0.119, 18, 9, 0, 6.3, 0, 1.55).scale(0.89, 1.05, 1), c.hair, new T.Matrix4().makeRotationX(-0.42).setPosition(0, 0.115, -0.005));
    if (c.cap) {
      h.add(new T.SphereGeometry(0.125, 18, 8, 0, 6.3, 0, 1.45).scale(0.9, 0.98, 1), c.cap, new T.Matrix4().makeRotationX(-0.12).setPosition(0, 0.135, 0));
      h.add(new T.CylinderGeometry(0.1, 0.1, 0.012, 16, 1, false, -1.4, 2.8).scale(0.85, 1, 1.15), c.cap, new T.Matrix4().makeRotationX(0.14).setPosition(0, 0.158, 0.085));
    }
    this.head = mesh(h);
    this.legs = [-1, 1].map(s => ({
      s, a: limb(L.thigh, 0.088, 0.058, c.skin, b => { b.ball(V(0, 0, 0), 0.104, c.shorts); b.add(new T.CylinderGeometry(0.103, 0.108, 0.24, 14, 1, true), c.shorts, new T.Matrix4().makeTranslation(0, -0.12, 0)); }),
      b: limb(L.shin, 0.056, 0.036, c.skin, b => { b.ball(V(0, -L.shin - 0.015, 0.05), 0.05, c.skin, V(0.85, 0.6, 2), 10); }),
      foot: V(s * 0.16, 0, 0), from: V(), to: V(), t: 1,
    }));
    this.arms = [-1, 1].map(s => ({
      s, a: limb(L.upper, 0.052, 0.041, c.skin, b => { b.ball(V(0, 0, 0), 0.069, c.shirt); b.add(new T.CylinderGeometry(0.068, 0.072, 0.14, 12, 1, true), c.shirt, new T.Matrix4().makeTranslation(0, -0.07, 0)); }),
      b: limb(L.fore, 0.041, 0.029, c.skin, b => { b.ball(V(0, -L.fore - 0.07, 0), 0.045, c.skin, V(0.95, 1.5, 0.42), 10); b.bone(V(s * -0.03, -L.fore - 0.035, 0.01), V(s * -0.06, -L.fore - 0.095, 0.025), 0.013, 0.011, c.skin, 6); if (s < 0) b.bone(V(0, -L.fore + 0.03, 0), V(0, -L.fore - 0.005, 0), 0.036, 0.034, c.trim, 10); }),
      hand: V(),
    }));
    this.group.add(this.torso, this.head, ...this.legs.flatMap(l => [l.a, l.b]), ...this.arms.flatMap(l => [l.a, l.b]));
    this.yaw = 0; this.crouch = 0; this.phase = 0; this.lean = V();
  }
  /** Two-bone IK in group space; pole says which way the joint bends. */
  ik(A, B, from, to, l1, l2, pole) {
    const d = to.clone().sub(from); let n = d.length(); const max = (l1 + l2) * 0.998;
    if (n > max) { d.multiplyScalar(max / n); n = max; } if (n < 0.08) n = 0.08;
    const dir = d.normalize(), x = (l1 * l1 - l2 * l2 + n * n) / (2 * n), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const p = pole.clone().addScaledVector(dir, -pole.dot(dir)); if (p.lengthSq() < 1e-6) p.set(0, 0, 1); p.normalize();
    const mid = from.clone().addScaledVector(dir, x).addScaledVector(p, h), end = from.clone().addScaledVector(dir, n);
    this.aim(A, from, mid, p); this.aim(B, mid, end, p);
  }
  aim(m, a, b, fwd) {
    const y = a.clone().sub(b).normalize(), z = fwd.clone().addScaledVector(y, -fwd.dot(y)).normalize(), x = new T.Vector3().crossVectors(y, z);
    m.position.copy(a); m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, z));
  }
  update(a, ball, now, dt) {
    const g = this.group, k = this.k, sp = Math.hypot(a.vel.x, a.vel.z);
    let want = Math.atan2(ball.x - a.pos.x, ball.z - a.pos.z);
    if (Math.hypot(ball.x - a.pos.x, ball.z - a.pos.z) < 0.25) want = this.yaw;
    let dy = (want - this.yaw) % (Math.PI * 2); if (dy > Math.PI) dy -= Math.PI * 2; if (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * (1 - Math.exp(-dt * 9));
    g.position.set(a.pos.x, 0, a.pos.z); g.rotation.y = this.yaw;
    const loc = p => p.clone().sub(g.position).applyAxisAngle(UP, -this.yaw).divideScalar(k);
    const vel = a.vel.clone().applyAxisAngle(UP, -this.yaw).divideScalar(k);

    // How low to get: ready stance, lower for low balls, up on the toes for high ones.
    const sw = a.swing, age = sw ? now - sw.t : 9, act = sw && age < 0.35 ? 1 : 0, aim = act ? loc(sw.at) : null;
    let wantC = 0.13; if (sp > 1.5) wantC = 0.09; if (act) wantC = aim.y > 1.5 ? -0.01 : Math.min(0.36, 0.08 + (1.3 - aim.y) * 0.32); if (sw?.kind === 'hold' && act) wantC = 0.03;
    this.crouch += (wantC - this.crouch) * (1 - Math.exp(-dt * 12));
    this.lean.lerp(vel.clone().multiplyScalar(0.05).clampLength(0, 0.24), 1 - Math.exp(-dt * 10));
    this.phase += sp * dt;
    const bob = Math.sin(now * 2.6 + this.k * 40) * 0.006, hip = V(0, 0.9 - this.crouch + bob, -this.crouch * 0.35);

    // Feet stay planted until the body leaves them behind, then step to where the body will be.
    for (const l of this.legs) {
      const home = V(l.s * (0.15 + this.crouch * 0.22), 0, 0.02).addScaledVector(vel, 0.1).multiplyScalar(k).applyAxisAngle(UP, this.yaw).add(g.position);
      const other = this.legs[l.s < 0 ? 1 : 0];
      if (l.t >= 1 && other.t >= 0.75 && l.foot.distanceTo(home) > 0.12 + sp * 0.035) { l.t = 0; l.from.copy(l.foot); l.dur = Math.max(0.1, 0.22 - sp * 0.022); }
      if (l.t < 1) { l.t = Math.min(1, l.t + dt / l.dur); l.to.copy(home); l.foot.lerpVectors(l.from, l.to, l.t); l.foot.y = Math.sin(l.t * Math.PI) * (0.07 + sp * 0.03); }
      if (l.foot.distanceTo(home) > 1.1) l.foot.copy(home);
      const f = loc(l.foot); f.y += 0.05;
      this.ik(l.a, l.b, V(l.s * 0.09, hip.y - 0.02, hip.z), f, L.thigh, L.shin, V(l.s * 0.25, 0, 1));
    }
    // Torso
    const pitch = 0.16 + this.crouch * 1.05 + this.lean.z + (act && aim.y > 1.5 ? (age < 0 ? -0.24 : 0.22) : 0), roll = -this.lean.x;
    const twist = act && sw.kind !== 'hold' ? (age < 0 ? -0.35 : 0.3) : 0;
    this.torso.position.copy(hip); this.torso.rotation.set(pitch, twist, roll, 'YXZ');
    const P = p => p.applyEuler(this.torso.rotation).add(hip);
    this.head.position.copy(P(V(0, 0.61, 0.015)));
    const bl = loc(ball), look = Math.atan2(this.head.position.y + 0.1 - bl.y, Math.hypot(bl.x, bl.z));
    this.head.rotation.set(Math.max(-0.7, Math.min(0.6, look * 0.8)), 0, 0);
    // Arms
    for (const m of this.arms) {
      const sh = P(V(m.s * 0.192, 0.478, 0)); let to = P(V(m.s * 0.3, 0.13, 0.33)), rate = 12;
      if (sp > 1.5) to = P(V(m.s * 0.27, 0.12 + Math.sin(this.phase * 3.4) * m.s * 0.14, 0.16 + Math.sin(this.phase * 3.4) * m.s * 0.26));
      if (act) {
        const over = aim.y > 1.35 && (sw.kind === 'spike' || sw.kind === 'serve');
        if (sw.kind === 'hold') { to = m.s > 0 ? aim.clone().add(V(0, -0.06, 0)) : P(V(-0.3, 0.42, -0.1)); rate = 20; }
        else if (m.s < 0) {                                 // hitting (right) arm: wind up, meet the ball, follow through
          if (age < -0.09) to = over ? P(V(-0.34, 0.74, -0.24)) : aim.clone().add(V(-0.1, -0.2, -0.24));
          else if (age < 0.05) to = aim.clone().add(V(0, over ? 0 : -0.05, -0.03));
          else to = over ? P(V(-0.05, 0.12, 0.42)) : aim.clone().add(V(0, 0.16, 0.12));
          rate = age < -0.09 ? 20 : 55;
        } else to = P(V(0.33, over && age < 0 ? 0.62 : 0.2, 0.36));
      }
      if (m.hand.lengthSq() === 0) m.hand.copy(to);
      m.hand.lerp(to, 1 - Math.exp(-dt * rate));
      this.ik(m.a, m.b, sh, m.hand, L.upper, L.fore + 0.06, V(m.s * 0.8, -0.7, -0.5));
    }
  }
}

/** Your own open hand, in the physics frame: +X out of the palm, +Y to the fingertips. */
export function handMesh(side, look = LOOKS[0]) {
  const b = new Baker(), c = look.skin;
  b.add(new T.CapsuleGeometry(0.036, 0.045, 6, 12).scale(0.42, 1, 1.05), c, new T.Matrix4().makeTranslation(-0.004, -0.028, 0));
  const z = [-0.033, -0.011, 0.011, 0.031], len = [0.066, 0.076, 0.07, 0.054];
  z.forEach((q, i) => { const s = side * q; b.bone(V(-0.002, 0.012, s * 0.95), V(0.003, 0.02 + len[i] * 0.55, s * 1.12), 0.0095, 0.0088, c); b.ball(V(0.003, 0.02 + len[i] * 0.55, s * 1.12), 0.0089, c); b.bone(V(0.003, 0.02 + len[i] * 0.55, s * 1.12), V(0.012, 0.02 + len[i], s * 1.18), 0.0086, 0.0072, c); b.ball(V(0.012, 0.02 + len[i], s * 1.18), 0.0074, c); });
  b.bone(V(0.004, -0.05, side * -0.028), V(0.02, -0.012, side * -0.062), 0.0125, 0.0105, c); b.ball(V(0.02, -0.012, side * -0.062), 0.0106, c); b.bone(V(0.02, -0.012, side * -0.062), V(0.026, 0.016, side * -0.07), 0.0103, 0.0085, c); b.ball(V(0.026, 0.016, side * -0.07), 0.0087, c);
  b.bone(V(-0.004, -0.06, 0), V(-0.006, -0.17, 0), 0.027, 0.034, c, 12);
  b.bone(V(-0.005, -0.1, 0), V(-0.0055, -0.135, 0), 0.0335, 0.0355, look.shirt, 14);
  return mesh(b);
}
