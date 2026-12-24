// Static geometry batcher: every static piece is merged by material and course chunk, so a full course
// draws in a few dozen calls. Baked irradiance (tools/bake.mjs) is attached as a per-vertex attribute.
import * as THREE from 'three';
import { V } from './util.js';
import { texSet } from './textures.js';
const CHUNK = 22;
export const BAKE_SCALE = 12; // baked = sqrt(E / BAKE_SCALE) in 8 bits
const M = {
  alu: { tex: 'metal', color: 0xc9ced6, metalness: 1, roughness: .5, uv: 1.2, ns: .5 },
  black: { tex: 'paint', color: 0x16181c, metalness: .35, roughness: .62, uv: 1, ns: .5 },
  paint: { tex: 'paint', color: 0xffffff, metalness: .05, roughness: .48, uv: .9, ns: .45 },
  chrome: { tex: 'metal', color: 0xe9edf2, metalness: 1, roughness: .26, uv: 2, ns: .3 },
  rubber: { tex: 'rubber', color: 0x2a2c30, metalness: 0, roughness: 1, uv: 1.6, ns: 1 },
  vinyl: { tex: 'vinyl', color: 0xffffff, metalness: 0, roughness: .62, uv: .7, ns: .8 },
  wood: { tex: 'wood', color: 0xcfa674, metalness: 0, roughness: .75, uv: .55, ns: .6 },
  concrete: { tex: 'concrete', color: 0x8d8b88, metalness: 0, roughness: 1, uv: .28, ns: 1 },
  asphalt: { tex: 'asphalt', color: 0x4a4b50, metalness: 0, roughness: 1, uv: .45, ns: 1 },
  wall: { tex: 'plaster', color: 0xe9e4da, metalness: 0, roughness: .95, uv: .22, ns: .7 },
  epoxy: { tex: 'plaster', color: 0x8f9196, metalness: 0, roughness: .5, uv: .16, ns: .25 },
  sand: { tex: 'sand', color: 0xd3b388, metalness: 0, roughness: 1, uv: .3, ns: 1 },
  fabric: { tex: 'fabric', color: 0xffffff, metalness: 0, roughness: 1, uv: .8, ns: .7 },
  glow: { emissive: true },
};
export const MATS = M;
const made = {};
export function material(name, dynamic = false) {
  const key = name + (dynamic ? ':d' : ''); if (made[key]) return made[key];
  const d = M[name]; let m;
  if (d.emissive) {
    m = new THREE.MeshBasicMaterial({ vertexColors: true }); m.color.setScalar(1);
  } else {
    const t = texSet(d.tex);
    m = new THREE.MeshStandardMaterial({ color: d.color, metalness: d.metalness, roughness: d.roughness, map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, vertexColors: true });
    if (t.gain) m.color.multiplyScalar(t.gain);
    m.normalScale.setScalar(d.ns);
    if (!dynamic) patchBaked(m);
  }
  m.name = key; return made[key] = m;
}
export function patchBaked(m) {
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 bake; varying vec4 vBake;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBake = vec4(bake.rgb*bake.rgb*${BAKE_SCALE.toFixed(1)}, bake.a);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vBake;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        float so = clamp(vBake.a * 1.35, 0.0, 1.0);
        reflectedLight.indirectDiffuse = vBake.rgb * material.diffuseColor;
        reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * so + vBake.rgb * material.specularColor * 0.3 * material.roughness;
        reflectedLight.directSpecular *= mix(0.4, 1.0, so);
      }`);
  };
  m.customProgramCacheKey = () => 'baked';
}
// ---------- primitive generators: return {p,n,u,i} arrays, uv in meters ----------
function gridAxis(half, bevel, step) {
  const out = [-half], inner = half - bevel, n = Math.max(1, Math.round(inner * 2 / step));
  for (let i = 0; i <= n; i++) { const v = -inner + inner * 2 * i / n; if (Math.abs(v - out[out.length - 1]) > 1e-5) out.push(v); }
  if (bevel > 1e-5) out.push(half); return out;
}
export function rbox(w, h, d, bevel = .012, step = .5) {
  bevel = Math.min(bevel, w * .45, h * .45, d * .45);
  const H = [w / 2, h / 2, d / 2], g = { p: [], n: [], u: [], i: [] };
  const faces = [[0, 1, 2, 1], [0, 1, 2, -1], [1, 2, 0, 1], [1, 2, 0, -1], [2, 0, 1, 1], [2, 0, 1, -1]];
  const q = [0, 0, 0], c = [0, 0, 0];
  for (const [a, b, k, s] of faces) {
    const A = gridAxis(H[a], bevel, step), B = gridAxis(H[b], bevel, step), base = g.p.length / 3;
    for (const vb of B) for (const va of A) {
      q[a] = va; q[b] = vb; q[k] = H[k] * s;
      let nx = 0;
      for (let j = 0; j < 3; j++) { const inn = H[j] - bevel; c[j] = Math.max(-inn, Math.min(inn, q[j])); }
      const dx = q[0] - c[0], dy = q[1] - c[1], dz = q[2] - c[2], l = Math.hypot(dx, dy, dz) || 1;
      if (bevel > 1e-5) { g.p.push(c[0] + dx / l * bevel, c[1] + dy / l * bevel, c[2] + dz / l * bevel); g.n.push(dx / l, dy / l, dz / l); }
      else { g.p.push(q[0], q[1], q[2]); const n = [0, 0, 0]; n[k] = s; g.n.push(...n); }
      g.u.push(...(k === 1 ? [q[0], q[2]] : k === 0 ? [q[2], q[1]] : [q[0], q[1]]));
    }
    const W = A.length;
    for (let y = 0; y < B.length - 1; y++) for (let x = 0; x < W - 1; x++) {
      const i = base + y * W + x;
      s > 0 ? g.i.push(i, i + 1, i + W, i + 1, i + W + 1, i + W) : g.i.push(i, i + W, i + 1, i + 1, i + W, i + W + 1);
    }
  }
  return g;
}
export function tube(r0, r1, len, seg = 10, caps = true, rows = 1) { // along +Y, centered
  const g = { p: [], n: [], u: [], i: [] };
  for (let y = 0; y <= rows; y++) for (let k = 0; k <= seg; k++) {
    const a = k / seg * Math.PI * 2, t = y / rows, r = r0 + (r1 - r0) * t;
    g.p.push(Math.cos(a) * r, (t - .5) * len, Math.sin(a) * r); g.n.push(Math.cos(a), 0, Math.sin(a)); g.u.push(k / seg * Math.max(.12, 6.283 * r0), t * len);
  }
  const W = seg + 1;
  for (let y = 0; y < rows; y++) for (let k = 0; k < seg; k++) { const i = y * W + k; g.i.push(i, i + W, i + 1, i + 1, i + W, i + W + 1); }
  if (caps) for (const s of [-1, 1]) {
    const r = s < 0 ? r0 : r1; if (r < 1e-4) continue; const b = g.p.length / 3; g.p.push(0, s * len / 2, 0); g.n.push(0, s, 0); g.u.push(0, 0);
    for (let k = 0; k <= seg; k++) { const a = k / seg * Math.PI * 2; g.p.push(Math.cos(a) * r, s * len / 2, Math.sin(a) * r); g.n.push(0, s, 0); g.u.push(Math.cos(a) * r, Math.sin(a) * r); }
    for (let k = 0; k < seg; k++) s > 0 ? g.i.push(b, b + k + 2, b + k + 1) : g.i.push(b, b + k + 1, b + k + 2);
  }
  return g;
}
export function lathe(pts, seg = 20) { // [[r,y],...]
  const g = { p: [], n: [], u: [], i: [] }, W = seg + 1; let L = 0;
  pts.forEach(([r, y], j) => {
    const a = pts[Math.max(0, j - 1)], b = pts[Math.min(pts.length - 1, j + 1)]; let nr = b[1] - a[1], ny = -(b[0] - a[0]); const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l;
    if (j) L += Math.hypot(r - pts[j - 1][0], y - pts[j - 1][1]);
    for (let k = 0; k <= seg; k++) { const t = k / seg * Math.PI * 2; g.p.push(Math.cos(t) * r, y, Math.sin(t) * r); g.n.push(Math.cos(t) * nr, ny, Math.sin(t) * nr); g.u.push(k / seg * 1.2, L); }
  });
  for (let y = 0; y < pts.length - 1; y++) for (let k = 0; k < seg; k++) { const i = y * W + k; g.i.push(i, i + W, i + 1, i + 1, i + W, i + W + 1); }
  return g;
}
export const ball = (r, seg = 20) => lathe(Array.from({ length: Math.ceil(seg / 2) + 1 }, (_, i, n = Math.ceil(seg / 2)) => [Math.max(1e-5, Math.sin(i / n * Math.PI) * r), -Math.cos(i / n * Math.PI) * r]), seg);
export function torus(R, r, seg = 28, rs = 10, arc = Math.PI * 2) { // in XY plane
  const g = { p: [], n: [], u: [], i: [] };
  for (let a = 0; a <= seg; a++) for (let b = 0; b <= rs; b++) {
    const t = a / seg * arc, q = b / rs * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), nx = Math.cos(q) * c, ny = Math.cos(q) * s, nz = Math.sin(q);
    g.p.push(c * R + nx * r, s * R + ny * r, nz * r); g.n.push(nx, ny, nz); g.u.push(a / seg * arc * R, b / rs * .15);
  }
  const W = rs + 1; for (let a = 0; a < seg; a++) for (let b = 0; b < rs; b++) { const i = a * W + b; g.i.push(i, i + W, i + 1, i + 1, i + W, i + W + 1); }
  return g;
}
export function path(pts, r, seg = 8, per = 8) { // smooth tube through points
  const curve = new THREE.CatmullRomCurve3(pts), n = (pts.length - 1) * per, geo = new THREE.TubeGeometry(curve, n, r, seg, false);
  const g = { p: [...geo.attributes.position.array], n: [...geo.attributes.normal.array], u: [], i: [...geo.index.array] }, L = curve.getLength(), uv = geo.attributes.uv.array;
  for (let i = 0; i < uv.length; i += 2) g.u.push(uv[i + 1] * .2, uv[i] * L); return g;
}
export function extrudeStrip(profile, width, wn = 4) { // profile [[z,y]] swept along X; normal faces +y/+z side
  const g = { p: [], n: [], u: [], i: [] }, W = wn + 1; let L = 0;
  profile.forEach(([z, y], j) => {
    const a = profile[Math.max(0, j - 1)], b = profile[Math.min(profile.length - 1, j + 1)]; const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy) || 1;
    const ny = -dz / l, nz = dy / l; if (j) L += Math.hypot(z - profile[j - 1][0], y - profile[j - 1][1]);
    for (let k = 0; k <= wn; k++) { const x = (k / wn - .5) * width; g.p.push(x, y, z); g.n.push(0, ny, nz); g.u.push(x, L); }
  });
  for (let j = 0; j < profile.length - 1; j++) for (let k = 0; k < wn; k++) { const i = j * W + k; g.i.push(i, i + 1, i + W, i + 1, i + W + 1, i + W); }
  return g;
}
export function transform(g, m) {
  const p = V(), nm = new THREE.Matrix3().getNormalMatrix(m), flip = m.determinant() < 0; const o = { p: new Array(g.p.length), n: new Array(g.n.length), u: g.u, i: g.i };
  for (let i = 0; i < g.p.length; i += 3) {
    p.set(g.p[i], g.p[i + 1], g.p[i + 2]).applyMatrix4(m); o.p[i] = p.x; o.p[i + 1] = p.y; o.p[i + 2] = p.z;
    p.set(g.n[i], g.n[i + 1], g.n[i + 2]).applyMatrix3(nm).normalize(); o.n[i] = p.x; o.n[i + 1] = p.y; o.n[i + 2] = p.z;
  }
  if (flip) { o.i = g.i.slice(); for (let k = 0; k < o.i.length; k += 3) { const t = o.i[k]; o.i[k] = o.i[k + 1]; o.i[k + 1] = t; } }
  return o;
}
const _q = new THREE.Quaternion(), _up = V(0, 1, 0), _one = V(1, 1, 1);
export const mat = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), _one);
export function between(a, b) { const d = b.clone().sub(a), l = d.length(); _q.setFromUnitVectors(_up, d.normalize()); return [new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(.5), _q, _one), l]; }

class Bucket {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  add(g, col, s) { const b = this.p.length / 3; for (const v of g.p) this.p.push(v); for (const v of g.n) this.n.push(v); for (const v of g.u) this.u.push(v * s); for (let k = 0; k < g.p.length / 3; k++) this.c.push(col.r, col.g, col.b); for (const v of g.i) this.i.push(b + v); }
  geometry() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1)); return g;
  }
}
const col = c => c && c.isColor ? c : new THREE.Color(c ?? 0xffffff);
export class Kit {
  constructor() { this.b = new Map(); this.lights = []; this.glows = []; this.beams = []; this.stack = [new THREE.Matrix4()]; }
  get m() { return this.stack[this.stack.length - 1]; }
  push(m) { this.stack.push(this.m.clone().multiply(m)); return this; }
  pop() { this.stack.pop(); return this; }
  add(matName, g, m, c) {
    const w = m ? this.m.clone().multiply(m) : this.m; const t = transform(g, w); let z = 0; for (let i = 2; i < t.p.length; i += 3) z += t.p[i]; z /= t.p.length / 3;
    const k = matName + '|' + (matName === 'glow' ? 0 : Math.floor(-z / CHUNK)); if (!this.b.has(k)) this.b.set(k, new Bucket()); this.b.get(k).add(t, col(c), M[matName].uv || 1);
  }
  box(matName, w, h, d, m, c, bevel = .012, step = .5) { this.add(matName, rbox(w, h, d, bevel, step), m, c); }
  rod(matName, a, b, r, c, seg = 10, caps = true) { const [m, l] = between(a, b); this.add(matName, tube(r, r, l, seg, caps, Math.max(1, Math.round(l / .8))), m, c); }
  // Aluminum box truss: four chords plus zig-zag lacing, like real stage truss.
  truss(a, b, s = .3, c = 0xffffff, matName = 'alu', roll = 0) {
    const [m, l] = between(a, b); m.multiply(mat(0, 0, 0, 0, roll, 0)); this.push(m); const h = s / 2, r = Math.max(.016, s * .083), n = Math.max(1, Math.round(l / (s * 2))), sl = l / n;
    for (const [x, z] of [[-h, -h], [h, -h], [h, h], [-h, h]]) this.add(matName, tube(r, r, l, 6, false, Math.max(1, Math.round(l / 1.3))), mat(x, 0, z), c);
    const C = [[-h, -h], [h, -h], [h, h], [-h, h]];
    for (let f = 0; f < 4; f++) { const A = C[f], B = C[(f + 1) % 4]; for (let i = 0; i < n; i++) { const y0 = -l / 2 + i * sl, fl = i % 2 ? [B, A] : [A, B]; const [mm, ll] = between(V(fl[0][0], y0, fl[0][1]), V(fl[1][0], y0 + sl, fl[1][1])); this.add(matName, tube(r * .55, r * .55, ll, 4, false), mm, c); } }
    for (const y of [-l / 2, l / 2]) for (let f = 0; f < 4; f++) { const A = C[f], B = C[(f + 1) % 4]; const [mm, ll] = between(V(A[0], y, A[1]), V(B[0], y, B[1])); this.add(matName, tube(r * .8, r * .8, ll, 4, false), mm, c); }
    this.pop();
  }
  light(o) { const p = o.p.clone().applyMatrix4(this.m); this.lights.push({ range: 8, i: 10, c: 0xffffff, ...o, p, d: o.d ? o.d.clone().transformDirection(this.m) : null }); }
  // LED strip: emissive geometry, soft halo and baked light in one go.
  strip(a, b, c, { r = .018, light = 1, glow = 1, gain = 1.7 } = {}) {
    const cc = col(c), [m, l] = between(a, b); this.add('glow', tube(r, r, l, 6, true), m, cc.clone().multiplyScalar(gain));
    if (glow) this.glows.push({ a: a.clone().applyMatrix4(this.m), b: b.clone().applyMatrix4(this.m), c: cc, w: .16 * glow });
    if (light) { const n = Math.max(1, Math.round(l / .8)); for (let i = 0; i < n; i++) this.light({ p: a.clone().lerp(b, (i + .5) / n), c, i: .55 * light * l / n, range: 4, noShadow: false }); }
  }
  finish(baked) {
    const group = new THREE.Group(), keys = [...this.b.keys()].sort(); let off = 0; this.meshes = [];
    for (const k of keys) {
      const [mn] = k.split('|'), g = this.b.get(k).geometry(), n = g.attributes.position.count;
      if (mn !== 'glow') { let arr; if (baked && baked.length >= off + n * 4) arr = baked.subarray(off, off + n * 4); else { arr = new Uint8Array(n * 4).fill(75); for (let i = 3; i < arr.length; i += 4) arr[i] = 190; } off += n * 4; g.setAttribute('bake', new THREE.BufferAttribute(arr, 4, true)); }
      const mesh = new THREE.Mesh(g, material(mn)); mesh.castShadow = mesh.receiveShadow = mn !== 'glow'; mesh.matrixAutoUpdate = false; mesh.name = k; group.add(mesh); this.meshes.push(mesh);
    }
    this.vertexBytes = off; this.bakeOk = !!baked && baked.length === off; this.b.clear(); return group;
  }
}
// Dynamic props use the same primitives, collapsed to one mesh per material.
export class Prop {
  constructor() { this.k = new Kit(); }
  build() { const g = new THREE.Group(), by = {}; for (const [k, b] of this.k.b) { const n = k.split('|')[0]; if (!by[n]) by[n] = b; else { const t = by[n], o = t.p.length / 3; t.p.push(...b.p); t.n.push(...b.n); t.u.push(...b.u); t.c.push(...b.c); for (const i of b.i) t.i.push(i + o); } }
    for (const n in by) { const m = new THREE.Mesh(by[n].geometry(), material(n, true)); m.castShadow = n !== 'glow'; m.receiveShadow = false; g.add(m); } return g; }
}
export function resetMaterials(envI) { for (const k in made) { const m = made[k]; if (m.envMapIntensity !== undefined) m.envMapIntensity = envI; } }
