import * as THREE from '../vendor/three.module.min.js';
import { Terrain, scatter, Obstacles, makeGates, ZONES, JUMPS, FREE, FREE_JUMPS, zoneIndexAt, centerX, FINISH_S, profileAt } from './course.js';
import { nextJump, resumeAt, SpeedAssist } from './freestyle.js';
import { MOGULS, MogulRun, TIMING, mogulResume } from './moguls.js';
import { Marks } from './marks.js';
import { SkierShadow } from './shadow.js';
import { Skier } from './physics.js';
import { Autopilot } from './autopilot.js';
import { SUN, shared, Baker, detailTexture } from './gfx.js';
import { bakeMaps, snowMaterial, SnowField, jumpPaint } from './snow.js';
import { buildVista, buildSky } from './vista.js';
import { Forest } from './forest.js';
import { Props } from './props.js';
import { Spray, Tracks, Flakes, Visor } from './effects.js';
import { PlayerModel, COM } from './player.js';
import { Input } from './input.js';
import { Hud, Toast, MenuPanel, HtmlMenu, pointerBeam } from './ui.js';
import { Sound } from './audio.js';
import { MOVES } from './tricks.js';
import { clamp, lerp, smooth, wrapPi } from './noise.js';

const $ = (id) => document.getElementById(id), query = new URLSearchParams(location.search);
let LOW = query.get('q') === 'low';
const breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('fall-line')) ?.[k] ?? d; } catch { return d; } }, set(k, v) { try { const o = JSON.parse(localStorage.getItem('fall-line') ?? '{}'); o[k] = v; localStorage.setItem('fall-line', JSON.stringify(o)); } catch { /* private mode */ } } };
const opt = { course: store.get('course', 0), level: store.get('level', 0), marks: store.get('marks', 1), trick: store.get('trick', 0), assist: store.get('assist', 1), zone: 0, view: store.get('view', 0), vig: store.get('vig', 1), snow: store.get('snow', 0), units: store.get('units', 0), sound: store.get('sound', 1) };
const VIEW = ['Smooth follow', 'Snap 30°', 'Always downhill'], VIG = ['Off', 'Light', 'Strong'], SNOW = ['Clear', 'Snowfall'], TRICK = ['Full rotation', 'Spins only', 'Steady'], COURSE = ['Downhill', 'Freestyle', 'Moguls'];

let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' }); }
catch { $('load').hidden = true; $('fail').hidden = false; throw new Error('WebGL2 unavailable'); }
LOW ||= renderer.capabilities.maxTextureSize < 8192;
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75)); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.47;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor'); renderer.xr.setFoveation(1); renderer.xr.setFramebufferScaleFactor(Number(query.get('scale')) || 1);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(72, 1, 0.05, 16000);
scene.fog = new THREE.FogExp2(0xffffff, 1);
const sun = new THREE.DirectionalLight(new THREE.Color(3.05, 2.28, 1.52), Math.PI); sun.position.copy(SUN); scene.add(sun, new THREE.HemisphereLight(new THREE.Color(0.42, 0.56, 0.85), new THREE.Color(0.55, 0.58, 0.66), Math.PI * 1.15));

// rig follows the skier; `space` holds the recentring offset of the tracking space.
const rig = new THREE.Group(), space = new THREE.Group(); rig.add(space); space.add(camera); scene.add(rig);
const player = new PlayerModel(), input = new Input($('view')), sound = new Sound(), hud = new Hud(), toast = new Toast(), menu = new MenuPanel(), html = new HtmlMenu($('menu')), visor = new Visor();
const beams = [pointerBeam(), pointerBeam()]; space.add(player.hands[0], player.hands[1], ...beams); scene.add(player.group); camera.add(visor.mesh, hud.mesh, toast.mesh); rig.add(menu.mesh);
hud.mesh.position.set(0, -0.44, -1.15); hud.mesh.rotation.x = -0.3; toast.mesh.position.set(0, 0.16, -2.1);

const G = { state: 'load', sk: null, t: 0, wait: 0, count: 0, yaw: 0, y: 0, vy: 0, zone: -1, fade: 1, vig: 0, stats: null, xr: false, eye: 0, back: new THREE.Vector3(0, 0, 1), roll: 0, look: 0, free: false, mog: null, air: false, tq: new THREE.Quaternion(), res: new THREE.Quaternion() };
let shade, marks, assist, T, obs, gates, forest, field, props, spray, tracks, flakes, auto;

const progress = (p, text) => { $('bar').style.transform = `scaleX(${p})`; if (text) $('step').textContent = text; };

async function load() {
  progress(0.02, 'Shaping the mountain'); await breathe();
  document.fonts?.load('700 40px "Barlow Condensed"').then(() => { if (G.sk) { hud.key = ''; drawMenu(); } }).catch(() => {});
  T = new Terrain(); let p = 0; while ((p = T.step(24)) < 1) { progress(0.02 + p * 0.36); await breathe(); }
  progress(0.4, 'Planting the forest'); await breathe();
  const { trees, rocks } = scatter(T); gates = makeGates(T); props = new Props(T, gates); obs = new Obstacles([...trees, ...rocks, ...props.solids]);
  progress(0.46, 'Casting shadows'); await breathe();
  const baker = new Baker(renderer), detail = detailTexture(); await breathe();
  const maps = await bakeMaps(renderer, baker, T, trees, rocks, props, LOW, async (k) => { progress(0.46 + 0.16 * k); await breathe(); });
  shade = new SkierShadow(renderer, player); field = new SnowField(T, snowMaterial(maps, detail, shade.u)); field.buildAll(); field.addTiles(T.patches.map((a) => snowMaterial(maps, detail, shade.u, a))); scene.add(field.group); marks = new Marks(T); scene.add(marks.mesh);
  progress(0.66, 'Raising the far peaks'); await breathe();
  const vista = await buildVista(renderer, baker, T, detail, LOW, async (k) => { progress(0.66 + 0.2 * k); await breathe(); });
  scene.add(vista.mesh, await buildSky(baker, LOW));
  progress(0.88, 'Dusting the trees'); await breathe();
  forest = new Forest(renderer, trees, rocks, detail, vista); scene.add(forest.group);
  scene.add(props.group, jumpPaint(T));
  spray = new Spray(); tracks = new Tracks(T); flakes = new Flakes(); scene.add(spray.mesh, tracks.mesh, flakes.mesh);
  G.sk = new Skier(T, obs, new Obstacles(props.flex)); assist = new SpeedAssist(T); auto = new Autopilot(obs); applyWeather();
  progress(0.96, 'Waxing skis'); await breathe();
  forest.track(0, -14, 0); toMenu(); field.update(0, -14); forest.update(0, -14); renderer.compile(scene, camera);
  progress(1); $('load').classList.add('gone'); setTimeout(() => ($('load').hidden = true), 700); $('menu').hidden = false;
  renderer.setAnimationLoop(frame); setupXR();
}

function applyWeather() { flakes.setSnowing(!!opt.snow); shared.uHaze.value = scene.fog.density = opt.snow ? 7 : 1; }

/* ---------- flow ---------- */
const HELP = [['Pole plant = sharp turn', 'Jab a pole down on the side you want to turn toward, or pull that trigger.'], ['Tilt both controllers = lean', 'A long carved arc. At speed this is the way to turn.'], ['Crouch = tuck', 'Less drag. Stand up fast on a lip to pop.'], ['Squeeze grips = snowplow', 'Slows you to a stop.'], ['Drag poles back = push', 'For flat spots. A or X hops. B or Y pauses. Stick click recenters.']];
const HELP_FREE = [['Throw your arms = rotate', 'As you leave a lip, swing both hands right or left to spin, up and back for a backflip, down for a frontflip. Diagonal throws go off axis.'], ['Tilt to steer it', 'In the air, tilt both controllers to add or stop rotation. Hands in close spins faster.'], ['Triggers and grips = grabs', 'Left trigger safety, right mute, both truck driver. Left grip Japan, right tail.'], ['A B X Y = ski moves', 'A iron cross, X daffy, Y backscratcher, B spread eagle, A with X twister.'], ['Let go before you land', 'Then land on your skis, forward or backward.']];
const HELP_MOG = [['One pole plant per bump', 'Left, right, left. Each plant turns you around that bump. Jab the pole, or pull the trigger.'], ['Plant as the ring closes', 'Blue pads are left, orange are right. On time holds your speed. Late or missed, you run fast and get thrown.'], ['Crouch to run faster', 'Squeeze the grips to finish turns harder and slow down.'], ['Two jumps', 'Stand up fast on the lip to pop, throw your arms to rotate, triggers and buttons for grabs, as in Freestyle.'], ['100 points', 'Turns 60, air 20, speed 20.']];
const help = () => [HELP, HELP_FREE, HELP_MOG][opt.course];
const cycle = (k, n, fn) => () => { opt[k] = (opt[k] + 1) % n; if (k !== 'zone') store.set(k, opt[k]); fn?.(); sound.click(); drawMenu(); };
const settings = () => [
  ...(opt.course === 2 ? [{ label: 'Timing marks', value: () => (opt.marks ? 'On' : 'Off'), act: cycle('marks', 2, () => (marks.on = !!opt.marks)) }] : []),
  ...(opt.course ? [{ label: 'Trick view', value: () => TRICK[opt.trick], act: cycle('trick', 3) }, { label: opt.course === 2 ? 'Landing help' : 'Speed and landing help', value: () => (opt.assist ? 'On' : 'Off'), act: cycle('assist', 2) }] : []),
  { label: 'View turning', value: () => VIEW[opt.view], act: cycle('view', 3) }, { label: 'Comfort vignette', value: () => VIG[opt.vig], act: cycle('vig', 3) },
  { label: 'Weather', value: () => SNOW[opt.snow], act: cycle('snow', 2, applyWeather) }, { label: 'Sound', value: () => (opt.sound ? 'On' : 'Off'), act: cycle('sound', 2, () => sound.mute(!opt.sound)) }];
const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const mph = (v) => Math.round(v * (opt.units ? 3.6 : 2.23694)), unit = () => (opt.units ? 'km/h' : 'mph'), feet = (m) => (opt.units ? `${Math.round(m)} m` : `${Math.round(m * 3.28084)} ft`);
function model() {
  if (G.state === 'paused') return { kind: 'p', title: 'Paused', sub: G.mog ? `${G.mog.name}, ${G.mog.level}, ${fmt(G.stats.time)}` : G.free ? `${FREE.name}, ${G.sk.tricks.score.toLocaleString('en-US')} points` : `${ZONES[Math.max(0, G.zone)].name}, ${fmt(G.stats.time)}`, help: help(), items: [{ label: 'Resume', primary: true, act: resume }, { label: 'Restart from the top', act: () => { opt.zone = 0; startRun(); } }, { label: 'Main menu', act: toMenu }, ...settings()] };
  if (G.state === 'finish' && G.mog) { const s = G.stats, c = s.sheet, ms = Math.round(Math.abs(c.bias) * 100) * 10; return { kind: 'f', title: `${c.total.toFixed(1)} points`, sub: `${G.mog.level}: ${s.record ? 'new best score' : `best ${store.get(`mogul${G.mog.k}`, c.total).toFixed(1)}`}`, items: [{ label: 'Ski again', primary: true, act: startRun }, { label: 'Level', value: () => MOGULS[opt.level].level, act: cycle('level', 3) }, { label: 'Main menu', act: toMenu }, { label: 'Units', value: () => unit(), act: cycle('units', 2) }],
    help: [['Turns', `${c.turns.toFixed(1)} of 60, ${c.good} of ${c.of} on time`], ['Air', `${c.air.toFixed(1)} of 20`], ['Speed', `${c.speed.toFixed(1)} of 20, ${s.time.toFixed(1)} s (pace ${c.pace.toFixed(1)} s)`], ['Your timing', c.of && c.spread ? `${ms ? `${ms} ms ${c.bias > 0 ? 'late' : 'early'} on average` : 'Centered'}, off by ${Math.round(c.spread * 100) * 10} ms` : 'No turns'], ['Falls', `${s.falls}`]] }; }
  if (G.state === 'finish' && G.free) { const s = G.stats, k = G.sk.tricks, n = (v) => v.toLocaleString('en-US'); return { kind: 'f', title: `${n(k.score)} points`, sub: s.record ? 'New best score' : `Best ${n(store.get('bestTrick', k.score))}`, items: [{ label: 'Ride again', primary: true, act: startRun }, { label: 'Main menu', act: toMenu }, { label: 'Units', value: () => unit(), act: cycle('units', 2) }],
    help: [['Best trick', k.best ? `${k.best.name}, ${n(k.best.pts)}` : 'None'], ['Tricks landed', `${k.landed}`], ['Biggest air', s.air ? `${s.air.toFixed(1)} s, ${feet(s.dist)}` : 'None'], ['Falls', `${s.falls}`]] }; }
  if (G.state === 'finish') { const s = G.stats; return { kind: 'f', title: s.full ? fmt(s.time) : 'Finished', sub: s.full ? (s.record ? 'New best time' : `Best ${fmt(store.get('best', s.time))}`) : 'Start at the Summit Plateau for a timed run', items: [{ label: 'Ski again', primary: true, act: startRun }, { label: 'Main menu', act: toMenu }, { label: 'Units', value: () => unit(), act: cycle('units', 2) }],
    help: [['Top speed', `${mph(s.top)} ${unit()}`], ['Gates', `${s.gates} of ${s.gates + s.missed}${s.full && s.missed ? `, plus ${s.missed} s in penalties` : ''}`], ['Biggest air', s.air ? `${s.air.toFixed(1)} s, ${feet(s.dist)}` : 'None'], ['Falls', `${s.falls}`]] }; }
  const bm = store.get(`mogul${opt.level}`, 0), run = MOGULS[opt.level], best = store.get('best', 0), bt = store.get('bestTrick', 0); return { kind: `m${opt.course}`, title: 'Fall Line', sub: opt.course === 2 ? (bm ? `${run.name}, best score ${bm.toFixed(1)}` : `${run.name}: ${feet(run.len / Math.cos(Math.atan(run.drop)))} at ${Math.round(Math.atan(run.drop) * 57.3)}°, ${run.rows.length} turns, two jumps`) : opt.course ? (bt ? `${FREE.name}, best score ${bt.toLocaleString('en-US')}` : `${FREE.name}: ${new Set(FREE_JUMPS.map((j) => j.s)).size} jumps in a row, scored on tricks`) : best ? `Best descent ${fmt(best)}` : `${feet(profileAt(0) - profileAt(FINISH_S))} vertical, eight kinds of terrain`, help: help(), items: [{ label: 'Start skiing', primary: true, act: startRun }, { label: 'Course', value: () => COURSE[opt.course], act: cycle('course', 3) }, ...(opt.course === 2 ? [{ label: 'Level', value: () => run.level, act: cycle('level', 3) }] : opt.course ? [] : [{ label: 'Start at', value: () => ZONES[opt.zone].name, act: cycle('zone', ZONES.length - 1) }]), ...settings(), { label: 'Units', value: () => unit(), act: cycle('units', 2) }] };
}
function drawMenu() { const m = model(); html.draw(m); menu.draw(m); $('stats').replaceChildren(...(m.kind === 'f' ? m.help : []).flatMap(([a, b]) => { const t = document.createElement('dt'), d = document.createElement('dd'); t.textContent = a; d.textContent = b; return [t, d]; })); $('keys').hidden = m.kind === 'f' || !!opt.course; $('keysFree').hidden = m.kind === 'f' || opt.course !== 1; $('keysMog').hidden = m.kind === 'f' || opt.course !== 2; }
function showMenu(on) { menu.mesh.visible = on && G.xr; $('menu').hidden = !on || G.xr; $('pads').hidden = on || G.xr || !matchMedia('(pointer: coarse)').matches; hud.mesh.visible = !on && G.xr; hud.on = !on; hud.mesh.position.y = G.mog ? 0.36 : -0.44; hud.mesh.rotation.x = G.mog ? 0.3 : -0.3; hud.c.hidden = on || G.xr; $('hint').hidden = on || G.xr || matchMedia('(pointer: coarse)').matches; $('hint').textContent = G.mog ? HINT_MOG : G.free ? HINT_FREE : HINT; $('padT').hidden = !G.free && !G.mog; if (on) { menu.mesh.position.set(0, 1.45, -2.3); drawMenu(); } }
const HINT = 'Q / E plant   ← → lean   Shift tuck   ↓ brake   Space pop   Esc pause', HINT_MOG = 'Q left pole   E right pole, one per bump   ·   Shift faster   ↓ slower   Space pop   ·   In the air: arrows rotate, 1–0 tricks   Esc pause', HINT_FREE = 'In the air: ← → spin   ↑ ↓ flip   Q / E roll   Shift tuck   1–5 grabs   6–0 ski moves   ·   Space pop   Esc pause';
function place(s, heading = 0, speed = 0) {
  const cx = G.mog ? G.mog.x : G.free ? FREE.x : centerX(s); let x = cx, near = []; for (let k = 0; k < 40; k++) { const o = obs.near(x, -s, near).some((q) => Math.hypot(q.x - x, q.z + s) < q.r + 1.6); if (!o) break; x = cx + (k % 2 ? 1 : -1) * (k + 1) * 0.35; }
  G.sk.reset(x, -s, heading, speed); G.y = G.sk.p.y; G.vy = 0; G.yaw = heading; G.air = false; G.tq.identity(); G.res.identity(); G.sk.input.trim = 0; tracks.cut(); player.up.set(G.sk.n.x, G.sk.n.y, G.sk.n.z); field.update(x, -s); forest.track(x, -s, 0); forest.update(x, -s);
}
function toMenu() { G.state = 'menu'; G.mog = G.sk.mog = null; G.free = G.sk.free = false; place(G.xr ? 14 : 96, 0, G.xr ? 0 : 8); showMenu(true); }
function startRun() {
  sound.start(); G.free = G.sk.free = opt.course === 1; G.mog = opt.course === 2 ? MOGULS[opt.level] : null; G.sk.mog = G.mog ? new MogulRun(T, G.mog) : null; marks.on = !!opt.marks; G.sk.tricks.reset(); G.sk.tricks.assist = opt.assist; const z = ZONES[opt.zone], s = G.mog ? G.mog.start : G.free ? FREE.start : opt.zone ? z.s + 4 : 14; place(s); G.state = 'count'; G.count = 3.2; G.zone = -1; G.beep = 4;
  G.stats = { time: 0, top: 0, gates: 0, missed: 0, air: 0, dist: 0, falls: 0, full: opt.zone === 0 }; G.gi = gates.findIndex((g) => g.s > s); if (G.gi < 0 || G.free || G.mog) G.gi = gates.length; showMenu(false); if (G.xr) recenter(); G.fade = 1;
}
function pause() { if (G.state !== 'run' && G.state !== 'count') return; G.prev = G.state; G.state = 'paused'; showMenu(true); }
function resume() { G.state = G.prev; showMenu(false); }
function finishRun() {
  const s = G.stats; G.state = 'brake'; G.wait = 3.4; sound.finish(); if (G.mog) { const c = s.sheet = G.sk.mog.sheet(s.time), k = `mogul${G.mog.k}`; s.record = c.total > store.get(k, 0); if (s.record) store.set(k, c.total); toast.show(`${c.total.toFixed(1)} points`, `Turns ${c.turns.toFixed(1)}, air ${c.air.toFixed(1)}, speed ${c.speed.toFixed(1)}`, 3.2); return; } if (G.free) { const n = G.sk.tricks.score, b = store.get('bestTrick', 0); s.record = n > b; if (s.record) store.set('bestTrick', n); toast.show(`${n.toLocaleString('en-US')} points`, s.record ? 'New best score' : '', 3.2); return; }
  if (s.full) { s.time += s.missed; const b = store.get('best', 0); s.record = !b || s.time < b; if (s.record) store.set('best', s.time); } toast.show(s.full ? fmt(s.time) : 'Finish', s.record ? 'New best time' : '', 3.2);
}

/* ---------- XR ---------- */
async function setupXR() {
  const b = $('vr'), note = $('vrnote'), ok = await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false);
  if (!ok) { b.hidden = true; note.hidden = false; note.textContent = window.top !== window ? 'Headset mode needs this page opened on its own, not inside a frame.' : 'To play in VR, open this address in the Quest browser.'; return; }
  b.hidden = false; note.hidden = true;
  b.onclick = async () => {
    sound.start();
    try { const s = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'], optionalFeatures: ['bounded-floor', 'layers'] }); await renderer.xr.setSession(s); if (s.supportedFrameRates?.includes?.(72)) s.updateTargetFrameRate?.(72).catch(() => {}); } catch (e) { note.hidden = false; note.textContent = `Could not start VR: ${e.message}`; }
  };
}
renderer.xr.addEventListener('sessionstart', () => { G.xr = true; G.needCenter = 12; camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0); hud.mesh.position.set(0, -0.44, -1.15); $('overlay').hidden = true; hud.mesh.scale.setScalar(1); toast.mesh.position.set(0, 0.16, -2.1); renderer.xr.getSession().addEventListener('visibilitychange', (e) => { if (e.session.visibilityState === 'hidden') pause(); }); toMenu(); });
renderer.xr.addEventListener('sessionend', () => { G.xr = false; $('overlay').hidden = false; space.position.set(0, 0, 0); space.rotation.set(0, 0, 0); for (const b of beams) b.visible = false; resize(); toMenu(); });
/** Put the wearer over the skis, facing downhill. Seated players are raised to standing height. */
function recenter() {
  const h = input.head, o = input.headQ; if (!h) return; const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(o.x, o.y, o.z, o.w), 'YXZ');
  G.eye = h.y < 1.35 ? 1.6 - h.y : 0; input.standY = h.y; space.rotation.set(0, -e.y, 0); space.position.set(-h.x, 0, -h.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), -e.y); space.position.y = G.eye; G.back.set(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), e.y); input.backward = G.back; input.back.copy(G.back);
}

/* ---------- frame ---------- */
const a = new THREE.Vector3(), b = new THREE.Vector3(), qa = new THREE.Quaternion(), headW = new THREE.Vector3(); let last = 0, slow = 0, lodAt = 0;
function frame(now, xrFrame) {
  const dt = clamp((now - last) / 1000 || 0.014, 0.001, 0.05); last = now; shared.uTime.value = (now / 1000) % 1000;
  const sk = G.sk, riding = G.state === 'run', tr = sk.tricks; input.air = riding && (G.free || G.mog) && tr.active; if (G.mog) input.nearLip = riding && sk.mog.air(-sk.p.z, 3.4) >= 0 && G.mog.jumps.some((j) => Math.abs(j.s - 1 + sk.p.z) < 2.6); else { const j = G.free ? nextJump(-sk.p.z, sk.p.x) : null; input.nearLip = !!j && j.s + sk.p.z < 22; }
  if (G.xr && xrFrame) {
    space.updateWorldMatrix(true, false); input.updateXR(xrFrame, renderer.xr.getReferenceSpace(), renderer.xr.getSession(), dt, space.matrixWorld, (x, z) => (sk.mog ? G.y : T.heightAt(x, z)), riding);   // in moguls the bump ahead stands about level with the feet, so the hand alone sets the timing
    if (G.needCenter && --G.needCenter === 0) recenter();
  } else input.updateDesktop(dt);
  if (input.recenter && G.xr) recenter();
  if (input.menu) { if (G.state === 'paused') resume(); else pause(); }

  G.fade = Math.max(0, G.fade - dt * 1.8);
  switch (G.state) {
    case 'menu': if (!G.xr) { auto.update(sk, dt); sk.update(dt); if (sk.crashed || -sk.p.z > 2900) place(-sk.p.z > 2900 ? 96 : -sk.p.z + 6, 0, 8); } break;
    case 'count': {
      Object.assign(sk.input, { lean: 0, tuck: 0, brake: 1 }); G.count -= dt; const n = Math.ceil(G.count);
      if (n !== G.beep && n >= 1 && n <= 3) { G.beep = n; toast.show(String(n), G.mog ? `${G.mog.name}, ${G.mog.level}` : G.free ? FREE.name : ZONES[opt.zone].name, 0.95); sound.beep(false); }
      if (G.count <= 0) { G.state = 'run'; toast.show('Go', G.mog ? (G.xr ? 'Plant a pole on each bump, left then right' : 'Q and E on each bump, as the ring closes') : G.free ? (G.xr ? 'Throw your arms as you leave the lip' : 'Arrows spin and flip, 1 to 0 for tricks') : G.xr ? 'Plant a pole to turn, tilt both hands to lean' : 'Q and E plant, arrows lean', 2); sound.beep(true); G.zone = opt.zone; }
      break;
    }
    case 'run': rideInput(sk, dt); sk.update(dt); G.stats.time += dt; progressRun(sk); break;
    case 'brake': Object.assign(sk.input, { lean: input.cmd.lean * 0.4, tuck: 0, brake: 1, trim: G.free ? 0.3 : G.mog ? 0.75 : 0 }); Object.assign(tr.input, { throw: [0, 0, 0], tilt: [0, 0, 0], moves: [] }); sk.update(dt); G.wait -= dt; if (sk.crashed) { sk.crashed = false; } if (G.wait <= 0 && sk.speed < 1.5 || G.wait < -4) { G.state = 'finish'; showMenu(true); } break;
    case 'crash': G.wait -= dt; G.fade = Math.min(1, G.fade + dt * 4.4); if (G.wait <= 0) { if (G.mog) { place(mogulResume(G.mog, G.crashS), 0, G.mog.v * 0.6); G.stats.time += 1.5; } else place(G.free ? Math.min(FREE.finish - 20, resumeAt(G.crashS)) : Math.min(2900, G.crashS + 4), 0, G.free ? 8 : 2.5); G.state = 'run'; G.fade = 1; } break;
  }
  handleEvents(sk);
  const moving = !['paused', 'finish', 'count', 'crash'].includes(G.state) && !(G.state === 'menu' && G.xr);

  // View: the ground is filtered with a rate-tracking (alpha-beta) follower, like legs absorbing bumps.
  const r = clamp(sk.p.y - (G.y + G.vy * dt), -0.32, 0.32), al = 1 - Math.exp(-dt / (sk.grounded ? 0.075 : 0.02)); G.y = sk.p.y - r + al * r; G.vy = moving ? G.vy + al * al * 0.5 * r / dt : 0;
  const dir = sk.speed > 1.5 ? Math.atan2(sk.v.x, -sk.v.z) : sk.heading, want = G.mog ? 0 : G.xr ? (opt.view === 2 ? 0 : clamp(dir, -1.4, 1.4)) : lerp(dir, sk.heading, 0.25), e = wrapPi(want - G.yaw); let rate = 0;
  if (G.xr && opt.view === 1) { if (Math.abs(e) > 0.45 && !tr.active) { G.yaw += Math.sign(e) * Math.PI / 6; G.fade = Math.max(G.fade, 0.35); } } else if (!tr.active) { rate = clamp(e / 0.42, -1.25, 1.25); G.yaw += moving || !G.xr ? rate * dt : 0; }
  turnView(sk, dt, dir);
  if (!G.xr) desktopView(sk, dt);
  player.update(sk, moving ? dt : 0.0001, G.air ? G.tq : null); effects(sk, dt, moving);
  rig.updateMatrixWorld(true);
  updateHands(sk);
  headW.setFromMatrixPosition(camera.matrixWorld); if (G.xr && input.head) headW.copy(input.head).applyMatrix4(space.matrixWorld);

  // Peripheral vision narrows with artificial yaw and speed, the two strongest drivers of vection.
  const vt = G.xr && moving ? [0, 0.6, 1][opt.vig] * clamp(Math.abs(rate) * 0.55 + smooth(9, 30, sk.speed) * 0.45 + (sk.grounded ? 0 : 0.15) + (G.air ? tr.rate * [0.22, 0.16, 0][opt.trick] : 0), 0, 1) : 0; G.vig += (vt - G.vig) * Math.min(1, dt * 5); visor.set(G.vig, smooth(0, 1, G.fade) * (G.state === 'load' ? 0 : 1));
  forest.track(headW.x, headW.z, dt); toast.update(dt); if (now - lodAt > 90) { lodAt = now; field.update(sk.p.x, sk.p.z); forest.update(headW.x, headW.z); drawHud(sk); }
  marks.update(G.state === 'menu' || G.state === 'finish' ? null : sk.mog, sk, dt); props.update(dt); listen(sk, moving && G.state !== 'menu'); if (G.xr) pointers(); input.endFrame();
  if (G.xr) { slow += (now - (G.lastNow ?? now) > 17.5 ? 1 : 0) - 0.06; G.lastNow = now; slow = Math.max(0, slow); if (slow > 60 && forest.quality > 0.5) { forest.quality -= 0.15; slow = 0; } }
  shade.render(headW, G.yaw, sk, G.air ? G.tq : IDENT);
  renderer.render(scene, camera);
}
const IDENT = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), qy = new THREE.Quaternion(), qv = new THREE.Quaternion();
/** Turn the rig with the rider. In the air it rotates about the centre of mass by as much as the trick view allows. */
function turnView(sk, dt, dir) {
  const tr = sk.tricks; if (tr.active) { G.air = true; if (opt.trick === 0) G.tq.set(...tr.q); else if (opt.trick === 1) G.tq.setFromAxisAngle(Y, tr.turn[1]); else G.tq.identity(); }
  else if (G.air) {
    // Touchdown: face the way we are going. Small leftovers ease out; a half turn is cut with a blink in the headset, because a fast swing there is sickening.
    G.air = false; qv.copy(G.tq).multiply(qy.setFromAxisAngle(Y, -G.yaw)); G.yaw = G.xr ? (opt.view === 2 ? 0 : clamp(dir, -1.4, 1.4)) : dir; G.res.copy(qv).multiply(qy.setFromAxisAngle(Y, G.yaw)); if (G.res.w < 0) G.res.set(-G.res.x, -G.res.y, -G.res.z, -G.res.w); if (G.xr && G.res.angleTo(IDENT) > 1.1) { G.res.identity(); G.fade = Math.max(G.fade, 0.8); } G.tq.identity();
  }
  if (!G.air) G.res.slerp(IDENT, 1 - Math.exp(-dt / 0.18)); const q = G.air ? G.tq : G.res;
  rig.quaternion.copy(q).multiply(qy.setFromAxisAngle(Y, -G.yaw)); a.set(0, COM, 0).applyQuaternion(q); rig.position.set(sk.p.x - a.x, G.y + COM - a.y, sk.p.z - a.z);
}
const ear = { p: headW, f: new THREE.Vector3(), u: new THREE.Vector3() }, around = [];
function listen(sk, on) {
  if (G.xr && input.headQ) { const o = input.headQ; qv.set(o.x, o.y, o.z, o.w).premultiply(space.getWorldQuaternion(qa)); } else camera.getWorldQuaternion(qv);
  ear.f.set(0, 0, -1).applyQuaternion(qv); ear.u.set(0, 1, 0).applyQuaternion(qv); obs.near(sk.p.x + sk.v.x * 0.15, sk.p.z + sk.v.z * 0.15, around); sound.update(sk, on, ear, { skis: player.skis.map((g) => g.pos), near: around, towers: props.towers });
}

function rideInput(sk, dt) {
  Object.assign(sk.input, input.cmd);
  if (G.mog) sk.free = tr0(sk) || sk.mog.air(-sk.p.z, 3.4) >= 0;
  if (sk.free) {
    if (G.mog) sk.input.trim = 0; else if (opt.assist) assist.apply(sk); else sk.input.trim = 0;
    Object.assign(sk.tricks.input, input.trick); if (!sk.grounded) sk.input.lean = 0;
    if (G.xr && sk.tricks.pose) for (const i of [0, 1]) if (player.grabPoint(sk.tricks, i, a) && b.setFromMatrixPosition(player.hands[i].matrixWorld).distanceTo(a) < 0.38) sk.tricks.input.reach = true;
    const p = sk.tricks.active ? sk.tricks.pose : null; if (p !== G.pose) { G.pose = p; if (p) { sound.grab(); for (const i of [0, 1]) input.haptic(i, 0.35, 40); } }
  }
  for (const p of input.plants) {
    // Both poles together at low speed is a double-pole push, not a turn.
    if (G.lastPlant && G.lastPlant.side !== p.side && shared.uTime.value - G.lastPlant.t < 0.13 && sk.speed < (G.mog ? 3 : 7)) { sk.pivot = 0; sk.heading = G.lastPlant.h; sk.push(1.6); G.lastPlant = null; continue; }
    G.lastPlant = { side: p.side, t: shared.uTime.value, h: sk.heading }; if (sk.plant(p.side, p.strength)) { sound.plant(p.strength, tipOf(p.side > 0 ? 1 : 0)); input.haptic(p.side > 0 ? 1 : 0, 0.75, 45); plantPuff(p.side > 0 ? 1 : 0); }
  }
  if (input.pop) sk.pop(input.pop); if (input.pushSpeed) sk.push(input.pushSpeed * dt * 3);
}
const tr0 = (sk) => sk.tricks.active;
function tipOf(i) { return a.set(0, 0, 1.12).applyMatrix4(player.hands[i].matrixWorld); }
function plantPuff(i) { const h = player.hands[i]; a.set(0, 0, 1.12).applyMatrix4(h.matrixWorld); a.y = T.meshAt(a.x, a.z); spray.burst(a, 7, 1.2, 0.035); }
function handleEvents(sk) {
  for (const e of sk.events) {
    if (G.state === 'menu') continue; const s = G.stats;
    if (e.type === 'turn') { marks.hit(sk.mog, e); sound.turn(e.label); if (e.label === 'perfect') input.haptic(e.side > 0 ? 1 : 0, 1, 60); else if (e.q === 0) for (const i of [0, 1]) input.haptic(i, 0.4, 70); G.turn = e; continue; }
    if (G.mog && (e.type === 'land' || e.type === 'trick') && G.state === 'run') { const k = sk.mog.jumpOf(sk); if (k >= 0 && !(e.type === 'land' && e.trick)) { const v = sk.mog.landed(k, e); toast.show(e.name ?? 'Small air', `${v.toFixed(1)} of 10${e.clean ? ', clean' : ''}`, 1.8); } }
    if (e.type === 'land') { sound.land(e.impact); for (const i of [0, 1]) input.haptic(i, e.impact / 9, 60 + e.impact * 12); spray.burst(sk.p, Math.round(12 + e.impact * 7), 1.5 + e.impact * 0.45, 0.16); if (e.air > 0.45 && G.state !== 'brake') { if (e.air > s.air) { s.air = e.air; } s.dist = Math.max(s.dist, e.dist); if (!e.trick && !G.mog) toast.show(`${e.air.toFixed(1)} s air`, `${feet(e.dist)}${e.clean ? ', clean landing' : ''}`, 2); } }
    else if (e.type === 'trick') { if (!e.plain) sound.trick(Math.floor(e.pts / 400)); const w = [`${e.pts.toLocaleString('en-US')}`, e.clean ? 'clean' : 'sketchy', e.repeat ? 'repeated' : '', e.mult > 1 ? `combo x${e.mult.toFixed(1)}` : ''].filter(Boolean).join(', '); if (!G.mog) toast.show(e.name, w, 2.4); }
    else if (e.type === 'flex') { props.hit(e.e, e.dx, e.dz, e.speed); sound.pole({ x: e.x, y: e.y + 1, z: e.z }, e.speed); const i = (e.x - sk.p.x) * Math.cos(sk.heading) + (e.z - sk.p.z) * Math.sin(sk.heading) > 0 ? 1 : 0; input.haptic(i, 0.6, 50); }
    else if (e.type === 'crash' && G.state === 'brake') { sound.crash(e.reason); s.falls++; }
    else if (e.type === 'crash') { sound.crash(e.reason); for (const i of [0, 1]) input.haptic(i, 1, 350); spray.burst(sk.p, 90, 5, 0.3); s.falls++; if (G.mog) sk.mog.falls++; G.state = 'crash'; G.wait = 1.25; G.crashS = -sk.p.z; toast.show('Wipeout', { tree: 'Hit a tree', rock: 'Hit a rock', landing: 'Landed too hard', building: 'Hit a building', sign: 'Hit a sign', post: 'Hit a post', tower: 'Hit a lift tower', rotation: 'Not on your skis', grab: 'Still holding the grab', rhythm: 'Lost the rhythm', speed: 'Too fast to hold on' }[e.reason] ?? '', 1.8); }
    else if (e.type === 'bump') { sound.brush(e.kind, { x: e.x, y: sk.p.y + 1, z: e.z }); for (const i of [0, 1]) input.haptic(i, 0.5, 80); }
  }
  sk.events.length = 0;
}
function progressRun(sk) {
  const s = -sk.p.z, st = G.stats; st.top = Math.max(st.top, sk.speed); if (G.mog) { if (s >= G.mog.finish) finishRun(); return; } if (G.free) { if (s >= FREE.finish) finishRun(); return; } const z = zoneIndexAt(s); if (z !== G.zone) { if (z > G.zone && ZONES[z].note) toast.show(ZONES[z].name, ZONES[z].note, 2.8); G.zone = z; }
  while (G.gi < gates.length && s >= gates[G.gi].s) { const g = gates[G.gi++], hit = Math.abs(sk.p.x - g.x) < g.half + 0.3; if (hit) { st.gates++; sound.gate(); } else { st.missed++; sound.miss(); } }
  if (s >= FINISH_S) finishRun();
}
function effects(sk, dt, moving) {
  if (moving && sk.grounded && sk.speed > 1.5) {
    const ox = sk.mog ? player.side : 0, y0 = sk.mog ? T.heightAt(sk.p.x + ox, sk.p.z) : sk.p.y;
    const k = clamp(sk.skid * 1.4 + sk.powder * Math.min(0.75, sk.speed / 22) + Math.abs(sk.lean) * smooth(6, 16, sk.speed) * 0.35, 0, 1.6), n = k * dt * 190, side = Math.sign(sk.slip || -sk.lean) || 1; const rx = Math.cos(sk.heading), rz = Math.sin(sk.heading), fx = rz, fz = -rx;
    for (let i = 0; i < n || Math.random() < n - i; i++) { if (i > 12) break; const l = (Math.random() - 0.6) * 1.5, w = (Math.random() - 0.5) * 0.45, sp = sk.speed * (0.10 + Math.random() * 0.24); spray.emit(sk.p.x + ox + fx * l + rx * w, y0 + 0.05, sk.p.z + fz * l + rz * w, sk.v.x * 0.42 + rx * side * sp, 0.4 + Math.random() * (0.8 + sk.speed * 0.13), sk.v.z * 0.42 + rz * side * sp, 0.05 + Math.random() * 0.10 + sk.powder * 0.05, 0.45 + Math.random() * 0.7, 0.16 + 0.22 * Math.min(1, k)); }
    if (G.xr && sk.skid > 0.12) for (const i of [0, 1]) input.haptic(i, sk.skid * 0.25, 18);
  }
  if (moving) player.skis.forEach((g, i) => tracks.add(i, g.pos.x, g.pos.z, Math.cos(sk.heading), Math.sin(sk.heading), 0.05 + 0.13 * sk.skid + 0.04 * sk.powder, sk.grounded));
  spray.update(dt); flakes.update(dt, headW, moving ? sk.v : { x: 0, y: 0, z: 0 });
}
function desktopView(sk, dt) {
  G.eyeH = lerp(G.eyeH ?? 1.66, 1.66 - sk.input.tuck * 0.5 - clamp((sk.load - 1) * 0.08, -0.05, 0.14), Math.min(1, dt * 9)); G.roll += (-sk.lean * 0.24 - G.roll) * Math.min(1, dt * 7);
  const pitch = -Math.asin(clamp(-sk.v.y / Math.max(6, sk.speed), -0.35, 0.6)) * 0.62 - 0.13; G.look += (pitch - G.look) * Math.min(1, dt * 3.5); camera.rotation.order = 'YXZ'; camera.position.set(Math.sin(sk.lean) * 0.22, G.eyeH, 0.32); camera.rotation.set(G.look + input.look.pitch, input.look.yaw, G.roll);
}
/** On a flat screen, animate the hands; in VR, copy the controllers. */
function updateHands(sk) {
  for (let i = 0; i < 2; i++) {
    const g = player.hands[i], h = input.hands[i]; g.sleeve.visible = !G.xr; if (G.xr) { g.visible = h.ok && !menu.mesh.visible; g.position.copy(h.pos); g.quaternion.copy(h.quat); continue; }
    const s = i ? 1 : -1, t = h.anim, k = t < 0.45 ? Math.sin(Math.min(1, t / 0.45) * Math.PI) : 0, tk = sk.input.tuck; g.visible = G.state !== 'menu';
    g.position.set(s * lerp(0.36, 0.15, tk) + sk.lean * 0.05, G.eyeH - lerp(0.57, 0.40, tk) - k * 0.10 - s * sk.lean * 0.12, lerp(-0.27, -0.30, tk) - k * 0.12 + 0.012 * Math.sin(shared.uTime.value * 7 + i)); b.set(s * (0.16 - 0.08 * tk + k * 0.12), lerp(-0.62, -0.55, tk) - k * 0.75, lerp(0.75, 1, tk) - k * 0.95).normalize(); if (player.grabPoint(sk.tricks, i, a)) { rig.worldToLocal(a); g.position.lerp(a, smooth(0, 1, sk.tricks.w)); b.set(s * 0.5, 0.15, 0.85).normalize(); } g.quaternion.setFromUnitVectors(a.set(0, 0, 1), b); g.updateMatrixWorld();
  }
}
function pointers() {
  const on = menu.mesh.visible; let hot = -1; for (let i = 0; i < 2; i++) {
    const h = input.hands[i], bm = beams[i]; bm.visible = on && h.ok; if (!bm.visible) continue; bm.position.copy(h.ray); bm.quaternion.copy(h.rayQ); bm.updateMatrixWorld(); a.setFromMatrixPosition(bm.matrixWorld); b.set(0, 0, -1).applyQuaternion(bm.getWorldQuaternion(qa)); const r = menu.point(a, b); bm.set(r.dist ?? 1.5); if (r.hot >= 0) hot = r.hot; if (input.click === i && r.hot >= 0) { menu.model.items[r.hot].act(); return; }
  }
  if (on && menu.setHot(hot) && hot >= 0) { sound.click(); }
}
function drawHud(sk) {
  if (!G.stats || !hud.on) return;
  if (G.mog) { const m = sk.mog, e = m.last, ms = e?.dt != null && e.label !== 'perfect' && e.label !== 'wrong' ? ` ${Math.round(Math.abs(e.dt) * 100) * 10} ms` : '', done = m.judged.filter(Boolean); hud.draw({ speed: String(mph(sk.speed)), unit: unit(), time: fmt(G.stats.time), zone: sk.tricks.active ? 'Air' : e ? TIMING[e.label] + ms : G.mog.level, drop: feet(Math.max(0, G.mog.finish + sk.p.z)), gates: `${done.filter((j) => j.q >= 0.6).length}/${done.length} turns` }); return; }
  if (G.free) { const k = sk.tricks, j = nextJump(-sk.p.z, sk.p.x), d = Math.round(Math.hypot(...k.turn) * 57.3 / 10) * 10; hud.draw({ speed: String(mph(sk.speed)), unit: unit(), time: `${k.score.toLocaleString('en-US')}`, zone: k.active ? [d ? `${d}°` : '', ...[...k.log.keys()].slice(-1).map((m) => MOVES[m].name)].filter(Boolean).join(' + ') || 'Air' : j ? j.name : 'Finish', drop: !k.active && j ? feet(j.s + sk.p.z) : '', gates: k.combo > 1 ? `Combo x${(1 + 0.1 * Math.min(10, k.combo - 1)).toFixed(1)}` : '' }); return; }
  const n = gates.length && G.stats.full ? `${G.stats.gates}/${G.stats.gates + G.stats.missed} gates` : ''; hud.draw({ speed: String(mph(sk.speed)), unit: unit(), time: fmt(G.stats.time), zone: ZONES[Math.max(0, zoneIndexAt(-sk.p.z))].name, drop: `${feet(Math.max(0, sk.p.y - profileAt(FINISH_S)))} to go`, gates: n });
}
function resize() { if (renderer.xr.isPresenting) return; const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w > h ? 72 : 88; camera.updateProjectionMatrix(); const k = Math.min(1, camera.aspect * 0.75); hud.mesh.scale.setScalar(k); toast.mesh.position.set(0, 0.52, -2.1); toast.mesh.scale.setScalar(Math.min(1, camera.aspect)); }
hud.c.id = 'hud'; hud.c.hidden = true; document.body.append(hud.c); addEventListener('resize', resize); resize();
for (const [id, i] of [['padL', 0], ['padR', 1]]) $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); input.keyPlant(i); });
$('padB').addEventListener('pointerdown', () => input.keys.add('KeyS')); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('padB').addEventListener(ev, () => input.keys.delete('KeyS')); $('padP').addEventListener('click', () => (input.menu = true));
let touchN = 0; $('padT').addEventListener('pointerdown', (e) => { e.preventDefault(); input.touchMove = 1 + touchN++ % 10; }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('padT').addEventListener(ev, () => (input.touchMove = 0));
document.addEventListener('visibilitychange', () => { if (document.hidden && !G.xr) pause(); });
renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); $('fail').hidden = false; });

window.__game = { MOGULS, get marks() { return marks; }, FREE, FREE_JUMPS, THREE, rig, player, obsNear: (x, z) => obs.near(x, z, []), get props() { return props; }, get shade() { return shade; }, get assist() { return assist; }, G, opt, input, renderer, scene, camera, place, startRun, toMenu, recenter, sound, get T() { return T; }, get forest() { return forest; }, get auto() { return auto; }, get gates() { return gates; }, frame, JUMPS };
load().catch((e) => { console.error(e); $('step').textContent = `Could not build the mountain: ${e.message}`; });
