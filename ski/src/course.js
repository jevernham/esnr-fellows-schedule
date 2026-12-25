// The mountain: a heightfield 384 m wide and 3072 m long, sampled at 1 m.
// Course distance s runs downhill along world -Z (s = -z). x is lateral, y is up.
import { noise, fbm, clamp, lerp, smooth, mulberry } from './noise.js';
import { MOGULS, PW, PL, PSTEP, PNX, PNS, runRow, runFloor, runMask, runGroom, bumpHeight, inMoguls } from './moguls.js';

export const WIDTH = 384, LENGTH = 3072, HALF = WIDTH / 2;
export const NX = WIDTH + 1, NS = LENGTH + 1;
export const FINISH_S = 2962;

// slope: mean pitch in degrees. half: half-width of the open run. trees: in-run tree spacing in m (0 = none).
// groom: 1 = corduroy, 0 = untouched powder. rough: natural undulation in m.
export const ZONES = [
  { id: 'summit',  name: 'Summit Plateau',  s: 0,    slope: 7,  half: 34, trees: 0,  groom: 1,    rough: 0.3 },
  { id: 'face',    name: 'The Open Face',   s: 70,   slope: 17, half: 56, trees: 0,  groom: 1,    rough: 0.7, note: 'Wide groomer with rollers' },
  { id: 'glades',  name: 'Whisper Glades',  s: 520,  slope: 18, half: 62, trees: 10, groom: 0.1,  rough: 1.0, note: 'Tree skiing in soft snow' },
  { id: 'park',    name: 'Airtime Park',    s: 930,  slope: 15, half: 34, trees: 0,  groom: 1,    rough: 0.15, note: 'Three tabletops, small to large' },
  { id: 'moguls',  name: 'The Washboard',   s: 1330, slope: 23, half: 32, trees: 0,  groom: 0.35, rough: 0.2, note: 'Mogul field' },
  { id: 'bowl',    name: 'Cornice Bowl',    s: 1600, slope: 30, half: 84, trees: 0,  groom: 0,    rough: 1.1, note: 'Steep powder below a cornice' },
  { id: 'gully',   name: 'The Gully',       s: 1960, slope: 17, half: 15, trees: 0,  groom: 0.55, rough: 0.2, note: 'Natural halfpipe with banked walls' },
  { id: 'woods',   name: 'Old Growth',      s: 2340, slope: 16, half: 10, trees: 0,  groom: 0.3,  rough: 0.5, note: 'Narrow trail with drops' },
  { id: 'schuss',  name: 'The Schuss',      s: 2620, slope: 24, half: 42, trees: 0,  groom: 1,    rough: 0.4, note: 'Fast finish and the big jump' },
  { id: 'finish',  name: 'Village',         s: 2950, slope: 2,  half: 48, trees: 0,  groom: 1,    rough: 0.05 },
];

export const zoneIndexAt = (s) => { let i = 0; while (i < ZONES.length - 1 && s >= ZONES[i + 1].s) i++; return i; };

/** Zone parameter blended across the boundaries. */
function blendAt(s, key, w = 28) {
  const i = zoneIndexAt(s), z = ZONES[i];
  let v = z[key];
  if (i > 0) v = lerp(ZONES[i - 1][key], v, smooth(-w, w, s - z.s));
  if (i < ZONES.length - 1) v = lerp(v, ZONES[i + 1][key], smooth(-w, w, s - ZONES[i + 1].s));
  return v;
}

// Tabletop jumps. s = lip position, len = ramp length, h = lip height above the slope,
// table = deck length, land = landing length, half = half-width.
export const JUMPS = [
  { s: 1012, x: 0, len: 11, h: 1.35, table: 8,  land: 18, half: 6.5, name: 'Small' },
  { s: 1122, x: 0, len: 14, h: 2.1,  table: 14, land: 26, half: 7,   name: 'Medium' },
  { s: 1240, x: 0, len: 17, h: 2.9,  table: 20, land: 34, half: 7.5, name: 'Large' },
  { s: 2790, x: 0, len: 20, h: 3.0,  table: 30, land: 46, half: 9,   name: 'Finish jump' },
];

// The freestyle run drops through the forest left of the open face: a straight, groomed line of kickers, two of them in side-by-side pairs.
// deck: height kept across the table, so a step-down lands below its lip.
export const FREE = { name: 'The Airline', x: -140, half: 24, s0: 112, start: 126, finish: 1256, s1: 1345 };
export const FREE_JUMPS = [
  { s: 185,  x: 0,  len: 12, h: 1.8, table: 10, land: 22, half: 8,   name: 'Warm-up' },
  { s: 262,  x: 0,  len: 15, h: 2.8, table: 16, land: 28, half: 8,   name: 'Second gear' },
  { s: 352,  x: -9, len: 14, h: 2.6, table: 14, land: 26, half: 5,   name: 'Twins, small side' },
  { s: 352,  x: 9,  len: 17, h: 3.8, table: 22, land: 34, half: 5.5, name: 'Twins, big side' },
  { s: 455,  x: 0,  len: 18, h: 4.2, table: 25, land: 36, half: 8,   name: 'Booter' },
  { s: 560,  x: 0,  len: 14, h: 2.7, table: 13, land: 30, half: 8,   name: 'Step-down', deck: 0.25 },
  { s: 655,  x: 0,  len: 18, h: 4.2, table: 25, land: 36, half: 8,   name: 'Second booter' },
  { s: 755,  x: 0,  len: 14, h: 2.6, table: 12, land: 23, half: 8,   name: 'Double, first' },
  { s: 830,  x: 0,  len: 14, h: 2.6, table: 12, land: 23, half: 8,   name: 'Double, second' },
  { s: 920,  x: 0,  len: 19, h: 4.6, table: 27, land: 40, half: 8,   name: 'Long haul' },
  { s: 1035, x: -9, len: 15, h: 3.0, table: 15, land: 28, half: 5,   name: 'Choice, small side' },
  { s: 1035, x: 9,  len: 18, h: 4.2, table: 23, land: 36, half: 5.5, name: 'Choice, big side' },
  { s: 1160, x: 0,  len: 21, h: 5.2, table: 31, land: 44, half: 9,   name: 'The Closer' },
];

// Rollers across the open face and natural steps in the woods.
const ROLLERS = [{ s: 215, h: 1.5, w: 24 }, { s: 330, h: 1.8, w: 26 }, { s: 430, h: 1.4, w: 20 }, { s: 2690, h: 1.3, w: 26 }];
const STEPS = [{ s: 1612, h: 3.6, w: 5 }, { s: 2425, h: 1.5, w: 4 }, { s: 2505, h: 1.9, w: 4.5 }, { s: 1790, h: 1.6, w: 6 }];

/** Lateral position of the run's centre line. */
export function centerX(s) {
  const g = smooth(1930, 2010, s) * (1 - smooth(2300, 2380, s));
  const o = smooth(2340, 2400, s) * (1 - smooth(2570, 2640, s));
  const straight = 1 - smooth(940, 1000, s) * (1 - smooth(1290, 1340, s));
  const end = 1 - smooth(2600, 2700, s);
  return (24 * Math.sin(s / 210) * straight + 10 * Math.sin(s / 87 + 1)* straight) * end
    + g * 20 * Math.sin((s - 1960) / 27) + o * 15 * Math.sin((s - 2340) / 21);
}

// Mean elevation profile, integrated from the slope and offset so the finish sits at y = 40.
const profile = new Float64Array(NS + 1);
{
  let y = 0;
  for (let i = 0; i <= NS; i++) {
    profile[i] = y;
    let deg = blendAt(i, 'slope', 34);
    if (i > 3000) deg = lerp(deg, -14, smooth(3000, 3050, i)); // run-out rises so skiers stop
    y -= Math.tan(deg * Math.PI / 180);
  }
  const off = 40 - profile[FINISH_S];
  for (let i = 0; i <= NS; i++) profile[i] += off;
}
export const profileAt = (s) => { s = clamp(s, 0, LENGTH - 0.001); const i = s | 0; return lerp(profile[i], profile[i + 1], s - i); };

function jumpHeight(j, s, dx) {
  const u = s - j.s;
  if (u < -j.len || u > j.table + j.land) return 0;
  const lat = 1 - smooth(j.half, j.half + 3.2, Math.abs(dx - j.x));
  if (lat <= 0) return 0;
  let a;
  if (u <= 0) { const t = (u + j.len) / j.len; a = j.h * t * t; }
  else if (u <= j.table) a = j.h * (1 - (1 - (j.deck ?? 0.9)) * smooth(0, j.deck ? 7 : 1.5, u));
  else a = j.h * (j.deck ?? 0.9) * (1 - smooth(0, j.land, u - j.table));
  return a * lat;
}

/** Every kicker with its absolute lateral centre. */
export const ALL_JUMPS = [...JUMPS.map((j) => ({ ...j, cx: j.x + centerX(j.s) })), ...FREE_JUMPS.map((j) => ({ ...j, cx: j.x + FREE.x }))];

/** Take-off speed that carries a skier just past the knuckle of a freestyle jump. */
export function jumpSpeed(T, j) {
  const x = FREE.x + j.x, y0 = T.heightAt(x, -j.s), sl = Math.atan2(y0 - T.heightAt(x, -(j.s - 1.2)), 1.2), aim = j.table + j.land * 0.3;
  for (let v = 8; v < 30; v += 0.25) { const vx = v * Math.cos(sl), vy = v * Math.sin(sl); for (let t = 0.1; t < 5; t += 0.02) { const u = vx * t; if (y0 + vy * t - 4.905 * t * t <= T.heightAt(x, -(j.s + u)) + 0.05 && u > 1) { if (u >= aim) return v; break; } } }
  return 20;
}

/** Per-row constants, so the inner loop only does lateral work. */
export function rowParams(s) {
  return {
    s, base: profileAt(s), cx: centerX(s), half: blendAt(s, 'half'), groom: blendAt(s, 'groom', 14),
    rough: blendAt(s, 'rough'),
    mogul: smooth(1345, 1375, s) * (1 - smooth(1560, 1590, s)),
    pipe: smooth(1965, 2030, s) * (1 - smooth(2290, 2350, s)),
    glade: smooth(520, 570, s) * (1 - smooth(890, 930, s)),
    flat: Math.max(1 - smooth(20, 70, s), smooth(2930, 2970, s)),
    free: smooth(FREE.s0 - 25, FREE.s0, s) * (1 - smooth(FREE.s1, FREE.s1 + 45, s)),
    freeJumps: FREE_JUMPS.filter((j) => s >= j.s - j.len - 2 && s <= j.s + j.table + j.land + 2),
    mog: MOGULS.filter((r) => s > r.s0 && s < r.s1).map((r) => runRow(r, s, profileAt(s)))[0],
    jumps: JUMPS.filter((j) => s >= j.s - j.len - 2 && s <= j.s + j.table + j.land + 2),
  };
}

const tmp = { h: 0, groom: 0 };
/** Terrain height and grooming at (x, s). */
export function evalTerrain(p, x) {
  const { s } = p, dx = x - p.cx, ad = Math.abs(dx), out = Math.max(0, ad - p.half);
  let h = p.base;
  const edge = smooth(-6, 16, ad - p.half);              // 0 in the run, 1 in the forest
  const groom = p.groom * (1 - smooth(-5, 1, ad - p.half)) * (1 - p.flat * 0);

  // Forest banks funnel the skier back to the run, then roll away.
  h += 9 * smooth(0, 90, out) + 1.6 * smooth(0, 14, out) * (1 - p.flat * 0.6);
  h += p.rough * (0.9 * noise(x / 42, s / 58) + 0.35 * noise(x / 13 + 9, s / 17));
  h += edge * (2.4 * noise(x / 34 + 3, s / 41) + 0.7 * noise(x / 11, s / 12));
  h += 4 * noise(x / 160 + 40, s / 230) * edge;

  if (p.glade > 0) h += p.glade * (1 - edge) * (0.55 * noise(x / 9 + 60, s / 12) + 0.8 * noise(x / 24, s / 30 + 7));
  if (p.mogul > 0) {
    const wx = x + 1.6 * noise(x / 12, s / 14 + 33), ws = s + 1.8 * noise(x / 13 + 71, s / 15);
    const a = Math.cos(wx * Math.PI * 2 / 8.4), b = Math.cos(ws * Math.PI * 2 / 10.5);
    h += p.mogul * (1 - smooth(-7, 0, ad - p.half)) * 0.60 * (a * b - 0.25 * a * a * b * b);
  }
  if (p.pipe > 0) {
    const t = clamp((ad - 5) / 17, 0, 1.6);
    h += p.pipe * 9.5 * (t < 1 ? t * t : 1 + 0.5 * Math.min(0.6, t - 1)) * (1 - 0.6 * smooth(26, 80, ad));
  }
  for (const r of ROLLERS) { const u = (s - r.s) / r.w; if (u > -1 && u < 1) { const c = Math.cos(u * Math.PI / 2); h += r.h * c * c * (1 - edge); } }
  for (const c of STEPS) {
    if (s < c.s - 45 || s > c.s + 60) continue;
    const wob = 5 * noise(x / 17, c.s), u = s - c.s - wob;
    h += c.h * smooth(-45, -4, u) * (1 - smooth(0, c.w, u)) * (0.75 + 0.4 * noise(x / 23 + 5, c.s * 2));
  }
  for (const j of p.jumps) h += jumpHeight(j, s, dx);
  let g2 = groom;
  if (p.free > 0) {
    const fd = Math.abs(x - FREE.x), m = p.free * (1 - smooth(FREE.half - 3, FREE.half + 13, fd));
    if (m > 0) {
      let f = p.base + 3.2 + 0.25 * noise(x / 40, s / 50) + 2.2 * smooth(FREE.half - 6, FREE.half + 13, fd);
      for (const j of p.freeJumps) f += jumpHeight(j, s, x - FREE.x);
      h += (f - h) * m; g2 = Math.max(groom, p.free * (1 - smooth(FREE.half - 3, FREE.half + 2, fd)));
    }
  }
  if (p.mog) {
    const m = runMask(p.mog, x);
    if (m > 0) { h += (runFloor(p.mog, x) + bumpHeight(p.mog, x) - h) * m; g2 = lerp(g2, runGroom(p.mog, x), m); }
  }
  tmp.h = h; tmp.groom = g2;
  return tmp;
}

/** Catmull-Rom patch of a height grid. Adds k * height and k * gradient (per grid cell) to `acc`. */
const acc = { h: 0, x: 0, s: 0 };
function cubic(H, w, fx, fs, k, grad) {
  const i = fx | 0, j = fs | 0, u = fx - i, v = fs - j, u2 = u * u, u3 = u2 * u, v2 = v * v, v3 = v2 * v;
  const a0 = -0.5 * u3 + u2 - 0.5 * u, a1 = 1.5 * u3 - 2.5 * u2 + 1, a2 = -1.5 * u3 + 2 * u2 + 0.5 * u, a3 = 0.5 * u3 - 0.5 * u2;
  const b0 = -0.5 * v3 + v2 - 0.5 * v, b1 = 1.5 * v3 - 2.5 * v2 + 1, b2 = -1.5 * v3 + 2 * v2 + 0.5 * v, b3 = 0.5 * v3 - 0.5 * v2;
  const o0 = (j - 1) * w + i - 1, o1 = o0 + w, o2 = o1 + w, o3 = o2 + w;
  const r0 = a0 * H[o0] + a1 * H[o0 + 1] + a2 * H[o0 + 2] + a3 * H[o0 + 3], r1 = a0 * H[o1] + a1 * H[o1 + 1] + a2 * H[o1 + 2] + a3 * H[o1 + 3];
  const r2 = a0 * H[o2] + a1 * H[o2 + 1] + a2 * H[o2 + 2] + a3 * H[o2 + 3], r3 = a0 * H[o3] + a1 * H[o3 + 1] + a2 * H[o3 + 2] + a3 * H[o3 + 3];
  acc.h += k * (b0 * r0 + b1 * r1 + b2 * r2 + b3 * r3);
  if (!grad) return;
  const d0 = -1.5 * u2 + 2 * u - 0.5, d1 = 4.5 * u2 - 5 * u, d2 = -4.5 * u2 + 4 * u + 0.5, d3 = 1.5 * u2 - u, dx = (o) => d0 * H[o] + d1 * H[o + 1] + d2 * H[o + 2] + d3 * H[o + 3];
  acc.x += k * (b0 * dx(o0) + b1 * dx(o1) + b2 * dx(o2) + b3 * dx(o3));
  acc.s += k * ((-1.5 * v2 + 2 * v - 0.5) * r0 + (4.5 * v2 - 5 * v) * r1 + (-4.5 * v2 + 4 * v + 0.5) * r2 + (1.5 * v2 - v) * r3);
}

/** Height grid with cubic interpolation, shared by physics and rendering. The mogul runs carry a finer grid of their own. */
export class Terrain {
  constructor() {
    this.h = new Float32Array(NX * NS);
    this.groomG = new Uint8Array(NX * NS);
    this.nextRow = 0;
    this.patches = MOGULS.map((run) => ({ run, x0: run.x - PW / 2, s0: run.A, h: new Float32Array(PNX * PNS), b: new Float32Array(PNX * PNS) }));
    for (const r of MOGULS) r.drop = (profileAt(r.start) - profileAt(r.finish)) / r.len - r.tilt;
  }
  /** Generate rows for up to budgetMs; returns progress 0..1. */
  step(budgetMs = Infinity) {
    const t0 = performance.now();
    while (this.nextRow < NS) {
      const p = rowParams(this.nextRow), o = this.nextRow * NX;
      for (let i = 0; i < NX; i++) { const r = evalTerrain(p, i - HALF); this.h[o + i] = r.h; this.groomG[o + i] = r.groom * 255; }
      this.nextRow++;
      if ((this.nextRow & 15) === 0 && performance.now() - t0 > budgetMs) break;
    }
    // Fine patches: full height, and the bumps alone so that legs can take them out of the body's path.
    const N = PNS * this.patches.length; while (this.nextRow >= NS && this.nextRow < NS + N) {
      const k = this.nextRow - NS, a = this.patches[k / PNS | 0], j = k % PNS, s = a.s0 + j * PSTEP, q = runRow(a.run, s, profileAt(s)), o = j * PNX;
      for (let i = 0; i < PNX; i++) { const x = a.x0 + i * PSTEP, b = bumpHeight(q, x); a.b[o + i] = b; a.h[o + i] = runFloor(q, x) + b; }
      this.nextRow++; if ((this.nextRow & 63) === 0 && performance.now() - t0 > budgetMs) break;
    }
    return this.nextRow / (NS + N);
  }
  /** The fine patch that covers a point, if any. */
  patchAt(x, s) { for (const a of this.patches) if (x > a.x0 + 0.3 && x < a.x0 + PW - 0.3 && s > a.s0 + 0.3 && s < a.s0 + PL - 0.3) return a; return null; }
  groomAt(x, z) {
    const i = clamp(Math.round(x + HALF), 0, NX - 1), k = clamp(Math.round(-z), 0, NS - 1);
    return this.groomG[k * NX + i] / 255;
  }
  /** Height of the rendered 1 m mesh, for things that must sit exactly on it. */
  meshAt(x, z) {
    if (this.patchAt(x, -z)) return this.sample(x, z, null);
    const fx = clamp(x + HALF, 0, NX - 1.001), fs = clamp(-z, 0, NS - 1.001), i = fx | 0, k = fs | 0, u = fx - i, v = fs - k, o = k * NX + i, H = this.h;
    return u + v <= 1 ? H[o] + u * (H[o + 1] - H[o]) + v * (H[o + NX] - H[o]) : H[o + NX + 1] + (1 - u) * (H[o + NX] - H[o + NX + 1]) + (1 - v) * (H[o + 1] - H[o + NX + 1]);
  }
  heightAt(x, z) { return this.sample(x, z, null); }
  /** Surface height. If n is given it receives the unit normal {x,y,z}. `absorb` takes that share of any moguls away. */
  sample(x, z, n, absorb = 0) {
    const a = this.patchAt(x, -z); acc.h = acc.x = acc.s = 0; let hx, hs;
    if (a) {
      const fx = (x - a.x0) / PSTEP, fs = (-z - a.s0) / PSTEP; cubic(a.h, PNX, fx, fs, 1, n); if (absorb) cubic(a.b, PNX, fx, fs, -absorb, n); hx = acc.x / PSTEP; hs = acc.s / PSTEP;
    } else { cubic(this.h, NX, clamp(x + HALF, 1, NX - 2.001), clamp(-z, 1, NS - 2.001), 1, n); hx = acc.x; hs = acc.s; }
    if (n) { const l = 1 / Math.hypot(hx, 1, hs); n.x = -hx * l; n.y = l; n.z = hs * l; }                 // dh/dz = -hs
    return acc.h;
  }
}

/** Trees and rocks, placed with jittered-grid sampling. Deterministic. */
export function scatter(terrain) {
  const rnd = mulberry(4242), trees = [], rocks = [];
  const n = { x: 0, y: 1, z: 0 };
  const addTree = (x, s, scale, kind) => {
    const y = terrain.sample(x, -s, n);
    if (n.y < 0.62) return;
    trees.push({ x, y, z: -s, h: scale, r: 0.16 + scale * 0.022, kind, rot: rnd() * 6.283, tint: rnd() });
  };
  const cell = 5, inFree = (x, s, m) => s > FREE.s0 - 34 && s < FREE.s1 + 40 && Math.abs(x - FREE.x) < FREE.half + m;
  for (let s = 12; s < LENGTH - 6; s += cell) {
    const cx = centerX(s), half = blendAt(s, 'half'), zi = zoneIndexAt(s), z = ZONES[zi];
    for (let x = -HALF + 4; x < HALF - 4; x += cell) {
      const px = x + (rnd() - 0.5) * cell * 0.9, ps = s + (rnd() - 0.5) * cell * 0.9;
      const ad = Math.abs(px - centerX(ps)), edge = ad - half, r = rnd(), sz = rnd();
      if (edge < 3.5) {
        // Glades: trees inside the run, thinned by noise to leave natural lines, always clear on the centre line.
        if (z.trees && ps > z.s + 25 && ps < ZONES[zi + 1].s - 30 && ad > 3.2 && edge < -1) {
          const d = 0.5 + 0.9 * noise(px / 19 + 11, ps / 26);
          if (r < d * (cell * cell) / (z.trees * z.trees) * 1.25) addTree(px, ps, 8 + sz * 8, sz > 0.5 ? 0 : 1);
        }
        continue;
      }
      if (ps < 45 && ad < 60) continue;
      if (Math.abs(px - 132) < 8) continue;               // chairlift line
      if (ps > 2925) { if (edge < 34 || r > 0.35) continue; }
      if (ps > 1590 && ps < 1700 && edge < 40) continue;   // open headwall
      const dens = clamp(0.5 + 0.75 * fbm(px / 45 + 5, ps / 45, 2) + 0.12, 0.12, 0.9) * (1 - 0.4 * smooth(60, 140, edge));
      if (r > dens * smooth(0, 14, edge + 6)) continue;
      const small = edge < 9 && sz < 0.45;
      addTree(px, ps, small ? 2 + sz * 6 : 8 + sz * 13, small || rnd() > 0.55 ? 1 : 0);
    }
  }
  const addRock = (x, s, r) => { const y = terrain.sample(x, -s, n); rocks.push({ x, y: y - r * 0.25, z: -s, r, rot: rnd() * 6.283, kind: (rnd() * 3) | 0 }); };
  for (let i = 0; i < 46; i++) {                          // outcrops in the bowl
    const s = 1640 + rnd() * 300, side = rnd() < 0.5 ? -1 : 1, x = centerX(s) + side * (13 + rnd() * 66);
    const c = 1 + ((rnd() * 4) | 0);
    for (let k = 0; k < c; k++) addRock(x + (rnd() - 0.5) * 6, s + (rnd() - 0.5) * 6, 0.7 + rnd() * 1.7);
  }
  for (let i = 0; i < 70; i++) { const s = 1980 + rnd() * 330, side = rnd() < 0.5 ? -1 : 1; addRock(centerX(s) + side * (21 + rnd() * 10), s, 0.6 + rnd() * 1.5); }
  for (let i = 0; i < 90; i++) { const s = 80 + rnd() * 2800; addRock(centerX(s) + (rnd() < 0.5 ? -1 : 1) * (blendAt(s, 'half') + 8 + rnd() * 60), s, 0.5 + rnd() * 1.6); }
  // The freestyle clearing is cut afterwards, so it leaves the rest of the forest exactly where it was.
  const clear = (m) => (o) => !inFree(o.x, -o.z, m) && !inMoguls(o.x, -o.z, m);
  return { trees: trees.filter(clear(5)), rocks: rocks.filter(clear(6)) };
}

/** Slalom gates for the timed run: alternating sides, spaced for the expected speed. */
export function makeGates(terrain) {
  const gates = [], add = (from, to, step, off, width) => {
    let side = 1;
    for (let s = from; s < to; s += step) {
      const x = centerX(s) + side * off;
      gates.push({ s, x, half: width / 2, side, y: terrain.heightAt(x, -s), color: gates.length % 2 }); side = -side;
    }
  };
  add(130, 505, 41, 10, 9);
  add(1990, 2330, 48, 0, 11);
  add(2640, 2750, 40, 9, 11);
  return gates;
}

/** Spatial hash of obstacles. Circles have x, z, r, h; boxes add hw, hd, ry and keep r as a bounding radius. */
export class Obstacles {
  constructor(items, cell = 8) {
    this.cell = cell; this.map = new Map();
    for (const it of items) {
      const w = it.hw === undefined ? 0 : it.r;
      for (let i = Math.floor((it.x - w) / cell); i <= Math.floor((it.x + w) / cell); i++) for (let j = Math.floor((-it.z - w) / cell); j <= Math.floor((-it.z + w) / cell); j++) {
        const k = i * 4096 + j; let a = this.map.get(k); if (!a) this.map.set(k, a = []); a.push(it);
      }
    }
  }
  key(x, z) { return Math.floor(x / this.cell) * 4096 + Math.floor(-z / this.cell); }
  near(x, z, out) {
    out.length = 0; const c = this.cell;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = this.map.get(this.key(x + i * c, z + j * c)); if (a) for (const it of a) out.push(it); }
    return out;
  }
}
