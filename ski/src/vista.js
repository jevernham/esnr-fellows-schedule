// Everything beyond the run: surrounding ranges, valley floor and sky. Heights, light and
// colour are baked once on the GPU, so at run time each costs about one texture fetch.
import * as THREE from '../vendor/three.module.min.js';
import { NX, NS, HALF, LENGTH, profileAt } from './course.js';
import { GLSL_LIGHT, FRAG_END, shared } from './gfx.js';

const SIZE = 16000, OX = 0, OZ = -4200;            // baked square, metres
const HN = 1024;

const FAR_GLSL = /* glsl */`
uniform highp sampler2D tEdge;
float prof(float s, int c){ s = clamp(s, 0.0, ${LENGTH - 1}.0); int i = int(s); return mix(texelFetch(tEdge, ivec2(c, i), 0).r, texelFetch(tEdge, ivec2(c, i + 1), 0).r, fract(s)); }
float smax(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return max(a, b) + h * h * k * 0.25; }
float farH(vec2 p, int oct){
  float ax = abs(p.x), s = -p.y;
  float dx = max(ax - ${HALF}.0, 0.0), ds = max(max(-s, s - ${LENGTH}.0), 0.0), d = length(vec2(dx, ds));
  vec2 w = p + 260.0 * vec2(fbm(p / 1500.0, 3), fbm(p / 1500.0 + 9.0, 3));
  float r = ridged(w / 1500.0 + 3.1, oct), r2 = ridged(w / 3300.0 + vec2(7.7, 2.2), oct);
  // Our own mountain: a broad shoulder that falls away to side valleys, rising to crags behind the start.
  float own = prof(s, 2) * (1.0 - 0.80 * smoothstep(250.0, 2300.0, dx)) + smoothstep(0.0, 900.0, -s) * 260.0;
  own += (r - 0.32) * mix(120.0, 720.0, smoothstep(0.0, 1300.0, d)) * smoothstep(0.0, 600.0, d) * smoothstep(2600.0, 900.0, s + ax * 0.2);
  // Ranges around the valley.
  float rad = length(p - vec2(0.0, -2300.0));
  float rng = smoothstep(2500.0, 5600.0, rad);
  float mtn = rng * (r2 * 2500.0 + r * 420.0 * rng - 180.0) + 20.0 + 22.0 * fbm(p / 420.0, 4);
  float h = smax(own, mtn, 160.0);
  // Meet the run exactly at its edges.
  float e = prof(s, p.x < 0.0 ? 0 : 1);
  h = mix(e, h, smoothstep(0.0, 520.0, d));
  return h;
}
`;

export async function buildVista(renderer, baker, T, detail, low, tick) {
  const edge = new Float32Array(3 * NS);
  for (let s = 0; s < NS; s++) { edge[s * 3] = T.h[s * NX]; edge[s * 3 + 1] = T.h[s * NX + NX - 1]; edge[s * 3 + 2] = profileAt(s); }
  const tEdge = new THREE.DataTexture(expand(edge), 3, NS, THREE.RedFormat, THREE.FloatType); tEdge.needsUpdate = true;
  const map = `vec2 P(vec2 uv){ return vec2(${OX}.0 + (uv.x - 0.5) * ${SIZE}.0, ${OZ}.0 + (0.5 - uv.y) * ${SIZE}.0); }`;

  const hRT = baker.target(HN, HN, { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  await baker.pass(hRT, `${FAR_GLSL}${map} void main(){ gl_FragColor = vec4(farH(P(vUv), 9), 0.0, 0.0, 1.0); }`, { tEdge: { value: tEdge } }, 4, tick);
  let heights = new Float32Array(HN * HN);
  renderer.readRenderTargetPixels(hRT, 0, 0, HN, HN, heights);
  if (!heights.some((v) => v !== 0)) {              // some drivers only read back RGBA
    const rt4 = baker.target(HN, HN, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), b = new Float32Array(HN * HN * 4);
    await baker.pass(rt4, 'uniform highp sampler2D t; void main(){ gl_FragColor = vec4(texelFetch(t, ivec2(gl_FragCoord.xy), 0).r); }', { t: { value: hRT.texture } });
    renderer.readRenderTargetPixels(rt4, 0, 0, HN, HN, b); for (let i = 0; i < HN * HN; i++) heights[i] = b[i * 4]; rt4.dispose();
  }

  const CN = low ? 1024 : 4096;
  const cRT = baker.target(CN, CN, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
  await baker.pass(cRT, /* glsl */`${FAR_GLSL}${map} uniform highp sampler2D tH;
    float H(vec2 uv){ vec2 q = clamp(uv, 0.0, 0.9985) * ${HN}.0 - 0.5; ivec2 i = ivec2(floor(q)); vec2 f = fract(q);
      return mix(mix(texelFetch(tH,i,0).r, texelFetch(tH,i+ivec2(1,0),0).r, f.x), mix(texelFetch(tH,i+ivec2(0,1),0).r, texelFetch(tH,i+ivec2(1,1),0).r, f.x), f.y); }
    void main(){
      vec2 p = P(vUv); float e = ${(SIZE / CN * 1.1).toFixed(3)};
      float h = farH(p, 10), hx = farH(p + vec2(e, 0.0), 10), hz = farH(p + vec2(0.0, e), 10);
      vec3 N = normalize(vec3(h - hx, e, h - hz));
      // Sun shadows cast between peaks.
      float sh = 1.0, t = 25.0; vec2 dir = vec2(SUN.x, -SUN.z); float hl = length(dir), tn = SUN.y / hl; dir /= hl;
      float h0 = H(vUv) + 4.0;
      for (int i = 0; i < 34; i++) { float dd = h0 + t * tn - H(vUv + dir * t / ${SIZE}.0); sh = min(sh, 0.5 + dd / (t * 0.05 + 6.0) * 0.5); if (sh < 0.0) break; t *= 1.17; }
      sh = smoothstep(0.0, 1.0, sh);
      float n1 = fbm(p / 60.0, 5), n2 = fbm(p / 19.0 + 40.0, 4);
      float hold = N.y + n1 * 0.16 + n2 * 0.10;
      float rock = smoothstep(0.74, 0.60, hold);
      vec3 rk = mix(vec3(0.13, 0.115, 0.11), vec3(0.32, 0.285, 0.26), 0.5 + 0.8 * fbm(vec2(p.x + p.y, h * 2.5) / 55.0, 5));
      vec3 alb = mix(vec3(0.90, 0.925, 0.96), rk, rock);
      // Forest below tree line, broken by avalanche paths and meadows.
      float line = 1150.0 + 160.0 * fbm(p / 700.0, 3);
      float wood = smoothstep(line, line - 220.0, h) * smoothstep(0.50, 0.64, N.y) * smoothstep(-0.16, 0.06, fbm(p / 380.0 + 4.0, 5) + 0.10);
      wood *= smoothstep(20.0, 60.0, h + 30.0 * n1);
      float spk = 0.5 + 0.9 * vnoise(p / 7.5) + 0.4 * n2;
      alb = mix(alb, mix(vec3(0.045, 0.075, 0.065), vec3(0.34, 0.40, 0.42), clamp(spk - 0.35, 0.0, 1.0)), wood * 0.93);
      float ndl = max(0.0, dot(N, SUN)), ao = clamp(0.75 + 0.5 * n1 * rock, 0.4, 1.0);
      vec3 c = alb * (SUN_COL * ndl * sh + (SKY_COL * (0.62 + 0.38 * N.y)) * ao) + alb * SUN_COL * 0.07 * sh * (1.0 - rock);
      gl_FragColor = vec4(enc(c), 1.0);
    }`, { tEdge: { value: tEdge }, tH: { value: hRT.texture } }, low ? 8 : 32, tick);

  const heightAt = (x, z) => {
    const u = ((x - OX) / SIZE + 0.5) * HN - 0.5, v = (0.5 - (z - OZ) / SIZE) * HN - 0.5;
    const i = Math.max(0, Math.min(HN - 2, Math.floor(u))), k = Math.max(0, Math.min(HN - 2, Math.floor(v))), f = u - i, w = v - k, o = k * HN + i;
    return (heights[o] * (1 - f) + heights[o + 1] * f) * (1 - w) + (heights[o + HN] * (1 - f) + heights[o + HN + 1] * f) * w;
  };

  // Non-uniform grid with lines on the run's borders so the two surfaces share an edge.
  const xs = [], zs = [];
  const grow = (from, to, n, p) => Array.from({ length: n }, (_, i) => from + (to - from) * ((i + 1) / n) ** p);
  const right = grow(HALF, SIZE / 2, 92, 1.9);
  xs.push(...right.map((v) => -v).reverse(), -HALF, -HALF + 24, HALF - 24, HALF, ...right);
  zs.push(...grow(0, OZ + SIZE / 2, 44, 1.7).reverse());
  for (let s = 0; s <= LENGTH; s += 24) zs.push(-s);
  zs.push(...grow(LENGTH, -(OZ - SIZE / 2), 90, 1.6).map((v) => -v));
  const pos = [], uv = [], idx = [], W = xs.length;
  for (const z of zs) for (const x of xs) {
    const s = -z, inS = s >= 0 && s <= LENGTH; let y;
    if (inS && Math.abs(x) === HALF) y = T.h[Math.min(NS - 1, s) * NX + (x < 0 ? 0 : NX - 1)] - 0.05;
    else if (inS && Math.abs(x) < HALF) y = profileAt(s) - 14;
    else y = heightAt(x, z);
    if (Math.abs(x) < HALF && (s === 0 || s === LENGTH)) y = T.h[s * NX + Math.round(x + HALF)] - 0.3;
    pos.push(x, y, z); uv.push((x - OX) / SIZE + 0.5, 0.5 - (z - OZ) / SIZE);
  }
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < W - 1; i++) { const o = j * W + i; idx.push(o, o + 1, o + W, o + 1, o + W + 1, o + W); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { tC: { value: cRT.texture }, tD: { value: detail }, uHaze: shared.uHaze },
    vertexShader: 'varying vec2 vU; varying vec3 vW; void main(){ vU = uv; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: GLSL_LIGHT + `uniform sampler2D tC, tD; uniform float uHaze; varying vec2 vU; varying vec3 vW;
      void main(){ vec3 c = dec(texture2D(tC, vU).rgb); float d = texture2D(tD, vW.xz * 0.011).b + texture2D(tD, vW.zx * 0.0031).b; c *= 0.72 + 0.28 * d;
        gl_FragColor = vec4(applyHaze(c, vW - cameraPosition, uHaze), 1.0);${FRAG_END}}` });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 5;
  hRT.dispose(); tEdge.dispose();
  return { mesh, heightAt };
}
const expand = (a) => a;

export async function buildSky(baker, low) {
  const rt = baker.target(low ? 1024 : 2048, low ? 512 : 1024, { minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
  await baker.pass(rt, /* glsl */`void main(){
    float el = (vUv.y - 0.12) * 1.785, az = (vUv.x - 0.5) * 6.28319; vec3 d = vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
    float up = max(d.y, 0.0), s = max(dot(d, SUN), 0.0);
    vec3 c = mix(vec3(0.42, 0.62, 0.95), vec3(0.055, 0.165, 0.50), pow(up, 0.52));
    c = mix(c, hazeColor(d), exp(-up * 9.0));
    c += vec3(1.0, 0.78, 0.50) * (pow(s, 40.0) * 0.55 + pow(s, 8.0) * 0.20);
    // High cirrus sheared by wind, and a few fair-weather banks near the horizon.
    vec2 p = d.xz / (d.y + 0.22); vec2 q = vec2(p.x * 0.55 + p.y * 0.35, p.y * 2.1 - p.x * 1.3); q += 0.16 * vec2(fbm(p * 1.1, 3), fbm(p * 1.1 + 8.0, 3));
    float ci = smoothstep(0.02, 0.62, fbm(q * 1.15 + 3.0, 8) + 0.16) * smoothstep(0.02, 0.30, d.y);
    float cu = smoothstep(0.06, 0.34, fbm(vec2(az * 3.2, el * 13.0) + 0.5 * fbm(vec2(az * 6.0, el * 9.0), 4), 8) - abs(el - 0.17) * 2.6 + 0.10);
    vec3 cl = mix(vec3(0.80, 0.86, 1.0), vec3(1.5, 1.25, 1.02), 0.25 + 0.75 * pow(s, 3.0));
    c = mix(c, cl, ci * 0.5); c = mix(c, cl * 0.95, cu * 0.55);
    gl_FragColor = vec4(enc(c) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0); }`, {}, low ? 1 : 4);
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { t: { value: rt.texture }, uHaze: shared.uHaze },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: GLSL_LIGHT + `uniform sampler2D t; uniform float uHaze; varying vec3 vD; void main(){ vec3 d = normalize(vD);
      float az = atan(d.x, -d.z) / 6.28319 + 0.5; vec2 uv = vec2(az, asin(clamp(d.y, -1.0, 1.0)) / 1.785 + 0.12);
      vec3 c = dec(textureLod(t, uv, 0.0).rgb); float s = dot(d, SUN);
      c = mix(c, hazeColor(d), clamp((uHaze - 1.0) * 0.12, 0.0, 0.92));
      c += vec3(9.0, 7.4, 5.4) * smoothstep(0.99955, 0.99985, s) + vec3(1.0, 0.75, 0.5) * pow(max(s, 0.0), 900.0) * 2.5;
      gl_FragColor = vec4(c, 1.0);${FRAG_END}}` });
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(10, 3), mat); m.frustumCulled = false; m.renderOrder = 10; return m;
}
