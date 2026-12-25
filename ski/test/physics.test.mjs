// Numerical checks of the mechanics, run with: npm test
import { Terrain, scatter, Obstacles, ZONES, JUMPS, centerX, FINISH_S, profileAt, zoneIndexAt } from '../src/course.js';
import { Skier, G, SKI } from '../src/physics.js';
import { Autopilot } from '../src/autopilot.js';

let fail = 0;
const ok = (name, cond, info = '') => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}  ${info}`); if (!cond) fail++; };
const deg = (r) => (r * 180 / Math.PI).toFixed(1);

/** Infinite plane with the same interface as Terrain. */
const plane = (slope, groom = 1) => {
  const a = slope * Math.PI / 180;
  return { sample: (x, z, n) => { if (n) { n.x = 0; n.y = Math.cos(a); n.z = -Math.sin(a); } return z * Math.tan(a); },
    heightAt: (x, z) => z * Math.tan(a), groomAt: () => groom };
};
const run = (sk, t, f) => { for (let i = 0; i < t * 72; i++) { f?.(i / 72); sk.update(1 / 72); sk.p.z = Math.max(sk.p.z, -3000); if (sk.p.z < -2500) sk.p.z += 2000, sk.p.y += 2000 * Math.tan(Math.atan2(-sk.n.z, sk.n.y)); } };

{ // Terminal speed on a 20 degree groomer: balance of gravity, friction and drag.
  for (const [tuck, cda] of [[0, 0.6], [1, 0.22]]) {
    const sk = new Skier(plane(20)); sk.reset(0, -10, 0, 5); sk.input.tuck = tuck; run(sk, 60);
    const a = 20 * Math.PI / 180, vt = Math.sqrt((80 * G * (Math.sin(a) - 0.035 * Math.cos(a))) / (0.5 * cda));
    ok(`terminal speed ${tuck ? 'tuck' : 'upright'}`, Math.abs(sk.speed - vt) / vt < 0.05, `${(sk.speed * 3.6).toFixed(0)} km/h, theory ${(vt * 3.6).toFixed(0)}`);
  }
}
{ // Lean turns: radius follows v^2 / (g tan phi), or the sidecut when slower.
  let prev = 1e9;
  for (const v of [6, 12, 20, 28]) {
    const sk = new Skier(plane(12)); sk.reset(0, -10, -0.5, v); sk.input.lean = 0.6; run(sk, 0.8);
    const th = sk.heading, sp = sk.speed; run(sk, 0.25); const w = (sk.heading - th) / 0.25, R = sp / w;
    const lean = 0.6 * SKI.maxLean, exp = Math.max(sp * sp / (G * Math.cos(12 * Math.PI / 180) * Math.tan(lean)), SKI.sidecut * Math.cos(lean));
    ok(`carve at ${v} m/s`, Math.abs(R - exp) / exp < 0.15 && w > 0, `radius ${R.toFixed(1)} m, theory ${exp.toFixed(1)}, ${deg(w)} deg/s, slip ${deg(sk.slip)}`);
    ok('  turn rate falls with speed', deg(w) * 1 <= prev + 1.5, ''); prev = deg(w) * 1;
  }
}
{ // Pole plant is much sharper than a lean, and costs speed.
  for (const v of [8, 14, 22]) {
    const sk = new Skier(plane(15)); sk.reset(0, -10, 0, v); sk.plant(1, 1); run(sk, 0.5); const h = sk.heading; run(sk, 0.6);
    const dir = Math.atan2(sk.v.x, -sk.v.z);
    const lk = new Skier(plane(15)); lk.reset(0, -10, 0, v); lk.input.lean = 0.7; run(lk, 1.1); const ld = Math.atan2(lk.v.x, -lk.v.z);
    ok(`plant at ${v} m/s`, h > 0.35 && dir > ld * 1.1 && sk.speed < lk.speed, `skis ${deg(h)}, path ${deg(dir)} vs lean ${deg(ld)} deg after 1.1 s; speed ${sk.speed.toFixed(1)} vs ${lk.speed.toFixed(1)}`);
  }
  const sk = new Skier(plane(22)); sk.reset(0, -10, 0, 12); let side = 1, top = 0, lo = 9, hi = -9;
  run(sk, 10, (t) => { if (Math.floor(t / 0.8) !== Math.floor((t - 1 / 72) / 0.8)) { sk.plant(side); side = -side; } if (t > 5) { top = Math.max(top, sk.speed); lo = Math.min(lo, sk.heading); hi = Math.max(hi, sk.heading); } });
  ok('linked short turns control speed on 22 deg', top < 13 && top > 3 && lo < -0.3 && hi > 0.3, `peak ${top.toFixed(1)} m/s, heading ${deg(lo)} to ${deg(hi)}`);
}
{ const sk = new Skier(plane(18)); sk.reset(0, -10, 0, 12); sk.input.brake = 1; run(sk, 8); ok('snowplough stops on 18 deg', sk.speed < 0.3, `${sk.speed.toFixed(2)} m/s`); }

console.time('terrain'); const T = new Terrain(); T.step(); console.timeEnd('terrain');
const { trees, rocks } = scatter(T); const obs = new Obstacles([...trees, ...rocks]);
console.log(`trees ${trees.length} rocks ${rocks.length} vertical ${(profileAt(0) - profileAt(FINISH_S)).toFixed(0)} m`);
{ const c = trees.filter((t) => -t.z < 2900 && Math.abs(t.x - centerX(-t.z)) < 3); ok('centre line is clear of trees', c.length === 0, `${c.length}`); }

for (const j of JUMPS) { // Ride each jump straight in from the approach and check it lands past the table.
  const res = [];
  for (const v of [0.8, 1, 1.15]) {
    const v0 = { Small: 10.5, Medium: 13.5, Large: 16.5, 'Finish jump': 21 }[j.name] * v;
    const sk = new Skier(T, obs); sk.reset(j.x, -(j.s - j.len - 1), 0, v0); let land = null, crash = null;
    for (let i = 0; i < 72 * 5 && !land && !crash; i++) { sk.update(1 / 72); for (const e of sk.events) { if (e.type === 'land' && e.air > 0.3) land = e; if (e.type === 'crash') crash = e; } sk.events.length = 0; }
    res.push(land ? `${v0.toFixed(0)} m/s: ${land.air.toFixed(2)} s ${land.dist.toFixed(0)} m impact ${land.impact.toFixed(1)}` : `${v0.toFixed(0)}: ${crash ? 'crash ' + crash.force.toFixed(1) : 'no air'}`);
    if (v === 1) ok(`jump ${j.name}`, land && land.dist > j.table * 0.7 && land.impact < 7.5);
  }
  console.log('     ' + res.join(' | '));
}
{ // The gates can be skied at speed on lean alone.
  const { makeGates } = await import('../src/course.js'), g = makeGates(T).filter((q) => q.s < 520), sk = new Skier(T, obs); sk.reset(centerX(95), -95, 0, 13); let i = 0, hit = 0, v = 0;
  const line = (s) => { const k = g.findIndex((q) => q.s > s), b = g[Math.max(0, k < 0 ? g.length - 1 : k)], a = k > 0 ? g[k - 1] : k < 0 ? b : { s: 95, x: centerX(95), side: 0 }; const u = b === a ? 0 : (s - a.s) / (b.s - a.s), w = (1 - Math.cos(Math.PI * u)) / 2; return (a.x - a.side * 3) * (1 - w) + (b.x - b.side * 3) * w; };
  for (let t = 0; t < 72 * 60 && i < g.length; t++) {
    const s = -sk.p.z; if (s >= g[i].s) { if (Math.abs(sk.p.x - g[i].x) < g[i].half) hit++; i++; continue; }
    const d = sk.speed * 0.75, e = Math.atan2(line(s + d) - sk.p.x, d) - sk.heading;
    sk.input.lean = Math.max(-1, Math.min(1, e * 3.5)); sk.input.brake = sk.speed > 14.5 ? 0.5 : 0; v = Math.max(v, sk.speed); sk.update(1 / 72); sk.events.length = 0;
  }
  ok('slalom gates are makeable by leaning', hit >= g.length - 1, `${hit} of ${g.length}, up to ${(v * 3.6).toFixed(0)} km/h`);
}
{ // Full descent by the autopilot.
  const sk = new Skier(T, obs), ap = new Autopilot(obs); sk.reset(0, -14, 0, 1);
  let t = 0, crashes = [], top = 0; const zt = {}, zv = {};
  while (-sk.p.z < FINISH_S && t < 600) {
    ap.update(sk, 1 / 72); sk.update(1 / 72); t += 1 / 72; top = Math.max(top, sk.speed);
    const z = ZONES[zoneIndexAt(-sk.p.z)].id; zt[z] = (zt[z] || 0) + 1 / 72; zv[z] = Math.max(zv[z] || 0, sk.speed);
    for (const e of sk.events) if (e.type === 'crash') crashes.push(`${e.reason}@${(-sk.p.z).toFixed(0)}(${e.force.toFixed(1)})`);
    sk.events.length = 0;
    if (sk.crashed) sk.reset(centerX(-sk.p.z + 3), sk.p.z - 3, 0, 3);
    if (Number.isNaN(sk.p.x)) { ok('no NaN', false); break; }
  }
  ok('autopilot reaches the village', -sk.p.z >= FINISH_S, `${t.toFixed(0)} s, top ${(top * 3.6).toFixed(0)} km/h, crashes: ${crashes.join(' ') || 'none'}`);
  console.log('     ' + Object.keys(zt).map((k) => `${k} ${zt[k].toFixed(0)}s/${(zv[k] * 3.6).toFixed(0)}kmh`).join('  '));
}
{ // Solid objects, netting and hinged poles, on a plain 12 degree slope.
  const a = 12 * Math.PI / 180, plane = { sample: (x, z, n) => { if (n) { n.x = 0; n.y = Math.cos(a); n.z = -Math.sin(a); } return z * Math.tan(a); }, heightAt: (x, z) => z * Math.tan(a), groomAt: () => 1 };
  const go = (item, { x = 0, v = 12, flex = false, secs = 3 } = {}) => { const hash = new Obstacles([{ y: -6, ...item }]), sk = new Skier(plane, flex ? null : hash, flex ? hash : null); sk.reset(x, -5, 0, v); const ev = []; let into = 0; for (let i = 0; i < 72 * secs; i++) { sk.update(1 / 72); ev.push(...sk.events); sk.events.length = 0; if (item.hw) { const c = Math.cos(item.ry), s = Math.sin(item.ry), dx = sk.p.x - item.x, dz = sk.p.z - item.z; into = Math.max(into, Math.min(item.hw - Math.abs(dx * c - dz * s), item.hd - Math.abs(dx * s + dz * c))); } } return { sk, ev, into, crash: ev.find((e) => e.type === 'crash') }; };
  const wall = { type: 'building', x: 0, z: -20, ry: 0.4, hw: 6, hd: 5, r: 7.8, h: 9, top: 5 };
  { const r = go(wall); ok('riding into a building is a wipeout', r.crash?.reason === 'building' && r.into <= 0.01, `depth ${r.into.toFixed(2)}`); }
  { const r = go(wall, { v: 1.5, secs: 8 }); ok('drifting into one stops or slides, never enters', r.into <= 0.01, `depth ${r.into.toFixed(2)}`); }
  { const r = go(wall, { x: 9 }); ok('passing beside it is clear', !r.crash && !r.ev.some((e) => e.type === 'bump')); }
  { const r = go({ type: 'sign', x: 0, z: -20, ry: 0, hw: 2.35, hd: 0.15, r: 2.36, h: 3.7, top: -0.5 }, { x: 2.2, v: 28 }); ok('a thin sign cannot be tunnelled through at 100 km/h', r.crash?.reason === 'sign'); }
  { const r = go({ type: 'tower', x: 0.3, z: -20, r: 0.45, h: 14 }); ok('lift towers are solid', r.crash?.reason === 'tower'); }
  { const r = go({ type: 'net', net: true, x: 0, z: -20, ry: 0, hw: 5, hd: 0.05, r: 5, h: 1.1, top: 2 }, { v: 18 }); ok('netting stops you without a wipeout', !r.crash && r.sk.p.z > -20.2 && r.ev.some((e) => e.type === 'bump')); }
  { const e = { cool: 0 }, it = { x: 0.1, z: -20, r: 0, h: 1.8, y: -20 * Math.tan(a), e }, r = go(it, { flex: true }), f = go({ x: 50, z: -20, r: 0, h: 1.8, e: { cool: 0 } }, { flex: true }), loss = 1 - r.sk.speed / f.sk.speed; ok('a gate pole bends once and costs a little speed', r.ev.filter((q) => q.type === 'flex').length === 1 && loss > 0 && loss < 0.03, `${(loss * 100).toFixed(1)}%`); }
}
process.exit(fail ? 1 : 0);
