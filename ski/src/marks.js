// Timing marks for the mogul runs: a dyed pad where each pole goes, and a ring that closes on the next one.
import * as THREE from '../vendor/three.module.min.js';
import { FRAG_END } from './gfx.js';
import { clamp, smooth } from './noise.js';

const N = 7, REACH = 0.6, UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), M = new THREE.Matrix4(), C = new THREE.Color(), V = new THREE.Vector3();
const LEFT = '#1673ff', RIGHT = '#ff6a00', RESULT = { perfect: '#19c93a', good: '#19c93a', early: '#ffc400', late: '#ffc400', missed: '#e0201b', wrong: '#e0201b' };

export class Marks {
  constructor(T) {
    this.T = T; this.n = { x: 0, y: 1, z: 0 }; this.flash = null; this.on = true; const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    // k.x: inner edge of the ring as a share of its radius (0 = solid pad). k.y: opacity.
    this.kind = new THREE.InstancedBufferAttribute(new Float32Array((N + 2) * 2), 2).setUsage(THREE.DynamicDrawUsage); g.setAttribute('k', this.kind);
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: 'attribute vec2 k; varying vec2 vP, vK; varying vec3 vC; void main(){ vP = position.xz; vK = k; vC = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vP, vK; varying vec3 vC; void main(){ float r = length(vP), w = fwidth(r) * 1.2 + 0.02, a = (1.0 - smoothstep(1.0 - w, 1.0, r)) * smoothstep(vK.x - w, vK.x + 0.001, r); gl_FragColor = vec4(vC * 1.5, a * vK.y);${FRAG_END}}` }), N + 2);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < N + 2; i++) this.mesh.setColorAt(i, C.set(LEFT)); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 5;
  }
  /** Where the pole belongs for row i, on the shoulder of its bump. */
  at(m, i, side = m.side(i)) { const x = m.run.x + m.line * m.run.C + side * REACH, s = m.run.rows[i].s; return [x, s]; }
  hit(m, e) { this.flash = { at: this.at(m, e.i, e.side), t: 0, c: RESULT[e.label] }; }
  put(k, [x, s], r, color, inner, alpha) {
    const y = this.T.sample(x, -s, this.n); V.set(this.n.x, this.n.y, this.n.z); this.mesh.setMatrixAt(k, M.compose(P.set(x, y, -s).addScaledVector(V, 0.05), Q.setFromUnitVectors(UP, V), S.set(r, r, r))); this.mesh.setColorAt(k, C.set(color)); this.kind.setXY(k, inner, alpha);
  }
  update(m, sk, dt) {
    this.mesh.visible = !!m && this.on; if (!this.mesh.visible) { this.flash = null; return; }
    const s = -sk.p.z, vs = Math.max(2, -sk.v.z), R = m.run.rows; let k = 0;
    for (let i = m.next; i < Math.min(R.length, m.next + N - 1); i++) { const a = i - m.next; this.put(k++, this.at(m, i), a ? 0.2 : 0.25, m.side(i) < 0 ? LEFT : RIGHT, 0, a ? 0.95 - a * 0.1 : 1); }
    if (m.next < R.length) { const t = (m.ideal(m.next) - s) / vs, c = clamp(t / 0.9, 0, 1); if (t < 1.1) this.put(k++, this.at(m, m.next), 0.3 + 0.75 * c, m.side(m.next) < 0 ? LEFT : RIGHT, 1 - 0.05 / (0.3 + 0.75 * c) * 1.4, 1 - smooth(0.7, 1.1, t)); }
    if (this.flash) { this.flash.t += dt; const u = this.flash.t / 0.45; if (u > 1) this.flash = null; else this.put(k++, this.flash.at, 0.34 + 0.3 * u, this.flash.c, 0.45 * u, 1 - u * u); }
    this.mesh.count = k; this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor.needsUpdate = this.kind.needsUpdate = true;
  }
}
