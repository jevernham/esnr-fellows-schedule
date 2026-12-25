// Feeds scripted controller poses through the XR input code and the physics.
globalThis.addEventListener = () => {};
const THREE = await import('../vendor/three.module.min.js');
const { Input } = await import('../src/input.js'); const { Skier } = await import('../src/physics.js');
let fail = 0; const ok = (n, c, i = '') => { console.log(`${c ? 'ok  ' : 'FAIL'} ${n}  ${i}`); if (!c) fail++; };
const D = Math.PI / 180, e = (x, y, z, o = 'YXZ') => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D, y * D, z * D, o));
// Touch grip axis sits about 45 degrees nose-up from the pointing ray, so a relaxed hand trails the pole behind.
const GRIP = e(50, 0, 0), id = new THREE.Matrix4();
/** pose(t) returns per hand {x,y,z, pitch, yaw, roll} plus head y. */
function play(pose, secs, { riding = true, speed = 12, ref = 0, slope = 15 } = {}) {
  const input = new Input({ addEventListener() {} }); input.backward = new THREE.Vector3(0, 0, 1); input.standY = 1.65;
  const a = slope * D, plane = { sample: (x, z, n) => { if (n) { n.x = 0; n.y = Math.cos(a); n.z = -Math.sin(a); } return z * Math.tan(a); }, heightAt: (x, z) => z * Math.tan(a), groomAt: () => 1 };
  const sk = new Skier(plane); sk.reset(0, -10, 0, speed); const plants = []; let lean = 0, push = 0; const pops = [];
  const mk = (h, i) => ({ handedness: i ? 'right' : 'left', gripSpace: `g${i}`, targetRaySpace: `r${i}`, gamepad: { buttons: Array.from({ length: 6 }, (_, k) => ({ value: h.b?.[k] ?? 0, pressed: !!h.b?.[k] })), axes: [0, 0, 0, 0] } });
  for (let f = 0; f < secs * 72; f++) {
    const p = pose(f / 72), hs = [p.L, p.R], q = hs.map((h) => e(h.pitch ?? -5, h.yaw ?? 0, -(h.roll ?? 0)));
    const frame = { getViewerPose: () => ({ transform: { position: { x: 0, y: p.head ?? 1.65, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } } }),
      getPose: (s) => { const i = +s[1], h = hs[i]; return { transform: { position: h, orientation: s[0] === 'g' ? q[i].clone().multiply(GRIP) : q[i] } }; } };
    input.updateXR(frame, 0, { inputSources: hs.map(mk) }, 1 / 72, id, () => 0, riding); // ground at tracking y = 0
    Object.assign(sk.input, input.cmd); for (const k of input.plants) { plants.push({ t: f / 72, ...k }); sk.plant(k.side, k.strength); } if (input.pop) pops.push(input.pop); push += input.pushSpeed / 72; lean = input.cmd.lean; sk.update(1 / 72); input.endFrame();
  }
  return { plants, lean, sk, push, pops, input };
}
const rest = (s) => ({ x: s * 0.3, y: 1.05, z: -0.35, pitch: -5, yaw: 0, roll: 0 });
const still = { L: rest(-1), R: rest(1) };
{ const r = play(() => still, 3); ok('resting hands do nothing', !r.plants.length && Math.abs(r.lean) < 0.02 && r.push === 0, `lean ${r.lean.toFixed(2)}, tip clearance ${r.input.hands[0].clear.toFixed(2)} m`); }
{ const r = play((t) => ({ L: { ...rest(-1), y: 1.05 + 0.03 * Math.sin(t * 9), pitch: -5 + 6 * Math.sin(t * 7) }, R: { ...rest(1), y: 1.05 + 0.03 * Math.sin(t * 8 + 1), pitch: -5 + 6 * Math.sin(t * 6) } }), 6); ok('hand jitter does not plant', !r.plants.length, `${r.plants.length}`); }
// Wrist flicks the pole forward and the hand drops onto it.
const stroke = (t, t0) => { const u = (t - t0) / 0.4; return u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0; };
for (const side of [-1, 1]) {
  const r = play((t) => { const k = stroke(t, 0.5), m = (s) => (s === side ? { ...rest(s), y: 1.05 - 0.16 * k, pitch: -5 + 42 * k, z: -0.35 - 0.1 * k } : rest(s)); return { L: m(-1), R: m(1) }; }, 1.6);
  ok(`${side < 0 ? 'left' : 'right'} pole plant turns that way`, r.plants.length === 1 && r.plants[0].side === side && r.sk.heading * side > 0.4, `${r.plants.length} plant, heading ${(r.sk.heading / D).toFixed(0)} deg, strength ${r.plants[0]?.strength.toFixed(2)}`);
}
{ const r = play((t) => { const i = Math.floor(t / 0.8), k = stroke(t, i * 0.8 + 0.2), s0 = i % 2 ? 1 : -1, m = (s) => (s === s0 ? { ...rest(s), y: 1.05 - 0.16 * k, pitch: -5 + 42 * k } : rest(s)); return { L: m(-1), R: m(1) }; }, 8); ok('rhythm plants alternate, one per stroke', r.plants.length === 10 && r.plants.every((p, i) => p.side === (i % 2 ? 1 : -1)), `${r.plants.length} plants, ${(r.sk.speed * 3.6).toFixed(0)} km/h`); }
for (const roll of [-30, 30]) { const r = play(() => ({ L: { ...rest(-1), roll }, R: { ...rest(1), roll } }), 2, { speed: 20 }); ok(`tilt ${roll} deg leans and carves`, Math.sign(r.lean) === Math.sign(roll) && Math.abs(r.lean) > 0.5 && !r.plants.length && r.sk.heading * roll > 0, `lean ${r.lean.toFixed(2)}, heading ${(r.sk.heading / D).toFixed(0)} deg in 2 s`); }
{ const r = play(() => ({ L: { ...rest(-1), roll: 30 }, R: { ...rest(1), roll: -30 } }), 1); ok('opposite tilts cancel', Math.abs(r.lean) < 0.05, r.lean.toFixed(2)); }
{ const r = play((t) => ({ ...still, head: 1.65 - 0.4 * Math.min(1, t * 2) }), 2); ok('crouch tucks', r.sk.input.tuck > 0.95, r.sk.input.tuck.toFixed(2)); }
{ const r = play((t) => ({ ...still, head: t < 1 ? 1.3 : Math.min(1.65, 1.3 + (t - 1) * 1.8) }), 2); ok('fast rise pops once', r.pops.length === 1, r.pops.map((p) => p.toFixed(1)).join()); }
{ const r = play(() => ({ L: { ...rest(-1), b: [0, 1] }, R: { ...rest(1), b: [0, 1] } }), 6); ok('both grips stop the skier', r.sk.speed < 0.3, r.sk.speed.toFixed(2)); }
{ const r = play((t) => { const u = (t % 1), b = u < 0.5 ? u * 2 : 2 - u * 2, m = (s) => ({ ...rest(s), y: u < 0.5 ? 0.86 : 1.1, z: -0.5 + 0.8 * b }); return { L: m(-1), R: m(1) }; }, 3, { speed: 0, slope: 0 }); ok('pulling planted poles back pushes', r.push > 0.4, `impulse ${r.push.toFixed(2)}`); }

// Freestyle: whole arm movements through the controller code, off the real 25 m jump.
const { Terrain, FREE, FREE_JUMPS, jumpSpeed } = await import('../src/course.js'); const T = new Terrain(); T.step(); const booter = FREE_JUMPS[4], v0 = jumpSpeed(T, booter);
/** pose(t) with t in seconds from the lip. */
function air(pose, { assist = 1 } = {}) {
  const input = new Input({ addEventListener() {} }); input.backward = new THREE.Vector3(0, 0, 1); const sk = new Skier(T); sk.free = true; sk.tricks.assist = assist; sk.reset(FREE.x, -(booter.s - booter.len - 6), 0, v0); let tick = 0, out = {}, plants = 0, moves = new Set();
  const mk = (h, i) => ({ handedness: i ? 'right' : 'left', gripSpace: `g${i}`, targetRaySpace: `r${i}`, gamepad: { buttons: Array.from({ length: 6 }, (_, k) => ({ value: h.b?.[k] ?? 0, pressed: !!h.b?.[k] })), axes: [0, 0, 0, 0] } });
  while (tick++ < 72 * 6 && !out.end) {
    const u = -sk.p.z - booter.s, t = sk.grounded ? u / v0 : sk.airTime, p = pose(t), hs = [p.L, p.R], q = hs.map((h) => e(h.pitch ?? -5, h.yaw ?? 0, -(h.roll ?? 0))); input.air = sk.tricks.active; input.nearLip = u > -14;
    input.updateXR({ getViewerPose: () => ({ transform: { position: { x: 0, y: p.head ?? 1.65, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } } }), getPose: (s) => { const i = +s[1]; return { transform: { position: hs[i], orientation: s[0] === 'g' ? q[i].clone().multiply(GRIP) : q[i] } }; } }, 0, { inputSources: hs.map(mk) }, 1 / 72, id, () => 0, true);
    Object.assign(sk.input, input.cmd); Object.assign(sk.tricks.input, input.trick); plants += input.plants.length; for (const k of input.plants) sk.plant(k.side, k.strength); if (input.menu && sk.tricks.active) out.menu = true; sk.update(1 / 72); input.endFrame(); if (sk.tricks.pose) moves.add(sk.tricks.pose);
    for (const k of sk.events) { if (k.type === 'trick') out.trick = k; if (k.type === 'crash') out = { ...out, end: true, crash: k }; if (k.type === 'land' && k.air > 0.5) out.end = true; } sk.events.length = 0;
  }
  return { ...out, plants, moves, text: out.trick ? `${out.trick.name} ${out.trick.pts}` : `crash ${out.crash?.reason}` };
}
const s01 = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }, both = (f) => ({ L: f(-1), R: f(1) }), named = (r, re) => !!r.trick && re.test(r.trick.name);
const swing = (dx, dur) => (t) => both((s) => { const k = s01((t + dur * 0.7) / dur); return { ...rest(s), x: s * 0.25 - dx / 2 * s01((t + 0.8) / 0.4) + dx * k * 1.5, z: -0.42 }; });
{ const r = air(() => still); ok('riding off a lip with quiet hands does no trick', named(r, /^Straight air$/), r.text); }
{ const r = air((t) => ({ ...both((s) => ({ ...rest(s), y: 1.05 + 0.35 * s01((t + 0.25) / 0.25) })), head: 1.3 + 0.35 * s01((t + 0.25) / 0.25) })); ok('standing up fast pops without flipping', named(r, /^Straight air$/), r.text); }
{ const r = air(swing(0.6, 0.3)); ok('swinging both hands right spins right', named(r, /^Right (180|360|540)/), r.text); }
{ const r = air(swing(-0.6, 0.3)); ok('swinging both hands left spins left', named(r, /^Left (180|360|540)/), r.text); }
{ const r = air((t) => both((s) => { const k = s01((t + 0.2) / 0.32); return { ...rest(s), y: 0.8 + 0.85 * k, z: -0.45 }; })); ok('throwing both hands up backflips', named(r, /Backflip/), `${r.text}, ${r.plants} plants`); }
{ const r = air((t) => both((s) => { const a = s01((t + 0.9) / 0.5), k = s01((t + 0.2) / 0.32); return { ...rest(s), y: 1.05 + 0.6 * a - 0.85 * k, z: -0.45 }; })); ok('driving both hands down frontflips, and is not read as a plant', named(r, /Frontflip/) && r.plants === 0, `${r.text}, ${r.plants} plants`); }
{ const r = air((t) => both((s) => ({ ...rest(s), roll: t > 0.1 && t < 0.75 ? 45 : 0 }))); ok('tilting in the air spins that way', named(r, /^Right/), r.text); }
for (const [n, L, R, want] of [['left trigger', [1], [], 'safety'], ['right trigger', [], [1], 'mute'], ['both triggers', [1], [1], 'truck'], ['left grip', [0, 1], [], 'japan'], ['right grip', [], [0, 1], 'tail'], ['X', [0, 0, 0, 0, 1], [], 'daffy'], ['A', [], [0, 0, 0, 0, 1], 'cross'], ['A and X', [0, 0, 0, 0, 1], [0, 0, 0, 0, 1], 'twister'], ['Y', [0, 0, 0, 0, 0, 1], [], 'scratch'], ['B', [], [0, 0, 0, 0, 0, 1], 'eagle']]) { const r = air((t) => ({ L: { ...rest(-1), b: t > 0.3 && t < 1.1 ? L : [] }, R: { ...rest(1), b: t > 0.3 && t < 1.1 ? R : [] } })); ok(`${n} in the air`, r.moves.size === 1 && r.moves.has(want) && !!r.trick && !r.plants && !r.menu, r.text); }
{ const r = air((t) => { const p = swing(0.6, 0.3)(t); return t > 0.35 && t < 1.1 ? { L: { ...rest(-1), y: 0.7, z: -0.1 }, R: { ...rest(1), y: 0.7, z: -0.1, b: [1] } } : p; }); ok('spin then grab makes a combo', named(r, /^Right.*Mute grab/), r.text); }
process.exit(fail ? 1 : 0);
