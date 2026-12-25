// Sound. Recorded snow, wood and metal (see samples.js) placed around the listener with HRTF panning:
// each ski's edge is heard where that ski is, trees rush past on their own side, and the lift hums from
// its line. Wind is shaped noise, driven separately at each ear by how that ear faces the airflow.
import { SAMPLES } from './samples.js';

const lerp = (a, b, t) => a + (b - a) * t, clamp01 = (v) => Math.max(0, Math.min(1, v));

export class Sound {
  constructor() { this.on = true; this.ctx = null; this.buf = {}; this.pass = new Map(); this.last = {}; }
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (A) this.open(new A());
  }
  /** Build the graph on a context. The tests pass an OfflineAudioContext. */
  open(c) {
    this.ctx = c; this.master = c.createGain(); this.master.gain.value = this.on ? 0.8 : 0; // Gentle compression, then a curve that rounds off peaks instead of clipping them.
    const comp = c.createDynamicsCompressor(), soft = c.createWaveShaper(), curve = new Float32Array(1025); comp.threshold.value = -10; comp.ratio.value = 4; comp.attack.value = 0.004; for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; curve[i] = 0.95 * Math.tanh(x * 1.25) / Math.tanh(1.25); } soft.curve = curve;
    const trim = c.createGain(); trim.gain.value = 0.62; this.master.connect(comp).connect(trim).connect(soft).connect(c.destination);
    const len = c.sampleRate * 4, noise = this.noise = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = noise.getChannelData(ch); let lo = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; lo += (w - lo) * 0.06; d[i] = w * 0.45 + lo * 2.2; } }   // between white and brown, like turbulence

    // Wind: one independent noise channel, filter and gain per ear.
    const merge = c.createChannelMerger(2); merge.connect(this.master); this.wind = [0, 1].map((ch) => {
      const s = c.createBufferSource(); s.buffer = this.mono(noise, ch); s.loop = true; const f = c.createBiquadFilter(), h = c.createBiquadFilter(), g = c.createGain(); f.type = 'lowpass'; f.Q.value = 0.3; h.type = 'highpass'; h.frequency.value = 70; g.gain.value = 0; s.connect(f).connect(h).connect(g).connect(merge, 0, ch); s.start(0, ch * 1.3); return { f: f.frequency, g: g.gain };
    });
    this.skis = [0, 1].map(() => { const p = this.panner(0.7, 1); p.connect(this.master); return p; });
    this.lift = this.panner(9, 1.3); this.lift.connect(this.master); { const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = 49; o2.type = 'triangle'; o2.frequency.value = 98.6; f.type = 'lowpass'; f.frequency.value = 260; g.gain.value = 0.09; o.connect(f); o2.connect(f); f.connect(g).connect(this.lift); o.start(); o2.start(); }
    this.ready = Promise.all(Object.entries(SAMPLES).map(async ([k, b64]) => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i); this.buf[k] = await c.decodeAudioData(a.buffer); }))
      .then(() => { this.edges = this.loops('edge', 1700); this.glides = this.loops('glide', 500); this.loaded = true; }).catch((e) => console.warn('Recorded sounds unavailable:', e));
  }
  mono(b, ch) { const o = this.ctx.createBuffer(1, b.length, b.sampleRate); o.copyToChannel(b.getChannelData(ch), 0); return o; }
  /** Crossfade the end of a clip into its start, so codec padding cannot click. */
  seamless(b, fade = 0.12) { const d = b.getChannelData(0), n = Math.floor(fade * b.sampleRate), o = this.ctx.createBuffer(1, d.length - n, b.sampleRate), q = o.getChannelData(0); for (let i = 0; i < q.length; i++) q[i] = i < n ? d[i] * Math.sqrt(i / n) + d[q.length + i] * Math.sqrt(1 - i / n) : d[i]; return o; }
  loops(name, freq) {
    const c = this.ctx, b = this.seamless(this.buf[name]);
    return this.skis.map((pan, i) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; s.loop = true; f.type = 'highshelf'; f.frequency.value = freq; f.gain.value = -10; g.gain.value = 0; s.connect(f).connect(g).connect(pan); s.start(0, i * 1.7 % b.duration); return { g: g.gain, tone: f.gain, rate: s.playbackRate }; });
  }
  panner(ref, roll) { const p = this.ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = roll; p.maxDistance = 400; return p; }
  move(p, x, y, z, k = 0.02) { if (p.positionX) { const t = this.ctx.currentTime; if (p.moved) { p.positionX.setTargetAtTime(x, t, k); p.positionY.setTargetAtTime(y, t, k); p.positionZ.setTargetAtTime(z, t, k); } else { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; p.moved = true; } } else p.setPosition(x, y, z); }
  mute(m) { this.on = !m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05); }

  /** ear: { p, f, u } head position, forward and up. env: { skis, near, towers }. */
  update(sk, active, ear, env = {}) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, set = (p, v, k = 0.06) => p.setTargetAtTime(v, t, k), v = active ? sk.speed : 0, g = sk.grounded ? 1 : 0, L = c.listener;
    const { p, f, u } = ear; if (Math.hypot(p.x - (this.ex ?? 1e9), p.z - (this.ez ?? 1e9)) > 6) { for (const q of [...this.skis, this.lift]) q.moved = false; L.moved = false; } this.ex = p.x; this.ez = p.z;
    this.move(L, p.x, p.y, p.z); if (L.forwardX) { set(L.forwardX, f.x, 0.02); set(L.forwardY, f.y, 0.02); set(L.forwardZ, f.z, 0.02); set(L.upX, u.x, 0.02); set(L.upY, u.y, 0.02); set(L.upZ, u.z, 0.02); } else L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);

    // An ear turned into the flow hears more, and brighter, turbulence than the one behind the head.
    const rx = f.y * u.z - f.z * u.y, ry = f.z * u.x - f.x * u.z, rz = f.x * u.y - f.y * u.x, sp = Math.max(1, sk.speed), face = (rx * sk.v.x + ry * sk.v.y + rz * sk.v.z) / sp, k = Math.min(1.15, v / 30), gust = 1 + 0.16 * Math.sin(t * 1.7) * Math.sin(t * 0.63 + 1);
    this.wind.forEach((w, i) => { const e = (i ? 1 : -1) * face; set(w.g, (0.014 + 1.15 * k * k) * gust * (1 + 0.5 * e) * (1 - 0.35 * (sk.input?.tuck ?? 0) * 0.5)); set(w.f, 180 + v * 62 * (1 + 0.35 * e)); });

    const skis = env.skis ?? [sk.p, sk.p]; this.skis.forEach((q, i) => this.move(q, skis[i].x, skis[i].y ?? sk.p.y, skis[i].z));
    if (this.loaded) {
      const hard = 1 - sk.powder, work = Math.min(1.2, sk.skid * 1.15 + Math.abs(sk.lean) * Math.min(1, v / 13) * 0.42);
      for (const i of [0, 1]) {
        const out = clamp01(0.5 - (i ? 1 : -1) * Math.sign(sk.lean) * Math.min(1, Math.abs(sk.lean) * 3) * 0.34);         // the outside ski carries the turn
        set(this.edges[i].g, g * hard * work * out * 5 * Math.min(1, v / 3), 0.03); set(this.edges[i].tone, lerp(-12, 4, clamp01(sk.skid + v / 45))); set(this.edges[i].rate, 0.8 + v * 0.014 + sk.skid * 0.15);
        set(this.glides[i].g, g * (hard * Math.min(0.45, v * 0.03) + sk.powder * Math.min(1.3, v * 0.08) + sk.powder * sk.skid * 0.4), 0.04); set(this.glides[i].tone, lerp(-14, -2, clamp01(v / 28))); set(this.glides[i].rate, 0.7 + v * 0.02);
      }
    }
    if (env.towers?.length) { let b = env.towers[0], bd = 1e9; for (const o of env.towers) { const d = (o.x - p.x) ** 2 + (o.z - p.z) ** 2; if (d < bd) { bd = d; b = o; } } if (b !== this.tower) { this.tower = b; this.lift.moved = false; } this.move(this.lift, b.x, b.y, b.z); if (active && t > (this.clack ?? 0)) { this.clack = t + 9 + Math.random() * 3; if (bd < 90 ** 2) this.play('clunk', 0.5, { at: b, ref: 8, rate: 0.7 }); } }

    // Trees within a few metres go by with a rush of displaced air.
    if (active && v > 6 && env.near) for (const o of env.near) {
      if (!o.h || o.type || this.pass.get(o) > t) continue; const dx = o.x - p.x, dz = o.z - p.z, ahead = (dx * sk.v.x + dz * sk.v.z) / v, side = Math.abs(dx * sk.v.z - dz * sk.v.x) / v;
      if (side < 5 && ahead > 0 && ahead < v * 0.2) { this.pass.set(o, t + 3); this.whoosh({ x: o.x, y: p.y, z: o.z }, 5 * Math.min(1.8, (v / 15) ** 2) * (1 - side / 7), ahead / v); }
    }
    if (this.pass.size > 60) for (const [o, e] of this.pass) if (e < t) this.pass.delete(o);
  }
  whoosh(at, vol, peak) { const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = this.panner(1.6, 1.2); s.buffer = this.noise; f.type = 'bandpass'; f.Q.value = 0.7; f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(1500, t + peak); f.frequency.exponentialRampToValueAtTime(420, t + peak + 0.28); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + peak); g.gain.exponentialRampToValueAtTime(0.001, t + peak + 0.3); this.move(p, at.x, at.y, at.z); s.connect(f).connect(g).connect(p).connect(this.master); s.start(0, Math.random() * 3, peak + 0.35); s.onended = () => p.disconnect(); }
  /** Play one of a family of recordings, never the same one twice running. */
  play(name, vol, { at, rate = 1, ref = 1.2, cut } = {}) {
    if (!this.loaded) return; const c = this.ctx, set = Object.keys(this.buf).filter((k) => k.startsWith(name) && /\d$/.test(k)); let k = set[Math.floor(Math.random() * set.length)]; if (k === this.last[name] && set.length > 1) k = set[(set.indexOf(k) + 1) % set.length]; this.last[name] = k;
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = this.buf[k]; s.playbackRate.value = rate * (0.94 + Math.random() * 0.12); g.gain.value = vol; let n = s.connect(g); if (cut) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; n = n.connect(f); }
    if (at) { const p = this.panner(ref, 1); this.move(p, at.x, at.y, at.z); n = n.connect(p); s.onended = () => p.disconnect(); } n.connect(this.master); s.start();
  }
  tone(freq, dur, vol, delay = 0, type = 'sine') { if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + delay; o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05); }
  plant(s, at) { this.play('snow', 0.9 * s, { at, rate: 1.5 }); }
  land(i, at) { this.play('thud', Math.min(1.3, 0.2 + i * 0.12), { rate: 0.8 }); this.play('snow', Math.min(1.4, 0.3 + i * 0.13), { rate: 0.75 }); }
  crash(kind) { this.play('hit', 1.2, { rate: 0.8 }); this.play('snow', 1.3, { rate: 0.55 }); if (/tree|post|tower/.test(kind)) this.play('wood', 1.1, { rate: 0.8 }); if (/sign|building/.test(kind)) this.play('plank', 1.2, { rate: 0.8 }); }
  brush(kind, at) { this.play(kind === 'tree' ? 'brush' : kind === 'net' ? 'snow' : 'plank', 0.9, { at }); }
  pole(at, speed) { this.play('pole', Math.min(1.4, 0.5 + speed * 0.05), { at, rate: 1.1 }); }
  grab() { this.play('brush', 0.45, { rate: 1.5 }); }
  gate() { this.tone(880, 0.16, 0.12); this.tone(1318, 0.22, 0.1, 0.07); }
  trick(n) { [659, 784, 988, 1318].slice(0, 1 + Math.min(3, n)).forEach((f, i) => this.tone(f, 0.35, 0.11, i * 0.07)); }
  /** One mogul turn: brighter the closer it was to the beat. */
  turn(label) { const f = { perfect: 1175, good: 880, early: 587, late: 440 }[label]; if (f) this.tone(f, 0.09, label === 'perfect' ? 0.09 : 0.06); else this.tone(165, 0.14, 0.09, 0, 'triangle'); }
  miss() { this.tone(196, 0.25, 0.14, 0, 'triangle'); }
  beep(hi) { this.tone(hi ? 1174 : 587, hi ? 0.5 : 0.16, 0.18); }
  finish() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.6, 0.14, i * 0.12)); }
  click() { this.tone(720, 0.05, 0.08, 0, 'triangle'); }
}
