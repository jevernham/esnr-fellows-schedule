// All sound is synthesized, positioned in 3D around the listener.
export class Sound {
  start() {
    if (this.ctx) return this.ctx.resume();
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const c = this.ctx = new C(); this.out = c.createGain(); this.out.gain.value = 0.9; this.out.connect(c.destination);
    const n = this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    for (const [f, rate, depth, g] of [[420, 0.09, 0.03, 0.045], [900, 0.06, 0.018, 0.02]]) {   // surf
      const s = c.createBufferSource(), lp = c.createBiquadFilter(), v = c.createGain(), o = c.createOscillator(), og = c.createGain();
      s.buffer = n; s.loop = true; lp.type = 'lowpass'; lp.frequency.value = f; v.gain.value = g; o.frequency.value = rate; og.gain.value = depth;
      o.connect(og).connect(v.gain); s.connect(lp).connect(v).connect(this.out); s.start(); o.start();
    }
  }
  listener(p, f) {
    const l = this.ctx?.listener; if (!l) return;
    if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; }
    else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
  }
  at(p) {
    const n = this.ctx.createPanner(); n.panningModel = 'HRTF'; n.refDistance = 1.2; n.rolloffFactor = 0.8;
    if (n.positionX) { n.positionX.value = p.x; n.positionY.value = p.y; n.positionZ.value = p.z; } else n.setPosition(p.x, p.y, p.z);
    n.connect(this.out); return n;
  }
  burst(p, { f, q = 1, type = 'bandpass', dur, vol }) {
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
    s.connect(b).connect(g).connect(this.at(p)); s.start(t, Math.random()); s.stop(t + dur);
  }
  tone(p, { f0, f1, dur, vol, type = 'sine' }) {
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
    o.connect(g).connect(p ? this.at(p) : this.out); o.start(t); o.stop(t + dur);
  }
  play(type, p, speed = 5) {
    if (!this.ctx) return;
    const v = Math.min(1, 0.2 + speed / 14);
    if (type === 'hand') { this.burst(p, { f: 1100 + speed * 60, q: 0.8, dur: 0.05, vol: v }); this.tone(p, { f0: 210 + speed * 6, f1: 110, dur: 0.09, vol: v * 0.7 }); }
    if (type === 'net') { this.tone(p, { f0: 150, f1: 78, dur: 0.2, vol: v, type: 'triangle' }); this.burst(p, { f: 520, q: 1.5, dur: 0.08, vol: v * 0.8 }); }
    if (type === 'rim') { this.burst(p, { f: 2600, q: 5, dur: 0.06, vol: v }); this.tone(p, { f0: 640, f1: 520, dur: 0.12, vol: v * 0.6, type: 'square' }); }
    if (type === 'ground') { this.burst(p, { f: 260, q: 0.6, type: 'lowpass', dur: 0.13, vol: v * 1.1 }); }
  }
  jingle(good) { if (this.ctx) (good ? [523, 784] : [330, 262]).forEach((f, i) => setTimeout(() => this.tone(null, { f0: f, f1: f, dur: 0.22, vol: 0.07, type: 'triangle' }), i * 110)); }
}
