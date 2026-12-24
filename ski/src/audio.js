// All sound is synthesised: wind, edges on snow, pole clicks, landings and chimes.
export class Sound {
  constructor() { this.on = true; this.ctx = null; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return; const c = this.ctx = new A();
    this.master = c.createGain(); this.master.gain.value = this.on ? 0.8 : 0; const comp = c.createDynamicsCompressor(); this.master.connect(comp).connect(c.destination);
    const len = c.sampleRate * 4, buf = this.noise = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; }
    const loop = (type, f, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.master); s.start(0, Math.random() * 3); return { f: fl.frequency, g: g.gain }; };
    this.wind = loop('bandpass', 300, 0.6); this.gust = loop('bandpass', 900, 2.2); this.glide = loop('lowpass', 420, 0.4); this.edge = loop('bandpass', 2600, 0.8); this.powder = loop('bandpass', 700, 0.5);
  }
  mute(m) { this.on = !m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05); }
  update(sk, active) {
    if (!this.ctx) return; const t = this.ctx.currentTime, set = (p, v, k = 0.06) => p.setTargetAtTime(v, t, k), v = active ? sk.speed : 0, g = sk.grounded ? 1 : 0, k = Math.min(1, v / 30);
    set(this.wind.g, 0.03 + k * k * 0.75); set(this.wind.f, 240 + v * 34); set(this.gust.g, k * k * 0.22 * (0.7 + 0.3 * Math.sin(t * 1.7) * Math.sin(t * 0.63))); set(this.gust.f, 700 + v * 60);
    set(this.glide.g, g * Math.min(0.2, v * 0.012)); set(this.glide.f, 300 + v * 40); const hard = 1 - sk.powder;
    set(this.edge.g, g * hard * (sk.skid * 0.55 + Math.abs(sk.lean) * Math.min(1, v / 14) * 0.14), 0.03); set(this.edge.f, 1700 + v * 70 + sk.skid * 900); set(this.powder.g, g * sk.powder * (Math.min(0.22, v * 0.012) + sk.skid * 0.4), 0.04); set(this.powder.f, 420 + v * 26);
  }
  hit(freq, dur, vol, type = 'lowpass') { if (!this.ctx) return; const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noise; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; const g = c.createGain(); g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur); s.connect(f).connect(g).connect(this.master); s.start(0, Math.random() * 3, dur + 0.05); }
  tone(freq, dur, vol, delay = 0, type = 'sine') { if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + delay; o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05); }
  plant(s) { this.hit(1900, 0.09, 0.32 * s, 'bandpass'); this.tone(1250, 0.05, 0.05 * s, 0, 'triangle'); }
  land(i) { this.hit(160 + i * 12, 0.35, Math.min(1.4, 0.25 + i * 0.12)); this.hit(1500, 0.25, Math.min(0.5, i * 0.05), 'bandpass'); }
  crash() { this.hit(260, 0.9, 1.5); this.hit(1200, 0.7, 0.5, 'bandpass'); }
  brush() { this.hit(3200, 0.3, 0.35, 'bandpass'); }
  gate() { this.tone(880, 0.16, 0.12); this.tone(1318, 0.22, 0.1, 0.07); }
  miss() { this.tone(196, 0.25, 0.14, 0, 'triangle'); }
  beep(hi) { this.tone(hi ? 1174 : 587, hi ? 0.5 : 0.16, 0.18); }
  finish() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.6, 0.14, i * 0.12)); }
  click() { this.tone(720, 0.05, 0.08, 0, 'triangle'); }
}
