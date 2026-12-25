// Moguls: course layout, pole timing, speed control, falls, jumps, and real pole strokes through the controller code.
globalThis.addEventListener = () => {};
import { Terrain, scatter } from '../src/course.js';
import { MOGULS, MogulRun, bumpSide, mogulResume, PW } from '../src/moguls.js';
import { Skier } from '../src/physics.js';
const THREE = await import('../vendor/three.module.min.js'), { Input } = await import('../src/input.js');
let fail = 0; const ok = (n, c, i = '') => { console.log(`${c ? 'ok  ' : 'FAIL'} ${n}  ${i}`); if (!c) fail++; };
const T = new Terrain(); T.step(); const [easy, mid, top] = MOGULS, deg = (r) => Math.atan(r.drop) * 57.3, along = (r) => r.len / Math.cos(Math.atan(r.drop));

// Layout
ok('Olympic run is inside the published range', along(top) > 200 && along(top) < 270 && deg(top) > 24 && deg(top) < 32, `${along(top).toFixed(0)} m at ${deg(top).toFixed(0)} deg`);
ok('levels get steeper, tighter and taller', deg(easy) < deg(mid) && deg(mid) < deg(top) && easy.D > mid.D && mid.D > top.D && easy.H < mid.H && mid.H < top.H && easy.win[0] > mid.win[0] && mid.win[0] > top.win[0]);
for (const r of MOGULS) {
  const f = r.jumps.map((j) => (j.s - r.start) / r.len), gaps = r.rows.slice(1).map((q, i) => q.s - r.rows[i].s).filter((g) => g < r.D * 1.5);
  ok(`${r.level}: two airs, one near the top and one near the bottom`, f.length === 2 && f[0] > 0.1 && f[0] < 0.25 && f[1] > 0.7 && f[1] < 0.85, `${f.map((q) => `${(q * 100).toFixed(0)}%`)}, ${r.rows.length} turns ${Math.min(...gaps).toFixed(1)}-${Math.max(...gaps).toFixed(1)} m apart`);
  ok(`${r.level}: kickers stand clear of the bumps`, r.rows.every((q) => r.jumps.every((j) => q.s < j.s - j.len || q.s > j.s + j.land)));
  // The pole goes on a real bump: higher on that side of the line than on the other.
  let up = 0; const m = new MogulRun(T, r); r.rows.forEach((q, i) => { const sd = m.side(i); if (T.heightAt(r.x + sd * r.C / 2, -q.s) > T.heightAt(r.x - sd * r.C / 2, -q.s) + r.H * 0.3) up++; }); ok(`${r.level}: every plant is on a bump`, up === r.rows.length, `${up} of ${r.rows.length}`);
  const a = T.patches[r.k]; let gap = 0; for (let s = a.s0 + 1; s < a.s0 + 239; s += 0.5) for (const e of [0.31, PW - 0.31]) { const x = a.x0 + e; gap = Math.max(gap, Math.abs(T.heightAt(x, -s) - T.heightAt(x + (e < 1 ? -0.02 : 0.02), -s))); } ok(`${r.level}: fine and coarse snow meet`, gap < 0.04, `${(gap * 100).toFixed(1)} cm step`);
}
{ const { trees, rocks } = scatter(T), near = [...trees, ...rocks].filter((t) => MOGULS.some((r) => -t.z > r.start - 10 && -t.z < r.finish + 30 && Math.abs(t.x - r.x) < 14)); ok('mogul runs are clear of trees and rocks', !near.length); }

/** Ride a run with plants at a given timing error (seconds, + is late). */
let seed = 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.2832 * rnd());
function ride(run, { err = () => 0, side = (m, i) => m.side(i), skip = () => false, tuck = 0, brake = 0, lean = 0, act, from, v = 0, until = run.finish } = {}) {
  const sk = new Skier(T); sk.mog = new MogulRun(T, run); sk.reset(run.x, -(from ?? run.start), 0, v); const m = sk.mog; let t = 0, at = -1, e = 0, crash = null, wide = 0, sum = 0, n = 0; const lands = [];
  while (t < 150 && -sk.p.z < until && !crash) {
    const s = -sk.p.z; Object.assign(sk.input, { tuck, brake, lean: typeof lean === 'function' ? lean(s) : lean }); sk.free = m.air(s, 3.4) >= 0 || sk.tricks.active; if (at !== m.next) { at = m.next; e = err(at); }
    if (m.next < run.rows.length && !skip(m.next) && (s - m.ideal(m.next)) / Math.max(0.8, -sk.v.z) >= e) sk.plant(side(m, m.next)); act?.(sk, s); sk.update(1 / 72); t += 1 / 72; wide = Math.max(wide, Math.abs(sk.p.x - run.x)); if (m.air(s) < 0 && s > run.start + 25) { sum += sk.speed; n++; }
    for (const q of sk.events) { if (q.type === 'crash') crash = q.reason; if (q.type === 'trick' || (q.type === 'land' && !q.trick)) { const k = m.jumpOf(sk); if (k >= 0) { m.landed(k, q); lands.push(q); } } } sk.events.length = 0;
  }
  return { t, crash, wide, lands, m, sk, avg: sum / n, sheet: m.sheet(t) };
}
const line = (r) => `${r.crash ? `fell: ${r.crash}` : `${r.t.toFixed(1)} s`}, turns ${r.sheet.turns.toFixed(0)}, air ${r.sheet.air.toFixed(0)}, speed ${r.sheet.speed.toFixed(0)}, ${r.avg.toFixed(1)} m/s`;
for (const r of MOGULS) {
  const good = ride(r), fast = ride(r, { tuck: 1 }); ok(`${r.level}: on-time run`, !good.crash && good.sheet.turns > 57 && good.wide < 2 && good.lands.length === 2 && good.sheet.total > 70, line(good));
  ok(`${r.level}: crouching runs faster`, !fast.crash && fast.t < good.t - 1.5 && fast.avg > good.avg + 0.7, line(fast)); const slow = ride(r, { brake: 1 }); ok(`${r.level}: gripping slows down without stopping`, !slow.crash && slow.t > good.t * 1.3 && slow.t < 100, line(slow));
  const none = ride(r, { skip: () => true }); ok(`${r.level}: no pole plants, no run`, !!none.crash && -none.sk.p.z < r.start + r.len * 0.4, `${line(none)} after ${(-none.sk.p.z - r.start).toFixed(0)} m`);
  const wrong = ride(r, { side: (m, i) => -m.side(i) }); ok(`${r.level}: the other pole does not work`, !!wrong.crash && wrong.sheet.turns < 1, line(wrong));
  let bad = []; for (let s = r.start + 5; s < r.finish - 8; s += 4) { const q = ride(r, { from: mogulResume(r, s), v: r.v * 0.6 }); if (q.crash || q.t > 60) bad.push(`${(s - r.start).toFixed(0)} ${q.crash}`); } ok(`${r.level}: can carry on after a fall anywhere`, !bad.length, bad.join());
}
{ const f = (e) => ride(mid, { err: () => e }).sheet.turns, a = [0, 0.13, 0.18, 0.23].map(f), b = [0, -0.13, -0.18, -0.23].map(f); ok('the later the plant, the fewer the points', a.every((v, i) => !i || v < a[i - 1] - 2), a.map((v) => v.toFixed(0)).join(' > ')); ok('and the same for early', b.every((v, i) => !i || v < b[i - 1] - 2), b.map((v) => v.toFixed(0)).join(' > ')); }
{ const s = MOGULS.map((r) => { let q = 0; for (let k = 0; k < 6; k++) { seed = 11 + k * 77; q += ride(r, { err: () => 0.09 * gauss() }).sheet.turns / 6; } return q; }); ok('the same unsteady hands score less on each harder level', s[0] > s[1] + 2 && s[1] > s[2] + 2, s.map((v) => v.toFixed(0)).join(' > ')); }
{ const a = ride(top), b = ride(top, { err: () => 0.13 }); ok('late turns fail to hold the speed', b.avg > a.avg + 0.8, `${a.avg.toFixed(1)} on time, ${b.avg.toFixed(1)} m/s late`); }
{ const r = ride(mid, { lean: (s) => (s > mid.start + 60 && s < mid.start + 66 ? 0.9 : 0) }); ok('a held lean moves over to the next line', !r.crash && r.m.line === 1 && r.sheet.turns > 45, `line ${r.m.line}, ${line(r)}`); }
{ const r = ride(top, { act: (sk, s) => { const j = top.jumps[0], i = sk.tricks.input, u = s - j.s; i.throw = u > -2 && u < 0.6 ? [1.5, 0, 0] : [0, 0, 0]; i.tight = 0.6; if (u > -0.7 && u < -0.2 && sk.grounded && !sk.popped) { sk.pop(2.2); sk.popped = 1; } } }); ok('a popped backflip off the Olympic top air', /Backflip/.test(r.lands[0]?.name) && !r.crash, r.lands.map((l) => l.name).join(', ')); }
{ const r = ride(mid, { act: (sk) => { sk.tricks.input.moves = sk.tricks.active && sk.airTime > 0.25 && sk.tricks.tta > 0.35 ? ['eagle'] : []; } }); ok('a spread eagle beats a straight air', r.lands.length === 2 && r.sheet.air > 7, r.lands.map((l) => l.name).join(', ') + ` ${r.sheet.air.toFixed(1)}`); }

// Both arms, through the headset input path: each stroke is a wrist flick and a drop of the hand onto the bump.
const D = Math.PI / 180, e = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D, y * D, z * D, 'YXZ')), GRIP = e(50, 0, 0);
function hands(run, { lead = 0.07, dur = 0.34, max = 60 } = {}) {
  const input = new Input({ addEventListener() {} }); input.backward = new THREE.Vector3(0, 0, 1); input.standY = 1.65; const sk = new Skier(T); sk.mog = new MogulRun(T, run); sk.reset(run.x, -run.start); const m = sk.mog, start = [-9, -9], M = new THREE.Matrix4(); let t = 0, crash = null, plants = 0, planned = -1, y = sk.p.y;
  while (t < max && -sk.p.z < run.finish && !crash) {
    const s = -sk.p.z, vs = Math.max(0.8, -sk.v.z); for (const i of [m.next, m.next + 1]) if (i > planned && i < run.rows.length && (m.ideal(i) - s) / vs < lead) { start[m.side(i) > 0 ? 1 : 0] = t; planned = i; }
    const hs = [0, 1].map((i) => { const u = (t - start[i]) / dur, k = u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0, sd = i ? 1 : -1; return { x: sd * 0.3, y: 1.05 - 0.14 * k, z: -0.35 - 0.1 * k, q: e(-5 + 42 * k, 0, 0) }; }); y += (sk.p.y - y) * 0.3 + sk.v.y / 72 * 0.7; M.makeTranslation(sk.p.x, sk.p.y, sk.p.z);
    input.air = sk.tricks.active; input.nearLip = m.air(s, 3.4) >= 0 && run.jumps.some((j) => Math.abs(j.s - 1 - s) < 2.6);
    input.updateXR({ getViewerPose: () => ({ transform: { position: { x: 0, y: 1.62, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } } }), getPose: (g) => { const h = hs[+g[1]]; return { transform: { position: h, orientation: g[0] === 'g' ? h.q.clone().multiply(GRIP) : h.q } }; } }, 0, { inputSources: [0, 1].map((i) => ({ handedness: i ? 'right' : 'left', gripSpace: `g${i}`, targetRaySpace: `r${i}`, gamepad: { buttons: Array.from({ length: 6 }, () => ({ value: 0, pressed: false })), axes: [0, 0, 0, 0] } })) }, 1 / 72, M, () => sk.p.y, true);
    sk.free = sk.tricks.active || m.air(s, 3.4) >= 0; Object.assign(sk.input, input.cmd); Object.assign(sk.tricks.input, input.trick); for (const p of input.plants) { plants++; sk.plant(p.side, p.strength); } sk.update(1 / 72); input.endFrame(); t += 1 / 72; for (const q of sk.events) if (q.type === 'crash') crash = q.reason; sk.events.length = 0;
  }
  return { t, crash, plants, m, sheet: m.sheet(t) };
}
for (const r of MOGULS) { const q = hands(r); ok(`${r.level}: real pole strokes ski the whole run`, !q.crash && q.sheet.turns > 45 && Math.abs(q.plants - r.rows.length) < 4, `${q.crash ?? ''} ${q.plants} plants for ${r.rows.length} bumps, turns ${q.sheet.turns.toFixed(0)}, bias ${(q.sheet.bias * 1000).toFixed(0)} ms, ${q.m.judged.filter((j) => j?.label === 'missed').length} missed`); }
process.exit(fail ? 1 : 0);
