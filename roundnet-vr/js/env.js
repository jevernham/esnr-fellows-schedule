// Beach court: everything static is baked into a few draw calls for standalone headsets.
import * as T from '../vendor/three.module.min.js';
import { NET_R, NET_Y, RIM_R, RIM_Y, RIM_TUBE, LEGS, NHZ_R, SERVE_R, COURT_R } from './physics.js';

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const V = (x, y, z) => new T.Vector3(x, y, z);
const UP = V(0, 1, 0);

/** Collects geometries into one vertex-colored mesh. */
export class Baker {
  constructor() { this.pos = []; this.nor = []; this.col = []; }
  add(geo, color, m = null, shade = null) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (m) g.applyMatrix4(m);
    const c = new T.Color(color), p = g.attributes.position, n = g.attributes.normal, k = new T.Color();
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i)); this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      k.copy(c); if (shade) k.multiplyScalar(shade(p.getX(i), p.getY(i), p.getZ(i)));
      this.col.push(k.r, k.g, k.b);
    }
    return this;
  }
  /** Capsule or cylinder between two points. */
  bone(a, b, r0, r1, color, seg = 8) {
    const d = b.clone().sub(a), m = new T.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new T.Quaternion().setFromUnitVectors(UP, d.clone().normalize()), V(1, 1, 1));
    return this.add(new T.CylinderGeometry(r1, r0, d.length(), seg), color, m);
  }
  ball(p, r, color, s = V(1, 1, 1), seg = 12) { return this.add(new T.SphereGeometry(r, seg, seg * 0.7 | 0), color, new T.Matrix4().compose(p, new T.Quaternion(), s)); }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.col, 3));
    return g;
  }
  mesh(mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })) { return new T.Mesh(this.geometry(), mat); }
}

// ---- Baked noise textures ---------------------------------------------------
function lattice(n) { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; }
const L = lattice(64);
function noise(x, y, wrap = 64) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const g = (a, b) => L[(((b % wrap) + wrap) % wrap) * 64 + (((a % wrap) + wrap) % wrap)];
  return (g(xi, yi) * (1 - u) + g(xi + 1, yi) * u) * (1 - v) + (g(xi, yi + 1) * (1 - u) + g(xi + 1, yi + 1) * u) * v;
}
function texture(w, h, fn) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), im = x.createImageData(w, h), d = im.data, o = [0, 0, 0];
  for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k += 4) { fn(i / w, j / h, o); d[k] = o[0]; d[k + 1] = o[1]; d[k + 2] = o[2]; d[k + 3] = 255; }
  x.putImageData(im, 0, 0);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}
const mix = (a, b, t) => a + (b - a) * t, sat = x => Math.max(0, Math.min(1, x)), smooth = (a, b, x) => { x = sat((x - a) / (b - a)); return x * x * (3 - 2 * x); };

export const SUN = V(0.55, 0.78, 0.42).normalize();

function sky() {
  const tex = texture(1024, 512, (u, v, o) => {
    const el = (0.5 - v) * Math.PI, az = u * Math.PI * 2, h = Math.max(0, Math.sin(el));
    const t = Math.pow(h, 0.55);
    let r = mix(226, 58, t), g = mix(238, 138, t), b = mix(240, 206, t);
    if (h > 0.02) {                                        // fair-weather cumulus, denser near the horizon
      const s = 2.2 / (h + 0.28), x = Math.sin(az) * Math.cos(el) * s + 9, y = Math.cos(az) * Math.cos(el) * s + 9;
      let n = 0, a = 0.5, f = 1.6; for (let k = 0; k < 5; k++) { n += a * noise(x * f + k * 7, y * f + k * 3); a *= 0.5; f *= 2.1; }
      const c = smooth(0.5, 0.72, n) * smooth(0.02, 0.16, h) * 0.9, sh = mix(255, 214, smooth(0.6, 0.85, n));
      r = mix(r, sh, c); g = mix(g, sh + 1, c); b = mix(b, sh + 5, c);
    }
    o[0] = r; o[1] = g; o[2] = b;
  });
  const m = new T.Mesh(new T.SphereGeometry(180, 48, 24), new T.MeshBasicMaterial({ map: tex, side: T.BackSide, fog: false, depthWrite: false, toneMapped: false }));
  m.renderOrder = -10;
  return m;
}

function sand() {
  const tex = texture(512, 512, (u, v, o) => {
    const n = noise(u * 8, v * 8, 8) * 0.4 + noise(u * 32, v * 32, 32) * 0.35, g = rnd();
    const rip = Math.sin((v * 16 + noise(u * 8, v * 8, 8) * 1.4) * Math.PI * 2) * 0.5 + 0.5;
    const k = 0.84 + n * 0.12 + (g - 0.5) * 0.12 + rip * 0.045 - (g > 0.985 ? 0.16 : 0);
    o[0] = 243 * k; o[1] = 217 * k; o[2] = 170 * k;
  });
  tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.repeat.set(60, 60); tex.anisotropy = 4;
  const g = new T.PlaneGeometry(150, 150, 75, 75).rotateX(-Math.PI / 2).translate(0.37, 0, 0.37), p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z), sea = shore(x, z);
    let y = r > 10 ? smooth(11, 40, r) * (noise(x * 0.12 + 20, z * 0.12 + 20) * 1.6) : 0;
    y = mix(y, -1.5, smooth(-4, 14, sea));                 // falls away under the water
    y += smooth(35, 60, -sea) * 2.4;                       // dunes behind
    p.setY(i, y);
    const wet = smooth(-7, -1, sea), big = 0.94 + noise(x * 0.4 + 30, z * 0.4 + 30) * 0.12;
    col.push(big * mix(1, 0.66, wet), big * mix(1, 0.62, wet), big * mix(1, 0.6, wet));
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  const m = new T.Mesh(g, new T.MeshLambertMaterial({ map: tex, vertexColors: true })); m.receiveShadow = true;
  return m;
}
/** Signed distance to the waterline (positive in the sea), which runs diagonally. */
const shore = (x, z) => (-x * 0.5 - z * 0.866) - 24 + Math.sin((x * 0.866 - z * 0.5) * 0.09) * 2;

function sea(uniforms) {
  const g = new T.PlaneGeometry(420, 200, 1, 1).rotateX(-Math.PI / 2);
  const m = new T.Mesh(g, new T.ShaderMaterial({
    uniforms, fog: false,
    vertexShader: `varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `uniform float time; varying vec3 w;
      void main(){
        float along = w.x*.866 - w.z*.5, s = -w.x*.5 - w.z*.866 - 24. + sin(along*.09)*2.;
        float swash = sin(time*.55 + along*.05)*1.3;
        float d = s - swash;
        if (d < -1.) discard;
        vec3 V = normalize(cameraPosition - w);
        float a = sin(w.x*1.1 + time*1.1) + sin(w.z*1.7 - time*.9) + sin((w.x+w.z)*2.6 + time*1.7)*.6;
        float b = sin(w.x*.7 - time*.8 + 2.) + sin(w.z*1.3 + time*1.2) + sin((w.x-w.z)*3.1 - time*1.5)*.6;
        float dist = length(cameraPosition - w), k = .055/(1. + dist*.02);
        vec3 N = normalize(vec3(a*k, 1., b*k));
        float fr = pow(1. - max(dot(N, V), 0.), 4.);
        vec3 shallow = vec3(.30,.72,.70), deep = vec3(.02,.30,.44);
        vec3 c = mix(shallow, deep, smoothstep(0., 45., d));
        c = mix(c, vec3(.70,.85,.92), clamp(fr, 0., .85));
        vec3 H = normalize(V + vec3(${SUN.x.toFixed(3)},${SUN.y.toFixed(3)},${SUN.z.toFixed(3)}));
        c += pow(max(dot(N,H),0.), 220.) * 1.2;
        float wob = sin(along*1.3 + time*.4)*.35 + sin(along*3.7 - time*.6)*.2;
        float foam = smoothstep(.9, .0, abs(d + wob - .2)) ;
        for (int i = 0; i < 3; i++) { float t = fract(time*.045 + float(i)/3.), o = mix(26., 1., t); foam = max(foam, smoothstep(1.1*t + .25, 0., abs(d - o + wob*1.6)) * smoothstep(0.,.35,t) * .9); }
        c = mix(c, vec3(1.), clamp(foam, 0., 1.));
        c = mix(c, vec3(.80,.89,.92), smoothstep(60., 170., dist));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`.replace('vec4(c, 1.)', 'vec4(pow(c, vec3(2.2)), 1.)'),
  }));
  m.position.set(-60, -0.28, -104); m.rotation.y = Math.PI / 6;
  return m;
}

// ---- The set ----------------------------------------------------------------
function roundnetSet(uniforms) {
  const g = new T.Group(), b = new Baker(), dark = '#22262b', acc = '#ff5a3c';
  b.add(new T.TorusGeometry(RIM_R, RIM_TUBE, 12, 72), dark, new T.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, RIM_Y, 0));
  for (const [A, B] of LEGS) {
    b.bone(A.clone().setY(RIM_Y), B, 0.0115, 0.0115, dark, 10);
    b.ball(A.clone().setY(RIM_Y), 0.021, acc, V(1, 0.9, 1)); b.ball(B, 0.018, acc, V(1, 0.6, 1));
  }
  for (let i = 0; i < 30; i++) {                           // hooks holding the net
    const a = i / 30 * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
    b.bone(V(s * (NET_R - 0.022), NET_Y - 0.003, c * (NET_R - 0.022)), V(s * RIM_R, RIM_Y + RIM_TUBE, c * RIM_R), 0.0035, 0.0035, '#ececec', 5);
  }
  const frame = b.mesh(); frame.castShadow = true; g.add(frame);

  const net = new T.Mesh(new T.RingGeometry(0.001, NET_R - 0.012, 48, 16).rotateX(-Math.PI / 2), new T.ShaderMaterial({
    uniforms, transparent: true, side: T.DoubleSide,
    vertexShader: `uniform float time; uniform vec4 hit; uniform float amp; varying vec2 u; varying float lit;
      void main(){ vec3 p = position; u = p.xz; float r = length(p.xz)/${NET_R.toFixed(3)}, d = distance(p.xz, hit.xy), t = max(0., time - hit.z);
        float dip = exp(-t*9.) * cos(t*70.) * exp(-d*d*26.) * (1. - r*r);
        float wave = exp(-t*7.) * sin(d*34. - t*95.) * .22 * (1. - r*r);
        p.y -= amp * (dip + wave); lit = 1. - amp*8.*dip;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.); }`,
    fragmentShader: `varying vec2 u; varying float lit;
      void main(){ vec2 q = u/.0235; q = vec2(q.x + mod(floor(q.y),2.)*.5, q.y);
        vec2 f = abs(fract(q) - .5), w = fwidth(q); vec2 l = smoothstep(vec2(.5)-vec2(.085)-w, vec2(.5)-vec2(.085)+w, f);
        float a = max(l.x, l.y); float far = clamp(max(w.x,w.y)*1.6, 0., 1.);
        a = mix(a, .42, far);
        gl_FragColor = vec4(vec3(.035,.04,.05)*lit, a*.94); #include <colorspace_fragment>
      }`.replace('; #include', ';\n#include'),
  }));
  net.position.y = NET_Y; net.renderOrder = 1; g.add(net);
  // Soft solid stand-in so the net casts a light shadow.
  const sh = new T.Mesh(new T.CircleGeometry(NET_R, 40).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: null, transparent: true, opacity: 0.2, color: '#5b4630', depthWrite: false }));
  sh.position.set(-SUN.x / SUN.y * NET_Y, 0.006, -SUN.z / SUN.y * NET_Y); g.add(sh);
  return g;
}

function lines() {
  const b = new Baker();
  const ring = (r, w, c) => b.add(new T.RingGeometry(r - w / 2, r + w / 2, 96).rotateX(-Math.PI / 2), c, new T.Matrix4().makeTranslation(0, 0.004, 0));
  ring(NHZ_R, 0.045, '#ff5a3c'); ring(SERVE_R, 0.045, '#1b78c8'); ring(COURT_R, 0.05, '#1b78c8');
  for (let i = 0; i < 4; i++) {                            // service position marks
    const a = i * Math.PI / 2, m = new T.Matrix4().makeRotationY(a).multiply(new T.Matrix4().makeTranslation(0, 0.005, SERVE_R));
    b.add(new T.PlaneGeometry(0.05, 0.34).rotateX(-Math.PI / 2), '#1b78c8', m);
  }
  const m = b.mesh(new T.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.receiveShadow = true; return m;
}

// ---- Props ------------------------------------------------------------------
function props() {
  const b = new Baker();
  const at = (x, z, y = 0, ry = 0, s = 1) => new T.Matrix4().compose(V(x, y, z), new T.Quaternion().setFromAxisAngle(UP, ry), V(s, s, s));
  const box = (w, h, d, c, m, dx = 0, dy = 0, dz = 0) => b.add(new T.BoxGeometry(w, h, d).translate(dx, dy, dz), c, m);
  const palm = (x, z, h, lean, dir) => {
    let p = V(x, -0.2, z); const segs = 9;
    for (let i = 1; i <= segs; i++) {
      const t = i / segs, q = V(x + Math.sin(dir) * lean * t * t, h * t, z + Math.cos(dir) * lean * t * t);
      b.bone(p, q, 0.2 - 0.1 * t, 0.19 - 0.1 * t, i % 2 ? '#94765a' : '#836547', 7); p = q;
    }
    for (let f = 0; f < 11; f++) {
      const a = f / 11 * Math.PI * 2 + rnd() * 0.3, len = 2.5 + rnd() * 0.8, droop = 1.2 + rnd() * 1.1, pos = [], N = 7;
      const o = t => V(p.x + Math.sin(a) * len * t, p.y + Math.sin(t * 1.9) * 0.75 - droop * t * t * 1.25, p.z + Math.cos(a) * len * t);
      for (let i = 0; i < N; i++) {
        const t0 = i / N, t1 = (i + 1) / N, A = o(t0), B = o(t1), wd = t => 0.42 * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)) + 0.02;
        for (const s of [-1, 1]) {
          const e = (P, t) => V(P.x + Math.cos(a) * wd(t) * s, P.y - wd(t) * 0.55, P.z - Math.sin(a) * wd(t) * s);
          for (const v of s > 0 ? [A, B, e(B, t1), A, e(B, t1), e(A, t0)] : [A, e(B, t1), B, A, e(A, t0), e(B, t1)]) pos.push(v.x, v.y, v.z);
        }
      }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
      b.add(g, ['#4f8f45', '#5fa14c', '#3f7d40'][f % 3]);
    }
    for (let i = 0; i < 4; i++) b.ball(V(p.x + Math.sin(i * 1.7) * 0.17, p.y - 0.14, p.z + Math.cos(i * 1.7) * 0.17), 0.12, '#7a5634', V(1, 1.1, 1), 8);
  };
  for (const a of [[13, 6, 7.2, 1.8, 3.6], [15.5, 9, 8.4, 2.2, 4.4], [10, 14, 7.6, 1.6, 3.0], [18, -3, 8, 2, 4.8], [-4, 19, 7.8, 1.5, 2.4], [21, 14, 9, 2, 4], [4, 21, 8.6, 2.1, 3.3], [-17, 15, 8.2, 1.7, 2]]) palm(...a);

  const umbrella = (x, z, c1, c2) => {
    b.bone(V(x, 0, z), V(x + 0.18, 2.25, z + 0.1), 0.022, 0.022, '#f3efe6');
    for (let i = 0; i < 10; i++) b.add(new T.ConeGeometry(1.25, 0.5, 2, 1, true, i / 10 * Math.PI * 2, Math.PI / 5), i % 2 ? c1 : c2, at(x + 0.17, z + 0.1, 2.1));
  };
  const towel = (x, z, r, c1, c2) => { for (let i = 0; i < 6; i++) box(0.9, 0.015, 0.3, i % 2 ? c1 : c2, at(x, z, 0.012, r), 0, 0, i * 0.3 - 0.75); };
  umbrella(-9.6, 7.2, '#ff5a3c', '#fff4e2'); towel(-8.7, 8.3, 0.5, '#1b78c8', '#ffffff'); towel(-10.6, 6.4, 0.9, '#ffc933', '#fff4e2');
  umbrella(11.2, -5.5, '#12a594', '#fff4e2'); towel(10.4, -4.4, -0.7, '#ff5a3c', '#ffd9cc');
  umbrella(2.8, 12.2, '#ffc933', '#ffffff'); towel(1.7, 11.6, 0.2, '#12a594', '#e6fbf7'); towel(3.9, 11.5, -0.25, '#1b78c8', '#ffffff');
  umbrella(-14, -2, '#1b78c8', '#ffffff');
  const cooler = at(9.6, -6.4, 0, 0.5); box(0.72, 0.4, 0.42, '#d8412a', cooler, 0, 0.22, 0); box(0.76, 0.07, 0.46, '#ffffff', cooler, 0, 0.45, 0);
  const bag = at(-8.2, 6.6, 0, 1); b.add(new T.CapsuleGeometry(0.17, 0.4, 4, 10).rotateZ(Math.PI / 2), '#24425c', bag.clone().multiply(at(0, 0, 0.17)));
  // Lifeguard tower
  const tw = at(-15.5, -9.5, 0, 0.9);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.14, 2.3, 0.14, '#efe5d1', tw, x, 1.1, z);
  box(2.6, 0.14, 2.6, '#e3d6bd', tw, 0, 2.3, 0); box(1.9, 1.7, 1.7, '#ff6b4a', tw, 0, 3.2, 0.1); box(1.3, 0.7, 0.05, '#24425c', tw, 0, 3.4, 0.97);
  box(2.7, 0.12, 2.6, '#ffffff', tw, 0, 4.13, 0.1);
  for (let i = 0; i < 9; i++) box(0.8, 0.05, 0.16, '#efe5d1', tw, 0, 0.25 * i + 0.1, 3.1 - i * 0.22);
  // Beach huts on the dune line
  const huts = ['#f7c948', '#4fb3bf', '#ef6f6c', '#f5f0e6', '#5b8bd0'];
  huts.forEach((c, i) => {
    const m = at(23 + i * 1.1, 24 - i * 4.6, 1.6, -1.8); box(2.6, 2.6, 2.6, c, m, 0, 1.1, 0); box(0.9, 1.8, 0.05, '#ffffff', m, 0, 0.8, 1.32);
    b.add(new T.CylinderGeometry(0.01, 2.15, 1.2, 4, 1).rotateY(Math.PI / 4).translate(0, 3, 0), '#fffaf0', m);
  });
  // Headlands on the horizon
  for (const [x, z, w, h, c] of [[-125, -40, 46, 13, '#8fb0b0'], [-108, -12, 40, 9, '#86a78f'], [95, -118, 60, 15, '#9bb9c0'], [70, -132, 40, 9, '#a9c4ca']])
    b.add(new T.SphereGeometry(1, 20, 10), c, new T.Matrix4().compose(V(x, -2, z), new T.Quaternion(), V(w, h, w * 0.6)));
  // Sailboats
  for (const [x, z, c] of [[-62, -78, '#ffffff'], [-20, -118, '#ffd34d'], [22, -96, '#ff7a5c']]) {
    const m = at(x, z, 0, 0.6); box(4, 0.7, 1.2, '#ffffff', m, 0, 0.2, 0);
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([0, 0.8, 0, 0, 7, 0, 2.3, 0.8, 0, -0.2, 0.8, 0, -1.6, 0.8, 0, -0.2, 6, 0], 3)); g.computeVertexNormals(); b.add(g, c, m);
  }
  // Dune grass
  for (let i = 0; i < 260; i++) {
    const a = rnd() * 2.6 - 0.25, r = 17 + rnd() * 22, x = Math.sin(a) * r, z = Math.cos(a) * r, h = 0.35 + rnd() * 0.5, y = smooth(10, 40, r) * 1 + smooth(35, 60, -shore(x, z)) * 2.2 - 0.1, pos = [];
    for (let k = 0; k < 5; k++) { const t = rnd() * 6.28, l = 0.25 * h; pos.push(x - 0.02, y, z, x + 0.02, y, z + 0.02, x + Math.sin(t) * l, y + h, z + Math.cos(t) * l); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); b.add(g, rnd() < 0.5 ? '#9fae62' : '#c2b877');
  }
  return b.mesh();
}

export function buildWorld(scene) {
  const uniforms = { time: { value: 0 }, hit: { value: new T.Vector4(0, 0, -10, 0) }, amp: { value: 0.03 } };
  scene.fog = new T.Fog('#d3e4e6', 45, 175);
  scene.add(sky(), sand(), sea(uniforms), roundnetSet(uniforms), lines(), props());
  scene.add(new T.HemisphereLight('#dff1ff', '#e6c79a', 1.75));
  const sun = new T.DirectionalLight('#fff0d6', 2.5);
  sun.position.copy(SUN).multiplyScalar(14); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -4.6, right: 4.6, top: 4.6, bottom: -4.6, near: 4, far: 24 });
  scene.add(sun);
  return {
    update(dt) { uniforms.time.value += dt; },
    hitNet(p, speed) { uniforms.hit.value.set(p.x, p.z, uniforms.time.value, 0); uniforms.amp.value = Math.min(0.1, speed * 0.0085); },
  };
}
