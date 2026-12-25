// Skier dynamics: a point mass on edged skis, integrated at 240 Hz over the terrain.
//
// On snow:  gravity, terrain normal force (so compressions load the skis and crests unload them),
//           Coulomb snow friction, powder ploughing drag, air drag that depends on stance.
// Carving:  leaning by phi balances centripetal and gravitational load, r = v^2 / (g tan phi),
//           limited below by the ski's sidecut, r >= Rsc cos phi. So lean turns tighten at low speed
//           and become long arcs at high speed.
// Pivoting: a pole plant unweights the skis and rotates them across the direction of travel.
//           Edge friction then bends the path and scrubs speed.
import { clamp, lerp, smooth, wrapPi } from './noise.js';
import { Tricks } from './tricks.js';

export const G = 9.81, MASS = 80;
export const SKI = { sidecut: 16, maxLean: 0.98 };
const DT = 1 / 240, BODY = 0.24;

export class Skier {
  constructor(terrain, obstacles, flex) {
    this.t = terrain; this.obs = obstacles; this.flex = flex; this._nearFlex = [];
    this.p = { x: 0, y: 0, z: 0 }; this.v = { x: 0, y: 0, z: 0 }; this.n = { x: 0, y: 1, z: 0 };
    this.input = { lean: 0, tuck: 0, brake: 0, trim: 0 }; this.free = false; this.tricks = new Tricks(); this.mog = null;
    this.events = []; this._near = []; this._acc = 0;
    this.reset(0, 0, 0);
  }
  reset(x, z, heading = 0, speed = 0) {
    this.mog?.reset(-z); const y = this.t.sample(x, z, this.n, this.mog?.absorb);
    Object.assign(this.p, { x, y, z });
    const fx = Math.sin(heading), fz = -Math.cos(heading), n = this.n;
    const fy = -(fx * n.x + fz * n.z) / n.y, l = speed / Math.hypot(fx, fy, fz);
    Object.assign(this.v, { x: fx * l, y: fy * l, z: fz * l });
    this.heading = heading; this.lean = 0; this.pivot = 0; this.pivotAge = 9; this.pivotTau = 0.13; this.slip = 0; this.skid = 0;
    this.grounded = true; this.airTime = 0; this.gap = 0; this.load = 1; this.turnRate = 0; this.crashed = false;
    this.takeoff = null; this.speed = speed; this._near.length = this._nearFlex.length = 0; this._ck = 5; const k = this.tricks; k.active = false; k.q = [0, 0, 0, 1]; k.pose = null; k.w = 0; k.wind = [0, 0, 0]; k.L = [0, 0, 0]; k.revert = 0; this.powder = 0; this.prePop = 0; this.events.length = 0;
  }
  emit(type, d) { this.events.push({ type, ...d }); }

  /** Pole plant. side: +1 right, -1 left. strength about 0.7 to 1.2. */
  plant(side, strength = 1) {
    if (!this.grounded && this.gap > 0.4) return false;
    if (this.mog) { this.emit('plant', { side, strength }); this.mog.plant(this, side); return true; }
    const v = this.speed, fall = this.fallHeading(); this.pivotTau = 0.13;
    const step = lerp(1.1, 0.44, smooth(8, 27, v)) * strength;    // 63 deg slow, 25 deg fast
    // Rotate by one step, and at least far enough to cross the fall line, as in linked short turns.
    let target = this.heading + this.pivot + side * step;
    const cross = fall + side * step * 0.6;
    if ((target - cross) * side < 0) target = cross;
    target = this.heading + clamp(target - this.heading, -1.7 * step, 1.7 * step);
    target = fall + clamp(wrapPi(target - fall), -1.45, 1.45);     // never past a full traverse
    this.pivot = wrapPi(target - this.heading); this.pivotAge = 0;
    this.emit('plant', { side, strength });
    return true;
  }
  /** Leg extension. Real standing-jump take-off speeds are about 2 to 2.8 m/s. */
  pop(dv = 2.4) {
    if (!this.grounded) return;
    const n = this.n; this.v.x += n.x * dv; this.v.y += n.y * dv; this.v.z += n.z * dv;
    this.p.y += 0.03; this.emit('pop', {});
  }
  /** Double-pole push along the skis. Useful only below about 6 m/s. */
  push(handSpeed) {
    if (!this.grounded) return;
    const eff = clamp(1 - this.speed / 6.5, 0, 1) * clamp(handSpeed, 0, 2.5) * 0.85;
    this.v.x += Math.sin(this.heading) * eff; this.v.z -= Math.cos(this.heading) * eff;
  }
  /** Heading of steepest descent, 0 = straight down the course (-z), positive to the right. */
  fallHeading() { return this.n.y > 0.9995 ? 0 : clamp(Math.atan2(this.n.x, -this.n.z), -1.2, 1.2); }

  update(dt) {
    this._acc = Math.min(this._acc + dt, 0.1);
    while (this._acc >= DT) { this.stepOnce(DT); if (!this.crashed) this.mog?.step(this, DT); this._acc -= DT; if (this.crashed) { this._acc = 0; break; } }
  }

  stepOnce(dt) {
    const { p, v, n, input } = this;
    const speed = Math.hypot(v.x, v.y, v.z);
    // Lean follows the hands with the lag of moving a body over its feet.
    this.lean += (clamp(input.lean, -1, 1) * SKI.maxLean - this.lean) * (1 - Math.exp(-dt / 0.16));

    // Free motion: gravity and air drag. CdA 0.60 m^2 standing, 0.22 m^2 in a tuck; air at 2000 m.
    const cda = lerp(0.6, 0.22, input.tuck), drag = 0.5 * 1.0 * cda * speed / MASS;
    v.x -= v.x * drag * dt; v.z -= v.z * drag * dt; v.y -= (v.y * drag + G) * dt;
    p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;

    const h = this.t.sample(p.x, p.z, n, this.mog?.absorb);
    this.gap = p.y - h;
    let contact = this.gap <= 0;
    // Legs extend to keep the skis on the snow over small dips, but not off a lip.
    if (!contact && this.grounded && this.gap < 0.07 && this.airTime < 0.05) {
      const vn = v.x * n.x + v.y * n.y + v.z * n.z;
      if (vn < 0.08) contact = true;                  // at most about 3 g of downward leg travel
    }

    if (contact) {
      const vn = v.x * n.x + v.y * n.y + v.z * n.z;
      if (!this.grounded && this.airTime > 0.12) this.land(-vn, speed);
      if (this.crashed) return;
      p.y = h;
      const s0 = Math.hypot(v.x, v.y, v.z);
      v.x -= vn * n.x; v.y -= vn * n.y; v.z -= vn * n.z;
      if (vn < 0 && vn > -1.2) {                       // smooth curvature redirects without losing energy
        const s1 = Math.hypot(v.x, v.y, v.z); if (s1 > 0.5) { const k = s0 / s1; v.x *= k; v.y *= k; v.z *= k; }
      }
      const load = clamp(-vn / dt / G, 0, 4);
      this.load += (load - this.load) * (1 - Math.exp(-dt / 0.05));
      this.grounded = true; this.airTime = 0; if (this.free) this.tricks.windup(dt);
      this.snowForces(dt, clamp(this.load, 0.15, 2.5));
    } else {
      if (this.grounded) this.takeoff = { x: p.x, y: p.y, z: p.z, speed };
      this.grounded = false; this.airTime += dt; this.load *= 1 - dt * 12; this.skid *= 1 - dt * 10; this.slip *= 1 - dt * 6; this.powder *= 1 - dt * 8;
      if (this.free) this.tricks.step(this, dt); else if (this.airTime > 0.15) this.heading += this.lean * 0.35 * dt;
      this.turnRate = 0;
    }
    if (p.x > 184) { p.x = 184; v.x = Math.min(0, v.x); } else if (p.x < -184) { p.x = -184; v.x = Math.max(0, v.x); }
    if (p.z > -3) { p.z = -3; v.z = Math.min(0, v.z); } else if (p.z < -3050) { p.z = -3050; v.z = Math.max(0, v.z); }
    this.speed = Math.hypot(v.x, v.y, v.z);
    this.collide();
  }

  snowForces(dt, load) {
    const { v, n, input } = this, gN = G * n.y * load;         // normal force per unit mass
    const groom = this.t.groomAt(this.p.x, this.p.z), pow = 1 - groom;
    const vh = Math.hypot(v.x, v.z), speed = Math.hypot(v.x, v.y, v.z), al = Math.abs(this.lean);
    const fall = this.fallHeading();

    // Yaw: pivot from a plant, carve from lean, and a flat ski's drift toward the fall line.
    this.pivotAge += dt;
    let yaw = 0;
    if (Math.abs(this.pivot) > 1e-3) { const r = this.pivot * (1 - Math.exp(-dt / this.pivotTau)); yaw += r; this.pivot -= r; }
    let carve = 0;
    if (al > 0.02 && speed > 0.4 && !this.mog) {
      const balance = gN * Math.tan(al) / Math.max(speed, 1), sidecut = speed / (SKI.sidecut * Math.cos(al));
      carve = Math.sign(this.lean) * Math.min(balance, sidecut) * (0.35 + 0.65 * smooth(0, 5, speed));
      const off = wrapPi(this.heading - fall);
      if (off * carve > 0) carve *= 1 - smooth(1.1, 1.5, Math.abs(off));   // stop at a traverse
    }
    this.turnRate = carve; yaw += carve * dt;
    const sinT = Math.sqrt(Math.max(0, 1 - n.y * n.y));
    yaw += 0.9 * sinT * (1 - smooth(0, 0.25, al)) * Math.sin(wrapPi(fall - this.heading)) * dt * smooth(0.35, 1, this.pivotAge);
    this.heading += yaw;

    // Ski frame on the snow surface.
    let fx = Math.sin(this.heading), fz = -Math.cos(this.heading), fy = -(fx * n.x + fz * n.z) / n.y;
    const fl = 1 / Math.hypot(fx, fy, fz); fx *= fl; fy *= fl; fz *= fl;
    const rx = fy * n.z - fz * n.y, ry = fz * n.x - fx * n.z, rz = fx * n.y - fy * n.x;
    let vf = v.x * fx + v.y * fy + v.z * fz, vr = v.x * rx + v.y * ry + v.z * rz;
    this.slip = vh > 0.5 ? Math.atan2(vr, Math.max(0.2, vf)) : 0;

    // Edge grip. A clean carve holds far more than a skidding ski; pivoting briefly releases the edge.
    const aslip = Math.abs(this.slip);
    const held = (this.mog ? 1.35 : 1) * lerp(1.7, lerp(0.95, 0.78, pow), smooth(0.06, 0.25, aslip));
    const release = lerp(0.35, 1, smooth(0.03, 0.2, this.pivotAge));
    const dvMax = gN * held * release * dt, dv = clamp(-vr, -dvMax, dvMax);
    // A bent, edged ski turns part of the lateral impulse into a change of direction, not heat.
    const before = Math.hypot(vf, vr); vr += dv;
    if (aslip > 0.02 && vf > 0) { const after = Math.hypot(vf, vr); vf += (before - after) * lerp(0.4, 0.08, smooth(0.12, 0.6, aslip)); }
    this.skid += ((Math.abs(dv) / dt > 1 && aslip > 0.08 ? Math.min(1, Math.abs(vr) / 6) : 0) - this.skid) * (1 - Math.exp(-dt / 0.06));

    // Along-ski resistance: glide friction, ploughing in soft snow, snowplough braking.
    const mu = lerp(0.035, 0.06, pow) + input.brake * (this.mog ? 0.12 : 0.55) + input.trim + this.skid * 0.12;    // edges chatter and plough while skidding
    let res = mu * gN + pow * (0.055 * speed + 0.0012 * speed * speed) + 0.02 * al * gN;
    res = Math.min(res * dt, Math.abs(vf));
    vf -= Math.sign(vf) * res;
    if (input.brake > 0.5 && !this.mog && Math.hypot(vf, vr) < 0.25) { vf = 0; vr = 0; }
    this.powder = pow;
    v.x = fx * vf + rx * vr; v.y = fy * vf + ry * vr; v.z = fz * vf + rz * vr;
  }

  land(impact, speed) {
    const t = this.takeoff, air = this.airTime;
    const dist = t ? Math.hypot(this.p.x - t.x, this.p.z - t.z) : 0;
    const travel = Math.atan2(this.v.x, -this.v.z), mis = Math.abs(wrapPi(travel - this.heading));
    // Impact normal to the snow: 9.5 m/s equals a flat drop of about 4.6 m. Powder forgives more.
    const limit = 9.5 + 2.5 * (1 - this.t.groomAt(this.p.x, this.p.z));
    if (this.tricks.active) { const why = this.tricks.land(this, impact, limit + 2); if (why) this.crash(why, impact); else this.emit('land', { impact, air, dist, clean: true, trick: true }); return; }
    if (impact > limit || (mis > 1.0 && speed > 7)) { this.crash('landing', impact); return; }
    this.emit('land', { impact, air, dist, clean: impact < 5.5 && mis < 0.35 });
    if (impact > 5) { const k = 1 - 0.02 * (impact - 5); this.v.x *= k; this.v.z *= k; }
  }

  crash(reason, force) { if (this.crashed) return; this.crashed = true; this.emit('crash', { reason, force }); this.v.x = this.v.y = this.v.z = 0; this.speed = 0; }

  collide() {
    const { p, v } = this;
    if ((this._ck = (this._ck | 0) + 1) % 6 === 0) { this.obs?.near(p.x, p.z, this._near); this.flex?.near(p.x, p.z, this._nearFlex); }
    for (const o of this._near) {
      const top = o.top ?? o.y + (o.h || o.r * 0.9); if (p.y > top || (o.bottom !== undefined && p.y + 1.6 < o.bottom)) continue;
      const dx = p.x - o.x, dz = p.z - o.z; let nx, nz, depth;
      if (o.hw === undefined) {
        const R = o.r * (o.h ? 1 : 0.8) + BODY, d2 = dx * dx + dz * dz; if (d2 > R * R) continue;
        const d = Math.sqrt(d2) || 1e-3; nx = dx / d; nz = dz / d; depth = R - d;
      } else {                                         // oriented box, in its own frame
        const c = Math.cos(o.ry), s = Math.sin(o.ry), lx = dx * c - dz * s, lz = dx * s + dz * c;
        const cx = clamp(lx, -o.hw, o.hw), cz = clamp(lz, -o.hd, o.hd); let ex = lx - cx, ez = lz - cz, d = Math.hypot(ex, ez);
        if (d > BODY) continue;
        if (d > 1e-6) { ex /= d; ez /= d; depth = BODY - d; }
        else if (o.hw - Math.abs(lx) < o.hd - Math.abs(lz)) { ex = Math.sign(lx) || 1; ez = 0; depth = o.hw - Math.abs(lx) + BODY; }
        else { ex = 0; ez = Math.sign(lz) || 1; depth = o.hd - Math.abs(lz) + BODY; }
        nx = ex * c + ez * s; nz = -ex * s + ez * c;
      }
      const vn = v.x * nx + v.z * nz;
      if (vn < -4 && !o.net) { this.crash(o.type ?? (o.h ? 'tree' : 'rock'), -vn); return; }
      p.x += nx * depth; p.z += nz * depth;
      if (vn < 0) {
        // Safety netting swallows the impact; hard things push back a little.
        const e = o.net ? 1 : 1.2; v.x -= e * vn * nx; v.z -= e * vn * nz; if (o.net) { v.x *= 0.9; v.z *= 0.9; }
        if (vn < -0.4) this.emit('bump', { force: -vn, x: p.x, z: p.z, kind: o.type ?? (o.h ? 'tree' : 'rock') });
      }
    }
    // Hinged race gates and course markers bend out of the way for a small cost in speed.
    for (const o of this._nearFlex) {
      const dx = p.x - o.x, dz = p.z - o.z; if (dx * dx + dz * dz > 0.09 || p.y > o.y + o.h || o.e.cool > 0 || this.speed < 0.5) continue;
      o.e.cool = 0.6; v.x *= 0.985; v.y *= 0.985; v.z *= 0.985; this.emit('flex', { e: o.e, x: o.x, z: o.z, y: o.y, dx: v.x / this.speed, dz: v.z / this.speed, speed: this.speed });
    }
  }
}
