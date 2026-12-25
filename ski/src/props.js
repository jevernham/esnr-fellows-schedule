// Man-made things: start hut, chairlift, gates, signs, finish arena and village.
import * as THREE from '../vendor/three.module.min.js';
import { MOGULS } from './moguls.js';
import { ZONES, centerX, FINISH_S, ALL_JUMPS, FREE, FREE_JUMPS } from './course.js';
import { mulberry } from './noise.js';
import { canvasTexture, mergeColored, xf } from './gfx.js';

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), cyl = (a, b, h, n = 8) => new THREE.CylinderGeometry(a, b, h, n);
const V = new THREE.Vector3(), M1 = new THREE.Matrix4(), M2 = new THREE.Matrix4(), M3 = new THREE.Matrix4();

export class Props {
  constructor(T, gates) {
    this.group = new THREE.Group(); this.T = T; this.gates = gates;
    this.solids = [];                              // rigid colliders
    this.flex = [];                                // poles that bend: { x, y, z, h, e } with e the shared hinge
    this.bending = new Set(); this.thin = [];      // poles too slim to rasterise into the shadow bake
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.flag = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true });
    this.startHut(); this.signs(); this.makeGates(); this.lift(); this.finish(); this.jumpFlags(); this.freestyle();
  }
  y(x, s) { return this.T.heightAt(x, -s); }
  /** Box collider. ox, oz offset it in the frame of a prop at (x, z) turned by ry. */
  solid(type, x, y, z, ry, w, d, h, { ox = 0, oz = 0, bottom, net } = {}) {
    const c = Math.cos(ry), s = Math.sin(ry); this.solids.push({ type, x: x + ox * c + oz * s, y, z: z - ox * s + oz * c, ry, hw: w / 2, hd: d / 2, r: Math.hypot(w, d) / 2, h, top: y + h, bottom, net });
  }
  /** Register a hinge at (x, y, z) that tilts the given instances together. */
  hinge(x, y, z, parts) { return { x, y, z, a: 0, v: 0, cool: 0, ax: 1, az: 0, parts: parts.map(([mesh, i]) => { const base = new THREE.Matrix4(); mesh.getMatrixAt(i, base); return { mesh, i, base }; }) }; }
  hit(e, dx, dz, speed) { e.ax = dz; e.az = -dx; e.v = Math.min(16, 4 + speed * 0.7); this.bending.add(e); }
  add(parts, x, y, z, ry = 0) { const m = new THREE.Mesh(mergeColored(parts), this.mat); m.position.set(x, y, z); m.rotation.y = ry; m.updateMatrix(); m.matrixAutoUpdate = false; this.group.add(m); return m; }

  /** Timber chalet with a snow-loaded gable roof. */
  chaletParts(w, d, h, seed) {
    const r = mulberry(seed), p = [], wood = ['#5b3a24', '#6d4529', '#4c3222'][seed % 3], rise = w * 0.34, slope = Math.atan2(rise, w / 2), len = Math.hypot(rise, w / 2) + 0.9;
    p.push({ g: box(w + 0.3, 2.2, d + 0.3), c: '#8c867e', m: xf(0, 0, 0) }, { g: box(w, h, d), c: wood, m: xf(0, 1 + h / 2, 0) });
    const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(0, rise); sh.closePath();
    p.push({ g: new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false }), c: wood, m: xf(0, 1 + h, -d / 2) });
    for (const s of [-1, 1]) {
      p.push({ g: box(len, 0.16, d + 1.8), c: '#33231a', m: xf(s * w / 4 * 1.08, 1 + h + rise / 2 + 0.02, 0, 0, 0, -s * slope) });
      p.push({ g: box(len - 0.1, 0.5, d + 1.6), c: '#eef3fa', m: xf(s * w / 4 * 1.05, 1 + h + rise / 2 + 0.36, 0, 0, 0, -s * slope) });
    }
    p.push({ g: box(1, 2.4, 1), c: '#7f7a74', m: xf(w * 0.24, 1.6 + h + rise, -d * 0.2) }, { g: box(1.15, 0.3, 1.15), c: '#eef3fa', m: xf(w * 0.24, 2.95 + h + rise, -d * 0.2) });
    const floors = Math.max(1, Math.round(h / 2.8)), nx = Math.max(2, Math.round(w / 2.6)), nz = Math.max(2, Math.round(d / 2.8));
    for (let f = 0; f < floors; f++) {
      const y = 1 + 1.5 + f * 2.8;
      for (let i = 0; i < nx; i++) for (const s of [-1, 1]) { const x = (i + 0.5) / nx * w - w / 2, on = r() > 0.35; p.push({ g: box(1.25, 1.45, 0.08), c: '#e8dccb', m: xf(x, y, s * (d / 2 + 0.02)) }, { g: box(1, 1.2, 0.1), c: on ? '#ffc870' : '#30425a', m: xf(x, y, s * (d / 2 + 0.05)) }); }
      for (let i = 0; i < nz; i++) for (const s of [-1, 1]) { const z = (i + 0.5) / nz * d - d / 2, on = r() > 0.35; p.push({ g: box(0.08, 1.45, 1.25), c: '#e8dccb', m: xf(s * (w / 2 + 0.02), y, z) }, { g: box(0.1, 1.2, 1), c: on ? '#ffc870' : '#30425a', m: xf(s * (w / 2 + 0.05), y, z) }); }
      if (f) p.push({ g: box(w + 0.6, 0.14, d + 2), c: '#3c2a1e', m: xf(0, y - 1.45, 0) }, { g: box(w + 0.6, 0.7, 0.07), c: '#7b5233', m: xf(0, y - 1.05, d / 2 + 1) }, { g: box(w + 0.7, 0.12, 0.2), c: '#eef3fa', m: xf(0, y - 0.65, d / 2 + 1) });
    }
    return p;
  }
  startHut() {
    const s = 8, x = -11; this.add(this.chaletParts(7, 6, 3, 1), x, this.y(x, s) - 1, -s, 0.35); this.solid('building', x, this.y(x, s) - 1, -s, 0.35, 7.2, 6.2, 6.4);
    const p = []; for (const e of [-1, 1]) p.push({ g: box(0.3, 4.6, 0.3), c: '#23303f', m: xf(e * 4.2, 2, 0) });
    p.push({ g: box(9, 1.1, 0.35), c: '#c8321f', m: xf(0, 4.1, 0) }, { g: box(9.1, 0.16, 0.45), c: '#f1f5fb', m: xf(0, 4.72, 0) });
    this.add(p, centerX(30), this.y(centerX(30), 30), -30); for (const e of [-1, 1]) this.solid('post', centerX(30), this.y(centerX(30), 30), -30, 0, 0.3, 0.3, 4.6, { ox: e * 4.2 });
    this.banner('START', centerX(30), this.y(centerX(30), 30) + 4.1, -29.8, 8.6, 1, '#c8321f');
    this.banner('START', centerX(30), this.y(centerX(30), 30) + 4.1, -30.2, 8.6, 1, '#c8321f', Math.PI);
    const mk = []; for (let s2 = 8; s2 < 62; s2 += 6) for (const e of [-1, 1]) { const mx = centerX(s2) + e * 17; mk.push([mx, this.y(mx, s2), -s2]); }
    this.markers(mk, '#ff5a1f');
  }
  banner(text, x, y, z, w, h, bg, ry = 0) {
    const t = canvasTexture(1024, Math.round(1024 * h / w), (c, W, H) => { c.fillStyle = bg; c.fillRect(0, 0, W, H); c.fillStyle = '#fff'; c.font = `800 ${H * 0.72}px "Barlow Condensed","Arial Narrow",sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, W / 2, H * 0.54, W * 0.94); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: t })); m.position.set(x, y, z); m.rotation.y = ry; this.group.add(m); return m;
  }
  markers(list, color) {
    const g = mergeColored([{ g: cyl(0.035, 0.035, 2, 6), c: '#20262e', m: xf(0, 0.8, 0) }, { g: cyl(0.042, 0.042, 0.42, 6), c: color, m: xf(0, 1.66, 0) }]);
    const m = new THREE.InstancedMesh(g, this.mat, list.length); list.forEach((p, i) => { m.setMatrixAt(i, xf(...p)); this.flex.push({ x: p[0], y: p[1], z: p[2], h: 1.8, e: this.hinge(...p, [[m, i]]) }); this.thin.push({ x: p[0], z: p[2], h: 1.8, w: 0.11 }); });
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.userData.thin = true; m.computeBoundingSphere(); this.group.add(m);
  }
  signs() {
    const edge = [];
    for (const z of ZONES.slice(1, -1)) {
      const s = z.s - 6, x = centerX(s) + z.half * 0.55 + 4 > 40 ? centerX(s) + 13 : centerX(s) + 10, y = this.y(x, s);
      const t = canvasTexture(1024, 420, (c, W, H) => {
        c.fillStyle = '#12365c'; c.fillRect(0, 0, W, H); c.strokeStyle = '#fff'; c.lineWidth = 12; c.strokeRect(20, 20, W - 40, H - 40);
        const hard = z.slope >= 23; c.save(); c.translate(140, H / 2); c.fillStyle = hard ? '#0b0d10' : z.slope > 16 ? '#2f7bea' : '#2f7bea';
        if (hard) { c.rotate(Math.PI / 4); c.fillRect(-58, -58, 116, 116); c.strokeStyle = '#fff'; c.lineWidth = 6; c.strokeRect(-58, -58, 116, 116); } else { c.fillRect(-62, -62, 124, 124); c.lineWidth = 6; c.strokeRect(-62, -62, 124, 124); } c.restore();
        c.fillStyle = '#fff'; c.textBaseline = 'middle'; let fs = 118; c.font = `700 ${fs}px "Barlow Condensed","Arial Narrow",sans-serif`; while (c.measureText(z.name).width > 720) c.font = `700 ${fs -= 4}px "Barlow Condensed","Arial Narrow",sans-serif`;
        c.fillText(z.name, 255, H * 0.42); c.font = '500 50px "Barlow Condensed","Arial Narrow",sans-serif'; c.fillStyle = '#c9dcf2'; c.fillText(z.note ?? '', 257, H * 0.70);
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.8), new THREE.MeshLambertMaterial({ map: t })); m.position.set(x, y + 2.5, -s + 0.1); m.rotation.y = -0.15; this.group.add(m);
      this.add([{ g: box(4.6, 2, 0.12), c: '#2d2118', m: xf(0, 2.5, -0.02) }, { g: box(4.7, 0.2, 0.34), c: '#f1f5fb', m: xf(0, 3.56, 0) }, { g: cyl(0.09, 0.09, 4, 8), c: '#3b2a1d', m: xf(-1.9, 1.2, -0.1) }, { g: cyl(0.09, 0.09, 4, 8), c: '#3b2a1d', m: xf(1.9, 1.2, -0.1) }], x, y, -s, -0.15); this.solid('sign', x, y, -s, -0.15, 4.7, 0.3, 3.7);
    }
    for (const [a, b] of [[80, 510], [945, 1325], [1345, 1590], [2630, 2940]]) for (let s = a; s < b; s += 30) for (const e of [-1, 1]) { const z = ZONES.findLast((q) => q.s <= s), x = centerX(s) + e * (z.half - 1); edge.push([x, this.y(x, s), -s]); }
    this.markers(edge, '#ff5a1f');
  }
  makeGates() {
    const poles = [[], []], cloth = [[], []], panels = [];
    for (const g of this.gates) for (const e of [-1, 1]) {
      const c = g.color, mid = g.x + e * (g.half + 0.375), p = { c, e, poles: [], x: mid, y: this.y(mid, g.s), z: -g.s };
      for (const o of [0, 0.75]) { const x = g.x + e * (g.half + o), y = this.y(x, g.s); p.poles.push(poles[c].length); poles[c].push([x, y, -g.s]); this.thin.push({ x, z: -g.s, h: 1.8, w: 0.11 }); }
      p.cloth = cloth[c].length; cloth[c].push([mid, p.y + 1.28, -g.s]); panels.push(p);
    }
    const fill = (geo, mat, list, thin) => { const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((p, i) => m.setMatrixAt(i, xf(...p))); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.userData.thin = thin; m.computeBoundingSphere(); this.group.add(m); return m; };
    const sets = ['#e0241b', '#1f55e0'].map((c, k) => [fill(mergeColored([{ g: cyl(0.028, 0.028, 1.9, 7), c, m: xf(0, 0.85, 0) }]), this.mat, poles[k], true), fill(mergeColored([{ g: new THREE.PlaneGeometry(0.75, 0.55), c }]), this.flag, cloth[k])]);
    for (const p of panels) {
      const [pm, cm] = sets[p.c], e = this.hinge(p.x, p.y, p.z, [...p.poles.map((i) => [pm, i]), [cm, p.cloth]]);
      for (const i of p.poles) { const q = poles[p.c][i]; this.flex.push({ x: q[0], y: q[1], z: q[2], h: 1.8, e }); }
    }
  }
  jumpFlags() {
    const g = mergeColored([{ g: cyl(0.03, 0.03, 2.4, 6), c: '#1c222a', m: xf(0, 1, 0) }, { g: box(0.7, 1.3, 0.02), c: '#ff5a1f', m: xf(0.38, 1.5, 0) }]), at = [];
    for (const j of [...ALL_JUMPS, ...MOGULS.flatMap((r) => r.jumps.map((q) => ({ ...q, cx: r.x, half: 6.2 })))]) for (const e of [-1, 1]) for (const u of [-j.len, 0]) { const x = j.cx + e * (j.half + 1.2); at.push([x, this.y(x, j.s + u), -(j.s + u), 0, e < 0 ? Math.PI : 0, 0]); }
    const m = new THREE.InstancedMesh(g, this.mat, at.length); at.forEach((p, i) => { m.setMatrixAt(i, xf(...p)); this.flex.push({ x: p[0], y: p[1], z: p[2], h: 2.2, e: this.hinge(p[0], p[1], p[2], [[m, i]]) }); }); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.computeBoundingSphere(); this.group.add(m);
  }

  /** Gateways, edge markers and jump name boards for the freestyle run: one mesh, plus one for all the lettering. */
  freestyle() {
    const parts = [], text = [], P = '#5a2a86', B = '#0f4fa8', at = (x, y, s, list) => { for (const p of list) parts.push({ ...p, m: xf(x, y, -s).multiply(p.m) }); };
    const arch = (s, w, label, c = P, x = FREE.x) => {
      const y = this.y(x, s);
      for (const e of [-1, 1]) this.solid('post', x, y - 1, -s, 0, 0.7, 0.7, 6.6, { ox: e * w });
      at(x, y, s, [...[-1, 1].map((e) => ({ g: box(0.7, 6, 0.7), c, m: xf(e * w, 2.6, 0) })), { g: box(w * 2 + 0.7, 1.5, 0.7), c, m: xf(0, 5.6, 0) }, { g: box(w * 2 + 0.9, 0.2, 0.95), c: '#f1f5fb', m: xf(0, 6.43, 0) }]);
      for (const e of [1, -1]) text.push({ label, bg: c, w: w * 1.2, h: 1.3, m: xf(x, y + 5.6, -s + e * 0.37, 0, e < 0 ? Math.PI : 0, 0) });
    };
    arch(FREE.start + 12, 7, FREE.name.toUpperCase()); arch(FREE.finish, 10, 'FINISH');
    const mk = []; for (let s = FREE.s0 + 8; s < FREE.s1; s += 20) for (const e of [-1, 1]) { const x = FREE.x + e * (FREE.half - 2); mk.push([x, this.y(x, s), -s]); } this.markers(mk, '#ff5a1f');
    // Mogul runs: gateways, course edge poles, sponsor-style fence panels at the bottom and a judges' stand looking up the hill.
    for (const r of MOGULS) {
      arch(r.start + 3, 9.4, `${r.name.toUpperCase()}  ${r.level.toUpperCase()}`, B, r.x); arch(r.finish, 9.4, 'FINISH', B, r.x);
      const ed = []; for (let s = r.start + 8; s < r.finish; s += 10) for (const e of [-1, 1]) { const x = r.x + e * 9.2; ed.push([x, this.y(x, s), -s]); } this.markers(ed, '#1f55e0');
      for (let i = 0; i < 9; i++) for (const e of [-1, 1]) { const s = r.finish - 22 + i * 3, x = r.x + e * 11.4, y = this.y(x, s), t = -Math.atan((this.y(x, s - 1.5) - this.y(x, s + 1.5)) / 3); at(x, y, s, [{ g: box(0.05, 1, 2.9), c: i % 2 ? '#f1f5fb' : B, m: xf(0, 0.5, 0, t) }]); this.solid('net', x, y, -s, 0, 0.1, 3, 1.1, { net: true }); }
      const s = r.finish + 9, x = r.x + 13.5, y = this.y(x, s); this.solid('building', x, y - 1, -s, 0, 5.2, 3.2, 6);
      at(x, y, s, [...[-2.3, 2.3].flatMap((a) => [-1.3, 1.3].map((b) => ({ g: box(0.18, 4, 0.18), c: '#5b3a24', m: xf(a, 1, b) }))), { g: box(5.2, 0.2, 3.2), c: '#6d4529', m: xf(0, 2.6, 0) }, { g: box(5.2, 0.9, 0.12), c: B, m: xf(0, 3.15, -1.55) }, { g: box(5.6, 0.18, 3.8), c: '#33231a', m: xf(0, 5.2, 0, 0.1) }, { g: box(5.5, 0.35, 3.7), c: '#eef3fa', m: xf(0, 5.42, 0, 0.1) }, ...[-2.3, 2.3].map((a) => ({ g: box(0.14, 2.5, 0.14), c: '#5b3a24', m: xf(a, 3.9, -1.3) })), ...[-1.6, -0.55, 0.5, 1.55].flatMap((a, i) => [{ g: box(0.46, 0.62, 0.28), c: ['#c8321f', '#23303f', '#1f55e0', '#e8a020'][i], m: xf(a, 3.65, -0.7) }, { g: new THREE.SphereGeometry(0.15, 10, 8), c: '#e2b38f', m: xf(a, 4.13, -0.7) }])]);
      text.push({ label: 'JUDGES', bg: B, w: 2.4, h: 0.7, m: xf(x, y + 3.15, -s - 1.62, 0, Math.PI, 0) });
    }
    for (const j of FREE_JUMPS) {
      const s = j.s - j.len - 3, x = FREE.x + (j.x < 0 ? -1 : 1) * Math.max(17.5, Math.abs(j.x) + j.half + 3), y = this.y(x, s);
      at(x, y, s, [...[-1.3, 1.3].map((o) => ({ g: cyl(0.05, 0.05, 2.6, 6), c: '#2c3642', m: xf(o, 1, 0) })), { g: box(3.1, 0.95, 0.07), c: P, m: xf(0, 2, 0) }]); this.solid('sign', x, y, -s, 0, 3.1, 0.25, 2.6);
      text.push({ label: `${j.name}  ${Math.round(j.table)} m`, w: 3, h: 0.85, m: xf(x, y + 2, -s + 0.045) });
    }
    this.add(parts, 0, 0, 0);
    const rows = [...new Set(text.map((t) => `${t.bg ?? P}|${t.label}`))], R = Math.ceil(rows.length / 2), pos = [], nor = [], uv = [], idx = [];
    const tex = canvasTexture(1024, 1024, (k, W, H) => { k.fillStyle = P; k.fillRect(0, 0, W, H); k.textAlign = 'center'; k.textBaseline = 'middle'; const h = H / R; k.font = `800 ${h * 0.55}px "Barlow Condensed","Arial Narrow",sans-serif`; rows.forEach((t, i) => { k.fillStyle = t.slice(0, 7); k.fillRect(W * 0.5 * (i % 2), h * (i >> 1), W / 2, h); k.fillStyle = '#fff'; k.fillText(t.slice(8), W * (0.25 + 0.5 * (i % 2)), h * ((i >> 1) + 0.52), W * 0.46); }); });
    for (const t of text) { const i = rows.indexOf(`${t.bg ?? P}|${t.label}`), g = new THREE.PlaneGeometry(t.w, t.h).applyMatrix4(t.m), b = pos.length / 3; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let q = 0; q < 4; q++) uv.push((i % 2 + g.attributes.uv.getX(q)) / 2, 1 - ((i >> 1) + 1 - g.attributes.uv.getY(q)) / R); idx.push(...[...g.index.array].map((q) => q + b)); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); this.group.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex })));
  }

  /** A fixed-grip quad chairlift beside the run, village to summit. */
  lift() {
    const X = 132, s0 = 40, s1 = 2925, pts = [], tw = [], gauge = 3.1;
    for (let s = s0; s <= s1; s += (s1 - s0) / 23) { const y = this.y(X, s) + 14; pts.push(new THREE.Vector3(X, y, -s)); }
    for (const p of pts) { const g = this.y(X, -p.z); tw.push([p.x, p.y, p.z, p.y - g + 1]); this.solids.push({ type: 'tower', x: p.x, y: g, z: p.z, r: 0.45, h: 14 }); }
    this.towers = pts;
    const steel = '#4f6472', parts = [{ g: cyl(0.32, 0.45, 1, 10), c: steel, m: xf(0, -0.5, 0) }], tm = new THREE.InstancedMesh(mergeColored(parts), this.mat, tw.length);
    tw.forEach((t, i) => tm.setMatrixAt(i, xf(t[0], t[1], t[2], 0, 0, 0, 1, t[3], 1))); tm.computeBoundingSphere(); this.group.add(tm);
    const arm = [{ g: box(gauge * 2 + 0.6, 0.36, 0.4), c: steel, m: xf(0, 0.1, 0) }]; for (const e of [-1, 1]) { arm.push({ g: box(0.16, 0.3, 3), c: '#2c3943', m: xf(e * gauge, 0.32, 0) }); for (let i = -2; i <= 2; i++) arm.push({ g: cyl(0.2, 0.2, 0.1, 10), c: '#1b2228', m: xf(e * gauge, 0.42, i * 0.6, 0, 0, Math.PI / 2) }); }
    const am = new THREE.InstancedMesh(mergeColored(arm), this.mat, tw.length); tw.forEach((t, i) => am.setMatrixAt(i, xf(t[0], t[1], t[2]))); am.computeBoundingSphere(); this.group.add(am);
    // Cable with a parabolic sag per span.
    const cable = (e) => { const o = []; for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 10; k++) { const t = k / 10, p = pts[i].clone().lerp(pts[i + 1], t); p.x += e * gauge; p.y += 0.62 - 4 * 2.2 * t * (1 - t); o.push(p); } o.push(pts.at(-1).clone().add(V.set(e * gauge, 0.62, 0))); return o; };
    this.cables = [cable(-1), cable(1)];
    for (const c of this.cables) { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(c), 460, 0.045, 4); const cm = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x20262c })); cm.userData.noShadow = true; this.group.add(cm); }
    const ch = [{ g: cyl(0.035, 0.035, 2.3, 6), c: '#39474f', m: xf(0, -1.15, 0) }, { g: box(2.1, 0.1, 0.55), c: '#20303f', m: xf(0, -2.75, 0) }, { g: box(2.1, 0.62, 0.08), c: '#20303f', m: xf(0, -2.4, 0.3, 0.12) }, { g: box(2.2, 0.06, 0.06), c: '#7c8b95', m: xf(0, -2.3, -0.32) }, { g: box(2.16, 0.06, 0.06), c: '#39474f', m: xf(0, -2.0, 0.28) }, { g: box(1.9, 0.07, 0.4), c: '#eef3fa', m: xf(0, -2.68, 0) }];
    this.chairN = 64; this.chairs = new THREE.InstancedMesh(mergeColored(ch), this.mat, this.chairN * 2); this.chairs.frustumCulled = false; this.chairs.userData.noShadow = true; this.group.add(this.chairs); this.chairT = 0;
    for (const s of [s0, s1]) { const y = this.y(X, s); this.add([{ g: box(9, 4.4, 11), c: '#39536b', m: xf(0, 12.8 - (s === s0 ? 0 : 0), 0) }, { g: box(9.4, 0.6, 11.4), c: '#eef3fa', m: xf(0, 15.2, 0) }, { g: box(2.2, 13, 2.2), c: '#6d7b85', m: xf(0, 5, 0) }], X, y, -s); this.solid('building', X, y, -s, 0, 2.2, 2.2, 11); }
  }
  finish() {
    const s = FINISH_S, x = centerX(s), y = this.y(x, s), p = [];
    for (const e of [-1, 1]) p.push({ g: box(1, 6.4, 1), c: '#12365c', m: xf(e * 9, 2.6, 0) });
    p.push({ g: box(19, 1.7, 1), c: '#12365c', m: xf(0, 6.2, 0) }, { g: box(19.2, 0.25, 1.3), c: '#f1f5fb', m: xf(0, 7.15, 0) });
    for (const e of [-1, 1]) this.solid('post', x, y - 1, -s, 0, 1, 1, 7, { ox: e * 9 });
    this.add(p, x, y, -s); this.banner('FINISH', x, y + 6.2, -s + 0.52, 12, 1.6, '#12365c'); this.banner('FINISH', x, y + 6.2, -s - 0.52, 12, 1.6, '#12365c', Math.PI);
    const line = canvasTexture(512, 32, (c) => { for (let i = 0; i < 64; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) % 2 ? '#c8321f' : '#fff'; c.fillRect(i * 8, j * 8, 8, 8); } });
    const lm = new THREE.Mesh(new THREE.PlaneGeometry(17, 1), new THREE.MeshLambertMaterial({ map: line, polygonOffset: true, polygonOffsetFactor: -4 })); lm.position.set(x, this.y(x, s) + 0.06, -s); lm.rotation.x = -Math.PI / 2 - Math.atan(this.y(x, s - 1) - this.y(x, s)); this.group.add(lm);
    const spots = [[-38, 2978, 13, 11, 8.4, 2, 0.5], [40, 2972, 14, 12, 8.4, 3, -0.5], [-30, 3012, 10, 9, 5.6, 4, 0.9], [27, 3014, 11, 10, 5.6, 5, -0.8], [-60, 3000, 12, 12, 8.4, 6, 0.4], [62, 3004, 12, 11, 5.6, 7, -0.4], [-6, 3042, 16, 12, 8.4, 8, 0.05], [-52, 3036, 11, 10, 5.6, 9, 0.6], [48, 3040, 12, 10, 8.4, 10, -0.5], [16, 3050, 11, 11, 5.6, 11, -0.1]];
    for (const [dx, s2, w, d, h, seed, r] of spots) { const yy = this.y(x + dx, s2) - 1.4; this.add(this.chaletParts(w, d, h, seed), x + dx, yy, -s2, r); this.solid('building', x + dx, yy, -s2, r, w + 0.3, d + 0.3, h + 1 + w * 0.34); }
    // Crowd fence and flags.
    const f = [], cols = ['#e0241b', '#ffffff', '#1f55e0', '#ffb01f'];
    for (let i = 0; i < 22; i++) for (const e of [-1, 1]) { const s2 = 2925 + i * 3, fx = e * (13 + i * 0.35), yy = this.y(x + fx, s2) - y; this.solid('net', x + fx, y + yy, -s2, 0, 0.1, 3, 1.1, { net: true }); f.push({ g: box(0.05, 1.1, 2.9), c: cols[(i >> 1) % 4], m: xf(fx, yy + 0.55, s - s2) }); if (i % 4 === 0) f.push({ g: cyl(0.04, 0.04, 6, 6), c: '#dfe6ee', m: xf(fx + e * 0.4, yy + 2.6, s - s2) }, { g: box(0.03, 1, 1.7), c: cols[(i >> 2) % 4], m: xf(fx + e * 0.4, yy + 5, s - s2 + 0.9) }); }
    this.add(f, x, y, -s);
  }
  update(dt) {
    for (const e of this.bending) {                // damped hinge springs
      e.cool -= dt; for (let i = 0; i < 3; i++) { const h = dt / 3; e.v += (-85 * e.a - 6.5 * e.v) * h; e.a += e.v * h; if (e.a > 1.4) { e.a = 1.4; e.v *= -0.25; } }
      const rest = Math.abs(e.a) < 0.004 && Math.abs(e.v) < 0.05 && e.cool <= 0; if (rest) { e.a = e.v = 0; this.bending.delete(e); }
      M1.makeRotationAxis(V.set(e.ax, 0, e.az), e.a).setPosition(e.x, e.y, e.z); M2.makeTranslation(-e.x, -e.y, -e.z); M1.multiply(M2);
      for (const p of e.parts) { p.mesh.setMatrixAt(p.i, M3.multiplyMatrices(M1, p.base)); p.mesh.instanceMatrix.needsUpdate = true; }
    }
    this.chairT = (this.chairT + dt * 2.6 / 2900) % 1;
    const n = this.cables[0].length - 1, M = new THREE.Matrix4();
    for (let i = 0; i < this.chairN; i++) for (const k of [0, 1]) {
      let t = (i / this.chairN + this.chairT) % 1; if (k) t = 1 - t; const f = t * n, a = Math.min(n - 1, Math.floor(f)), p = V.copy(this.cables[k][a]).lerp(this.cables[k][a + 1], f - a);
      M.makeRotationY(k ? 0 : Math.PI); M.setPosition(p); this.chairs.setMatrixAt(i * 2 + k, M);
    }
    this.chairs.instanceMatrix.needsUpdate = true;
  }
}
