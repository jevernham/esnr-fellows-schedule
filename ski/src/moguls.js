// Mogul competition runs: course layout, bump shapes, and the rider's timing and rhythm.
//
// Layout follows the published FIS outline: about 235 m long at 28 +/- 4 degrees for the top level, bumps about
// 3.5 to 4 m apart, a first air about 15% of the way down and a second about 20% from the finish.
// The two easier runs are shorter, flatter and have longer bumps. s runs downhill, x to the skier's right.
import { clamp, lerp, smooth, mulberry } from './noise.js';

export const PW = 24, PL = 240, PSTEP = 0.25, PNX = PW / PSTEP + 1, PNS = PL / PSTEP + 1;   // fine height patch per run
const HALF_FLOOR = 11, FIELD = 7;

// D: distance between rows of bumps. C: distance between columns. H: bump height. jit: how much row spacing varies.
// v: speed that good turns settle at. win: timing error in seconds for a perfect turn, and the most that still counts.
const LEVELS = [
  { level: 'Beginner', x: -140, A: 2008, len: 168, D: 6.0, C: 2.6, H: 0.48, jit: 0,    tilt: 0,     v: 6.2, pace: 5.8, win: [0.13, 0.36],  tough: 0.6, jumps: [[0.20, 3.8, 0.95, 8], [0.76, 3.8, 1.0, 8]] },
  { level: 'Advanced', x: -140, A: 2656, len: 196, D: 4.8, C: 2.2, H: 0.66, jit: 0.05, tilt: 0,     v: 7.4, pace: 7.6, win: [0.095, 0.26], tough: 0.8, jumps: [[0.17, 3.6, 1.2, 12], [0.78, 3.8, 1.3, 12]] },
  { level: 'Olympic',  x: -140, A: 1704, len: 207, D: 4.0, C: 1.9, H: 0.85, jit: 0.10, tilt: 0.034, v: 9.2, pace: 9.8, win: [0.065, 0.19], tough: 1.0, jumps: [[0.15, 3.8, 0.95, 15], [0.80, 3.8, 1.0, 15]] },
];

export const MOGULS = LEVELS.map((L, k) => {
  const run = { ...L, k, name: 'The Zipper', start: L.A + 6, finish: L.A + 6 + L.len, s0: L.A - 16, s1: L.A + PL + 26, rows: [] }, rnd = mulberry(700 + k);
  run.jumps = L.jumps.map(([f, len, h, land]) => ({ s: Math.round(run.start + f * L.len), len, h, land }));
  let s = run.start + 11, seg = 0; const block = () => run.jumps.find((j) => s > j.s - j.len - 0.35 * L.D && s < j.s + j.land + 0.6 * L.D);
  while (s < run.finish - 2) {
    const b = block(); if (b) { s = b.s + b.land + 0.6 * L.D; seg++; continue; }
    run.rows.push({ s, seg }); s += L.D * (1 + L.jit * (rnd() * 2 - 1));
  }
  return run;
});

/** Row phase (whole numbers on rows of bumps) and the strength of the bumps at s. */
export function rowPhase(run, s) {
  const R = run.rows, D = run.D; let a = 0, b = R.length - 1; if (s <= R[0].s) return { ph: (s - R[0].s) / D, env: smooth(-1, -0.45, (s - R[0].s) / D) };
  if (s >= R[b].s) return { ph: b + (s - R[b].s) / D, env: 1 - smooth(0.45, 1, (s - R[b].s) / D) };
  while (b - a > 1) { const m = (a + b) >> 1; if (R[m].s <= s) a = m; else b = m; }
  const u = s - R[a].s, w = R[b].s - R[a].s; if (R[a].seg === R[b].seg) return { ph: a + u / w, env: 1 };
  return u < w - D * 1.2 ? { ph: a + u / D, env: 1 - smooth(0.25, 0.6, u / D) } : { ph: b - (w - u) / D, env: smooth(-0.85, -0.45, -(w - u) / D) };
}
/** Which side the bump is on for row r, seen from line j: that is the pole to plant and the way to turn. */
export const bumpSide = (r, j) => ((r + j) & 1 ? 1 : -1);

export function runRow(run, s, base) {
  const { ph, env } = rowPhase(run, s), rel = s - run.A;
  return { run, s, ph, env, on: smooth(run.s0, run.s0 + 14, s) * (1 - smooth(run.s1 - 24, run.s1, s)), base: base + 3.2 + run.tilt * (clamp(rel, -10, PL - 10) - PL / 2), jumps: run.jumps.filter((j) => s >= j.s - j.len && s <= j.s + j.land) };
}
/** Bump height alone. Bumps sit in a checkerboard; the line between two columns weaves around alternate sides. */
export function bumpHeight(q, x) {
  if (q.env <= 0) return 0; const { run } = q, dx = x - run.x, lat = 1 - smooth(FIELD - 0.5, FIELD + 1.6, Math.abs(dx)); if (lat <= 0) return 0;
  const u = dx / run.C - 0.5, v = q.ph + 0.055 * Math.sin(q.ph * Math.PI * 2), i = Math.round(u), k = Math.round(q.ph);
  const f = 0.5 - 0.5 * Math.cos(Math.PI * u) * Math.cos(Math.PI * v) * 1, ridge = 0.5 + 0.5 * Math.cos(2 * Math.PI * v);
  const h = Math.sin(i * 12.9898 + k * 78.233 + run.k * 37) * 43758.5453, wild = 1 + 0.22 * (h - Math.floor(h) - 0.5) * smooth(0.35, 0.9, f);
  return run.H * q.env * lat * (0.74 * Math.pow(f, 1.35) + 0.26 * ridge) * wild;
}
/** Smooth floor of the run plus its two kickers. */
export function runFloor(q, x) {
  const dx = x - q.run.x, ad = Math.abs(dx); let h = q.base + 3.6 * smooth(HALF_FLOOR - 2, HALF_FLOOR + 14, ad);
  for (const j of q.jumps) {
    const u = q.s - j.s, lat = 1 - smooth(5.0, 6.8, ad); if (lat <= 0) continue;
    h += lat * j.h * (u <= 0 ? ((u + j.len) / j.len) ** 1.8 : 1 - smooth(0, 1.6, u));
  }
  return h;
}
export const runMask = (q, x) => q.on * (1 - smooth(13, 36, Math.abs(x - q.run.x)));
export const runGroom = (q, x) => { const ad = Math.abs(x - q.run.x); return lerp(0.85, 0.34, q.env * (1 - smooth(FIELD + 0.5, FIELD + 2, ad))) * (1 - smooth(12, 15, ad)); };
export const inMoguls = (x, s, m) => MOGULS.some((r) => s > r.s0 - 12 && s < r.s1 + 14 && Math.abs(x - r.x) < 15 + m);
/** Where to go back in after a fall. */
export function mogulResume(run, s) { for (const j of run.jumps) if (s > j.s - j.len - 9 && s < j.s + j.land * 0.7) return j.s + j.land * 0.7; return Math.min(run.finish - 6, s + 2); }

export const TIMING = { perfect: 'Perfect', good: 'Good', early: 'Early', late: 'Late', missed: 'Missed', wrong: 'Other pole' };
const BODY_AHEAD = 0.45;                                 // the pole lands this far in front of the feet

/** One rider on one run. It decides what a pole plant does here, and keeps the judges' sheet. */
export class MogulRun {
  constructor(T, run) { this.T = T; this.run = run; this.patch = T.patches[run.k]; this.best = null; this.reset(run.start); this.judged.fill(null); this.airs = [null, null]; this.falls = 0; }
  /** Set the rider down at s, keeping the score so far. */
  reset(s) {
    const R = this.run.rows; this.judged ??= new Array(R.length).fill(null); this.next = R.findIndex((r) => r.s > s + 2.5); if (this.next < 0) this.next = R.length;
    for (let i = 0; i < this.next; i++) this.judged[i] ??= { q: 0, dt: null, label: 'missed' };
    this.balance = 1; this.flow = 0.8; this.absorb = 0.82; this.line = 0; this.vx = 0; this.last = null;
  }
  get rowsLeft() { return this.run.rows.length - this.next; }
  side(i) { return bumpSide(i, this.line); }
  ideal(i) { return this.run.rows[i].s - BODY_AHEAD; }
  /** The jump whose run-in, flight or landing s belongs to. */
  air(s, before = 5) { return this.run.jumps.findIndex((j) => s > j.s - before && s < j.s + j.land); }
  /** Body path: the legs fold over the bumps, so the body feels only part of them. */
  surface(x, z, n) { return this.T.sample(x, z, n, this.absorb); }
  /** How far the skis are swung sideways around the bumps, under a body that travels straight. */
  swing(s) { const { ph, env } = rowPhase(this.run, s); return env * Math.min(0.44, 0.21 * this.run.C) * Math.cos(Math.PI * (ph + this.line)); }

  judge(i, q, dt, label, sk) {
    this.judged[i] = { q, dt, label }; this.next = i + 1; this.last = { i, q, dt, label, side: this.side(i) }; const t = this.run.tough;
    this.flow += (q - this.flow) * 0.45; this.balance = Math.min(1, this.balance + (q > 0.45 ? (q - 0.35) * 0.3 : -(0.45 - q) * 0.62 * t));
    sk.emit('turn', this.last); if (this.balance <= 0) sk.crash('rhythm', 0);
  }
  /** A pole plant. Timed as the skis reach the bump it is a quick pivot across the fall line; mistimed, it is a slow, weak one. */
  plant(sk, side) {
    const s = -sk.p.z, vs = Math.max(0.8, -sk.v.z), R = this.run.rows, [perfect, most] = this.run.win; let q = 0.7, i = this.next;
    if (i < R.length) {
      const dt = (s - this.ideal(i)) / vs, gap = (i ? Math.min(R[i].s - R[i - 1].s, this.run.D * 1.2) : this.run.D) / vs;
      if (dt > -Math.max(most, gap * 0.5)) {
        if (side !== this.side(i)) { q = 0.05; this.judge(i, 0, dt, 'wrong', sk); }
        else { const a = Math.abs(dt); q = a <= perfect ? 1 : a <= most ? lerp(0.9, 0.25, (a - perfect) / (most - perfect)) : 0; this.judge(i, q, dt, a <= perfect ? 'perfect' : q >= 0.6 ? 'good' : dt < 0 ? 'early' : 'late', sk); }
        if (sk.crashed) return;
      }
    }
    // Ski angle: enough edge to hold the target speed on this pitch, more if running fast. A crouch lets them run, the grips finish the turn.
    const g = 9.81, sn = Math.sqrt(1 - sk.n.y * sk.n.y), pitch = clamp(sn, 0.2, 0.55), hold = this.run.v * (1 + 0.16 * sk.input.tuck - 0.4 * sk.input.brake);
    const need = g * pitch - 0.6 + 2.2 * (sk.speed - hold), phi = Math.asin(clamp(need / (0.95 * g), 0.10, 0.88));
    sk.pivot = side * phi * lerp(0.55, 1, q) - clamp(this.off(sk) * 0.14, -0.2, 0.2) - sk.heading; sk.pivotAge = 0; sk.pivotTau = lerp(0.2, 0.075, q);
  }
  /** Judge an air off jump k, out of 10: a clean straight air is worth about 3, a big trick with a grab up to 10. */
  landed(k, e) { const v = e.type === 'land' ? 2 : clamp((e.plain ? 2.5 : 3.5 + e.pts / 150) * (e.clean ? 1 : 0.8), 0, 10); this.airs[k] = Math.max(this.airs[k] ?? 0, v); return this.airs[k]; }
  jumpOf(sk) { const t = sk.takeoff; return t ? this.run.jumps.findIndex((j) => Math.abs(-t.z - j.s) < 4) : -1; }
  off(sk) { return sk.p.x - this.run.x - this.line * this.run.C; }
  /** Every physics step: count passed bumps, let the ruts hold the line, and tire the legs. */
  step(sk, dt) {
    const s = -sk.p.z, vs = Math.max(0.8, -sk.v.z), R = this.run.rows, most = this.run.win[1];
    while (this.next < R.length && s > this.ideal(this.next) + most * vs) { this.judge(this.next, 0, null, 'missed', sk); if (sk.crashed) return; }
    const target = 0.86 * (0.4 + 0.6 * this.flow); this.absorb += (target - this.absorb) * (1 - Math.exp(-dt / 0.12));
    if (sk.speed > this.run.v * 1.4) { this.balance -= dt * 0.35 * this.run.tough; if (this.balance <= 0) sk.crash('speed', 0); }
    if (!sk.grounded) return;
    // Between the bumps, on a run-in or a landing, flat skis settle straight down the hill.
    if (sk.pivotAge > 0.15 && rowPhase(this.run, s).env < 0.35) sk.heading *= Math.exp(-dt / 0.2);
    let off = this.off(sk); const lean = sk.lean, reach = Math.floor(FIELD / this.run.C) - 1;
    if (Math.abs(off) > this.run.C * 0.62 && Math.abs(this.line + Math.sign(off)) <= reach) { this.line += Math.sign(off); off = this.off(sk); }
    this.vx += (sk.v.x - this.vx) * (1 - Math.exp(-dt / 0.45));
    // Rut walls are banked: they turn sideways speed back down the hill, up to about 1.5 g when the turns are clean.
    const want = Math.abs(lean) > 0.6 ? 3 * lean : clamp(-2 * off, -2, 2); sk.v.x += clamp((want - sk.v.x) * 14, -15, 15) * (0.3 + 0.7 * this.flow) * dt;
  }

  /** Scores in the FIS proportions: turns 60, air 20, speed 20. */
  sheet(time) {
    const J = this.judged, hit = J.filter((j) => j?.dt != null && j.label !== 'wrong'), run = this.run;
    const turns = Math.max(0, 60 * J.reduce((a, j) => a + (j?.q ?? 0), 0) / J.length - 5 * this.falls), air = this.airs.reduce((a, v) => a + (v ?? 0), 0), pace = run.len / Math.cos(Math.atan(run.drop)) / run.pace, speed = clamp(48 - 32 * time / pace, 0, 20);
    return { turns, air, speed, total: turns + air + speed, pace, good: J.filter((j) => j?.q >= 0.6).length, perfect: J.filter((j) => j?.label === 'perfect').length, of: J.length, bias: hit.length ? hit.reduce((a, j) => a + j.dt, 0) / hit.length : 0, spread: hit.length ? hit.reduce((a, j) => a + Math.abs(j.dt), 0) / hit.length : 0 };
  }
}
