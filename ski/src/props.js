// Man-made things: start hut, chairlift, gates, signs, finish arena and village.
import * as THREE from '../vendor/three.module.min.js';
import { ZONES, centerX, FINISH_S, JUMPS } from './course.js';
import { mulberry } from './noise.js';
import { canvasTexture, mergeColored, xf } from './gfx.js';

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), cyl = (a, b, h, n = 8) => new THREE.CylinderGeometry(a, b, h, n);
const V = new THREE.Vector3();

export class Props {
  constructor(T, gates) {
    this.group = new THREE.Group(); this.T = T; this.gates = gates;
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.flag = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true });
    this.startHut(); this.signs(); this.makeGates(); this.lift(); this.finish(); this.jumpFlags();
  }
  y(x, s) { return this.T.heightAt(x, -s); }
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
    const s = 8, x = -11; this.add(this.chaletParts(7, 6, 3, 1), x, this.y(x, s) - 1, -s, 0.35);
    const p = []; for (const e of [-1, 1]) p.push({ g: box(0.3, 4.6, 0.3), c: '#23303f', m: xf(e * 4.2, 2, 0) });
    p.push({ g: box(9, 1.1, 0.35), c: '#c8321f', m: xf(0, 4.1, 0) }, { g: box(9.1, 0.16, 0.45), c: '#f1f5fb', m: xf(0, 4.72, 0) });
    this.add(p, centerX(30), this.y(centerX(30), 30), -30);
    this.banner('START', centerX(30), this.y(centerX(30), 30) + 4.1, -29.8, 8.6, 1, '#c8321f');
    this.banner('START', centerX(30), this.y(centerX(30), 30) + 4.1, -30.2, 8.6, 1, '#c8321f', Math.PI);
    const mk = []; for (let s2 = 8; s2 < 62; s2 += 6) for (const e of [-1, 1]) { const mx = centerX(s2) + e * 17; mk.push([mx, this.y(mx, s2), -s2]); }
    this.markers(mk, '#ff5a1f');
  }
  banner(text, x, y, z, w, h, bg, ry = 0) {
    const t = canvasTexture(1024, Math.round(1024 * h / w), (c, W, H) => { c.fillStyle = bg; c.fillRect(0, 0, W, H); c.fillStyle = '#fff'; c.font = `800 ${H * 0.72}px "Barlow Condensed","Arial Narrow",sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, W / 2, H * 0.54); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: t })); m.position.set(x, y, z); m.rotation.y = ry; this.group.add(m); return m;
  }
  markers(list, color) {
    const g = mergeColored([{ g: cyl(0.035, 0.035, 2, 6), c: '#20262e', m: xf(0, 0.8, 0) }, { g: cyl(0.042, 0.042, 0.42, 6), c: color, m: xf(0, 1.66, 0) }]);
    const m = new THREE.InstancedMesh(g, this.mat, list.length); list.forEach((p, i) => m.setMatrixAt(i, xf(...p))); m.computeBoundingSphere(); this.group.add(m);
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
      this.add([{ g: box(4.6, 2, 0.12), c: '#2d2118', m: xf(0, 2.5, -0.02) }, { g: box(4.7, 0.2, 0.34), c: '#f1f5fb', m: xf(0, 3.56, 0) }, { g: cyl(0.09, 0.09, 4, 8), c: '#3b2a1d', m: xf(-1.9, 1.2, -0.1) }, { g: cyl(0.09, 0.09, 4, 8), c: '#3b2a1d', m: xf(1.9, 1.2, -0.1) }], x, y, -s, -0.15);
    }
    for (const [a, b] of [[80, 510], [945, 1325], [1345, 1590], [2630, 2940]]) for (let s = a; s < b; s += 30) for (const e of [-1, 1]) { const z = ZONES.findLast((q) => q.s <= s), x = centerX(s) + e * (z.half - 1); edge.push([x, this.y(x, s), -s]); }
    this.markers(edge, '#ff5a1f');
  }
  makeGates() {
    const poles = [[], []], post = (c) => mergeColored([{ g: cyl(0.028, 0.028, 1.9, 7), c, m: xf(0, 0.85, 0) }]), cloth = [[], []];
    for (const g of this.gates) for (const e of [-1, 1]) for (const o of [0, 0.75]) { const x = g.x + e * (g.half + o); poles[g.color].push([x, this.y(x, g.s), -g.s]); if (!o) cloth[g.color].push([g.x + e * (g.half + 0.375), this.y(g.x + e * (g.half + 0.375), g.s) + 1.28, -g.s]); }
    ['#e0241b', '#1f55e0'].forEach((c, k) => {
      const m = new THREE.InstancedMesh(post(c), this.mat, poles[k].length); poles[k].forEach((p, i) => m.setMatrixAt(i, xf(...p))); m.computeBoundingSphere(); this.group.add(m);
      const f = new THREE.InstancedMesh(mergeColored([{ g: new THREE.PlaneGeometry(0.75, 0.55), c }]), this.flag, cloth[k].length); cloth[k].forEach((p, i) => f.setMatrixAt(i, xf(...p))); f.computeBoundingSphere(); this.group.add(f);
    });
  }
  jumpFlags() {
    const g = mergeColored([{ g: cyl(0.03, 0.03, 2.4, 6), c: '#1c222a', m: xf(0, 1, 0) }, { g: box(0.7, 1.3, 0.02), c: '#ff5a1f', m: xf(0.38, 1.5, 0) }]), at = [];
    for (const j of JUMPS) for (const e of [-1, 1]) for (const u of [-j.len, 0]) { const x = j.x + centerX(j.s) + e * (j.half + 1.2); at.push([x, this.y(x, j.s + u), -(j.s + u), 0, e < 0 ? Math.PI : 0, 0]); }
    const m = new THREE.InstancedMesh(g, this.mat, at.length); at.forEach((p, i) => m.setMatrixAt(i, xf(...p))); m.computeBoundingSphere(); this.group.add(m);
  }

  /** A fixed-grip quad chairlift beside the run, village to summit. */
  lift() {
    const X = 132, s0 = 40, s1 = 2925, pts = [], tw = [], gauge = 3.1;
    for (let s = s0; s <= s1; s += (s1 - s0) / 23) { const y = this.y(X, s) + 14; pts.push(new THREE.Vector3(X, y, -s)); }
    for (const p of pts) { const g = this.y(X, -p.z); tw.push([p.x, p.y, p.z, p.y - g + 1]); }
    const steel = '#4f6472', parts = [{ g: cyl(0.32, 0.45, 1, 10), c: steel, m: xf(0, -0.5, 0) }], tm = new THREE.InstancedMesh(mergeColored(parts), this.mat, tw.length);
    tw.forEach((t, i) => tm.setMatrixAt(i, xf(t[0], t[1], t[2], 0, 0, 0, 1, t[3], 1))); tm.computeBoundingSphere(); this.group.add(tm);
    const arm = [{ g: box(gauge * 2 + 0.6, 0.36, 0.4), c: steel, m: xf(0, 0.1, 0) }]; for (const e of [-1, 1]) { arm.push({ g: box(0.16, 0.3, 3), c: '#2c3943', m: xf(e * gauge, 0.32, 0) }); for (let i = -2; i <= 2; i++) arm.push({ g: cyl(0.2, 0.2, 0.1, 10), c: '#1b2228', m: xf(e * gauge, 0.42, i * 0.6, 0, 0, Math.PI / 2) }); }
    const am = new THREE.InstancedMesh(mergeColored(arm), this.mat, tw.length); tw.forEach((t, i) => am.setMatrixAt(i, xf(t[0], t[1], t[2]))); am.computeBoundingSphere(); this.group.add(am);
    // Cable with a parabolic sag per span.
    const cable = (e) => { const o = []; for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 10; k++) { const t = k / 10, p = pts[i].clone().lerp(pts[i + 1], t); p.x += e * gauge; p.y += 0.62 - 4 * 2.2 * t * (1 - t); o.push(p); } o.push(pts.at(-1).clone().add(V.set(e * gauge, 0.62, 0))); return o; };
    this.cables = [cable(-1), cable(1)];
    for (const c of this.cables) { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(c), 460, 0.045, 4); this.group.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x20262c }))); }
    const ch = [{ g: cyl(0.035, 0.035, 2.3, 6), c: '#39474f', m: xf(0, -1.15, 0) }, { g: box(2.1, 0.1, 0.55), c: '#20303f', m: xf(0, -2.75, 0) }, { g: box(2.1, 0.62, 0.08), c: '#20303f', m: xf(0, -2.4, 0.3, 0.12) }, { g: box(2.2, 0.06, 0.06), c: '#7c8b95', m: xf(0, -2.3, -0.32) }, { g: box(2.16, 0.06, 0.06), c: '#39474f', m: xf(0, -2.0, 0.28) }, { g: box(1.9, 0.07, 0.4), c: '#eef3fa', m: xf(0, -2.68, 0) }];
    this.chairN = 64; this.chairs = new THREE.InstancedMesh(mergeColored(ch), this.mat, this.chairN * 2); this.chairs.frustumCulled = false; this.group.add(this.chairs); this.chairT = 0;
    for (const s of [s0, s1]) { const y = this.y(X, s); this.add([{ g: box(9, 4.4, 11), c: '#39536b', m: xf(0, 12.8 - (s === s0 ? 0 : 0), 0) }, { g: box(9.4, 0.6, 11.4), c: '#eef3fa', m: xf(0, 15.2, 0) }, { g: box(2.2, 13, 2.2), c: '#6d7b85', m: xf(0, 5, 0) }], X, y, -s); }
  }
  finish() {
    const s = FINISH_S, x = centerX(s), y = this.y(x, s), p = [];
    for (const e of [-1, 1]) p.push({ g: box(1, 6.4, 1), c: '#12365c', m: xf(e * 9, 2.6, 0) });
    p.push({ g: box(19, 1.7, 1), c: '#12365c', m: xf(0, 6.2, 0) }, { g: box(19.2, 0.25, 1.3), c: '#f1f5fb', m: xf(0, 7.15, 0) });
    this.add(p, x, y, -s); this.banner('FINISH', x, y + 6.2, -s + 0.52, 12, 1.6, '#12365c'); this.banner('FINISH', x, y + 6.2, -s - 0.52, 12, 1.6, '#12365c', Math.PI);
    const line = canvasTexture(512, 32, (c) => { for (let i = 0; i < 64; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) % 2 ? '#c8321f' : '#fff'; c.fillRect(i * 8, j * 8, 8, 8); } });
    const lm = new THREE.Mesh(new THREE.PlaneGeometry(17, 1), new THREE.MeshLambertMaterial({ map: line, polygonOffset: true, polygonOffsetFactor: -4 })); lm.position.set(x, this.y(x, s) + 0.06, -s); lm.rotation.x = -Math.PI / 2 - Math.atan(this.y(x, s - 1) - this.y(x, s)); this.group.add(lm);
    const spots = [[-38, 2978, 13, 11, 8.4, 2, 0.5], [40, 2972, 14, 12, 8.4, 3, -0.5], [-30, 3012, 10, 9, 5.6, 4, 0.9], [27, 3014, 11, 10, 5.6, 5, -0.8], [-60, 3000, 12, 12, 8.4, 6, 0.4], [62, 3004, 12, 11, 5.6, 7, -0.4], [-6, 3042, 16, 12, 8.4, 8, 0.05], [-52, 3036, 11, 10, 5.6, 9, 0.6], [48, 3040, 12, 10, 8.4, 10, -0.5], [16, 3050, 11, 11, 5.6, 11, -0.1]];
    for (const [dx, s2, w, d, h, seed, r] of spots) this.add(this.chaletParts(w, d, h, seed), x + dx, this.y(x + dx, s2) - 1.4, -s2, r);
    // Crowd fence and flags.
    const f = [], cols = ['#e0241b', '#ffffff', '#1f55e0', '#ffb01f'];
    for (let i = 0; i < 22; i++) for (const e of [-1, 1]) { const s2 = 2925 + i * 3, fx = e * (13 + i * 0.35), yy = this.y(x + fx, s2) - y; f.push({ g: box(0.05, 1.1, 2.9), c: cols[(i >> 1) % 4], m: xf(fx, yy + 0.55, s - s2) }); if (i % 4 === 0) f.push({ g: cyl(0.04, 0.04, 6, 6), c: '#dfe6ee', m: xf(fx + e * 0.4, yy + 2.6, s - s2) }, { g: box(0.03, 1, 1.7), c: cols[(i >> 2) % 4], m: xf(fx + e * 0.4, yy + 5, s - s2 + 0.9) }); }
    this.add(f, x, y, -s);
  }
  update(dt) {
    this.chairT = (this.chairT + dt * 2.6 / 2900) % 1;
    const n = this.cables[0].length - 1, M = new THREE.Matrix4();
    for (let i = 0; i < this.chairN; i++) for (const k of [0, 1]) {
      let t = (i / this.chairN + this.chairT) % 1; if (k) t = 1 - t; const f = t * n, a = Math.min(n - 1, Math.floor(f)), p = V.copy(this.cables[k][a]).lerp(this.cables[k][a + 1], f - a);
      M.makeRotationY(k ? 0 : Math.PI); M.setPosition(p); this.chairs.setMatrixAt(i * 2 + k, M);
    }
    this.chairs.instanceMatrix.needsUpdate = true;
  }
}
