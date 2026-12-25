// Freestyle: jump line, arm-throw rotation, combos, grabs and landings.
import { Terrain, FREE, FREE_JUMPS, jumpSpeed, scatter } from '../src/course.js';
import { Skier } from '../src/physics.js';
let fail = 0; const ok = (n, c, i = '') => { console.log(`${c ? 'ok  ' : 'FAIL'} ${n}  ${i}`); if (!c) fail++; };
const T = new Terrain(); T.step(); const sp = new Map(FREE_JUMPS.map((j) => [j, jumpSpeed(T, j)]));
{ const { trees, rocks } = scatter(T); ok('freestyle run is clear', ![...trees, ...rocks].some((t) => -t.z > FREE.s0 && -t.z < FREE.s1 && Math.abs(t.x - FREE.x) < FREE.half)); }
/** Ride one jump. act(sk, air time) drives the inputs. */
function ride(j, act = () => {}, dv = 0) {
  const sk = new Skier(T); sk.free = true; sk.reset(FREE.x + j.x, -(j.s - j.len - 4), 0, sp.get(j) + dv); let r = {};
  for (let i = 0; i < 72 * 6 && !r.end; i++) { act(sk, sk.grounded ? -1 : sk.airTime, sk.tricks.input, -sk.p.z - j.s); sk.update(1 / 72); for (const e of sk.events) { if (e.type === 'trick') r.trick = e; if (e.type === 'land' && e.air > 0.5) { r.end = true; r.land = e; } if (e.type === 'crash') { r.end = true; r.crash = e; } } sk.events.length = 0; }
  r.sk = sk; return r;
}
for (const j of FREE_JUMPS) { const r = ride(j), past = r.land ? r.land.dist - j.table : NaN; ok(`${j.name}`, r.land && past > -2 && past < j.land * 0.8, r.land ? `${sp.get(j).toFixed(1)} m/s, ${r.land.air.toFixed(2)} s, ${r.land.dist.toFixed(0)} m, impact ${r.land.impact.toFixed(1)}` : `crash ${r.crash?.reason} ${r.crash?.force.toFixed(1)}`); }
const big = FREE_JUMPS[4], T0 = [0, 0, 0];
const thrown = (v, extra) => ride(big, (sk, a, i, u) => { i.throw = u > -2.5 && u < 0.5 ? v : T0; i.tight = 0.5; extra?.(sk, a, i); });
const show = (r) => (r.trick ? `${r.trick.name} ${r.trick.pts}` : `crash ${r.crash?.reason} (${r.crash?.force.toFixed(1)})`);
const has = (r, re) => r.trick && re.test(r.trick.name);
{ const r = thrown(T0); ok('no throw, no rotation', has(r, /Straight air/), show(r)); }
{ const r = thrown([0.4, 0.3, -0.35]); ok('small hand movement is ignored', has(r, /Straight air/), show(r)); }
{ const r = thrown([0, -1.45, 0]); ok('hands swung right spin right', has(r, /Right (360|540)/), show(r)); }
{ const r = thrown([0, 1.45, 0]); ok('hands swung left spin left', has(r, /Left (360|540)/), show(r)); }
{ const r = thrown([1.45, 0, 0]); ok('hands thrown up and back: backflip', has(r, /Backflip/), show(r)); }
{ const r = thrown([-1.45, 0, 0]); ok('hands thrown down: frontflip', has(r, /Frontflip/), show(r)); }
{ const r = thrown([1.0, -1.05, 0]); ok('both together go off axis', has(r, /Rodeo/), show(r)); }
{ const r = thrown([0, -0.75, 0]); ok('weak spin can land switch', has(r, /180.*switch|360/), show(r)); }
{ const r = thrown([0, -1.45, 0], (s, a, i) => { i.moves = a > 0.3 && a < 1.0 ? ['mute'] : []; }); ok('spin plus grab combo', has(r, /Right .*Mute grab/), show(r)); }
{ const r = thrown(T0, (s, a, i) => { i.moves = a > 0.2 && a < 0.7 ? ['daffy'] : a > 0.9 && a < 1.4 ? ['cross'] : []; }); ok('two ski moves in one air', has(r, /Daffy.*Iron cross/), show(r)); }
{ const r = thrown(T0, (s, a, i) => { i.moves = a > 0.2 ? ['tail'] : []; }); ok('holding a grab into the snow crashes', r.crash?.reason === 'grab', show(r)); }
{ const f = (tight) => { let turn; const r = ride(big, (sk, a, i, u) => { i.throw = u > -2.5 && u < 0.5 ? [0, -1.2, 0] : T0; i.tight = tight; if (a > 0 && a < 1.0) turn = Math.abs(sk.tricks.turn[1]); }); return turn; }; const o = f(0), t = f(1); ok('pulling in speeds the spin', t / o > 1.4, `${(t / o).toFixed(2)}x`); }
{ const r = ride(big, (sk, a, i) => { i.tilt = a > 0 && a < 0.6 ? [0, 1, 0] : T0; }); ok('tilt alone starts a spin in the air', has(r, /Right/), show(r)); }
for (const help of [1, 0]) { let n = 0, good = 0; const thrown = (v) => ride(big, (sk, a, i, u) => { sk.tricks.assist = help; i.throw = u > -2.5 && u < 0.5 ? v : T0; i.tight = 0.5; }); for (let y = 0.6; y <= 2.2; y += 0.1) { const r = thrown([0, -y, 0]); n++; if (r.trick) good++; } for (let y = 0.6; y <= 2.2; y += 0.1) { const r = thrown([y, 0, 0]); n++; if (r.trick) good++; } ok(help ? 'landing help rounds nearly every throw' : 'without help, throw strength has to be judged', help ? good > n * 0.9 : good > n * 0.15 && good < n * 0.7, `${good} of ${n} random-strength throws ridden away`); }
// Whole runs with the speed help, steering only toward the chosen lane.
{ const { nextJump, resumeAt, SpeedAssist } = await import('../src/freestyle.js'), help = new SpeedAssist(T);
  const run = (lane, from = FREE.start, v = 0, until = FREE.finish) => { const sk = new Skier(T); sk.free = true; sk.reset(FREE.x, -from, 0, v); const lands = [], falls = []; let t = 0; for (; t < 200 && -sk.p.z < until && !falls.length; t += 1 / 72) { const j = nextJump(-sk.p.z, sk.p.x), pair = j && FREE_JUMPS.filter((q) => q.s === j.s), g = pair?.[pair.length > 1 ? lane : 0]; if (sk.grounded) { const tx = FREE.x + (g?.x ?? 0), look = 14; sk.input.lean = Math.max(-0.8, Math.min(0.8, (Math.atan2(tx - sk.p.x, look) - sk.heading) * 2.5)); } else sk.input.lean = 0; help.apply(sk); sk.update(1 / 72); for (const e of sk.events) { if (e.type === 'land' && e.air > 0.7) lands.push(e); if (e.type === 'crash') falls.push(`${e.reason}@${(-sk.p.z).toFixed(0)}`); } sk.events.length = 0; } return { t, lands, falls, sk }; };
  for (const lane of [0, 1]) { const r = run(lane); ok(`full run, ${lane ? 'big' : 'small'} side`, !r.falls.length && r.lands.length === 11, `${r.t.toFixed(0)} s, ${r.lands.length} airs, ${r.falls} hardest landing ${Math.max(...r.lands.map((e) => e.impact)).toFixed(1)} m/s`); }
  let bad = []; for (const j of FREE_JUMPS) { const s = resumeAt(j.s + j.table), nx = nextJump(s, FREE.x + j.x); if (!nx) continue; const r = run(j.x > 0 ? 1 : 0, s, 8, nx.s + nx.table + nx.land); if (r.falls.length || !r.lands.length || r.lands[0].dist < nx.table - 3) bad.push(`${nx.name} ${r.falls} ${r.lands[0]?.dist.toFixed(0)}/${nx.table}`); } ok('after a fall, the next jump is still reachable', !bad.length, bad.join('; ')); }
process.exit(fail ? 1 : 0);
