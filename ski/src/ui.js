// One menu model drawn two ways: HTML on a flat screen, and a canvas panel inside the headset.
import * as THREE from '../vendor/three.module.min.js';
import { FRAG_END } from './gfx.js';

const FONT = '"Barlow Condensed","Arial Narrow",Arial,sans-serif';
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };

class CanvasPanel {
  constructor(w, h, mw, order = 50, curved = false) {
    this.c = document.createElement('canvas'); this.c.width = w; this.c.height = h; this.x = this.c.getContext('2d'); this.w = w; this.h = h;
    this.t = new THREE.CanvasTexture(this.c); this.t.colorSpace = THREE.SRGBColorSpace; this.t.anisotropy = 4; this.t.minFilter = THREE.LinearFilter; this.t.generateMipmaps = false;
    const g = new THREE.PlaneGeometry(mw, mw * h / w, curved ? 24 : 1, 1); if (curved) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), a = x / 2.4; p.setX(i, Math.sin(a) * 2.4); p.setZ(i, 2.4 - Math.cos(a) * 2.4); } }
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.t, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false })); this.mesh.renderOrder = order; this.mw = mw;
  }
  done() { this.t.needsUpdate = true; }
}

export class Hud extends CanvasPanel {
  constructor() { super(768, 176, 0.62, 60); this.key = ''; }
  draw(d) {
    const k = `${d.speed}|${d.time}|${d.zone}|${d.gates}|${d.drop}`; if (k === this.key) return; this.key = k;
    const c = this.x; c.clearRect(0, 0, 768, 176); c.fillStyle = 'rgba(9,18,32,.50)'; rr(c, 4, 4, 760, 168, 26); c.fill();
    c.textBaseline = 'alphabetic'; c.fillStyle = '#fff'; c.textAlign = 'right'; c.font = `700 132px ${FONT}`; c.fillText(d.speed, 196, 130); c.textAlign = 'left'; c.font = `500 38px ${FONT}`; c.fillStyle = '#ffb43a'; c.fillText(d.unit, 210, 128);
    c.fillStyle = '#fff'; c.font = `600 58px ${FONT}`; c.fillText(d.time, 330, 72); c.font = `500 36px ${FONT}`; c.fillStyle = '#cfe0f4'; c.fillText(d.zone, 330, 116);
    c.textAlign = 'right'; c.font = `600 40px ${FONT}`; c.fillStyle = '#fff'; c.font = `500 34px ${FONT}`; c.fillStyle = '#cfe0f4'; c.fillText(d.drop, 738, 156); if (d.gates) { c.textAlign = 'left'; c.font = `600 34px ${FONT}`; c.fillStyle = '#ffb43a'; c.fillText(d.gates, 330, 156); } this.done();
  }
}

export class Toast extends CanvasPanel {
  constructor() { super(1024, 256, 1.3, 61); this.life = 0; this.mesh.visible = false; }
  show(big, small = '', time = 2.2) {
    this.big = big; this.small = small; this.life = this.total = time; const c = this.x; c.clearRect(0, 0, 1024, 256); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.shadowColor = 'rgba(8,20,42,.75)'; c.shadowBlur = 18;
    let f = 118; c.font = `700 ${f}px ${FONT}`; while (c.measureText(big).width > 980) c.font = `700 ${f -= 6}px ${FONT}`; c.fillStyle = '#fff'; c.fillText(big, 512, 96); c.fillText(big, 512, 96); c.font = `500 56px ${FONT}`; c.fillStyle = '#ffd08a'; c.fillText(small, 512, 196); this.done(); this.onShow?.(big, small);
  }
  update(dt) { this.life -= dt; const m = this.mesh; m.visible = this.life > 0; if (m.visible) m.material.opacity = Math.min(1, this.life * 3, (this.total - this.life) * 6 + 0.1); }
}

/** In-headset menu with laser-pointer hit testing. */
export class MenuPanel extends CanvasPanel {
  constructor() { super(1400, 920, 2.1, 55, true); this.hot = -1; this.rects = []; this.ray = new THREE.Raycaster(); this.mesh.visible = false; }
  draw(model) {
    this.model = model; const c = this.x; c.clearRect(0, 0, 1400, 920); c.fillStyle = 'rgba(12,28,50,.93)'; rr(c, 0, 0, 1400, 920, 40); c.fill(); c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    c.fillStyle = '#fff'; c.font = `800 104px ${FONT}`; c.fillText(model.title, 60, 122); c.font = `500 40px ${FONT}`; c.fillStyle = '#ffd08a'; c.fillText(model.sub, 62, 176, 640);
    const row = Math.min(80, (920 - 214 - 122 - 24) / Math.max(1, model.items.length - 1) - 10); this.rects = []; let y = 214; model.items.forEach((it, i) => {
      const h = it.primary ? 112 : row, r = { x: 60, y, w: 640, h, i }; this.rects.push(r); const hot = this.hot === i; c.fillStyle = it.primary ? (hot ? '#ff7a4d' : '#e8401c') : hot ? '#2d5f96' : '#1b3d64'; rr(c, r.x, r.y, r.w, r.h, 16); c.fill();
      c.fillStyle = '#fff'; c.textBaseline = 'middle'; c.font = `${it.primary ? 700 : 500} ${it.primary ? 60 : Math.min(42, row * 0.6)}px ${FONT}`; c.fillText(it.label, r.x + 26, y + h / 2 + 3); if (it.value) { c.textAlign = 'right'; c.fillStyle = '#ffd08a'; c.fillText(it.value(), r.x + r.w - 26, y + h / 2 + 3); c.textAlign = 'left'; } c.textBaseline = 'alphabetic'; y += h + 10;
    });
    let ty = 100; for (const [a, b] of model.help) { c.font = `700 40px ${FONT}`; c.fillStyle = '#ffb43a'; c.fillText(a, 760, ty); c.font = `400 34px ${FONT}`; c.fillStyle = '#e4eefa'; ty += 42; let line = ''; for (const w of b.split(' ')) { if (c.measureText(line + w).width > 580) { c.fillText(line, 760, ty); ty += 38; line = ''; } line += w + ' '; } c.fillText(line, 760, ty); ty += 58; }
    this.done();
  }
  point(origin, dir) {
    this.ray.set(origin, dir); this.mesh.updateWorldMatrix(true, false); const hit = this.ray.intersectObject(this.mesh)[0]; let hot = -1;
    if (hit) { const x = hit.uv.x * this.w, y = (1 - hit.uv.y) * this.h; for (const r of this.rects) if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) hot = r.i; }
    return { hot, dist: hit?.distance };
  }
  setHot(h) { if (h !== this.hot) { this.hot = h; this.draw(this.model); return true; } return false; }
}

export class HtmlMenu {
  constructor(root) { this.root = root; this.list = root.querySelector('[data-items]'); }
  draw(model) {
    this.root.querySelector('[data-title]').textContent = model.title; this.root.querySelector('[data-sub]').textContent = model.sub;
    if (this.list.childElementCount !== model.items.length || this.model?.kind !== model.kind) { this.list.replaceChildren(...model.items.map((it) => { const b = document.createElement('button'); b.type = 'button'; b.className = it.primary ? 'primary' : ''; const a = document.createElement('span'), v = document.createElement('b'); b.append(a, v); return b; })); }
    model.items.forEach((it, i) => { const b = this.list.children[i]; b.children[0].textContent = it.label; b.children[1].textContent = it.value?.() ?? ''; b.onclick = () => it.act(); }); this.model = model;
  }
}

export function pointerBeam() {
  const g = new THREE.CylinderGeometry(0.0022, 0.0012, 1, 6); g.rotateX(-Math.PI / 2); g.translate(0, 0, -0.5);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthTest: false, vertexShader: 'varying float z; void main(){ z = -position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: `varying float z; void main(){ gl_FragColor = vec4(1.3, 0.75, 0.3, 0.9 * (1.0 - z * 0.6));${FRAG_END}}` })); m.renderOrder = 70; m.frustumCulled = false;
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, toneMapped: false, fog: false })); dot.renderOrder = 71; const o = new THREE.Group(); o.add(m, dot); o.set = (len) => { m.scale.z = len; dot.position.z = -len; }; o.visible = false; return o;
}
