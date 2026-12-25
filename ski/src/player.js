// The skier you see: skis, boots, gloves and poles.
import * as THREE from '../vendor/three.module.min.js';
import { mergeColored, xf } from './gfx.js';
import { MOVES } from './tricks.js';

export const POLE = 1.16;                           // grip to tip, metres
export const COM = 0.95;                            // centre of mass above the skis; rotation in the air is about this point
const ONE = new THREE.Vector3(1, 1, 1), E = new THREE.Euler(), NONE = [0, 0, 0, 0, 0, 0];
const V = new THREE.Vector3(), F = new THREE.Vector3(), N = new THREE.Vector3(), R = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);

function skiGeometry() {
  const n = 26, L = 1.74, pos = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, z = 0.80 - t * L, e = Math.min(1, (1 - t) / 0.05), b = Math.min(1, t / 0.03);
    const w = (0.042 + 0.020 * ((t - 0.46) / 0.46) ** 2 + (t > 0.5 ? 0.004 : 0)) * Math.sqrt(1 - (1 - e) ** 2 * 0.96) * (0.75 + 0.25 * b);
    const up = 0.012 + 0.10 * Math.max(0, (t - 0.84) / 0.16) ** 1.9 + 0.02 * Math.max(0, (0.06 - t) / 0.06) ** 2, th = 0.013 - 0.007 * Math.abs(t - 0.48) * 1.8;
    pos.push(-w, up + th, z, w, up + th, z, -w, up, z, w, up, z); uv.push(0, t, 1, t, 0, t, 1, t);
    if (i) { const o = (i - 1) * 4; idx.push(o, o + 1, o + 4, o + 1, o + 5, o + 4, o + 2, o, o + 6, o, o + 4, o + 6, o + 1, o + 3, o + 5, o + 3, o + 7, o + 5); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function skiTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 1024; const x = c.getContext('2d');
  x.fillStyle = '#e8401c'; x.fillRect(0, 0, 64, 1024); x.fillStyle = '#14202e'; x.fillRect(0, 430, 64, 330); x.fillStyle = '#f6f3ea';
  x.beginPath(); x.moveTo(0, 330); x.lineTo(64, 250); x.lineTo(64, 300); x.lineTo(0, 380); x.fill(); x.beginPath(); x.moveTo(0, 80); x.lineTo(64, 0); x.lineTo(64, 26); x.lineTo(0, 106); x.fill();
  x.fillStyle = '#ffb43a'; x.fillRect(0, 780, 64, 14); x.fillRect(0, 806, 64, 6);
  x.save(); x.translate(32, 290); x.rotate(-Math.PI / 2); x.restore(); x.save(); x.translate(33, 200); x.rotate(-Math.PI / 2); x.fillStyle = '#fff'; x.font = 'italic 800 40px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('FALL LINE', 0, 0); x.restore();
  x.fillStyle = '#9aa7b3'; x.fillRect(0, 0, 3, 1024); x.fillRect(61, 0, 3, 1024);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export class PlayerModel {
  constructor() {
    this.group = new THREE.Group(); this.skis = []; this.hands = []; this.up = new THREE.Vector3(0, 1, 0); this.side = 0; this.sn = { x: 0, y: 1, z: 0 };
    const sg = skiGeometry(), sm = new THREE.MeshPhongMaterial({ map: skiTexture(), shininess: 90, specular: 0x556677, side: THREE.DoubleSide });
    const vm = new THREE.MeshLambertMaterial({ vertexColors: true });
    const boot = mergeColored([
      { g: new THREE.BoxGeometry(0.095, 0.035, 0.42), c: '#20262d', m: xf(0, 0.045, 0) }, { g: new THREE.BoxGeometry(0.105, 0.10, 0.30), c: '#f2f4f7', m: xf(0, 0.11, -0.005) }, { g: new THREE.SphereGeometry(0.056, 12, 8), c: '#f2f4f7', m: xf(0, 0.105, -0.15, 0, 0, 0, 0.95, 0.95, 1.1) },
      { g: new THREE.CylinderGeometry(0.066, 0.06, 0.24, 14), c: '#f2f4f7', m: xf(0, 0.25, 0.045, -0.24) }, { g: new THREE.CylinderGeometry(0.076, 0.070, 0.20, 14), c: '#1c2530', m: xf(0, 0.42, 0.005, -0.24) },
      { g: new THREE.CylinderGeometry(0.068, 0.086, 0.30, 18), c: '#1d3f66', m: xf(0, 0.60, -0.035, -0.24) }, { g: new THREE.SphereGeometry(0.069, 16, 10), c: '#1d3f66', m: xf(0, 0.745, -0.071) },
      ...[0.13, 0.2, 0.28, 0.34].map((y, i) => ({ g: new THREE.BoxGeometry(0.12, 0.018, 0.04), c: '#e8401c', m: xf(0, y, i < 2 ? -0.09 + i * 0.03 : -0.035 - (i - 2) * 0.015, 0.5) })), { g: new THREE.BoxGeometry(0.085, 0.04, 0.09), c: '#394653', m: xf(0, 0.04, -0.235) }, { g: new THREE.BoxGeometry(0.085, 0.055, 0.11), c: '#394653', m: xf(0, 0.045, 0.235) }]);
    for (let i = 0; i < 2; i++) { const g = new THREE.Group(); g.add(new THREE.Mesh(sg, sm), new THREE.Mesh(boot, vm)); g.matrixAutoUpdate = false; g.traverse((o) => (o.frustumCulled = false)); this.skis.push(g); this.group.add(g); }
    // Glove and pole. Local +Z runs down the shaft toward the tip, matching the WebXR grip axis.
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, cy = (r0, r1, l) => new THREE.CylinderGeometry(r0, r1, l, 22), H = Math.PI / 2;
      const parts = [{ g: cy(0.0075, 0.0055, POLE - 0.1), c: '#d9dee4', m: xf(0, 0, (POLE + 0.1) / 2, -H) }, { g: cy(0.0085, 0.0085, 0.16), c: '#e8401c', m: xf(0, 0, 0.36, -H) }, { g: cy(0.017, 0.015, 0.17), c: '#14181d', m: xf(0, 0, -0.005, -H) }, { g: new THREE.SphereGeometry(0.022, 10, 8), c: '#14181d', m: xf(0, 0, -0.093, 0, 0, 0, 1, 1, 0.6) },
        { g: cy(0.012, 0.046, 0.022), c: '#14181d', m: xf(0, 0, POLE - 0.085, -H) }, { g: cy(0.0055, 0.001, 0.05), c: '#8d99a5', m: xf(0, 0, POLE - 0.025, H) },
        { g: new THREE.SphereGeometry(0.052, 14, 10), c: '#2a3542', m: xf(s * 0.022, 0.008, 0.01, 0, 0, 0, 0.72, 1.0, 1.0) }, { g: new THREE.CapsuleGeometry(0.017, 0.05, 4, 8), c: '#2a3542', m: xf(-s * 0.018, -0.028, -0.035, 0.9, s * 0.5, 0) },
        { g: cy(0.051, 0.042, 0.10), c: '#e8401c', m: xf(s * 0.024, 0.066, 0.052, 0.76) }];
      for (let f = 0; f < 4; f++) parts.push({ g: new THREE.CapsuleGeometry(0.0145, 0.036, 4, 8), c: f % 2 ? '#2a3542' : '#33414f', m: xf(-s * 0.004, -0.036, -0.036 + f * 0.026, 0, 0, H) });
      const g = new THREE.Group(), m = new THREE.Mesh(mergeColored(parts), vm), sl = new THREE.Mesh(mergeColored([{ g: cy(0.064, 0.049, 0.44), c: '#24507f', m: xf(s * 0.034, 0.25, 0.225, 0.76) }]), vm); m.frustumCulled = sl.frustumCulled = false; g.add(m, sl); g.sleeve = sl; this.hands.push(g);
    }
  }
  /** Place the skis: on the snow under the skier, or in the air around the body, turned by `rot`. */
  update(sk, dt, rot) {
    const tr = sk.tricks, fly = tr.active && rot; if (fly) this.up.lerp(V.set(0, 1, 0), 1 - Math.exp(-dt / 0.2)).normalize();
    else {
      const k = 1 - Math.exp(-dt / (sk.grounded ? 0.05 : 0.5)); let n = sk.n;
      // In moguls the legs swing the skis around each bump and fold over it, while the body goes straight.
      if (sk.mog) { const w = sk.grounded ? sk.mog.swing(-sk.p.z) : 0; this.side += (w - this.side) * (1 - Math.exp(-dt / 0.05)); if (sk.grounded) sk.t.sample(sk.p.x + this.side, sk.p.z, n = this.sn); } else this.side = 0;
      this.up.lerp(V.set(n.x, n.y, n.z), k).normalize();
    }
    const yaw = sk.heading + (fly ? 0 : tr.revert); N.copy(this.up); F.set(Math.sin(yaw), 0, -Math.cos(yaw)); F.addScaledVector(N, -F.dot(N)).normalize(); R.crossVectors(F, N);
    const sl = Math.sin(sk.lean) * (fly ? 0 : 1), vf = sk.v.x * F.x + sk.v.z * F.z, wedge = fly ? 0 : sk.input.brake * (vf > -1 ? 1 : 0);
    const pose = fly && tr.pose ? MOVES[tr.pose] : null, w = pose ? tr.w * tr.w * (3 - 2 * tr.w) : 0;
    M.makeBasis(R, N, V.copy(F).negate()); const base = new THREE.Quaternion().setFromRotationMatrix(M);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, wd = 0.135 + 0.05 * Math.abs(sl) + wedge * 0.09, off = s * wd - sl * 0.42, ahead = s * sl * 0.12, g = this.skis[i];
      let x, y, z;
      if (fly) {
        const o = pose?.[i ? 'r' : 'l'] ?? NONE, P = R.clone().multiplyScalar(off + o[0] * w).addScaledVector(N, o[1] * w).addScaledVector(F, -o[2] * w); P.y -= COM; P.applyQuaternion(rot); x = sk.p.x + P.x; y = sk.p.y + COM + P.y; z = sk.p.z + P.z;
        Q.copy(rot).multiply(base).multiply(new THREE.Quaternion().setFromEuler(E.set(o[3] * w, o[4] * w, o[5] * w, 'YXZ')));
      } else {
        x = sk.p.x + this.side + R.x * off + F.x * ahead; z = sk.p.z + R.z * off + F.z * ahead; const ground = Math.max(sk.t.meshAt(x, z), sk.t.heightAt(x, z));
        y = sk.grounded || sk.gap < 0.3 ? ground + Math.max(0, sk.gap) + 0.012 * (1 - sk.powder) : sk.p.y + R.y * off + F.y * ahead;
        Q.copy(base).multiply(new THREE.Quaternion().setFromAxisAngle(V.set(0, 1, 0), s * wedge * 0.22)).multiply(new THREE.Quaternion().setFromAxisAngle(Z, -sk.lean * 0.72 + Math.sign(sk.slip) * Math.min(0.3, Math.abs(sk.slip)) * 0.6 - s * wedge * -0.2));
      }
      g.matrix.compose(V.set(x, y, z), Q, ONE); g.matrixWorldNeedsUpdate = true; g.pos = { x, y, z };
    }
  }
  /** World position of the place a grab reaches for, or null if this hand is free. */
  grabPoint(tr, hand, out) { const h = tr.active && tr.pose && MOVES[tr.pose].hand?.find((q) => q[0] === hand); return h ? out.set(...h[2]).applyMatrix4(this.skis[h[1]].matrix) : null; }
}
