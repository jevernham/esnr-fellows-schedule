// Conifers and rocks. Three levels of detail: branch-card trees nearby, lighter trees in the
// mid field, and camera-facing impostors baked from the full model beyond that.
import * as THREE from '../vendor/three.module.min.js';
import { mulberry, noise } from './noise.js';
import { LENGTH, HALF } from './course.js';
import { GLSL_LIGHT, FRAG_END, SUN, shared, canvasTexture } from './gfx.js';

const REF = 12;                                    // model height in metres

/** A spruce bough seen from above: twigs, needles, and settled snow. Root at the bottom edge. */
function boughTexture() {
  const S = 512, rnd = mulberry(31), t = canvasTexture(S, S, (c) => {
    c.lineCap = 'round';
    const twigs = [];
    for (let i = 0; i < 15; i++) { const y = 0.97 - i * 0.058, l = 0.44 * Math.pow(1 - i / 16.5, 0.75) * (0.85 + rnd() * 0.3); for (const s of [-1, 1]) twigs.push([0.5, y, 0.5 + s * l, y - l * (0.55 + rnd() * 0.25)]); }
    twigs.push([0.5, 1, 0.5, 0.04]);
    const needles = (x0, y0, x1, y1, n, len, dark) => {
      const a = Math.atan2(y1 - y0, x1 - x0);
      for (let i = 0; i < n; i++) {
        const t = i / n, x = (x0 + (x1 - x0) * t) * S, y = (y0 + (y1 - y0) * t) * S;
        for (const s of [-1, 1]) {
          const b = a + s * (0.65 + rnd() * 0.5), l = len * (0.7 + rnd() * 0.6) * (1 - t * 0.45), v = dark + rnd() * 26;
          c.strokeStyle = `rgb(${v * 0.55 | 0},${v * 1.02 | 0},${v * 0.74 | 0})`; c.lineWidth = 2.6; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); c.stroke();
        }
      }
    };
    for (const w of twigs) { c.strokeStyle = '#3a2c22'; c.lineWidth = 5; c.beginPath(); c.moveTo(w[0] * S, w[1] * S); c.lineTo(w[2] * S, w[3] * S); c.stroke(); }
    for (const w of twigs) needles(...w, 44, 26, 38);
    for (const w of twigs) needles(...w, 30, 18, 62);
    // Snow lies along the twigs in soft lumps, shaded cool underneath.
    for (const pass of [0, 1]) for (const w of twigs) for (let i = 1; i < 15; i++) {
      const t = i / 15 * 0.93, x = (w[0] + (w[2] - w[0]) * t) * S, y = (w[1] + (w[3] - w[1]) * t) * S;
      if (noise(x / 60 + 3, y / 60) < -0.28) continue;
      const r = (15 - 8 * t) * (0.65 + 0.7 * rnd());
      c.fillStyle = pass ? `rgba(${244 + rnd() * 11 | 0},${248 + rnd() * 7 | 0},255,.95)` : 'rgba(150,176,214,.9)';
      c.beginPath(); c.ellipse(x + (pass ? -1.5 : 2.5), y + (pass ? -2 : 4), r, r * 0.72, rnd() * 3, 0, 7); c.fill();
    }
  });
  // Fill transparent texels with needle colour so mipmaps do not get dark halos.
  const c = t.image, im = c.getContext('2d').getImageData(0, 0, S, S), d = im.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 24) { d[i] = 52; d[i + 1] = 74; d[i + 2] = 66; }
  const out = new THREE.DataTexture(new Uint8Array(d.buffer), S, S); out.colorSpace = THREE.SRGBColorSpace; out.flipY = false;
  out.generateMipmaps = true; out.minFilter = THREE.LinearMipmapLinearFilter; out.magFilter = THREE.LinearFilter; out.anisotropy = 4; out.needsUpdate = true; t.dispose(); return out;
}

function treeGeometry(seed, slim, lod) {
  const rnd = mulberry(seed), P = [], N = [], U = [], A = [], I = [];
  const vert = (x, y, z, nx, ny, nz, u, v, ao) => { const l = 1 / Math.hypot(nx, ny, nz); P.push(x, y, z); N.push(nx * l, ny * l, nz * l); U.push(u, v); A.push(ao); return A.length - 1; };
  const radius = (h) => (slim ? 1.85 : 2.4) * Math.pow(1 - h, 0.82) * (1 - 0.22 * Math.exp(-h * 14)) + 0.12;
  const levels = lod ? 11 : 19, base = 0.07;
  // Trunk and a dark core that stops light leaking through the crown. u < 0 marks bark.
  const cone = (r0, y0, r1, y1, n, ao, u) => { const b = A.length; for (let i = 0; i <= n; i++) { const a = i / n * 6.2832, c = Math.cos(a), s = Math.sin(a); vert(c * r0, y0, s * r0, c, 0.2, s, u < -1.5 ? u - i * 0.55 : u, 0, ao); vert(c * r1, y1, s * r1, c, 0.2, s, u < -1.5 ? u - i * 0.55 : u, u < -1.5 ? 4.3 : 1, ao * 0.9); if (i) { const q = b + (i - 1) * 2; I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } } };
  cone(0.22, -0.6, 0.12, REF * 0.35, lod ? 4 : 6, 0.7, -1);
  cone(radius(0.1) * 0.36, REF * 0.10, 0.02, REF * 0.93, lod ? 5 : 7, 0.42, -2);
  for (let l = 0; l < levels; l++) {
    const h = base + (1 - base) * (1 - Math.pow(1 - l / levels, 1.45)), y = h * REF, R = radius(h), n = Math.max(3, Math.round((lod ? 4.6 : 7) * (0.45 + 0.6 * (1 - h)))), off = rnd() * 6.28;
    for (let i = 0; i < n; i++) {
      const a = off + (i + (rnd() - 0.5) * 0.5) / n * 6.2832, c = Math.cos(a), s = Math.sin(a), len = R * (0.85 + rnd() * 0.32);
      const w = len * (lod ? 0.72 : 0.52) + 0.14, droop = (0.34 + 0.34 * (1 - h)) * (0.75 + rnd() * 0.5), lift = 0.16 * len, segs = lod ? 1 : 2, b = A.length;
      for (let k = 0; k <= segs; k++) {
        const t = k / segs, r = 0.04 + len * t, yy = y + lift * Math.sin(t * 2.2) - droop * len * t * t * 1.25 - (k ? 0.03 : 0), ww = w * (k === 0 ? 0.8 : 1), ao = 0.42 + 0.62 * t;
        for (const e of [-1, 1]) vert(c * r - s * ww * e, yy - Math.abs(e) * 0.12 * w * (0.6 + t), s * r + c * ww * e, c * 0.55 - s * e * 0.35, 0.95, s * 0.55 + c * e * 0.35, 0.5 + e * 0.5, 1 - t, ao);
        if (k) { const q = b + (k - 1) * 2; I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
      }
    }
  }
  const b = A.length, tw = 0.5;                    // leader at the top
  for (const [dx, dz] of [[1, 0], [0, 1]]) { const o = A.length; for (const [e, t] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) vert(dx * e * tw, REF * (0.9 + 0.12 * t), dz * e * tw, dx * e, 0.8, dz * e, 0.5 + e * 0.5, 1 - t, 1); I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('ao', new THREE.Float32BufferAttribute(A, 1)); g.setIndex(I); return g;
}

// Levels cross over without a gap: the incoming one dissolves in fully before the outgoing one dissolves out.
const FADE = /* glsl */`
uniform vec3 uLod;                                 // eye x, outer radius, eye z
/** Behind the skier the middle level gives way sooner. */
float outerR(vec2 p){ return mix(uLod.y, uLod.y * 0.42, smoothstep(0.0, 40.0, p.y - uLod.z)); }
float fadeIn(float d, float e, float w){ return smoothstep(e - w, e - w * 0.5, d); }
float fadeOut(float d, float e, float w){ return 1.0 - smoothstep(e - w * 0.5, e, d); }
`;
const DISSOLVE = `float dissolve(float f){ float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); return clamp((f * 1.4 - 0.2 - n) * 5.0 + 0.5, 0.0, 1.0); }`;
export const BAND0 = 9, LIST_MARGIN = 4.5;

const TREE_LIGHT = /* glsl */`
vec3 treeColor(vec4 tx, vec3 N, float ao, float u, float v, float tint, float hgt){
  vec3 alb = tx.rgb; float snow = smoothstep(0.30, 0.62, alb.b);
  if (u < -1.5) { alb = mix(vec3(0.030, 0.045, 0.038), alb, 0.55); snow *= 0.4; } else if (u < -0.5) { alb = vec3(0.13, 0.095, 0.075); snow = 0.0; }
  alb = mix(alb * mix(vec3(0.75, 0.9, 0.85), vec3(1.25, 1.1, 0.85), tint), alb, snow);
  float w = mix(0.35, 0.5, snow), d = max(0.0, (dot(N, SUN) + w) / (1.0 + w));
  float gnd = smoothstep(0.0, 0.35, hgt) * 0.35 + 0.65;
  vec3 c = alb * (SUN_COL * d * d * mix(0.55, 1.0, ao) * gnd + (SKY_COL * (0.7 + 0.3 * N.y) + BOUNCE * 0.25) * ao);
  return c;
}`;

function treeMaterial(tex, bake, lod = 0) {
  return new THREE.ShaderMaterial({ side: THREE.DoubleSide, alphaToCoverage: !bake, toneMapped: !bake,
    uniforms: { t: { value: tex }, uHaze: shared.uHaze, uTime: shared.uTime, uLod: shared.uLod },
    vertexShader: FADE + /* glsl */`varying float vF; attribute float ao; varying vec3 vN, vV; varying vec2 vU; varying vec3 vA; uniform float uTime;
      #ifdef USE_INSTANCING
      attribute float tint;
      #else
      const float tint = 0.5;
      #endif
      void main(){ mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix;
        #endif
        vec3 p = position; float sway = (p.y / ${REF}.0); sway *= sway; p.xz += sway * 0.10 * vec2(sin(uTime * 1.1 + m[3].x), cos(uTime * 0.9 + m[3].z)) + (uv.x >= 0.0 ? 0.012 * sin(uTime * 3.1 + position.x * 5.0 + position.z * 4.0) : 0.0);
        vec4 w = m * vec4(p, 1.0); vN = normalize(mat3(m) * normal); vU = uv; vA = vec3(ao, tint, position.y / ${REF}.0); vV = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; vF = 1.0;
        #ifdef USE_INSTANCING
        vec2 c = m[3].xz; float ds = distance(c, uLod.xz), R1 = outerR(c), R0 = uLod.y * 0.35;
        vF = ${lod ? 'fadeIn(ds, R0, 9.0) * fadeOut(ds, R1, 22.0)' : 'fadeOut(ds, R0, 9.0)'};
        if (vF <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        #endif
      }`,
    fragmentShader: GLSL_LIGHT + TREE_LIGHT + DISSOLVE + /* glsl */`varying float vF; uniform sampler2D t; uniform float uHaze; varying vec3 vN, vV, vA; varying vec2 vU;
      void main(){ vec4 tx = texture2D(t, vec2(vU.x < -1.5 ? abs(fract(vU.x) * 2.0 - 1.0) * 0.6 + 0.2 : clamp(vU.x, 0.0, 1.0), vU.x < -1.5 ? abs(fract(vU.y) * 2.0 - 1.0) * 0.6 + 0.25 : vU.y)); float a = 1.0;
        if (vU.x >= 0.0) { a = (tx.a - 0.42) / max(fwidth(tx.a), 0.0001) + 0.5; } if (vF < 1.0) a = min(a, 1.0) * dissolve(vF); if (a < 0.06) discard;
        vec3 c = treeColor(tx, normalize(vN), vA.x, vU.x, vU.y, vA.y, vA.z);
        ${bake ? 'gl_FragColor = vec4(enc(c), 1.0); }' : `gl_FragColor = vec4(applyHaze(c, vV, uHaze), clamp(a, 0.0, 1.0));${FRAG_END}}`}` });
}

/** Render each full model once, side on, into an impostor atlas. */
function bakeImpostors(renderer, geos, mat) {
  const W = 256, H = 512, n = geos.length;
  const rt = new THREE.WebGLRenderTarget(W * n, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4, anisotropy: 2 });
  const cam = new THREE.OrthographicCamera(-3.2, 3.2, 12.6, -0.2, 0.1, 50); cam.position.set(0, 3, 20); cam.lookAt(0, 0, 0); cam.position.set(0, 0, 20); cam.rotation.set(0, 0, 0);
  const sc = new THREE.Scene(), m = new THREE.Mesh(undefined, mat); m.frustumCulled = false; sc.add(m);
  const old = renderer.getClearColor(new THREE.Color()), oa = renderer.getClearAlpha(), auto = renderer.autoClear;
  rt.texture.generateMipmaps = false; renderer.setRenderTarget(rt); renderer.setClearColor(0x4a5a58, 0); renderer.clear(); renderer.autoClear = false;
  geos.forEach((g, i) => { m.geometry = g; rt.viewport.set(i * W, 0, W, H); if (i === n - 1) rt.texture.generateMipmaps = true; renderer.setRenderTarget(rt); renderer.render(sc, cam); });
  renderer.setRenderTarget(null); renderer.setClearColor(old, oa); renderer.autoClear = auto; rt.viewport.set(0, 0, W * n, H);
  return rt.texture;
}

function impostorMaterial(tex, n) {
  return new THREE.ShaderMaterial({ alphaToCoverage: true, uniforms: { t: { value: tex }, uLod: shared.uLod, uHaze: shared.uHaze },
    vertexShader: FADE + /* glsl */`varying float vF; attribute vec4 inst; attribute vec2 info; varying vec2 vU; varying vec3 vV; varying float vT;
      void main(){ vec3 b = inst.xyz; float s = inst.w / ${REF}.0; vec2 d = b.xz - cameraPosition.xz; vec2 r = normalize(vec2(-d.y, d.x));
        vec3 w = b + vec3(r.x, 0.0, r.y) * position.x * 3.2 * s * (info.y > 0.5 ? 1.0 : -1.0); w.y += (position.y * 12.8 - 0.2) * s;
        vV = w - cameraPosition; vT = fract(info.y * 7.31); vU = vec2((position.x * 0.5 + 0.5 + info.x) / ${n}.0, position.y);
        vF = fadeIn(distance(b.xz, uLod.xz), outerR(b.xz), 22.0); gl_Position = vF <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
    fragmentShader: GLSL_LIGHT + DISSOLVE + /* glsl */`varying float vF; uniform sampler2D t; uniform float uHaze; varying vec2 vU; varying vec3 vV; varying float vT;
      void main(){ vec4 c = texture2D(t, vU); float a = (c.a - 0.34) / max(fwidth(c.a), 0.001) + 0.5; if (vF < 1.0) a = min(a, 1.0) * dissolve(vF); if (a < 0.06) discard;
        vec3 k = dec(c.rgb / max(c.a, 0.25)) * mix(0.82, 1.08, vT); gl_FragColor = vec4(applyHaze(k, vV, uHaze), clamp(a, 0.0, 1.0));${FRAG_END}}`, side: THREE.DoubleSide });
}

function smoothNormals(g) {
  const p = g.attributes.position, n = g.attributes.normal, sum = new Map(), key = (i) => `${Math.round(p.getX(i) * 500)},${Math.round(p.getY(i) * 500)},${Math.round(p.getZ(i) * 500)}`;
  for (let i = 0; i < p.count; i++) { const k = key(i), s = sum.get(k) ?? [0, 0, 0]; s[0] += n.getX(i); s[1] += n.getY(i); s[2] += n.getZ(i); sum.set(k, s); }
  for (let i = 0; i < p.count; i++) { const s = sum.get(key(i)), l = Math.hypot(...s) || 1; n.setXYZ(i, s[0] / l, s[1] / l, s[2] / l); }
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S3 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

export class Forest {
  constructor(renderer, trees, rocks, detail, vista) {
    this.group = new THREE.Group(); this.trees = trees; this.quality = this.q = 1; this.last = new THREE.Vector3(1e9, 0, 0);
    const tex = boughTexture(), geos = [treeGeometry(11, true, 0), treeGeometry(23, false, 0)], mids = [treeGeometry(11, true, 1), treeGeometry(23, false, 1)];
    this.stats = geos.concat(mids).map((g) => g.index.count / 3);
    const mats = [treeMaterial(tex, false, 0), treeMaterial(tex, false, 1)], bakeMat = treeMaterial(tex, true);
    const atlas = bakeImpostors(renderer, geos, bakeMat); bakeMat.dispose(); this.atlas = atlas;
    this.pools = [...geos, ...mids].map((g, i) => {
      const max = i < 2 ? 260 : 1100, m = new THREE.InstancedMesh(g, mats[i < 2 ? 0 : 1], max); m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.tint = new THREE.InstancedBufferAttribute(new Float32Array(max), 1); g.setAttribute('tint', m.tint); m.renderOrder = i < 2 ? 1 : 2; this.group.add(m); return m;
    });
    // Bucket along the course for fast LOD queries.
    this.buckets = Array.from({ length: Math.ceil(LENGTH / 32) }, () => []);
    for (const t of trees) this.buckets[Math.floor(-t.z / 32)].push(t);

    // Impostors, in strips for culling. Trees outside the run extend the forest out to the vista mesh.
    const rnd = mulberry(77), extra = [];
    for (let i = 0; i < 15000; i++) {
      const side = rnd() < 0.5 ? -1 : 1, x = side * (HALF + 2 + 620 * Math.pow(rnd(), 1.5)), z = -(-60 + rnd() * (LENGTH + 160));
      if (noise(x / 90 + 3, z / 90) + noise(x / 31, z / 31) * 0.5 < -0.12) continue;
      const y = vista.heightAt(x, z), sl = Math.hypot(vista.heightAt(x + 8, z) - y, vista.heightAt(x, z + 8) - y) / 8; if (sl > 0.95 || y > 1300) continue;
      extra.push({ x, y: y - 0.8, z, h: 8 + rnd() * 13, kind: rnd() > 0.5 ? 1 : 0, tint: rnd() });
    }
    const quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); quad.setIndex([0, 1, 2, 1, 3, 2]);
    const im = impostorMaterial(atlas, 2), step = 192, all = trees.concat(extra), strips = new Map();
    for (const t of all) { const k = Math.floor(-t.z / step) * 2 + (t.x > 0 ? 1 : 0); let a = strips.get(k); if (!a) strips.set(k, a = []); a.push(t); }
    for (const list of strips.values()) {
      const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.instanceCount = list.length;
      const a = new Float32Array(list.length * 4), b = new Float32Array(list.length * 2), box = new THREE.Box3();
      list.forEach((t, i) => { a.set([t.x, t.y, t.z, t.h], i * 4); b.set([t.kind, t.tint], i * 2); box.expandByPoint(V.set(t.x - 5, t.y, t.z - 5)); box.expandByPoint(V.set(t.x + 5, t.y + t.h, t.z + 5)); });
      g.setAttribute('inst', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('info', new THREE.InstancedBufferAttribute(b, 2));
      g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, im); m.matrixAutoUpdate = false; m.renderOrder = 3; this.group.add(m);
    }
    this.addRocks(rocks, detail);
  }

  /** Every frame: move the fade rings with the eye, and ease toward the target quality. */
  track(x, z, dt) { this.q += Math.max(-dt * 0.12, Math.min(dt * 0.12, this.quality - this.q)); shared.uLod.value.set(x, 120 * this.q, z); }
  /** A few times a second: refill the instance lists, with enough margin to cover travel in between. */
  update(x, z) {
    const R1 = shared.uLod.value.y || 120, R0 = R1 * 0.35, m = LIST_MARGIN;
    if (Math.hypot(x - this.last.x, z - this.last.z) < 1.5 && Math.abs(R1 - this.last.y) < 2) return; this.last.set(x, R1, z);
    const n = [0, 0, 0, 0], b0 = Math.max(0, Math.floor((-z - R1 - m) / 32)), b1 = Math.min(this.buckets.length - 1, Math.floor((-z + R1 + m) / 32));
    const put = (t, p) => {
      const pool = this.pools[p], i = n[p]; if (i >= pool.instanceMatrix.count) return; n[p]++;
      const s = t.h / REF; M.compose(V.set(t.x, t.y - 0.12, t.z), Q.setFromAxisAngle(UP, t.rot), S3.set(s, s, s)); M.toArray(pool.instanceMatrix.array, i * 16); pool.tint.array[i] = t.tint;
    };
    for (let b = b0; b <= b1; b++) for (const t of this.buckets[b]) {
      const d = Math.hypot(t.x - x, t.z - z), back = Math.max(0, Math.min(1, (t.z - z - m) / 40)), outer = R1 * (1 - 0.58 * back * back * (3 - 2 * back)) + m;
      if (d < R0 + m) put(t, t.kind); if (d > R0 - BAND0 - m && d < outer) put(t, 2 + t.kind);
    }
    this.pools.forEach((o, i) => { o.count = n[i]; o.instanceMatrix.clearUpdateRanges(); o.instanceMatrix.addUpdateRange(0, n[i] * 16); o.instanceMatrix.needsUpdate = true; o.tint.needsUpdate = true; });
  }

  addRocks(rocks, detail) {
    const mat = new THREE.ShaderMaterial({ uniforms: { tD: { value: detail }, uHaze: shared.uHaze },
      vertexShader: 'varying vec3 vN, vW; void main(){ mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(m) * normal); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: GLSL_LIGHT + /* glsl */`uniform sampler2D tD; uniform float uHaze; varying vec3 vN, vW; void main(){
        vec4 a = texture2D(tD, vW.xz * 0.31 + vW.y * 0.17), b = texture2D(tD, vec2(vW.x + vW.z, vW.y * 1.7) * 0.12);
        vec3 N = normalize(vN + vec3(a.x - 0.5, 0.0, a.y - 0.5) * 0.9);
        float snow = smoothstep(0.55, 0.72, vN.y + (a.z - 0.5) * 0.5);
        vec3 alb = mix(mix(vec3(0.10, 0.092, 0.09), vec3(0.36, 0.32, 0.29), b.z * a.z * 1.6), vec3(0.93, 0.945, 0.965), snow);
        vec3 c = alb * (SUN_COL * max(0.0, dot(mix(N, vN, snow * 0.6), SUN)) + SKY_COL * (0.55 + 0.45 * N.y) + BOUNCE * 0.3);
        gl_FragColor = vec4(applyHaze(c, vW - cameraPosition, uHaze), 1.0);${FRAG_END}}` });
    for (let k = 0; k < 3; k++) {
      const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        V.fromBufferAttribute(p, i); let r = 0.82 + 0.3 * noise(V.x * 1.3 + k * 9, V.y * 1.3 + V.z * 1.7) + 0.12 * noise(V.x * 4 + V.z * 3, V.y * 4 + k);
        for (const [a, b, c, d] of [[0.8, 0.3, 0.5, 0.7], [-0.6, 0.5, 0.6, 0.72], [0.1, 0.4, -0.9, 0.68], [-0.7, 0.1, -0.7, 0.74]]) { const q = (V.x * a + V.y * b + V.z * c) * r; if (q > d) r *= d / q; }  // cleaved faces
        p.setXYZ(i, V.x * r * 1.15, V.y * r * 0.85, V.z * r);
      }
      g.computeVertexNormals(); smoothNormals(g);
      const list = rocks.filter((r) => r.kind === k), m = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((r, i) => m.setMatrixAt(i, M.compose(V.set(r.x, r.y + r.r * 0.3, r.z), Q.setFromAxisAngle(UP, r.rot), S3.set(r.r, r.r, r.r)))); m.computeBoundingSphere(); this.group.add(m);
    }
  }
}
export { SUN };
