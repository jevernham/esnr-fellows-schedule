// A simulated person plays seat 0 with physical hands: real poses, swing speed and aiming noise,
// at 72 Hz, through the same contact code the headset uses.
import assert from 'node:assert';
import { Vector3, Quaternion, Matrix4 } from '../vendor/three.module.min.js';
import { Game } from '../js/game.js';
import * as P from '../js/physics.js';

export function play(cfg, { noise = 1, seconds = 240, seed = 3 } = {}) {
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647, gs = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(6.283 * rng());
  const g = new Game(cfg, rng), dt = 1 / 72;
  const mk = () => ({ active: true, block: 0, p0: new Vector3(), p1: new Vector3(0, 1, 9), q0: new Quaternion(), q1: new Quaternion(), pos: new Vector3(), quat: new Quaternion(), iq: new Quaternion(), v: new Vector3(), w: new Vector3(), vel: new Vector3(), ang: new Vector3() });
  const hand = mk(); g.human.hands = [hand];
  const out = { pts: [0, 0], why: {}, touch: 0, cues: 0, serves: 0, legal: 0, dash: 0, rally: 0 };
  let swing = null, cue = null, hold = 0;
  g.on((t, d) => {
    if (t === 'point') { out.pts[d.team]++; out.why[d.why] = (out.why[d.why] || 0) + 1; out.rally += g.rally; swing = null; if (d.over) out.over = true; }
    if (t === 'touch' && d.i === 0) { out.touch++; swing = null; assert(g.ball.v.length() < 40); }
    if (t === 'plan' && d.i === 0) out.cues++;
    if (t === 'net' && g.serving && g.server === 0) out.legal++;
  });
  const aim = (p, tHit, vi, vo) => {                       // choose the swing that turns vi into vo
    const n = vo.clone().sub(vi), k = (1 + P.HAND_E) * P.HAND_MASS / (P.HAND_MASS + P.BALL_M), sp = n.length() / k; n.normalize();
    n.add(new Vector3(gs(), gs(), gs()).multiplyScalar(0.055 * noise)).normalize();
    const vh = Math.max(0.3, sp + vi.dot(n)) * (1 + gs() * 0.07 * noise);
    const c = p.clone().addScaledVector(n, -P.BALL_R - 0.012).add(new Vector3(gs(), gs(), gs()).multiplyScalar(0.018 * noise));
    const y = Math.abs(n.y) > 0.9 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0); y.addScaledVector(n, -y.dot(n)).normalize();
    swing = { t: tHit + gs() * 0.008 * noise, c, v: n.clone().multiplyScalar(vh), q: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(n, y, new Vector3().crossVectors(n, y))) };
  };
  for (let i = 0; i < seconds / dt && !out.over; i++) {
    if (g.state === 'preServe' && g.server === 0) {
      g.ball.p.copy(g.human.head).addScaledVector(g.human.head.clone().setY(0).normalize(), -0.42).setY(1.15);
      if (++hold > 60) {
        hold = 0; out.serves++; g.humanToss(new Vector3(gs() * 0.08 * noise, 3.3, gs() * 0.08 * noise).multiplyScalar(g.pace));
        const s = P.predict(g.ball, { maxNet: 0 }).path.find(s => s.v.y < 0 && s.p.y < 1.55);
        aim(s.p, g.t + s.t, s.v, P.solveDirect(s.p, new Vector3(gs() * 0.08, 0, gs() * 0.08), 10));
      }
    }
    if (g.cue && g.cue !== cue) {
      cue = g.cue; const s = P.predict(g.ball, { maxNet: 1 }).path.reduce((a, b) => Math.abs(b.t - (cue.t - g.t)) < Math.abs(a.t - (cue.t - g.t)) ? b : a);
      const attack = cue.kind === 'spike', vo = attack ? P.solveDirect(s.p, new Vector3(gs() * 0.1, 0, gs() * 0.1), 9) : P.solveLob(s.p, g.setTarget(0, 1, g.touches), 2.6);
      if (vo) aim(s.p, cue.t, s.v, vo);
    }
    // Move the hand along the swing; velocities are in real time, positions in game time.
    hand.p0.copy(hand.p1); hand.q0.copy(hand.q1); const tn = g.t + dt * g.pace;
    if (swing && Math.abs(swing.t - tn) < 0.12) {
      hand.p1.copy(swing.c).addScaledVector(swing.v, tn - swing.t); hand.q1.copy(swing.q); hand.v.copy(swing.v).multiplyScalar(g.pace);
      if (hand.p0.distanceTo(hand.p1) > 1) { hand.p0.copy(hand.p1); hand.q0.copy(hand.q1); }
      const reach = swing.c.distanceTo(new Vector3(g.human.head.x, 1.35, g.human.head.z)); out.reach = Math.max(out.reach || 0, reach); out.reachSum = (out.reachSum || 0) + reach; out.reachN = (out.reachN || 0) + 1;
    } else { hand.p1.set(0, 1, 9); hand.v.set(0, 0, 0); if (swing && swing.t < tn) swing = null; }
    g.update(dt); if (g.human.moving) out.dash += dt;
    assert(Number.isFinite(g.ball.p.x + g.human.rig.x));
  }
  out.min = g.t / 60; return out;
}
const f = o => `pts ${o.pts}  touches ${o.touch}/${o.cues} cues  serves on net ${o.legal}/${o.serves}  rally ${(o.rally / (o.pts[0] + o.pts[1] || 1)).toFixed(1)}  reach avg ${(o.reachSum / o.reachN).toFixed(2)} m  auto-moving ${o.dash.toFixed(0)} s  ${JSON.stringify(o.why)}`;
for (const [name, cfg, noise] of [
  ['strong/easy  ', { assist: 'strong', skill: 'easy' }, 1.5], ['light/medium ', { assist: 'light', skill: 'medium' }, 1], ['off/hard/real', { assist: 'off', skill: 'hard', pace: 100 }, 0.6],
  ['room only    ', { assist: 'strong', feet: 'room' }, 1], ['long stride  ', { assist: 'strong', feet: 'amp' }, 1],
  ['spike drill  ', { mode: 'spike' }, 1], ['serve drill  ', { mode: 'serve' }, 1], ['receive drill', { mode: 'defend' }, 1]]) {
  const o = play({ points: 21, ...cfg }, { noise }); console.log(name, f(o));
  assert(o.touch > 5, name + ' human gets touches'); assert(o.pts[0] > 0, name + ' human can score');
}
