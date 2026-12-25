// Airborne rotation and trick scoring for the freestyle course.
//
// Rotation is torque-free rigid-body motion: throwing the arms at take-off sets angular momentum
// (the sum of r x v of the hands about the chest), and it then carries the skier around one fixed
// axis. A vertical axis is a spin, a level one is a flip, and anything between is an off-axis cork.
// Pulling the hands in lowers the moment of inertia and speeds the rotation up; opening out slows it.
import { clamp, lerp, smooth, wrapPi } from './noise.js';

const G = 9.81, TAU = Math.PI * 2;
export const MOVES = {
  safety:  { name: 'Safety grab', pts: 160, hand: [[0, 0, [-0.07, 0.01, 0.02]]], l: [0.02, 0.42, 0, 0.1, 0, -0.25], r: [0, 0.40, 0, 0.1, 0, -0.2] },
  mute:    { name: 'Mute grab', pts: 200, hand: [[1, 0, [-0.03, 0.03, -0.30]]], l: [0.06, 0.44, 0, 0.15, -0.38, 0], r: [-0.04, 0.36, 0, 0.05, 0.34, 0] },
  tail:    { name: 'Tail grab', pts: 240, hand: [[1, 1, [0.03, 0.03, 0.74]]], l: [0, 0.22, 0.10, -0.35, 0, 0], r: [0.02, 0.42, 0.18, -0.85, 0, 0] },
  japan:   { name: 'Japan grab', pts: 260, hand: [[1, 0, [0.02, 0.03, 0.30]]], l: [0.10, 0.44, 0.22, -0.55, -0.15, 0.5], r: [0.06, 0.40, 0.20, -0.55, -0.1, 0.45] },
  truck:   { name: 'Truck driver', pts: 300, hand: [[0, 0, [0, 0.08, -0.74]], [1, 1, [0, 0.08, -0.74]]], l: [-0.02, 0.46, -0.05, 0.62, 0, 0], r: [0.02, 0.46, -0.05, 0.62, 0, 0] },
  cross:   { name: 'Iron cross', pts: 220, l: [0.12, 0.34, 0.12, -0.45, -0.55, 0], r: [-0.12, 0.40, 0.12, -0.45, 0.55, 0] },
  daffy:   { name: 'Daffy', pts: 180, l: [0, 0.30, -0.42, 0.75, 0, 0], r: [0, 0.26, 0.40, -0.85, 0, 0] },
  scratch: { name: 'Backscratcher', pts: 180, l: [0, 0.26, 0.34, -1.15, 0, 0], r: [0, 0.26, 0.34, -1.15, 0, 0] },
  eagle:   { name: 'Spread eagle', pts: 150, l: [-0.50, 0.18, 0, 0.05, 0.25, -0.35], r: [0.50, 0.18, 0, 0.05, -0.25, 0.35] },
  twister: { name: 'Twister', pts: 200, l: [0, 0.22, 0, 0, 0.95, 0], r: [0, 0.22, 0, 0, 0.95, 0] },
};

export const qMul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qAxis = (x, y, z, ang) => { const l = Math.hypot(x, y, z); if (l < 1e-9) return [0, 0, 0, 1]; const s = Math.sin(ang / 2) / l; return [x * s, y * s, z * s, Math.cos(ang / 2)]; };
export const qRot = (q, x, y, z) => { const r = qMul(qMul(q, [x, y, z, 0]), [-q[0], -q[1], -q[2], q[3]]); return [r[0], r[1], r[2]]; };
/** Quaternion whose axes are right, up, back. */
function qBasis(r, u, b) {
  const t = r[0] + u[1] + b[2]; let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(u[2] - b[1]) / s, (b[0] - r[2]) / s, (r[1] - u[0]) / s, s / 4]; }
  else if (r[0] > u[1] && r[0] > b[2]) { const s = Math.sqrt(1 + r[0] - u[1] - b[2]) * 2; q = [s / 4, (u[0] + r[1]) / s, (b[0] + r[2]) / s, (u[2] - b[1]) / s]; }
  else if (u[1] > b[2]) { const s = Math.sqrt(1 + u[1] - r[0] - b[2]) * 2; q = [(u[0] + r[1]) / s, s / 4, (b[1] + u[2]) / s, (b[0] - r[2]) / s]; }
  else { const s = Math.sqrt(1 + b[2] - r[0] - u[1]) * 2; q = [(b[0] + r[2]) / s, (b[1] + u[2]) / s, s / 4, (r[1] - u[0]) / s]; }
  return q;
}
/** Orientation of a skier standing on a surface with normal n, facing heading h. */
export function qStand(h, n) {
  let f = [Math.sin(h), 0, -Math.cos(h)]; const d = f[0] * n.x + f[2] * n.z; f = [f[0] - d * n.x, -d * n.y, f[2] - d * n.z]; const l = Math.hypot(...f); f = f.map((v) => v / l);
  return qBasis([f[1] * n.z - f[2] * n.y, f[2] * n.x - f[0] * n.z, f[0] * n.y - f[1] * n.x], [n.x, n.y, n.z], [-f[0], -f[1], -f[2]]);
}

export function trickName(T, moves, sw) {
  const [x, y, z] = T, tot = Math.hypot(x, y, z), level = Math.hypot(x, z), tilt = Math.atan2(Math.abs(y), level), half = Math.round(tot / Math.PI), n = ['', '', 'Double ', 'Triple ', 'Quad ']; let name = '', base = 0;
  if (half > 0) {
    if (tilt > 1.05) { name = `${y < 0 ? 'Right' : 'Left'} ${half * 180}`; base = half * 110; }
    else { const rev = Math.round(tot / TAU), roll = Math.abs(z) > Math.abs(x); if (rev > 0) { if (tilt < 0.42) name = (n[rev] ?? '') + (roll ? 'Lincoln loop' : x > 0 ? 'Backflip' : 'Frontflip'); else name = `${n[rev] ?? ''}${roll ? 'Cork' : x > 0 ? 'Rodeo' : 'Misty'} ${rev * 360}`; base = rev * (tilt < 0.42 ? 380 : 560) * (1 + 0.25 * (rev - 1)); } }
  }
  const parts = [name, ...moves.map(([id]) => MOVES[id].name)].filter(Boolean); return { name: parts.join(' + ') + (parts.length && sw ? ', to switch' : ''), base, parts: parts.length };
}

export class Tricks {
  constructor() { this.input = { throw: [0, 0, 0], tilt: [0, 0, 0], tight: 0, moves: [], reach: false }; this.assist = 1; this.reset(); }
  reset() { this.active = false; this.q = [0, 0, 0, 1]; this.L = [0, 0, 0]; this.turn = [0, 0, 0]; this.wind = [0, 0, 0]; this.pose = null; this.w = 0; this.log = new Map(); this.tta = 0; this.tick = 0; this.revert = 0; this.combo = 0; this.done = new Map(); this.score = 0; this.best = null; this.landed = 0; this.rate = 0; }

  /** Seconds until the ballistic path meets the snow. */
  ground(sk) {
    const { p, v } = sk; let t = 0; for (let i = 0; i < 70; i++) { t += 0.06; const y = p.y + v.y * t - 0.5 * G * t * t; if (y <= sk.t.heightAt(p.x + v.x * t, p.z + v.z * t)) return t; } return t;
  }
  /** Called every physics step on snow: remember the strongest recent arm throw. */
  windup(dt) { const k = Math.exp(-dt / 0.22), t = this.clean(this.input.throw), a = Math.hypot(...t); this.wind = this.wind.map((v) => v * k); if (a > Math.hypot(...this.wind)) this.wind = t; if (this.revert) this.revert *= Math.exp(-dt / 0.12); }
  /** Arm throw to rotation rate. A dead zone rejects ordinary movement; weak cross-axis components are dropped. */
  clean(t) { const m = Math.max(...t.map(Math.abs)); if (m < 0.55) return [0, 0, 0]; return t.map((v) => (Math.abs(v) < 0.3 * m ? 0 : clamp(v * 2.5, -8.5, 8.5))); }

  begin(sk) {
    this.active = true; this.q = [0, 0, 0, 1]; this.turn = [0, 0, 0]; this.log.clear(); this.pose = null; this.w = 0; this.n0 = { ...sk.n }; this.yaw = sk.heading; this.L = [...this.wind];
    if (Math.abs(sk.lean) > 0.25 && !this.L[1]) this.L[1] = -sk.lean * 3;              // carving off the lip starts a spin
    this.air0 = this.tta; this.stand = qStand(this.yaw, { x: 0, y: 1, z: 0 });
  }
  step(sk, dt) {
    if ((this.tick++ % 10) === 0) this.tta = this.ground(sk); else this.tta = Math.max(0, this.tta - dt);
    if (!this.active) { if (sk.airTime > 0.03 && sk.airTime < 0.2 && this.tta > 0.55) this.begin(sk); else return; }
    const i = this.input, L = this.L;
    if (sk.airTime < 0.5) { const t = this.clean(i.throw); if (Math.hypot(...t) > Math.hypot(...L)) this.L = t; }
    // Held tilt keeps guiding the rotation: roll of the hands spins, pitch flips, one-high-one-low rolls.
    const k = 8.5 * dt; L[1] = clamp(L[1] - i.tilt[1] * k, -9, 9); L[0] = clamp(L[0] + i.tilt[0] * k, -7.5, 7.5); L[2] = clamp(L[2] + i.tilt[2] * k, -7.5, 7.5);
    const I = lerp(1.18, 0.78, i.tight), c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    let w = [L[0] / I, L[1] / I, L[2] / I];                                             // take-off frame: right, up, back
    // Landing help, part one: once the throw is over, opening up or tucking slightly brings the total to a whole
    // number of flips, or half turns for a flat spin. The size of the throw still decides how many.
    if (this.assist && sk.airTime > 0.5 && this.tta > 0.3 && Math.hypot(...i.tilt) < 0.1) {
      const now = Math.hypot(...this.turn), rate = Math.hypot(...w), flat = Math.abs(L[1]) > 3 * Math.hypot(L[0], L[2]), unit = flat ? Math.PI : TAU, end = Math.max(flat ? 0 : TAU, Math.round((now + rate * this.tta) / unit) * unit);
      if (rate > 1) { const f = clamp((end - now) / (rate * this.tta), 0.55, 1.9); w = w.map((v) => v * f); }
    }
    // Part two: in the last half second steer toward the nearest pose that can be ridden away.
    if (this.tta < 0.55 && this.assist) {
      const e = this.landingError(sk); if (e.ang < 1.3) { const r = Math.min(e.ang / Math.max(this.tta, 0.05), 7), b = smooth(0.55, 0.22, this.tta) * this.assist, a = e.axis, l = [a[0] * c + a[2] * s, a[1], -a[0] * s + a[2] * c]; w = w.map((v, j) => lerp(v, l[j] * r, b)); }
    }
    const ww = [w[0] * c - w[2] * s, w[1], w[0] * s + w[2] * c], sp = this.rate = Math.hypot(...ww);
    if (sp > 1e-6) this.q = qMul(qAxis(...ww, sp * dt), this.q); for (let j = 0; j < 3; j++) this.turn[j] += w[j] * dt;
    // Grabs and ski moves blend in while held, and must be let go before touchdown.
    const want = i.moves.length ? i.moves[0] : null; if (this.pose !== want && this.w > 0) { this.w = Math.max(0, this.w - dt / 0.16); } else { if (this.pose !== want) this.pose = want; this.w = this.pose ? Math.min(1, this.w + dt / 0.17) : 0; }
    if (this.pose && this.w > 0.75) { const g = this.log.get(this.pose) ?? { t: 0, reach: false }; g.t += dt; g.reach ||= i.reach; this.log.set(this.pose, g); }
  }
  landingError(sk) {
    const travel = Math.atan2(sk.v.x, -sk.v.z), q = qMul(this.q, this.stand); let best = { ang: 9, axis: [0, 1, 0] };
    for (const flip of [0, Math.PI]) { let e = qMul(qStand(travel + flip, sk.n), [-q[0], -q[1], -q[2], q[3]]); if (e[3] < 0) e = e.map((v) => -v); const sn = Math.hypot(e[0], e[1], e[2]), ang = 2 * Math.atan2(sn, e[3]); if (ang < best.ang) best = { ang, axis: sn > 1e-6 ? [e[0] / sn, e[1] / sn, e[2] / sn] : [0, 1, 0], sw: !!flip }; }
    return best;
  }
  /** Judge the landing. Returns a crash reason, or null after scoring. */
  land(sk, impact, limit) {
    const e = this.landingError(sk), held = this.pose && this.w > 0.6, moves = [...this.log].filter(([, g]) => g.t > 0.12); this.active = false; this.w = 0; this.pose = null; const L = this.L; this.L = [0, 0, 0]; this.wind = [0, 0, 0];
    const fail = e.ang > 0.95 ? 'rotation' : held ? 'grab' : impact > limit ? 'landing' : null; if (fail) { this.combo = 0; this.q = [0, 0, 0, 1]; return fail; }
    const t = trickName(this.turn, moves, e.sw), air = sk.airTime; let pts = t.base + moves.reduce((a, [id, g]) => a + (MOVES[id].pts + 180 * Math.min(1.2, g.t)) * (g.reach ? 1.25 : 1), 0);
    if (t.parts) this.landed++; if (t.parts > 1) pts *= 1 + 0.25 * (t.parts - 1); if (e.sw) pts += 80;
    const rep = this.done.get(t.name) ?? 0; if (t.parts) this.done.set(t.name, rep + 1); pts *= [1, 0.6, 0.35][Math.min(2, rep)];
    const clean = e.ang < 0.3 && impact < limit * 0.8, q = e.ang < 0.3 ? 1.2 : e.ang < 0.6 ? 1 : 0.7; pts = pts * q + air * 60; if (t.parts) this.combo++; const mult = 1 + 0.1 * Math.min(10, Math.max(0, this.combo - 1)); pts = Math.round(pts * mult / 10) * 10; this.score += pts; if (!this.best || pts > this.best.pts) this.best = { name: t.name || 'Straight air', pts };
    this.q = [0, 0, 0, 1]; const travel = Math.atan2(sk.v.x, -sk.v.z); sk.heading = travel; this.revert = e.sw ? Math.PI * (Math.sign(-(L[1])) || 1) : 0;
    sk.emit('trick', { name: t.name || 'Straight air', pts, clean, mult, sw: e.sw, repeat: rep > 0, plain: !t.parts }); return null;
  }
}
export { wrapPi };
