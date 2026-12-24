// A simple skier used for the attract mode and the automated tests.
import { centerX, zoneIndexAt, ZONES } from './course.js';
import { clamp, wrapPi } from './noise.js';

export class Autopilot {
  constructor(obstacles) { this.obs = obstacles; this.side = 1; this.wait = 0; this.near = []; }
  update(sk, dt) {
    const s = -sk.p.z, v = Math.max(3, sk.speed), z = ZONES[zoneIndexAt(s)];
    const look = clamp(v * 1.3, 8, 34), wide = z.id === 'face' || z.id === 'bowl' || z.id === 'schuss';
    let tx = centerX(s + look) + (wide ? 13 * Math.sin(s / 24) : 0);
    // Steer around trees in a corridor ahead.
    let best = 1e9, push = 0; const h = sk.heading, fx = Math.sin(h), fz = -Math.cos(h);
    for (let a = 4; a < look + 8; a += 7) for (const o of this.obs.near(sk.p.x + fx * a, sk.p.z + fz * a, this.near)) {
      const dx = o.x - sk.p.x, dz = o.z - sk.p.z, f = dx * fx + dz * fz, l = -dx * fz + dz * fx;
      if (f > 0 && f < best && Math.abs(l) < 1.9 + o.r) { best = f; push = l > 0 ? -1 : 1; }
    }
    if (push && best < v * 1.5) tx = sk.p.x + push * 9 * (1.3 - best / (v * 1.6)) + fx * look;
    const err = wrapPi(Math.atan2(tx - sk.p.x, look) - h);
    sk.input.lean += (clamp(err * 2.4, -1, 1) - sk.input.lean) * Math.min(1, dt * 9);
    const limit = { glades: 9, moguls: 8.5, gully: 12.5, woods: 9, park: 16.5, bowl: 17, schuss: 23, face: 18 }[z.id] ?? 12;
    sk.input.brake = 0; sk.input.tuck = sk.speed < limit * 0.7 ? 1 : 0;
    this.wait -= dt;
    if (sk.grounded && this.wait <= 0 && (sk.speed > limit || Math.abs(err) > 0.75 || (z.id === 'moguls' && sk.speed > 6.5))) {
      this.side = Math.abs(err) > 0.35 ? Math.sign(err) : -this.side;
      sk.plant(this.side, 0.85); this.wait = 0.75;
    }
    if (sk.speed < 2 && sk.grounded) sk.push(2 * dt * 3);
  }
}
