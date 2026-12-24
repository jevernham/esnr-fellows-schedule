// Shared light, atmosphere and texture helpers. All shading is forward, single pass, with no
// post-processing, so it suits the tile-based GPUs in standalone headsets.
import * as THREE from '../vendor/three.module.min.js';
import { mulberry } from './noise.js';

export const SUN = new THREE.Vector3(-0.80, 0.385, -0.46).normalize();
export const shared = { uTime: { value: 0 }, uHaze: { value: 1 }, uLod: { value: new THREE.Vector3() } };
const g = (v) => v.toFixed(5);

export const GLSL_LIGHT = /* glsl */`
const vec3 SUN = vec3(${g(SUN.x)}, ${g(SUN.y)}, ${g(SUN.z)});
const vec3 SUN_COL = vec3(3.05, 2.28, 1.52);
const vec3 SKY_COL = vec3(0.27, 0.46, 0.86);
const vec3 BOUNCE  = vec3(0.34, 0.36, 0.42);
vec3 hazeColor(vec3 dir){
  float s = max(dot(dir, SUN), 0.0);
  return mix(vec3(0.46, 0.66, 0.98), vec3(1.25, 0.98, 0.74), pow(s, 6.0) * 0.75 + pow(s, 2.0) * 0.12);
}
vec3 applyHaze(vec3 c, vec3 v, float k){
  float d = length(v);
  float f = 1.0 - exp(-pow(d * 0.000092 * k, 1.15));
  return mix(c, hazeColor(v / max(d, 1e-3)), f);
}
vec3 enc(vec3 c){ return sqrt(clamp(c * 0.25, 0.0, 1.0)); }   // baked HDR colour, range 0..4
vec3 dec(vec3 c){ return c * c * 4.0; }
`;

export const GLSL_NOISE = /* glsl */`
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.0-15.0)+10.0);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y) * 2.0 - 1.0; }
const mat2 ROT = mat2(0.8, 0.6, -0.6, 0.8);
float fbm(vec2 p, int n){ float s = 0.0, a = 0.5; for (int i = 0; i < 10; i++) { if (i >= n) break; s += a * vnoise(p); p = ROT * p * 2.03 + 11.3; a *= 0.5; } return s; }
float ridged(vec2 p, int n){ float s = 0.0, a = 0.5, w = 1.0; for (int i = 0; i < 11; i++) { if (i >= n) break;
  float v = 1.0 - abs(vnoise(p)); v *= v; s += a * v * w; w = clamp(v * 1.6, 0.0, 1.0); p = ROT * p * 2.07 + 5.7; a *= 0.5; } return s; }
`;

// Route three's built-in fog through the same haze, so props match the terrain.
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vHazeV;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vHazeV = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vHazeV; uniform float fogDensity;\n${GLSL_LIGHT}\n#endif`;
THREE.ShaderChunk.fog_fragment = '#ifdef USE_FOG\n gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vHazeV, fogDensity);\n#endif';

export const FRAG_END = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

/** Runs full-screen shader passes, in strips so no single draw trips a mobile GPU watchdog. */
export class Baker {
  constructor(renderer) {
    this.r = renderer; this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad);
  }
  target(w, h, opt = {}) {
    return new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...opt });
  }
  async pass(target, fragment, uniforms, strips = 1, onStrip) {
    const r = this.r, mips = target.texture.generateMipmaps, auto = r.autoClear;
    const mat = new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 vUv;\n' + GLSL_LIGHT + GLSL_NOISE + fragment });
    this.quad.material = mat; r.autoClear = false; target.scissorTest = true;
    const h = Math.ceil(target.height / strips);
    for (let i = 0; i < strips; i++) {
      target.scissor.set(0, i * h, target.width, h);
      target.texture.generateMipmaps = mips && i === strips - 1;
      r.setRenderTarget(target); r.render(this.scene, this.cam); r.setRenderTarget(null);
      if (strips > 1) { r.getContext().flush(); await onStrip?.((i + 1) / strips); }
    }
    target.scissorTest = false; target.scissor.set(0, 0, target.width, target.height); target.texture.generateMipmaps = mips;
    r.autoClear = auto; mat.dispose();
  }
}

/** Tiling detail: RG = surface gradient, B = height, A = white noise. */
export function detailTexture(size = 512) {
  const h = new Float32Array(size * size), rnd = mulberry(5), G = [];
  for (let i = 0; i < 4096; i++) { const a = rnd() * 6.2832; G.push([Math.cos(a), Math.sin(a)]); }
  const layer = (per, amp, sx = 1) => {
    const f = per / size, id = (x, y) => G[(((x % per) + per) % per * 57 + (((y % per) + per) % per) * 131 + per * 17) & 4095];
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const x = i * f * sx, y = j * f, X = Math.floor(x), Y = Math.floor(y), u = x - X, v = y - Y;
      const a = id(X, Y), b = id(X + 1, Y), c = id(X, Y + 1), d = id(X + 1, Y + 1), su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      const n0 = a[0] * u + a[1] * v, n1 = b[0] * (u - 1) + b[1] * v, n2 = c[0] * u + c[1] * (v - 1), n3 = d[0] * (u - 1) + d[1] * (v - 1);
      h[j * size + i] += amp * (n0 + su * (n1 - n0) + sv * (n2 - n0 + su * (n0 - n1 - n2 + n3)));
    }
  };
  layer(4, 1); layer(8, 0.6); layer(16, 0.34); layer(32, 0.2); layer(64, 0.12); layer(128, 0.07);
  const px = new Uint8Array(size * size * 4), at = (x, y) => h[((y + size) % size) * size + (x + size) % size];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const o = (j * size + i) * 4, k = size / 34;
    px[o] = 127.5 + 127 * Math.max(-1, Math.min(1, (at(i + 1, j) - at(i - 1, j)) * k));
    px[o + 1] = 127.5 + 127 * Math.max(-1, Math.min(1, (at(i, j + 1) - at(i, j - 1)) * k));
    px[o + 2] = 127.5 + 120 * Math.max(-1, Math.min(1, at(i, j)));
    px[o + 3] = rnd() * 255;
  }
  const t = new THREE.DataTexture(px, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export function canvasTexture(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** Merge simple geometries, each with a flat colour, into one buffer. */
export function mergeColored(parts) {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.g.attributes.position.count; ni += p.g.index ? p.g.index.count : p.g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni), c = new THREE.Color();
  let v = 0, k = 0;
  for (const p of parts) {
    const ge = p.g; if (p.m) ge.applyMatrix4(p.m);
    const n = ge.attributes.position.count;
    pos.set(ge.attributes.position.array.subarray(0, n * 3), v * 3); nor.set(ge.attributes.normal.array.subarray(0, n * 3), v * 3); c.set(p.c);
    for (let i = 0; i < n; i++) c.toArray(col, (v + i) * 3);
    if (ge.index) for (let i = 0; i < ge.index.count; i++) idx[k++] = ge.index.array[i] + v; else for (let i = 0; i < n; i++) idx[k++] = i + v;
    v += n; ge.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3)); out.setIndex(new THREE.BufferAttribute(idx, 1)); return out;
}
export const xf = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
