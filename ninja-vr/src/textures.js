// Tileable PBR texture sets, synthesized from periodic noise. Each set is {map, normalMap, roughnessMap}.
// If photo-scanned files exist in assets/tex (see manifest.json) they replace the synthesized ones.
import * as THREE from 'three';
import { rng, clamp, smooth } from './util.js';
const N = 512;
function noiseGrid(per, seed) {
  const r = rng(seed), g = new Float32Array(per * per);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => { // x,y in 0..1, periodic
    x *= per; y *= per;
    const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = (yi % per) * per, b = ((yi + 1) % per) * per, c = xi % per, d = (xi + 1) % per;
    return (g[a + c] * (1 - fx) + g[a + d] * fx) * (1 - fy) + (g[b + c] * (1 - fx) + g[b + d] * fx) * fy;
  };
}
function fbm(per, oct, seed) {
  const ns = []; for (let i = 0; i < oct; i++) ns.push(noiseGrid(per << i, seed + i * 17));
  return (x, y) => { let s = 0, a = 0.5, t = 0; for (const n of ns) { s += a * n(x, y); t += a; a *= 0.5; } return s / t; };
}
const cache = {};
let photo = {};
export async function loadPhotoManifest() {
  try { const r = await fetch('./assets/tex/manifest.json'); if (r.ok) photo = await r.json(); } catch { photo = {}; }
  await Promise.all(Object.keys(photo).map(async k => { const p = photo[k]; try { const [m, n, r] = await Promise.all([p.map, p.normal, p.rough].map(u => tl.loadAsync(u))); cache[k] = { map: finish(m, true), normalMap: finish(n, false), roughnessMap: finish(r, false), scale: p.scale, gain: p.gain }; } catch { delete photo[k]; } })); // any scan that fails to load falls back to the generated texture
}
const tl = new THREE.TextureLoader();
function finish(t, srgb) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
function build(fn, strength) {
  const h = new Float32Array(N * N), col = new Uint8ClampedArray(N * N * 4), rough = new Uint8ClampedArray(N * N * 4), nrm = new Uint8ClampedArray(N * N * 4);
  const o = { h: 0, c: 1, r: 1, tint: null };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x; o.tint = null; fn(x / N, y / N, o); h[i] = o.h;
    const t = o.tint || [1, 1, 1];
    for (let k = 0; k < 3; k++) col[i * 4 + k] = 255 * clamp(o.c * t[k], 0, 1);
    col[i * 4 + 3] = 255; const q = 255 * clamp(o.r, 0, 1);
    rough[i * 4] = 255; rough[i * 4 + 1] = q; rough[i * 4 + 2] = 255; rough[i * 4 + 3] = 255;
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, l = h[y * N + (x + N - 1) % N], r = h[y * N + (x + 1) % N], u = h[((y + N - 1) % N) * N + x], d = h[((y + 1) % N) * N + x];
    let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1; const q = 1 / Math.hypot(nx, ny, nz);
    nrm[i * 4] = (nx * q * .5 + .5) * 255; nrm[i * 4 + 1] = (-ny * q * .5 + .5) * 255; nrm[i * 4 + 2] = (nz * q * .5 + .5) * 255; nrm[i * 4 + 3] = 255;
  }
  const mk = (d, s) => { const c = document.createElement('canvas'); c.width = c.height = N; c.getContext('2d').putImageData(new ImageData(d, N, N), 0, 0); return finish(new THREE.CanvasTexture(c), s); };
  return { map: mk(col, true), normalMap: mk(nrm, false), roughnessMap: mk(rough, false) };
}
const defs = {
  metal() { const a = fbm(4, 5, 1), s = noiseGrid(256, 9), b = noiseGrid(8, 5); return [(x, y, o) => { const br = s(x, (y * 0.03) % 1); const m = a(x, y); o.h = br * .25 + m * .2; o.c = .86 + br * .08 + (m - .5) * .14; o.r = .62 + br * .3 + (b(x, y) - .5) * .35; }, 1.2]; },
  paint() { const a = fbm(8, 5, 21), g = fbm(64, 3, 22), s = noiseGrid(128, 3); return [(x, y, o) => { const m = a(x, y), sc = smooth(.86, .97, s(x, y)) * smooth(.55, .75, m); /* sparse chips and scuffs, only where the finish is already worn */ o.h = g(x, y) * .3 - sc * .2; o.c = .93 + (m - .5) * .14 - sc * .08; o.r = .72 + (m - .5) * .5 + sc * .15; }, 1.4]; },
  rubber() { const g = fbm(128, 2, 31), a = fbm(4, 5, 32); return [(x, y, o) => { const u = (x * 16) % 1, v = (y * 16) % 1, d = Math.hypot(u - .5, v - .5), st = 1 - smooth(.26, .34, d); const m = a(x, y); o.h = st * .9 + g(x, y) * .5; o.c = .72 + m * .35 + st * .06; o.r = .85 + (m - .5) * .4 - st * .08; }, 2.2]; },
  vinyl() { const g = fbm(96, 3, 41), a = fbm(3, 5, 42); return [(x, y, o) => { const m = a(x, y); o.h = g(x, y) * .55 + m * 1.6; o.c = .9 + (m - .5) * .2; o.r = .8 + (m - .5) * .55; }, 1.5]; },
  wood() { const a = fbm(3, 4, 51), g = noiseGrid(256, 52), f = fbm(16, 4, 53); return [(x, y, o) => { const w = a(x, y) * 7, ring = .5 + .5 * Math.sin((x * 9 + w) * 6.283), gr = g(x, (y * .06) % 1), k = f(x, y); o.h = gr * .4 + ring * .15; o.c = .74 + ring * .13 + gr * .12 + (k - .5) * .1; o.tint = [1, .93 - ring * .04, .82 - ring * .08]; o.r = .75 + gr * .25; }, 1.1]; },
  plaster() { const a = fbm(4, 6, 71), g = fbm(80, 2, 72), b = fbm(9, 3, 73); return [(x, y, o) => { const m = a(x, y); o.h = m * 1.1 + g(x, y) * .6; o.c = .86 + (m - .5) * .16 + (g(x, y) - .5) * .05 - smooth(.66, .8, b(x, y)) * .07; o.r = .88 - (m - .5) * .2; }, 1.2]; },
  concrete() { const a = fbm(4, 7, 61), g = fbm(96, 2, 62), p = noiseGrid(48, 63); return [(x, y, o) => { const m = a(x, y), pit = smooth(.86, .95, p(x, y)); o.h = m * 1.8 + g(x, y) * .5 - pit * .9; o.c = .62 + (m - .5) * .75 + (g(x, y) - .5) * .16 - pit * .15; o.r = .85 - (m - .5) * .7; }, 1.6]; },
  asphalt() { const a = fbm(4, 5, 71), g = fbm(128, 2, 72), s = noiseGrid(200, 73); return [(x, y, o) => { const m = a(x, y), k = g(x, y), st = smooth(.75, .95, s(x, y)); o.h = k * 1.8; o.c = .52 + (m - .5) * .45 + (k - .5) * .5 + st * .3; o.r = .92 - (m - .5) * .4; }, 2]; },
  sand() { const a = fbm(6, 6, 81), g = fbm(160, 2, 82); return [(x, y, o) => { const m = a(x, y); const rp = .5 + .5 * Math.sin((y * 14 + m * 3) * 6.283); o.h = m * 3 + rp * .7 + g(x, y) * .5; o.c = .82 + (m - .5) * .3 + (g(x, y) - .5) * .2; o.r = .95; }, 1.6]; },
  fabric() { const a = fbm(4, 4, 91); return [(x, y, o) => { const wv = Math.sin(x * 6.283 * 96) * Math.sin(y * 6.283 * 96), m = a(x, y); o.h = wv * .3 + m * 2; o.c = .88 + wv * .05 + (m - .5) * .2; o.r = .95; }, 1.3]; },
  skin() { const a = fbm(48, 3, 101), b = fbm(5, 5, 102), c = noiseGrid(128, 103); return [(x, y, o) => { const m = b(x, y), p = a(x, y); o.h = p * .8 + c(x, y) * .4; o.c = .9 + (m - .5) * .18 + (p - .5) * .08; o.tint = [1, .97 - (m - .5) * .12, .95 - (m - .5) * .14]; o.r = .8 + (p - .5) * .35 + (m - .5) * .3; }, 1.1]; },
};
export function texSet(name) {
  if (cache[name]) return cache[name];
  const [fn, k] = defs[name](); return cache[name] = build(fn, k);
}
export function waterNormals() {
  if (cache.water) return cache.water;
  const a = fbm(5, 3, 111), b = fbm(13, 2, 112);
  cache.water = build((x, y, o) => { const p = a(x, y), q = b(x, y); o.h = p * 5 + q * 2; }, 4).normalMap;
  return cache.water;
}
