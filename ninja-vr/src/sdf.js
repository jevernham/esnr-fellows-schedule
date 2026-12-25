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
export const field = parts => p => { let d = 1e9; for (const q of parts) d = smin(d, capsule(p, q.a, q.b, q.r0, q.r1, q.sq), q.k ?? .02); return d; };
export function personParts(o) { // standing figure, 1.76 m, facing +Z
  let rig = 0; const P = [], c = (a, b, r0, r1, tag, k = .05, sq) => P.push({ a, b, r0, r1, tag, k, sq, rig }), { arms, female, hair, shorts, build = 1, hands = [] } = o, sh = (female ? .15 : .178) * (.6 + build * .4), hp = female ? .088 : .084, y = 1.4, B = build;
  c([0, 1.06, .005], [0, 1.3, .005], (female ? .118 : .14) * B, (female ? .13 : .16) * (.5 + B * .5), 'shirt', .08, [1.16, 1, .72]); c([-sh, y, -.012], [sh, y, -.012], .058, .058, 'shirt', .075); c([-.05, 1.44, -.012], [.05, 1.44, -.012], .05, .05, 'shirt', .06); c([0, .93, 0], [0, 1.0, 0], (female ? .152 : .143) * B, (female ? .14 : .142) * B, 'shirt', .07, [1.14, 1, .8]); if (female) c([-.05, 1.255, .058], [.05, 1.255, .058], .062, .062, 'shirt', .09); if (B > 1.1) c([0, 1.06, .05], [0, 1.1, .05], .13, .12, 'shirt', .08);
  c([0, .87, 0], [0, .93, 0], .14 * B, .14 * B, 'pants', .02, [1.12, 1, .82]);
  for (const s of [-1, 1]) { const f = [s * (hp + .05), .1, -.02]; c([s * hp, .88, 0], [s * (hp + .025), .5, .012], .094 * (.5 + B * .5), .066, 'pants', .035); c([s * (hp + .025), .5, .012], f, shorts ? .052 : .066, shorts ? .036 : .056, shorts ? 'skin' : 'pants', .02); if (shorts) c([s * (hp + .027), .42, .006], [s * (hp + .029), .36, 0], .058, .05, 'skin', .02); c([f[0], .045, -.04], [f[0] + s * .025, .038, .14], .05, .042, 'shoe', .012, [.95, .95, 1]); }
  arms.forEach(([el, hd], i) => {
    const s = i ? 1 : -1, S = [s * sh, y - .005, -.012]; (P.joints ??= []).push(S, el, hd); rig = s; const u = [el[0] - S[0], el[1] - S[1], el[2] - S[2]], m = add(S, u, .62); c(S, m, .056, .053, 'shirt', .04); c(m, el, .043, .037, o.sleeve ? 'shirt' : 'skin', o.sleeve ? .03 : .006); rig = s * 2; c(el, hd, o.sleeve ? .042 : .038, o.sleeve ? .034 : .026, o.sleeve ? 'shirt' : 'skin', .015);
    const d = [hd[0] - el[0], hd[1] - el[1], hd[2] - el[2]], l = Math.hypot(...d), n = d.map(v => v / l); const palm = add(hd, n, .075); c(hd, palm, .029, .036, 'skin', .015, [1, 1, .85]); const w = Math.abs(n[1]) > .6 ? [1, 0, 0] : [0, 1, 0]; const fist = hands[i] === 'fist'; if (fist) c(add(hd, n, .07), add(hd, n, .095), .044, .042, 'skin', .015); else { for (let k = 0; k < 4; k++) { const a = add(palm, w, (k - 1.5) * .0185), b = add(add(a, n, k === 0 || k === 3 ? .072 : .085), w, (k - 1.5) * (hands[i] === 'open' ? .016 : .003)); c(a, b, .0115, .0095, 'skin', .004); } const t = add(hd, n, .035); c(t, add(add(t, w, -s * .06), n, .035), .014, .0105, 'skin', .01); }
  });
  rig = 0; c([0, 1.42, -.015], [0, 1.54, .004], .057, .053, 'skin', .03); // neck, skull, jaw, nose, ears
  c([0, 1.672, -.012], [0, 1.69, -.014], .086, .09, 'skin', .04, [.88, 1.06, 1.08]); c([0, 1.605, .026], [0, 1.65, .02], .056, .07, 'skin', .05, [.98, 1, 1]); c([-.012, 1.572, .062], [.012, 1.572, .062], .021, .021, 'skin', .035); c([0, 1.628, .098], [0, 1.662, .084], .0125, .008, 'skin', .014); for (const s of [-1, 1]) { c([s * .083, 1.632, -.012], [s * .087, 1.665, -.018], .013, .017, 'skin', .008, [.5, 1, 1]); c([s * .034, 1.622, .066], [s * .034, 1.624, .066], .024, .024, 'skin', .03); }
  if (hair === 'cap') { c([0, 1.712, -.014], [0, 1.722, -.014], .099, .095, 'cap', .01, [.93, .9, 1.06]); c([0, 1.715, .07], [0, 1.703, .155], .066, .058, 'cap', .008, [1.1, .13, 1]); c([0, 1.65, -.05], [0, 1.68, -.05], .078, .08, 'hair', .01, [.95, 1, .8]); }
  else { c([0, 1.705, -.03], [0, 1.722, -.026], .1, .094, 'hair', .015, [.93, .9, 1.03]); if (hair === 'curly') for (let k = 0; k < 16; k++) { const a = k * 2.4, e = .25 + (k / 16) * 1.1; c([Math.cos(a) * Math.cos(e) * .1, 1.69 + Math.sin(e) * .1, -.045 + Math.sin(a) * Math.cos(e) * .075], [Math.cos(a) * Math.cos(e) * .101, 1.69 + Math.sin(e) * .1, -.045 + Math.sin(a) * Math.cos(e) * .075], .046, .046, 'hair', .02); } if (hair === 'long') { c([0, 1.66, -.06], [0, 1.4, -.095], .084, .078, 'hair', .02, [1.1, 1, .5]); for (const s of [-1, 1]) { c([s * .078, 1.7, -.01], [s * .096, 1.52, .0], .024, .028, 'hair', .03); c([s * .096, 1.52, 0], [s * .085, 1.36, .03], .028, .018, 'hair', .03); } } if (hair === 'bun') c([0, 1.8, -.07], [0, 1.81, -.07], .046, .046, 'hair', .015); if (hair === 'tail') c([0, 1.73, -.12], [.05, 1.48, -.14], .04, .022, 'hair', .02); if (hair === 'beard') c([-.03, 1.585, .045], [.03, 1.585, .045], .046, .046, 'hair', .012, [1, .8, 1]); }
  return P;
}
