// Settings shared by the web page and the in-headset panel, plus canvas-drawn boards.
import * as T from '../vendor/three.module.min.js';

export const OPTIONS = [
  { key: 'mode', label: 'Play', opts: [['match', 'Match'], ['spike', 'Spike drill'], ['serve', 'Serve drill'], ['defend', 'Receive drill']] },
  { key: 'pace', label: 'Ball speed', opts: [[60, '60%'], [75, '75%'], [90, '90%'], [100, 'Real']] },
  { key: 'skill', label: 'Opponents', opts: [['easy', 'Casual'], ['medium', 'Club'], ['hard', 'Pro']] },
  { key: 'assist', label: 'Aim assist', opts: [['strong', 'Strong'], ['light', 'Light'], ['off', 'Off']] },
  { key: 'feet', label: 'Footwork', opts: [['dash', 'Auto-step'], ['amp', 'Long stride'], ['room', 'Room only']] },
  { key: 'points', label: 'Game to', opts: [[7, '7'], [11, '11'], [15, '15'], [21, '21']] },
  { key: 'hand', label: 'Hitting hand', opts: [['left', 'Left'], ['right', 'Right']] },
  { key: 'angle', label: 'Palm tilt', opts: [[-20, '-20°'], [0, '0°'], [20, '+20°'], [40, '+40°']] },
];
export const C = { ink: '#10313d', sea: '#0d6f80', ball: '#ffd21f', coral: '#ff5a3c', teal: '#12a594', foam: '#f7fbf8' };
const DISPLAY = '"Passion One", "Arial Black", sans-serif', BODY = 'Figtree, "Segoe UI", sans-serif';

export class Board {
  constructor(w, h, pw, { depthTest = true, order = 5 } = {}) {
    this.c = document.createElement('canvas'); this.c.width = pw; this.c.height = Math.round(pw * h / w);
    this.x = this.c.getContext('2d'); this.tex = new T.CanvasTexture(this.c); this.tex.colorSpace = T.SRGBColorSpace; this.tex.anisotropy = 4;
    this.mesh = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: this.tex, transparent: true, fog: false, toneMapped: false, depthTest }));
    this.mesh.renderOrder = order;
  }
  draw(fn) { const { x, c } = this; x.clearRect(0, 0, c.width, c.height); x.textBaseline = 'middle'; fn(x, c.width, c.height); this.tex.needsUpdate = true; }
}
const rr = (x, a, b, w, h, r, f) => { x.beginPath(); x.roundRect(a, b, w, h, r); x.fillStyle = f; x.fill(); };
const text = (x, s, a, b, size, color, align = 'center', font = DISPLAY, weight = 400) => { x.font = `${weight} ${size}px ${font}`; x.fillStyle = color; x.textAlign = align; x.fillText(s, a, b); };

export function drawScore(board, g) {
  board.draw((x, W, H) => {
    const drill = g.cfg.mode !== 'match', touch = g.state === 'rally' && !g.serving ? g.touches : 0;
    rr(x, 0, 0, W, H, 34, C.ink);
    if (drill) {
      text(x, { spike: 'Spike drill', serve: 'Serve drill', defend: 'Receive drill' }[g.cfg.mode], W / 2, 62, 62, C.ball);
      text(x, `${g.stats.good} / ${g.stats.reps}`, W / 2, H * 0.55, 150, C.foam);
      text(x, g.stats.lastSpeed ? `Last hit ${(g.stats.lastSpeed * 2.237).toFixed(0)} mph` : 'Good reps', W / 2, H - 50, 40, '#a9cdd3', 'center', BODY, 600);
      return;
    }
    for (const t of [0, 1]) {
      const a = t ? W / 2 + 8 : 16, w = W / 2 - 24, on = g.state !== 'over' && (g.server < 2 ? 0 : 1) === t;
      rr(x, a, 16, w, H - 32, 24, t ? C.coral : C.teal);
      text(x, t ? 'Them' : 'You', a + 28, 58, 52, '#ffffff', 'left');
      if (on) { x.beginPath(); x.arc(a + w - 40, 56, 17, 0, 7); x.fillStyle = C.ball; x.fill(); }
      text(x, String(g.score[t]), a + w / 2, H * 0.56, 190, '#ffffff');
      for (let i = 0; i < 3; i++) { x.beginPath(); x.arc(a + w / 2 + (i - 1) * 50, H - 48, 14, 0, 7); x.fillStyle = g.possession === t && i < touch ? '#ffffff' : 'rgba(0,0,0,.22)'; x.fill(); }
    }
  });
}
export function drawToast(board, m) {
  board.draw((x, W, H) => {
    if (!m) return;
    x.font = `400 104px ${DISPLAY}`; const w = Math.min(W, Math.max(x.measureText(m.text).width, m.sub ? m.sub.length * 19 : 0) + 110);
    rr(x, (W - w) / 2, 0, w, m.sub ? H : H * 0.68, 40, m.tone === 'bad' ? C.coral : m.tone === 'good' ? C.teal : C.ink);
    x.font = `400 104px ${DISPLAY}`; const k = Math.min(1, (W - 80) / x.measureText(m.text).width);
    text(x, m.text, W / 2, H * 0.36, 104 * k, m.tone ? '#fff' : C.ball);
    if (m.sub) text(x, m.sub, W / 2, H * 0.78, 38, '#fff', 'center', BODY, 600);
  });
}

/** In-headset settings panel. hot = hovered button. */
export class Panel {
  constructor() { this.board = new Board(1.7, 1.28, 1360, { depthTest: false, order: 20 }); this.mesh = this.board.mesh; this.mesh.visible = false; this.rects = []; this.hot = null; }
  draw(cfg, playing) {
    const r = this.rects = [];
    this.board.draw((x, W, H) => {
      rr(x, 0, 0, W, H, 48, C.ink);
      text(x, 'Roundnet', 48, 72, 92, C.ball, 'left');
      const btn = (id, label, a, b, w, h, on, big) => {
        const hot = this.hot === id; r.push({ id, a, b, w, h });
        rr(x, a, b, w, h, 18, on ? C.ball : hot ? '#2c6675' : '#1c4957');
        text(x, label, a + w / 2, b + h / 2 + 2, big ? 48 : 34, on ? C.ink : '#fff', 'center', big ? DISPLAY : BODY, big ? 400 : 700);
      };
      OPTIONS.forEach((o, i) => {
        const y = 138 + i * 92; text(x, o.label, 48, y + 38, 36, '#cfe4e6', 'left', BODY, 600);
        const w = (W - 340 - 48 - (o.opts.length - 1) * 14) / o.opts.length;
        o.opts.forEach(([v, l], j) => btn(`${o.key}:${v}`, l, 340 + j * (w + 14), y, w, 76, cfg[o.key] === v));
      });
      const y = H - 138, items = playing ? [['resume', 'Resume'], ['new', 'Start over'], ['recenter', 'Recenter'], ['exit', 'Leave VR']] : [['new', 'Start playing'], ['recenter', 'Recenter'], ['exit', 'Leave VR']];
      const w = (W - 96 - (items.length - 1) * 16) / items.length;
      items.forEach(([id, l], j) => btn(id, l, 48 + j * (w + 16), y, w, 98, j === 0, true));
    });
  }
  pick(uv) {
    const a = uv.x * this.board.c.width, b = (1 - uv.y) * this.board.c.height;
    return this.rects.find(q => a >= q.a && a <= q.a + q.w && b >= q.b && b <= q.b + q.h)?.id || null;
  }
}
