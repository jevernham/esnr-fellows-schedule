import assert from 'node:assert';
import { Vector3, Quaternion } from '../vendor/three.module.min.js';
import * as P from '../js/physics.js';
// 1. IRF tension test: drop from 1.5 m above the net, measure rebound of the ball's underside.
{
  const b = P.makeBall(); b.p.set(0, P.NET_Y + 1.5 + P.BALL_R, 0);
  let hit = false, top = 0;
  for (let i = 0; i < 4000; i++) { const y = b.p.y; P.fly(b, 5e-4); const e = P.collide(b, y, null); if (e) { if (hit) break; hit = true; } if (hit) top = Math.max(top, b.p.y); }
  const cm = (top - P.BALL_R - P.NET_Y) * 100;
  console.log('drop test rebound', cm.toFixed(1), 'cm (spec 50)'); assert(Math.abs(cm - 50) < 1);
}
// 2. Solvers hit their targets.
for (let i = 0; i < 200; i++) {
  const p = new Vector3(Math.random() * 2 - 1, 1 + Math.random(), 1.2 + Math.random()), q = new Vector3((Math.random() - .5) * .5, 0, (Math.random() - .5) * .5);
  const v = P.solveDirect(p, q, 8 + Math.random() * 8); assert(v, 'direct solved');
  const r = P.predict({ p, v, w: new Vector3() }); assert(r.netT > 0, 'reached net');
  const t = new Vector3(Math.random() * 3, 1.7, Math.random() * 3), l = P.solveLob(p, t, 2.9);
  const path = P.predict({ p, v: l, w: new Vector3() }).path, m = Math.min(...path.map(s => s.p.distanceTo(t))); assert(m < 0.08, 'lob miss ' + m);
}
// 3. A 7 m/s open-hand swing on a still ball.
{
  const b = P.makeBall(), quat = new Quaternion(); b.p.set(.05, 0, 0);
  P.hitWithHand(b, { pos: new Vector3(), quat, iq: quat, vel: new Vector3(7, 0, 0), ang: new Vector3() }, 0);
  console.log('7 m/s swing ->', b.v.length().toFixed(1), 'm/s'); assert(b.v.x > 8.5 && b.v.x < 11.5);
}
// 4. Brushing up the back of the ball creates topspin that dives.
{
  const b = P.makeBall(), quat = new Quaternion(); b.p.set(.05, 0, 0);
  P.hitWithHand(b, { pos: new Vector3(), quat, iq: quat, vel: new Vector3(7, 5, 0), ang: new Vector3() }, 0);
  const v0 = b.v.clone(); console.log('brush spin', (b.w.length() / 2 / Math.PI * 60).toFixed(0), 'rpm'); assert(b.w.z < -20);
  const flat = { p: new Vector3(), v: v0.clone(), w: new Vector3() }; for (let i = 0; i < 60; i++) { P.fly(b, .005); P.fly(flat, .005); } assert(b.p.y < flat.p.y);
}
console.log('physics ok');
