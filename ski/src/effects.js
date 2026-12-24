// Snow spray, ski tracks, drifting flakes and the comfort vignette.
import * as THREE from '../vendor/three.module.min.js';
import { GLSL_LIGHT, FRAG_END, shared } from './gfx.js';

const quadGeo = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 1, 3, 2]); return g; };

export class Spray {
  constructor(n = 700) {
    this.n = n; this.i = 0; this.p = new Float32Array(n * 4); this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.a = new Float32Array(n);
    const g = quadGeo(); g.instanceCount = n; this.pa = new THREE.InstancedBufferAttribute(this.p, 4).setUsage(THREE.DynamicDrawUsage); this.aa = new THREE.InstancedBufferAttribute(this.a, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('inst', this.pa); g.setAttribute('al', this.aa);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uHaze: shared.uHaze },
      vertexShader: 'attribute vec4 inst; attribute float al; varying vec2 vU; varying float vA; varying vec3 vV; void main(){ vU = position.xy; vA = al; vec4 m = viewMatrix * vec4(inst.xyz, 1.0); m.xy += position.xy * inst.w; vV = inst.xyz - cameraPosition; vA *= smoothstep(0.25, 1.1, -m.z); gl_Position = al < 0.004 ? vec4(2.0) : projectionMatrix * m; }',
      fragmentShader: GLSL_LIGHT + `uniform float uHaze; varying vec2 vU; varying float vA; varying vec3 vV; void main(){ float r = dot(vU, vU); if (r > 1.0) discard; float a = (1.0 - r); a *= a * vA; float s = pow(max(dot(normalize(vV), SUN), 0.0), 4.0);
        vec3 c = SUN_COL * (0.42 + 1.1 * s) + SKY_COL * 0.75; gl_FragColor = vec4(applyHaze(c, vV, uHaze), a);${FRAG_END}}` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 20;
  }
  emit(x, y, z, vx, vy, vz, size, life, alpha) { const i = this.i = (this.i + 1) % this.n; this.p.set([x, y, z, size], i * 4); this.vel.set([vx, vy, vz], i * 3); this.life[i] = this.max[i] = life; this.a0 ??= new Float32Array(this.n); this.a0[i] = alpha; }
  burst(p, n, speed, size = 0.12, up = 1) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = Math.random() * speed; this.emit(p.x + Math.cos(a) * 0.3, p.y + 0.1, p.z + Math.sin(a) * 0.3, Math.cos(a) * r, (0.3 + Math.random()) * speed * 0.55 * up, Math.sin(a) * r, size * (0.6 + Math.random()), 0.6 + Math.random() * 0.8, 0.5); } }
  update(dt) {
    let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.a[i] = 0; continue; } any = true; this.life[i] -= dt; const v = i * 3, p = i * 4, k = Math.exp(-dt * 2.6);
      this.vel[v] *= k; this.vel[v + 2] *= k; this.vel[v + 1] = this.vel[v + 1] * k - 5.2 * dt; this.p[p] += this.vel[v] * dt; this.p[p + 1] += this.vel[v + 1] * dt; this.p[p + 2] += this.vel[v + 2] * dt; this.p[p + 3] += dt * 0.42;
      const t = Math.max(0, this.life[i] / this.max[i]); this.a[i] = this.a0[i] * t * Math.min(1, (1 - t) * 9 + 0.2);
    }
    this.mesh.visible = any; this.pa.needsUpdate = this.aa.needsUpdate = true;
  }
}

/** Two ribbons laid on the snow behind the skis. */
export class Tracks {
  constructor(T, n = 700) {
    this.T = T; this.n = n; this.k = [0, 0]; this.last = [null, null]; this.pos = new Float32Array(n * 2 * 4 * 3); this.uv = new Float32Array(n * 2 * 4 * 2); const idx = [];
    for (let q = 0; q < n * 2; q++) idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4 + 1, q * 4 + 3, q * 4 + 2);
    const g = new THREE.BufferGeometry(); this.pa = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage); this.ua = new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', this.pa); g.setAttribute('uv', this.ua); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      vertexShader: 'varying vec2 vU; varying float vD; void main(){ vU = uv; vec4 m = viewMatrix * vec4(position, 1.0); vD = -m.z; gl_Position = projectionMatrix * m; }',
      fragmentShader: `varying vec2 vU; varying float vD; void main(){ float e = 1.0 - abs(vU.x); float a = smoothstep(0.0, 0.3, e) * vU.y * (1.0 - smoothstep(30.0, 90.0, vD));
        vec3 c = mix(vec3(0.20, 0.31, 0.56), vec3(0.95, 0.85, 0.72), smoothstep(-0.1, 0.9, vU.x)); gl_FragColor = vec4(c, a * 0.55);${FRAG_END}}` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
  }
  add(ski, x, z, nx, nz, w, on) {
    const l = this.last[ski]; if (!on) { this.last[ski] = null; return; }
    if (l && Math.hypot(x - l.x, z - l.z) < 0.35) return;
    const c = { x, z, ax: x - nx * w, az: z - nz * w, bx: x + nx * w, bz: z + nz * w, f: l ? 1 : 0 };
    if (l) {
      const q = (this.k[ski]++ % this.n) + ski * this.n, y = (a, b) => Math.max(this.T.meshAt(a, b), this.T.heightAt(a, b)) + 0.012;
      this.pos.set([l.ax, y(l.ax, l.az), l.az, l.bx, y(l.bx, l.bz), l.bz, c.ax, y(c.ax, c.az), c.az, c.bx, y(c.bx, c.bz), c.bz], q * 12); this.uv.set([-1, l.f, 1, l.f, -1, 1, 1, 1], q * 8);
      this.pa.addUpdateRange(q * 12, 12); this.ua.addUpdateRange(q * 8, 8); this.pa.needsUpdate = this.ua.needsUpdate = true;
    }
    this.last[ski] = c;
  }
  cut() { this.last[0] = this.last[1] = null; }
}

/** Flakes held in a box that wraps around the viewer; streaked along the relative wind. */
export class Flakes {
  constructor(n = 1400) {
    const g = quadGeo(), a = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) a[i] = Math.random(); g.setAttribute('seed', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = 260; this.max = n; this.g = g;
    this.u = { uC: { value: new THREE.Vector3() }, uO: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector3() }, uA: { value: 0.5 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.u,
      vertexShader: `attribute vec4 seed; uniform vec3 uC, uO, uV; varying vec2 vU; varying float vA; const float B = 22.0;
        void main(){ vec3 p = mod(seed.xyz * B - uO, B) - B * 0.5 + uC; vec4 m = viewMatrix * vec4(p, 1.0); vec3 sv = mat3(viewMatrix) * uV * 0.012; float r = 0.008 + 0.013 * seed.w;
          vec2 dir = length(sv.xy) > 0.001 ? normalize(sv.xy) : vec2(0.0, 1.0); m.xyz += vec3(dir.y, -dir.x, 0.0) * position.x * r + vec3(dir, 0.0) * position.y * r + sv * position.y * 0.5;
          vU = position.xy; vA = smoothstep(0.5, 1.8, -m.z) * smoothstep(B * 0.5, B * 0.3, length(p - uC)); gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec2 vU; varying float vA; uniform float uA; void main(){ float r = dot(vU, vU); if (r > 1.0) discard; gl_FragColor = vec4(vec3(1.5, 1.45, 1.4), (1.0 - r) * vA * uA);${FRAG_END}}` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 21; this.snowing = false;
  }
  setSnowing(on) { this.snowing = on; this.g.instanceCount = on ? this.max : 260; this.u.uA.value = on ? 0.85 : 0.5; }
  update(dt, head, vel) { const f = this.snowing ? -1.5 : -0.25; this.u.uC.value.copy(head); this.u.uO.value.x += (head.x === undefined ? 0 : vel.x) * dt - 0.6 * dt; this.u.uO.value.y += (vel.y - f) * dt; this.u.uO.value.z += vel.z * dt; this.u.uV.value.set(-vel.x + 0.6, -vel.y + f, -vel.z); for (const k of ['x', 'y', 'z']) this.u.uO.value[k] %= 22000; }
}

/** Head-locked shell used for the comfort vignette and for fades. */
export class Visor {
  constructor() {
    this.u = { uR: { value: 0 }, uF: { value: 0 }, uC: { value: new THREE.Color(0xffffff) } };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(0.6, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: this.u,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uR, uF; uniform vec3 uC; varying vec3 vP; void main(){ float a = acos(clamp(-normalize(vP).z, -1.0, 1.0)); float v = smoothstep(1.15 - uR * 0.62, 1.35 - uR * 0.45, a) * step(0.01, uR); gl_FragColor = vec4(mix(vec3(0.012, 0.016, 0.026), uC, uF / max(v * (1.0 - uF) + uF, 0.001)), v * (1.0 - uF) + uF); }' }));
    this.mesh.renderOrder = 100; this.mesh.frustumCulled = false;
  }
  set(vignette, fade) { this.u.uR.value = vignette; this.u.uF.value = fade; this.mesh.visible = vignette > 0.01 || fade > 0.003; }
}
