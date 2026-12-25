// The run itself: chunked heightfield geometry plus baked normal and shadow maps.
import * as THREE from '../vendor/three.module.min.js';
import { NX, NS, HALF, LENGTH, WIDTH, ZONES, centerX, ALL_JUMPS } from './course.js';
import { MOGULS, PW, PL, PSTEP, PNX, PNS, rowPhase } from './moguls.js';
import { mulberry } from './noise.js';
import { SHADOW_GLSL } from './shadow.js';
import { GLSL_LIGHT, GLSL_NOISE, FRAG_END, SUN, shared } from './gfx.js';

const CH = 96, CX = WIDTH / CH, CZ = LENGTH / CH, LODS = [1, 2, 4, 8];

/** Shadow silhouettes of every tree, draped down-sun over the terrain. */
function shadowGeometry(T, trees, rocks, thin) {
  const SEG = 7, all = trees.length + rocks.length + thin.length, nv = all * (SEG + 1) * 2;
  const pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 4), idx = new Uint32Array(all * SEG * 6);
  const hl = Math.hypot(SUN.x, SUN.z), sx = -SUN.x / hl, sz = -SUN.z / hl, tan = SUN.y / hl;
  const H = T.h, hAt = (x, z) => { const i = Math.max(0, Math.min(NX - 1, Math.round(x + HALF))), k = Math.max(0, Math.min(NS - 1, Math.round(-z))); return H[k * NX + i]; };
  let v = 0, q = 0;
  const strip = (o, height, width, rock) => {
    const y0 = hAt(o.x, o.z), base = v; let d = 0;
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG, y = y0 + t * height;
      for (let k = 0; k < 26 && y - d * tan > hAt(o.x + sx * d, o.z + sz * d); k++) d += Math.max(0.5, (y - d * tan - hAt(o.x + sx * d, o.z + sz * d)) * 0.7);
      const real = rock === 2 ? width + d * 0.012 : rock ? width * (1 - t * 0.55) : width * (1 - t) + 0.25, w = rock === 1 ? real : Math.max(real, 0.75),   // below about a texel, fade instead of thinning
        cx = o.x + sx * d, cz = o.z + sz * d;
      for (const e of [-1, 1]) {
        pos[v * 3] = (cx - sz * w * e) / HALF; pos[v * 3 + 1] = -cz / LENGTH * 2 - 1; pos[v * 3 + 2] = 0;
        uv[v * 4] = e; uv[v * 4 + 1] = rock === 2 ? -2 : rock ? -t : t * height; uv[v * 4 + 2] = Math.min(0.75, 0.16 + d * 0.012); uv[v * 4 + 3] = real / w; v++;
      }
      if (i) { const a = base + (i - 1) * 2; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], q); q += 6; }
    }
  };
  for (const t of trees) strip(t, t.h, t.h * (t.kind ? 0.2 : 0.155), false);
  for (const r of rocks) strip(r, r.r * 1.1, r.r * 1.05, 1);
  for (const p of thin) strip(p, p.h, p.w, 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('sh', new THREE.BufferAttribute(uv, 4)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Old tracks left by other skiers, as soft serpentine ribbons in the bake. */
function trackGeometry() {
  const pos = [], uv = [], idx = [], r = mulberry(88);
  const lane = (s0, s1, off, amp, len, ph) => {
    for (const ski of [-0.32, 0.32]) {
      let prev = null; const base = pos.length / 3; let n = 0;
      for (let s = s0; s <= s1; s += 1.5) {
        const x = centerX(s) * 1 + off + amp * Math.sin((s + ph) / len) + ski, w = 0.24;
        pos.push((x - w) / HALF, s / LENGTH * 2 - 1, 0, (x + w) / HALF, s / LENGTH * 2 - 1, 0);
        const f = Math.min(1, (s - s0) / 20, (s1 - s) / 20); uv.push(-1, 0, f, 1, 0, f);
        if (n++) { const a = base + (n - 2) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
    }
  };
  for (let i = 0; i < 13; i++) lane(1612 + r() * 20, 1900 + r() * 60, (r() - 0.5) * 130, 2.5 + r() * 2.5, 5 + r() * 3, r() * 50);
  for (let i = 0; i < 8; i++) lane(530 + r() * 60, 780 + r() * 140, (r() - 0.5) * 70, 2 + r() * 3, 7 + r() * 5, r() * 50);
  for (let i = 0; i < 12; i++) { const s = 90 + r() * 200; lane(s, s + 160 + r() * 100, (r() - 0.5) * 80, 3 + r() * 5, 9 + r() * 7, r() * 50); }
  for (let i = 0; i < 7; i++) lane(2640 + r() * 40, 2760, (r() - 0.5) * 60, 4 + r() * 4, 11 + r() * 6, r() * 50);
  for (let i = 0; i < 5; i++) lane(1340, 1600, (r() - 0.5) * 40, 2, 5, r() * 50);
  // Ruts worn between the columns of moguls: the lines to ski.
  for (const run of MOGULS) for (let j = -2; j <= 2; j++) for (const ski of [-0.13, 0.13]) {
    if (Math.abs(j * run.C) > 5.6) continue; let n = 0; const base = pos.length / 3;
    for (let s = run.start + 4; s < run.finish + 6; s += 0.4) {
      const { ph, env } = rowPhase(run, s), x = run.x + j * run.C + env * Math.min(0.44, 0.21 * run.C) * Math.cos(Math.PI * (ph + j)) + ski, w = 0.2, f = env * (j ? 0.75 : 1);
      pos.push((x - w) / HALF, s / LENGTH * 2 - 1, 0, (x + w) / HALF, s / LENGTH * 2 - 1, 0); uv.push(-1, 0, f, 1, 0, f); if (n++) { const a = base + (n - 2) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('sh', new THREE.Float32BufferAttribute(uv, 3)); g.setIndex(idx);
  return g;
}

/** Project whole props down-sun onto the snow and stamp them into the shadow map, antialiased. */
async function stampProps(renderer, baker, group, hTex, shadow, W, L) {
  const TILES = 4, rt = new THREE.WebGLRenderTarget(W, L / TILES, { depthBuffer: false, samples: 4 }), off = { value: 0 }, sc = new THREE.Scene();
  sc.overrideMaterial = new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { tH: { value: hTex }, off },
    vertexShader: GLSL_LIGHT + /* glsl */`uniform highp sampler2D tH; uniform float off;
      float H(vec2 p){ p = clamp(vec2(p.x + ${HALF}.0, -p.y), vec2(0.0), vec2(${NX - 2}.0, ${NS - 2}.0)); ivec2 i = ivec2(p); vec2 f = fract(p);
        return mix(mix(texelFetch(tH,i,0).r, texelFetch(tH,i+ivec2(1,0),0).r, f.x), mix(texelFetch(tH,i+ivec2(0,1),0).r, texelFetch(tH,i+ivec2(1,1),0).r, f.x), f.y); }
      void main(){ mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix;
        #endif
        vec3 p = (m * vec4(position, 1.0)).xyz;
        for (int i = 0; i < 48; i++) { float g = p.y - H(p.xz); if (g < 0.01) break; p -= SUN * max(0.03, g * 0.9); }
        gl_Position = vec4(p.x / ${HALF}.0, (-p.z / ${LENGTH}.0 * 2.0 - 1.0) * ${TILES}.0 + off, 0.0, 1.0); }`,
    fragmentShader: 'void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }' });
  const saved = []; group.traverse((o) => { saved.push([o, o.frustumCulled, o.visible]); o.frustumCulled = false; if (o.userData.thin || o.userData.noShadow) o.visible = false; }); sc.add(group); group.updateMatrixWorld(true);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MinEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    uniforms: { t: { value: rt.texture } }, vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D t; varying vec2 vU; void main(){ vec2 e = vec2(0.75 / ${W}.0, 0.6 / ${L / TILES}.0); float s = 0.25 * (texture2D(t, vU + e).r + texture2D(t, vU - e).r + texture2D(t, vU + vec2(e.x, -e.y)).r + texture2D(t, vU + vec2(-e.x, e.y)).r); gl_FragColor = vec4(mix(0.04, 1.0, s), 1.0, 1.0, 1.0); }` })), qs = new THREE.Scene(); quad.frustumCulled = false; qs.add(quad);
  const old = renderer.getClearColor(new THREE.Color()), oa = renderer.getClearAlpha(), auto = renderer.autoClear; renderer.setClearColor(0xffffff, 1);
  const mips = shadow.texture.generateMipmaps;
  for (let k = 0; k < TILES; k++) {
    off.value = TILES - 1 - 2 * k; renderer.setRenderTarget(rt); renderer.clear(); renderer.autoClear = false; renderer.render(sc, baker.cam);
    shadow.viewport.set(0, k * L / TILES, W, L / TILES); shadow.texture.generateMipmaps = mips && k === TILES - 1; renderer.setRenderTarget(shadow); renderer.render(qs, baker.cam);
  }
  shadow.viewport.set(0, 0, W, L); shadow.texture.generateMipmaps = mips; renderer.setRenderTarget(null); renderer.setClearColor(old, oa); renderer.autoClear = auto;
  for (const [o, f, v] of saved) { o.frustumCulled = f; o.visible = v; } sc.remove(group); rt.dispose(); sc.overrideMaterial.dispose(); quad.geometry.dispose(); quad.material.dispose();
}

export async function bakeMaps(renderer, baker, T, trees, rocks, props, low, tick) {
  const hTex = new THREE.DataTexture(T.h, NX, NS, THREE.RedFormat, THREE.FloatType); hTex.needsUpdate = true;
  const gTex = new THREE.DataTexture(T.groomG, NX, NS, THREE.RedFormat, THREE.UnsignedByteType); gTex.unpackAlignment = 1; gTex.minFilter = gTex.magFilter = THREE.LinearFilter; gTex.needsUpdate = true;
  // The mogul runs' finer grids, stacked in one texture, so that bumps shade and shadow at their real shape.
  const all = new Float32Array(PNX * PNS * T.patches.length); T.patches.forEach((a, i) => all.set(a.h, i * PNX * PNS));
  const pTex = new THREE.DataTexture(all, PNX, PNS * T.patches.length, THREE.RedFormat, THREE.FloatType); pTex.needsUpdate = true;
  const fine = []; for (let k = 0; k < T.patches.length; k++) {
    const t = baker.target(PNX, PNS, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
    await baker.pass(t, /* glsl */`uniform highp sampler2D tH; float H(ivec2 p){ return texelFetch(tH, clamp(p, ivec2(0), ivec2(${PNX - 1}, ${PNS - 1})) + ivec2(0, ${k * PNS}), 0).r; }
      void main(){ ivec2 p = ivec2(gl_FragCoord.xy); float c = H(p), l = H(p-ivec2(1,0)), r = H(p+ivec2(1,0)), d = H(p-ivec2(0,1)), u = H(p+ivec2(0,1));
        float cav = (H(p-ivec2(5,0)) + H(p+ivec2(5,0)) + H(p-ivec2(0,5)) + H(p+ivec2(0,5))) * 0.25 - c; vec3 n = normalize(vec3(l - r, ${2 * PSTEP}, u - d));
        gl_FragColor = vec4(n.x, n.z, 0.34, clamp(1.0 - cav * 1.7, 0.35, 1.15)); }`, { tH: { value: pTex } }); fine.push(t.texture);
  }
  const normal = baker.target(NX, NS, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
  await baker.pass(normal, /* glsl */`uniform highp sampler2D tH; uniform sampler2D tG;
    float H(ivec2 p){ return texelFetch(tH, clamp(p, ivec2(0), ivec2(${NX - 1}, ${NS - 1})), 0).r; }
    void main(){ ivec2 p = ivec2(gl_FragCoord.xy); float c = H(p), l = H(p-ivec2(1,0)), r = H(p+ivec2(1,0)), d = H(p-ivec2(0,1)), u = H(p+ivec2(0,1));
      float cav = (H(p-ivec2(4,0)) + H(p+ivec2(4,0)) + H(p-ivec2(0,4)) + H(p+ivec2(0,4))) * 0.25 - c;
      vec3 n = normalize(vec3(l - r, 2.0, u - d));
      gl_FragColor = vec4(n.x, n.z, texture2D(tG, vUv).r, clamp(1.0 - cav * 0.22, 0.45, 1.1)); }`, { tH: { value: hTex }, tG: { value: gTex } });

  const W = low ? 1024 : 2048, L = low ? 4096 : 8192;
  const shadow = baker.target(W, L, { format: THREE.RGFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: low ? 2 : 8 });
  const px = T.patches[0].x0 + HALF, inside = T.patches.map((a, k) => `if (p.y > ${a.s0 + 0.5} && p.y < ${a.s0 + PL - 0.5}) return Q(vec2(p.x - ${px}.0, p.y - ${a.s0}.0) / ${PSTEP}, ${k * PNS});`).join('\n        ');
  await baker.pass(shadow, /* glsl */`uniform highp sampler2D tH, tP;
    float Q(vec2 p, int o){ ivec2 i = ivec2(p) + ivec2(0, o); vec2 f = fract(p); return mix(mix(texelFetch(tP,i,0).r, texelFetch(tP,i+ivec2(1,0),0).r, f.x), mix(texelFetch(tP,i+ivec2(0,1),0).r, texelFetch(tP,i+ivec2(1,1),0).r, f.x), f.y); }
    float H(vec2 p){
      if (p.x > ${px + 0.5} && p.x < ${px + PW - 0.5}) {
        ${inside} }
      p = clamp(p, vec2(0.0), vec2(${NX - 2}.0, ${NS - 2}.0)); ivec2 i = ivec2(p); vec2 f = fract(p);
      return mix(mix(texelFetch(tH,i,0).r, texelFetch(tH,i+ivec2(1,0),0).r, f.x), mix(texelFetch(tH,i+ivec2(0,1),0).r, texelFetch(tH,i+ivec2(1,1),0).r, f.x), f.y); }
    void main(){ vec2 p = vUv * vec2(${WIDTH}.0, ${LENGTH}.0); vec2 dir = vec2(SUN.x, -SUN.z); float hl = length(dir), tn = SUN.y / hl; dir /= hl;
      float h0 = H(p) + 0.06, sh = 1.0, t = 0.8;
      for (int i = 0; i < ${low ? 16 : 26}; i++) { float d = h0 + t * tn - H(p + dir * t); sh = min(sh, 0.5 + d / (0.10 * t + 0.12) * 0.5); if (sh < 0.0) break; t *= 1.2; }
      gl_FragColor = vec4(smoothstep(0.0, 1.0, sh), 1.0, 0.0, 1.0); }`, { tH: { value: hTex }, tP: { value: pTex } }, 16, tick);

  const mat = (frag) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.MinEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: 'attribute vec4 sh; varying vec4 vS; void main(){ vS = sh; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'varying vec4 vS;\n' + GLSL_NOISE + frag });
  const sc = new THREE.Scene();
  const m1 = new THREE.Mesh(shadowGeometry(T, trees, rocks, props.thin), mat(/* glsl */`void main(){ float u = abs(vS.x), a;
      if (vS.y < -1.5) a = 0.75 * (1.0 - u * u);
      else if (vS.y < 0.0) a = 1.0 - smoothstep(0.75, 1.0, u);
      else { float jag = 0.62 + 0.38 * abs(fract(vS.y * 0.85 + 0.12 * vS.x) * 2.0 - 1.0) ; a = 1.0 - smoothstep(jag - vS.z * 0.5, jag + vS.z * 0.4, u); a *= 0.94 - vS.z * 0.45; }
      a *= min(1.0, vS.w * 1.15);
      gl_FragColor = vec4(1.0 - a, 1.0, 1.0, 1.0); }`));
  const m2 = new THREE.Mesh(trackGeometry(), mat('void main(){ float a = (1.0 - vS.x * vS.x) * vS.z; gl_FragColor = vec4(1.0, 1.0 - 0.85 * a, 1.0, 1.0); }'));
  m1.frustumCulled = m2.frustumCulled = false; sc.add(m1, m2);
  const auto = renderer.autoClear; renderer.autoClear = false; renderer.setRenderTarget(shadow); renderer.render(sc, baker.cam); renderer.setRenderTarget(null); renderer.autoClear = auto;
  m1.geometry.dispose(); m2.geometry.dispose(); m1.material.dispose(); m2.material.dispose();
  await stampProps(renderer, baker, props.group, hTex, shadow, W, L);
  pTex.dispose(); return { fine, normal: normal.texture, shadow: shadow.texture, height: hTex };
}

/** `patch` picks one mogul run's fine normal map instead of the mountain's. */
export function snowMaterial(maps, detail, skier, patch) {
  const uv = patch ? `((q - vec2(${patch.x0 + HALF}.0, ${patch.s0}.0)) / ${PSTEP} + 0.5) / vec2(${PNX}.0, ${PNS}.0)` : `(q + 0.5) / vec2(${NX}.0, ${NS}.0)`;
  return new THREE.ShaderMaterial({
    uniforms: { tN: { value: patch ? maps.fine[patch.run.k] : maps.normal }, tS: { value: maps.shadow }, tD: { value: detail }, uHaze: shared.uHaze, ...skier },
    vertexShader: /* glsl */`varying vec3 vW, vL; uniform mat4 uShM; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vL = (uShM * w).xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: GLSL_LIGHT + SHADOW_GLSL + /* glsl */`
      uniform sampler2D tN, tS, tD; uniform float uHaze; varying vec3 vW;
      float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main(){
        vec2 q = vec2(vW.x + ${HALF}.0, -vW.z);
        vec4 t = texture2D(tN, ${uv});
        vec4 bake = texture2D(tS, q / vec2(${WIDTH}.0, ${LENGTH}.0));
        vec3 N = vec3(t.x, sqrt(max(0.02, 1.0 - t.x * t.x - t.y * t.y)), t.y);
        vec3 V = vW - cameraPosition; float dist = length(V); V /= dist;
        float groom = smoothstep(0.35, 0.75, t.z), near = exp(-dist * 0.035);

        // Wind-worked surface detail at two scales, strongest in ungroomed snow.
        vec4 d1 = texture2D(tD, q * vec2(0.075, 0.05)), d2 = texture2D(tD, q.yx * vec2(0.43, 0.61) + 0.3);
        vec2 dn = (d1.xy - 0.5) * mix(0.30, 0.10, groom) + (d2.xy - 0.5) * mix(0.30, 0.10, groom) * near;
        // Corduroy: grooves along the fall line, with seams between groomer passes.
        float k = 6.2832 / 0.11, fw = fwidth(q.x) * k, cord = groom * (1.0 - smoothstep(0.9, 2.8, fw));
        dn.x += cos(q.x * k) * 0.34 * cord * (0.75 + 0.5 * d1.z);
        float seam = abs(fract(q.x / 5.4 + 0.02 * d1.z) - 0.5) * 5.4;
        dn.x += groom * 0.20 * (1.0 - smoothstep(0.0, 0.10 + fwidth(q.x), seam));
        // Baked tracks: shade by the slope of the groove.
        float tr = 1.0 - bake.g;
        N = normalize(N + vec3(dn.x, 0.0, -dn.y));
        vec3 Ns = normalize(vec3(N.x * ${patch ? '1.7' : '1.35'}, N.y, N.z * ${patch ? '1.4' : '1.15'}));       // slight relief boost for lighting only

        float occ = dist < 40.0 ? skierSky(vW.xz) : 0.0;
        float ndl = dot(Ns, SUN), sh = bake.r * skierSun() * (1.0 - 0.85 * occ);
        float dif = pow(max(0.0, ndl * 0.96 + 0.04), 1.25) * 1.12 * sh;
        float ao = t.w * (1.0 - 0.28 * tr) * (1.0 - occ);
        vec3 alb = mix(vec3(0.93, 0.945, 0.965), vec3(0.90, 0.92, 0.95), groom) * (0.97 + 0.06 * (d1.z - 0.5));

        // Rock shows through where the snow cannot hold.
        ${patch ? '// Skis scrape the troughs to hard blue snow and leave the tops chalky.\n        alb *= mix(vec3(0.70, 0.80, 0.94), vec3(1.0), smoothstep(0.45, 1.0, t.w)) * mix(vec3(1.0), vec3(0.80, 0.87, 0.96), tr); float steep = 0.0;' : 'float steep = smoothstep(0.70, 0.60, N.y + (d1.z - 0.5) * 0.16);'}
        if (steep > 0.0) { vec3 rk = mix(vec3(0.15, 0.135, 0.13), vec3(0.34, 0.31, 0.29), texture2D(tD, vec2(q.x + q.y, vW.y * 2.2) * 0.09).z); alb = mix(alb, rk, steep); }

        vec3 sky = SKY_COL * (0.62 + 0.38 * N.y) + BOUNCE * 0.28 * (1.0 - N.y);
        vec3 c = alb * (SUN_COL * dif + sky * ao);
        // Light scattered inside the pack warms and lifts the terminator.
        c += alb * SUN_COL * vec3(0.06, 0.042, 0.030) * sh * (1.0 - steep);
        // Low-angle sheen toward the sun, and glints from individual crystals.
        vec3 H = normalize(SUN - V); float nh = max(dot(N, H), 0.0), fr = pow(1.0 - max(dot(N, -V), 0.0), 4.0);
        c += SUN_COL * sh * (1.0 - steep) * (pow(nh, 24.0) * 0.10 + fr * pow(nh, 6.0) * 0.30);
        if (dist < 34.0) {
          vec2 gp = q * 46.0, gi = floor(gp); float r = h21(gi), sz = 1.0 - smoothstep(0.12, 0.5, length(fract(gp) - 0.5));
          float ph = r * 91.0 + dot(V, vec3(37.0 * r + 9.0, 23.0, 51.0 * fract(r * 7.0) + 11.0));
          c += vec3(1.0, 0.95, 0.86) * 9.0 * sz * pow(max(0.0, sin(ph)), 90.0) * step(0.55, fract(r * 13.7)) * sh * dif * (1.0 - smoothstep(6.0, 34.0, dist)) * (1.0 - steep);
        }
        gl_FragColor = vec4(applyHaze(c, vW - cameraPosition, uHaze), 1.0);` + FRAG_END + '}' });
}

export class SnowField {
  constructor(T, material) {
    this.group = new THREE.Group(); this.chunks = []; this.T = T;
    this.index = LODS.map((st) => this.makeIndex(CH / st));
    for (let cz = 0; cz < CZ; cz++) for (let cx = 0; cx < CX; cx++) {
      const m = new THREE.Mesh(undefined, material); m.position.set(cx * CH - HALF, 0, -cz * CH); m.matrixAutoUpdate = false; m.updateMatrix(); m.updateMatrixWorld();
      this.chunks.push({ m, cx, cz, geo: [], lod: -1 }); this.group.add(m);
    }
    // Far rows are drawn as one mesh each, which cuts draw calls to a quarter.
    this.rows = Array.from({ length: CZ }, (_, cz) => { const m = new THREE.Mesh(undefined, material); m.position.set(-HALF, 0, -cz * CH); m.matrixAutoUpdate = false; m.updateMatrix(); m.updateMatrixWorld(); m.visible = false; this.group.add(m); return m; });
  }
  /** The mogul runs as 24 m tiles at 25 cm, with the mountain's own surface lowered out of the way beneath them. */
  addTiles(materials) {
    this.tiles = []; this.T.patches.forEach((a, k) => { for (let j = 0; j < PL / PW; j++) { const m = new THREE.Mesh(undefined, materials[k]); m.position.set(a.x0, 0.01, -a.s0 - j * PW); m.matrixAutoUpdate = false; m.updateMatrix(); m.updateMatrixWorld(); m.visible = false; this.group.add(m); this.tiles.push({ m, a, j, lod: -1, geo: [0, 1, 2].map((l) => this.tile(a, j, l)) }); } });
  }
  tile(a, j, l) {
    const st = LODS[l], n = (PNX - 1) / st, w = n + 1, ring = this.ring(n), pos = new Float32Array((w * w + ring.length) * 3); let v = 0, lo = 1e9, hi = -1e9;
    for (let q = 0; q <= n; q++) for (let i = 0; i <= n; i++) { const y = a.h[(j * (PNX - 1) + q * st) * PNX + i * st]; pos[v++] = i * st * PSTEP; pos[v++] = y; pos[v++] = -q * st * PSTEP; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    for (const r of ring) { pos[v++] = pos[r * 3]; pos[v++] = pos[r * 3 + 1] - 0.12 * st - 0.05; pos[v++] = pos[r * 3 + 2]; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(this.index[l]); g.boundingBox = new THREE.Box3(new THREE.Vector3(0, lo - 1, -PW), new THREE.Vector3(PW, hi, 0)); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere()); return g;
  }
  makeIndex(n) {                                   // grid plus a skirt ring that hides cracks between levels
    const w = n + 1, a = [], skirt = w * w;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = j * w + i; a.push(o, o + 1, o + w, o + 1, o + w + 1, o + w); }
    const ring = this.ring(n);
    for (let i = 0; i < ring.length; i++) { const j = (i + 1) % ring.length; a.push(ring[i], skirt + i, ring[j], ring[j], skirt + i, skirt + j); }
    return new THREE.BufferAttribute(new Uint16Array(a), 1);
  }
  ring(n) { const w = n + 1, r = []; for (let i = 0; i < n; i++) r.push(i); for (let j = 0; j < n; j++) r.push(j * w + n); for (let i = n; i > 0; i--) r.push(n * w + i); for (let j = n; j > 0; j--) r.push(j * w); return r; }
  build(c, l) {
    const st = LODS[l], n = CH / st, w = n + 1, ring = this.ring(n), pos = new Float32Array((w * w + ring.length) * 3), H = this.T.h;
    let lo = 1e9, hi = -1e9, v = 0;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      let y = H[(c.cz * CH + j * st) * NX + c.cx * CH + i * st]; if (l < 3 && this.under(c.cx * CH + i * st - HALF, c.cz * CH + j * st, st)) y -= 1.6; pos[v++] = i * st; pos[v++] = y; pos[v++] = -j * st; lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    for (const r of ring) { pos[v++] = pos[r * 3]; pos[v++] = pos[r * 3 + 1] - st * 0.9 - 0.3; pos[v++] = pos[r * 3 + 2]; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(this.index[l]);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, lo - 8, -CH), new THREE.Vector3(CH, hi, 0)); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    return c.geo[l] = g;
  }
  /** True well inside a fine tile, by at least one cell, so that no lowered triangle reaches past its edge. */
  under(x, s, st) { return this.T.patches.some((a) => x >= a.x0 + st && x <= a.x0 + PW - st && s >= a.s0 + st && s <= a.s0 + PL - st); }
  buildRow(cz) {
    const st = 8, nx = WIDTH / st, nz = CH / st, w = nx + 1, pos = [], idx = [], H = this.T.h; let lo = 1e9, hi = -1e9;
    for (let j = -1; j <= nz + 1; j++) for (let i = 0; i <= nx; i++) {           // first and last lines are skirts
      const k = Math.max(0, Math.min(nz, j)), y = H[(cz * CH + k * st) * NX + i * st] - (j === k ? 0 : 7); pos.push(i * st, y, -k * st); lo = Math.min(lo, y); hi = Math.max(hi, y);
      if (j <= nz && i < nx) { const o = (j + 1) * w + i; idx.push(o, o + 1, o + w, o + 1, o + w + 1, o + w); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, lo, -CH), new THREE.Vector3(WIDTH, hi, 0)); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere()); this.rows[cz].geometry = g;
  }
  buildAll() { for (let i = 0; i < CZ; i++) this.buildRow(i); for (const c of this.chunks) for (let l = 0; l < LODS.length; l++) this.build(c, l); }
  update(x, z) {
    for (const t of this.tiles) {
      const dx = Math.max(0, Math.abs(x - t.a.x0 - PW / 2) - PW / 2), dz = Math.max(0, Math.abs(z - t.m.position.z + PW / 2) - PW / 2), d = Math.hypot(dx, dz), l = d < 24 ? 0 : d < 70 ? 1 : 2; if ((t.m.visible = d < 520) && l !== t.lod) { t.lod = l; t.m.geometry = t.geo[l]; }
    }
    this.rows.forEach((m, cz) => { m.visible = Math.max(0, Math.abs(z + (cz + 0.5) * CH) - CH / 2) >= 420; });
    for (const c of this.chunks) {
      if ((c.m.visible = !this.rows[c.cz].visible) === false) continue;
      const dx = Math.max(0, Math.abs(x - (c.m.position.x + CH / 2)) - CH / 2), dz = Math.max(0, Math.abs(z - (c.m.position.z - CH / 2)) - CH / 2), d = Math.hypot(dx, dz);
      const l = d < 36 ? 0 : d < 150 ? 1 : d < 420 ? 2 : 3;
      if (l !== c.lod) { c.lod = l; c.m.geometry = c.geo[l]; }
    }
  }
}
/** Blue dye that parks spray on take-offs and knuckles, draped as thin strips. */
export function jumpPaint(T) {
  const pos = [], idx = [];
  const bar = (j, u0, u1, x0, x1) => {
    const nx = Math.ceil(Math.abs(x1 - x0) / 0.5), ns = Math.max(1, Math.ceil((u1 - u0) / 0.5)), b = pos.length / 3;
    for (let a = 0; a <= ns; a++) for (let i = 0; i <= nx; i++) { const x = j.cx + x0 + (x1 - x0) * i / nx, s = j.s + u0 + (u1 - u0) * a / ns; pos.push(x, T.meshAt(x, -s) + 0.02, -s); }
    for (let a = 0; a < ns; a++) for (let i = 0; i < nx; i++) { const o = b + a * (nx + 1) + i; idx.push(o, o + 1, o + nx + 1, o + 1, o + nx + 2, o + nx + 1); }
  };
  for (const j of ALL_JUMPS) { const h = j.half - 0.6; bar(j, -0.75, -0.35, -h, h); for (const e of [-1, 1]) { bar(j, -j.len * 0.8, -0.8, e * h - 0.14, e * h + 0.14); bar(j, 1.6, j.table, e * h - 0.1, e * h + 0.1); } for (let x = -h; x < h - 0.8; x += 2) bar(j, j.table - 0.2, j.table + 0.15, x, x + 1); }
  for (const r of MOGULS) for (const q of r.jumps) { const j = { ...q, cx: r.x }; bar(j, -0.6, -0.25, -4.6, 4.6); for (const e of [-1, 1]) bar(j, -j.len, -0.6, e * 4.6 - 0.12, e * 4.6 + 0.12); for (const u of [5, 8, 11]) if (u < j.land) for (let x = -4.4; x < 4; x += 1.8) bar(j, u, u + 0.2, x, x + 0.9); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x1f62d8, transparent: true, opacity: 0.62, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false }));
}
export { ZONES };
