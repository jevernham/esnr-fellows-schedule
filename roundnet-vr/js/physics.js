// Ball flight and contact physics. SI units, y up, net center at the origin.
// No DOM access: this file also runs in Node (see test/).
import { Vector3 } from '../vendor/three.module.min.js';

// ---- Equipment (IRF rules, July 2026) --------------------------------------
export const BALL_R = 0.0477;       // 30 cm circumference
export const BALL_M = 0.070;        // kg, retail spec for the pro ball
export const NET_R = 0.457;         // 91.4 cm inner diameter
export const NET_Y = 0.203;         // 20.3 cm set height
export const NHZ_R = 1.0;           // no-hit zone line, from net center
export const SERVE_R = 2.6;         // service line circle, from net center
export const COURT_R = 8.5;         // outer boundary
// The rules' tension test: dropped from 1.5 m, the ball rebounds 50 cm. That is
// 0.577 in vacuum; 0.596 gives 50 cm once air drag is included (see test/).
export const NET_E = 0.596;

export const G = 9.81;
const RHO = 1.225, CD = 0.5;        // smooth-ish light ball, close to a tennis ball's Cd
const AREA = Math.PI * BALL_R * BALL_R;
const KD = 0.5 * RHO * AREA / BALL_M;
const SPIN_DECAY = 0.25;            // 1/s

export const RIM_TUBE = 0.013;
export const RIM_R = NET_R + RIM_TUBE;
export const RIM_Y = NET_Y - 0.008;
export const POCKET_R = NET_R - 0.055;   // beyond this the rim distorts the bounce
const NET_MU = 0.55;
const NET_PLANE = NET_Y + BALL_R;

export const LEGS = Array.from({ length: 5 }, (_, i) => {
  const a = (i / 5) * Math.PI * 2 + 0.3, s = Math.sin(a), c = Math.cos(a);
  return [new Vector3(s * RIM_R, RIM_Y, c * RIM_R), new Vector3(s * (RIM_R + 0.045), 0, c * (RIM_R + 0.045))];
});

export const makeBall = () => ({ p: new Vector3(), v: new Vector3(), w: new Vector3() });
export const copyBall = (a, b) => { a.p.copy(b.p); a.v.copy(b.v); a.w.copy(b.w); return a; };

const _a = new Vector3(), _b = new Vector3(), _m = new Vector3(), _n = new Vector3(), _u = new Vector3(), _c = new Vector3(), _t = new Vector3();

function accel(v, w, out) {
  const sp = v.length();
  out.set(0, -G, 0);
  if (sp < 1e-4) return out;
  out.addScaledVector(v, -KD * CD * sp);
  const ws = w.length();
  if (ws > 0.5) {
    const cl = 1 / (2 + sp / (BALL_R * ws));          // lift fit used for tennis balls
    _m.crossVectors(w, v);
    const l = _m.length();
    if (l > 1e-6) out.addScaledVector(_m, KD * cl * sp * sp / l);
  }
  return out;
}

/** Midpoint integration step. */
export function fly(b, dt) {
  accel(b.v, b.w, _a);
  _b.copy(b.v).addScaledVector(_a, dt / 2);
  b.p.addScaledVector(_b, dt);
  accel(_b, b.w, _a);
  b.v.addScaledVector(_a, dt);
  b.w.multiplyScalar(1 - SPIN_DECAY * dt);
}

/**
 * Impulse contact between the ball (a hollow sphere, I = 2/3 m r^2) and a surface.
 * n points from the surface to the ball; vs is the surface velocity at the contact.
 * The tangential impulse sticks unless Coulomb friction can't supply it, so
 * brushing the ball puts real spin on it. Returns the normal closing speed.
 */
export function impact(b, n, vs, e, mu, massRatio = 1) {
  _u.copy(b.v).sub(vs);
  const vn = _u.dot(n);
  if (vn >= 0) return 0;
  const jn = -(1 + e) * vn * massRatio;
  _c.copy(n).multiplyScalar(-BALL_R);                 // center -> contact point
  _t.crossVectors(b.w, _c).add(_u).addScaledVector(n, -vn);
  const slip = _t.length();
  b.v.addScaledVector(n, jn);
  if (slip > 1e-5) {
    const jt = Math.min(0.4 * slip * massRatio, mu * jn);
    _t.multiplyScalar(-jt / slip);
    b.v.add(_t);
    b.w.addScaledVector(_m.crossVectors(_c, _t), 1.5 / (BALL_R * BALL_R));
  }
  return -vn;
}

const ZERO = new Vector3();

/** Net response: slightly inward normal off-center, strong and erratic in the pocket. */
function bounceNet(b, rng) {
  const rho = Math.hypot(b.p.x, b.p.z);
  const pocket = rho > POCKET_R;
  let tilt = 0.06 * (rho / NET_R) ** 2, e = NET_E;
  if (pocket) {
    const k = Math.min(1, (rho - POCKET_R) / 0.04);
    tilt += 0.12 + 0.26 * k;
    e *= 1 - 0.18 * k;
    if (rng) tilt += (rng() - 0.5) * 0.16;
  }
  _n.set(0, Math.cos(tilt), 0);
  if (rho > 1e-4) { _n.x = -b.p.x / rho * Math.sin(tilt); _n.z = -b.p.z / rho * Math.sin(tilt); }
  if (pocket && rng) { _n.x += (rng() - 0.5) * 0.1; _n.z += (rng() - 0.5) * 0.1; _n.normalize(); }
  const s = impact(b, _n, ZERO, e, NET_MU);
  b.p.y = NET_PLANE;
  return { type: 'net', speed: s, pocket, rho };
}

/** Resolve collisions with the set and the ground. Returns an event or null. */
export function collide(b, prevY, rng) {
  const rho = Math.hypot(b.p.x, b.p.z);
  if (rho < RIM_R + 0.13 && b.p.y < NET_PLANE + 0.06) {
    // Rim (torus)
    if (rho > 1e-4) {
      _n.set(b.p.x - b.p.x / rho * RIM_R, b.p.y - RIM_Y, b.p.z - b.p.z / rho * RIM_R);
      const d = _n.length();
      if (d < BALL_R + RIM_TUBE && d > 1e-6) {
        _n.divideScalar(d);
        const s = impact(b, _n, ZERO, 0.6, 0.3);
        b.p.addScaledVector(_n, BALL_R + RIM_TUBE - d);
        if (s > 0) return { type: 'rim', speed: s };
      }
    }
    if (rho < NET_R) {
      if (b.v.y < 0 && prevY >= NET_PLANE && b.p.y < NET_PLANE) return bounceNet(b, rng);
      if (b.v.y > 0 && prevY < NET_Y && b.p.y + BALL_R > NET_Y) {
        const s = impact(b, _n.set(0, -1, 0), ZERO, 0.4, NET_MU);
        b.p.y = NET_Y - BALL_R;
        return { type: 'rim', under: true, speed: s };
      }
    }
    for (const [A, B] of LEGS) {
      _u.copy(B).sub(A);
      const t = Math.max(0, Math.min(1, _c.copy(b.p).sub(A).dot(_u) / _u.lengthSq()));
      _n.copy(b.p).sub(A).addScaledVector(_u, -t);
      const d = _n.length();
      if (d < BALL_R + 0.011 && d > 1e-6) {
        _n.divideScalar(d);
        const s = impact(b, _n, ZERO, 0.5, 0.3);
        b.p.addScaledVector(_n, BALL_R + 0.011 - d);
        if (s > 0) return { type: 'rim', speed: s };
      }
    }
  }
  if (b.p.y < BALL_R && b.v.y < 0) {
    b.p.y = BALL_R;
    if (b.v.y > -0.35) { b.v.y = 0; b.v.multiplyScalar(0.97); b.w.multiplyScalar(0.9); return { type: 'rest', rho }; }
    const s = impact(b, _n.set(0, 1, 0), ZERO, 0.28, 0.6);   // sand
    return { type: 'ground', speed: s, rho };
  }
  return null;
}

/**
 * Roll the ball forward to the ground, at most maxNet net bounces.
 * Returns { path: [{t,p,v,net}], netT, end } with `net` = bounces so far.
 */
export function predict(ball, { maxT = 3, dt = 1 / 120, maxNet = 1 } = {}) {
  const b = copyBall(makeBall(), ball), path = [];
  let net = 0, netT = -1, end = 'air', netEvent = null, i = 0;
  for (let t = 0; t < maxT; t += dt, i++) {
    if (i % 2 === 0) path.push({ t, p: b.p.clone(), v: b.v.clone(), net });
    const y = b.p.y;
    fly(b, dt);
    const ev = collide(b, y, null);
    if (!ev) continue;
    if (ev.type === 'net') {
      if (++net > maxNet) { end = 'net'; break; }
      netT = t + dt; netEvent = ev;
    } else { end = ev.type; path.push({ t: t + dt, p: b.p.clone(), v: b.v.clone(), net }); break; }
  }
  return { path, netT, netEvent, end, land: b.p.clone(), ball: b };
}

const _sb = makeBall(), _aim = new Vector3(), _v = new Vector3(), _err = new Vector3();

/** Launch velocity of the given speed that lands on net-plane point q, or null. */
export function solveDirect(p, q, speed, w = ZERO) {
  _aim.set(q.x, NET_PLANE, q.z);
  for (let it = 0; it < 6; it++) {
    _v.copy(_aim).sub(p).setLength(speed);
    _sb.p.copy(p); _sb.v.copy(_v); _sb.w.copy(w);
    let t = 0;
    while (_sb.p.y > NET_PLANE && t < 1.5) { fly(_sb, 1 / 240); t += 1 / 240; }
    if (t >= 1.5) return null;
    _sb.p.addScaledVector(_sb.v, (NET_PLANE - _sb.p.y) / _sb.v.y);   // back up onto the plane
    // Correct direction by angle: shift the aim point by the miss, scaled in y when flat.
    _err.set(q.x - _sb.p.x, 0, q.z - _sb.p.z);
    if (_err.length() < 0.004) return _v.clone();
    const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz) || 1e-3;
    const along = (_err.x * dx + _err.z * dz) / d, fall = Math.max(0.15, -_sb.v.y / Math.hypot(_sb.v.x, _sb.v.z));
    _aim.y += along * fall;
    _aim.x += _err.x - along * dx / d; _aim.z += _err.z - along * dz / d;
  }
  return _err.length() < 0.05 ? _v.clone() : null;
}

/** Launch velocity that lobs from p to pass down through target with the given apex. */
export function solveLob(p, target, apex) {
  apex = Math.max(apex, p.y + 0.12, target.y + 0.12);
  _aim.copy(target);
  let vy = Math.sqrt(2 * G * (apex - p.y));
  for (let it = 0; it < 6; it++) {
    const T = vy / G + Math.sqrt(2 * (Math.max(apex, target.y + 0.05) - target.y) / G);
    _v.set((_aim.x - p.x) / T, vy, (_aim.z - p.z) / T);
    _sb.p.copy(p); _sb.v.copy(_v); _sb.w.set(0, 0, 0);
    let t = 0, top = p.y;
    while ((_sb.v.y > 0 || _sb.p.y > target.y) && t < 3) { fly(_sb, 1 / 240); t += 1 / 240; top = Math.max(top, _sb.p.y); }
    _aim.x += target.x - _sb.p.x; _aim.z += target.z - _sb.p.z;
    vy = Math.sqrt(Math.max(0.5, vy * vy + 2 * G * (apex - top)));
  }
  return _v.clone();
}

// ---- Hand contact -----------------------------------------------------------
// A hand is a rounded slab in its own frame: +X out of the palm, +Y to the
// fingertips, Z across the knuckles.
export const HAND_HALF = new Vector3(0.012, 0.09, 0.046);
export const HAND_E = 0.55;                         // open palm on a soft ball
export const HAND_MASS = 0.8;                       // hand plus some forearm
const _q = new Vector3(), _cl = new Vector3(), _hn = new Vector3(), _hv = new Vector3(), _face = new Vector3();

/** hand: {pos, quat, iq, vel, ang}. Applies the hit and returns closing speed, or 0. */
export function hitWithHand(b, hand, inflate) {
  _q.copy(b.p).sub(hand.pos).applyQuaternion(hand.iq);
  const H = HAND_HALF, k = 1 + inflate * 6;
  _cl.set(Math.max(-H.x, Math.min(H.x, _q.x)), Math.max(-H.y * k, Math.min(H.y * k, _q.y)), Math.max(-H.z * k, Math.min(H.z * k, _q.z)));
  _hn.copy(_q).sub(_cl);
  const d = _hn.length();
  if (d > BALL_R + inflate) return 0;
  if (d > 1e-6) _hn.divideScalar(d); else _hn.set(1, 0, 0);
  // Fingers wrap the ball, so the push follows the palm more than the exact contact point.
  _face.set(_q.x >= 0 ? 1 : -1, 0, 0);
  _hn.lerp(_face, 0.75).normalize().applyQuaternion(hand.quat);
  _hv.copy(b.p).sub(hand.pos).addScaledVector(_hn, -BALL_R);
  _hv.crossVectors(hand.ang, _hv).add(hand.vel);
  return impact(b, _hn, _hv, HAND_E, 0.6, HAND_MASS / (HAND_MASS + BALL_M));
}
