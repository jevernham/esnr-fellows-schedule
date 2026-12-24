// Smooth-blended capsule bodies meshed with surface nets. Used at build time for hands, legs and spectators.
import * as THREE from 'three';
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
export function capsule(p, a, b, ra, rb, sq) { // sq: optional [sx,sy,sz] ellipsoidal squash
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2]; let px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2]; const L = bx * bx + by * by + bz * bz; let t = L ? (px * bx + py * by + pz * bz) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; px -= bx * t; py -= by * t; pz -= bz * t; if (sq) { px /= sq[0]; py /= sq[1]; pz /= sq[2]; } return (Math.sqrt(px * px + py * py + pz * pz) - (ra + (rb - ra) * t)) * (sq ? Math.min(sq[0], sq[1], sq[2]) : 1);
}
export function meshSDF(parts, min, max, cell) { // parts: {a,b,r0,r1,k,sq,color,bone}
  const f = p => { let d = 1e9; for (const q of parts) d = smin(d, capsule(p, q.a, q.b, q.r0, q.r1, q.sq), q.k ?? .02); return d; };
  const n = [0, 1, 2].map(i => Math.ceil((max[i] - min[i]) / cell) + 1), at = (x, y, z) => x + n[0] * (y + n[1] * z), D = new Float32Array(n[0] * n[1] * n[2]);
  for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) D[at(x, y, z)] = f([min[0] + x * cell, min[1] + y * cell, min[2] + z * cell]);
  const idx = new Int32Array(D.length).fill(-1), P = [], I = []; const E = []; for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) { const k = i ^ (1 << j); if (k > i) E.push([i, k]); }
  for (let z = 0; z < n[2] - 1; z++) for (let y = 0; y < n[1] - 1; y++) for (let x = 0; x < n[0] - 1; x++) {
    let c = 0, sx = 0, sy = 0, sz = 0; const v = []; for (let i = 0; i < 8; i++) v.push(D[at(x + (i & 1), y + (i >> 1 & 1), z + (i >> 2 & 1))]);
    for (const [a, b] of E) if ((v[a] < 0) !== (v[b] < 0)) { const t = v[a] / (v[a] - v[b]); sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; sz += (a >> 2 & 1) + ((b >> 2 & 1) - (a >> 2 & 1)) * t; c++; }
    if (c) { idx[at(x, y, z)] = P.length / 3; P.push(min[0] + (x + sx / c) * cell, min[1] + (y + sy / c) * cell, min[2] + (z + sz / c) * cell); }
  }
  for (let z = 1; z < n[2] - 1; z++) for (let y = 1; y < n[1] - 1; y++) for (let x = 1; x < n[0] - 1; x++) {
    const s = D[at(x, y, z)] < 0; const q = (o, a, b, c, d) => { if (s !== (o < 0)) s ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c); };
    q(D[at(x + 1, y, z)], idx[at(x, y - 1, z - 1)], idx[at(x, y, z - 1)], idx[at(x, y, z)], idx[at(x, y - 1, z)]);
    q(D[at(x, y + 1, z)], idx[at(x - 1, y, z - 1)], idx[at(x - 1, y, z)], idx[at(x, y, z)], idx[at(x, y, z - 1)]);
    q(D[at(x, y, z + 1)], idx[at(x - 1, y - 1, z)], idx[at(x, y - 1, z)], idx[at(x, y, z)], idx[at(x - 1, y, z)]);
  }
  const N = new Float32Array(P.length), e = cell * .5, near = []; for (let i = 0; i < P.length; i += 3) {
    const p = [P[i], P[i + 1], P[i + 2]], g = [0, 1, 2].map(k => { const a = [...p], b = [...p]; a[k] += e; b[k] -= e; return f(a) - f(b); }), l = Math.hypot(...g) || 1; N[i] = g[0] / l; N[i + 1] = g[1] / l; N[i + 2] = g[2] / l;
    near.push(parts.map((q, j) => [capsule(p, q.a, q.b, q.r0, q.r1, q.sq), j]).sort((a, b) => a[0] - b[0]).slice(0, 4));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setIndex(I); g.userData.near = near; return g;
}
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
// Right hand in WebXR grip space: rod along Z, back of hand +X, knuckles +Y, thumb side -Z.
export function handParts() {
  const bones = [], parts = [], B = (name, parent, pos) => { bones.push({ name, parent, pos }); return bones.length - 1; };
  const root = B('root', -1, [0, 0, 0]), wrist = [.03, -.062, .012], fore = B('fore', root, wrist);
  const P = (a, b, r0, r1, bone, k = .014, sq, tag = 'skin') => parts.push({ a, b, r0, r1, bone, k, sq, tag });
  const zs = [-.031, -.0095, .012, .032], len = [[.041, .026, .02], [.046, .029, .021], [.042, .027, .021], [.033, .021, .019]], rad = [.0093, .0096, .0091, .008], ky = [.034, .038, .034, .025];
  zs.forEach((z, i) => P([.032, -.045, z * .55 + .004], [.0285, ky[i], z], .0135, .0118, root, .02));
  P([.021, -.035, -.012], [.017, -.008, -.026], .0165, .012, root, .02); P([.02, -.035, .026], [.018, .012, .03], .0135, .0105, root, .02); P(wrist, [.031, -.03, .004], .024, .024, root, .02, [.8, 1, 1.12]);
  P(wrist, add(wrist, [.004, -.1, .012]), .0235, .031, fore, .02, [.86, 1, 1.12]); P(add(wrist, [.004, -.1, .012]), add(wrist, [.006, -.24, .03]), .032, .041, fore, .03, [.95, 1, 1.02]);
  P(add(wrist, [.002, -.03, .002]), add(wrist, [.003, -.055, .006]), .0262, .0275, fore, .004, [.88, 1, 1.13], 'band');
  zs.forEach((z, i) => { let p = [.0265, ky[i], z], par = root; const sp = (i - 1.4) * .06; [0, 1, 2].forEach(j => { const b = B(`f${i}${j}`, par, p), tilt = .1 + j * .1, d = [-Math.sin(tilt), Math.cos(tilt), sp], l = Math.hypot(...d), q = add(p, d, len[i][j] / l); P(p, q, rad[i] * (1 - j * .07), rad[i] * (1 - (j + 1) * .07), b, .006); if (j === 2) P(add(p, d, len[i][j] * .7 / l), add(q, [.0035, 0, 0]), .0058, .0054, b, .004, null, 'nail'); p = q; par = b; }); });
  let p = [.02, -.036, -.024]; const td = [[-.35, .45, -.82], [-.3, .72, -.62], [-.25, .85, -.42]], tl = [.04, .031, .024], tr = [.0135, .0108, .0096]; let par = root; td.forEach((d, j) => { const l = Math.hypot(...d), b = B('t' + j, par, p), q = add(p, d, tl[j] / l); P(p, q, tr[j], tr[j] * .9, b, .012); p = q; par = b; }); return { bones, parts };
}
export function personParts(o) { // standing figure, 1.76 m, facing +Z
  const P = [], c = (a, b, r0, r1, tag, k = .05, sq) => P.push({ a, b, r0, r1, tag, k, sq }); const { arms, female, hair, skirt, shorts, lean = 0 } = o; const sh = female ? .165 : .195, hp = female ? .1 : .092, y = 1.42;
  c([0, 1.02, 0], [0, 1.36, 0], female ? .125 : .145, female ? .135 : .165, 'shirt', .06, [1.15, 1, .74]); c([-sh, y, -.01], [sh, y, -.01], .062, .062, 'shirt', .06); c([0, .93, 0], [0, 1.0, 0], .155, .145, 'pants', .05, [1.08, 1, .8]);
  if (female) { c([-.06, 1.27, .075], [-.06, 1.27, .076], .062, .062, 'shirt', .04); c([.06, 1.27, .075], [.06, 1.27, .076], .062, .062, 'shirt', .04); }
  for (const s of [-1, 1]) { const f = [s * (hp + .04), .09, 0]; c([s * hp, .9, 0], [s * (hp + .02), .5, .01], .087, .06, shorts && 0 ? 'skin' : 'pants', .04); c([s * (hp + .02), .5, .01], f, shorts ? .05 : .062, shorts ? .036 : .05, shorts ? 'skin' : 'pants', .02); c([f[0], .04, -.03], [f[0] + s * .02, .035, .13], .045, .04, 'shoe', .015, [1, .8, 1]); }
  arms.forEach(([el, hd], i) => { const s = i ? 1 : -1, S = [s * sh, y, -.01]; c(S, el, .052, .042, o.sleeve ? 'shirt' : 'shirt', .035); c(el, hd, .04, .028, o.sleeve ? 'shirt' : 'skin', .015); const d = [hd[0] - el[0], hd[1] - el[1], hd[2] - el[2]], l = Math.hypot(...d); c(hd, [hd[0] + d[0] / l * .1, hd[1] + d[1] / l * .1, hd[2] + d[2] / l * .1], .033, .026, 'skin', .015, [1, 1, .8]); });
  c([0, 1.44, -.01], [0, 1.54, .01], .056, .052, 'skin', .03); c([0, 1.62, .012], [0, 1.665, 0], .078, .098, 'skin', .04, [.9, 1.1, 1]); c([0, 1.585, .055], [0, 1.6, .06], .035, .035, 'skin', .04); c([0, 1.625, .098], [0, 1.65, .09], .014, .01, 'skin', .015); for (const s of [-1, 1]) c([s * .088, 1.635, 0], [s * .09, 1.655, -.005], .016, .018, 'skin', .01, [.5, 1, 1]);
  if (hair === 'cap') { c([0, 1.7, -.01], [0, 1.72, -.012], .098, .09, 'cap', .01, [.96, .8, 1.06]); c([0, 1.7, .08], [0, 1.695, .15], .06, .05, 'cap', .01, [1.1, .16, 1]); } else { c([0, 1.7, -.025], [0, 1.72, -.02], .1, .092, 'hair', .01, [.95, .85, 1.05]); if (hair === 'long') { c([0, 1.66, -.06], [0, 1.4, -.085], .085, .07, 'hair', .02, [1.1, 1, .55]); for (const s of [-1, 1]) c([s * .08, 1.68, -.01], [s * .09, 1.44, .0], .03, .03, 'hair', .02); } if (hair === 'bun') c([0, 1.78, -.07], [0, 1.79, -.07], .045, .045, 'hair', .015); } return P;
}
