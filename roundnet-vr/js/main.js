import * as T from '../vendor/three.module.min.js';
import { Game, DEFAULTS, polar } from './game.js';
import { BALL_R } from './physics.js';
import { buildWorld } from './env.js';
import { Athlete, LOOKS, handMesh } from './athlete.js';
import { Sound } from './audio.js';
import { Board, Panel, OPTIONS, drawScore, drawToast, C } from './ui.js';

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), $ = s => document.querySelector(s);
const UP = V(0, 1, 0);
const store = { get() { try { return JSON.parse(localStorage.getItem('roundnet-vr')) || {}; } catch { return {}; } }, set(v) { try { localStorage.setItem('roundnet-vr', JSON.stringify(v)); } catch { /* private mode */ } } };
const cfg = { ...DEFAULTS, ...store.get() };
for (const o of OPTIONS) if (!o.opts.some(([v]) => v === cfg[o.key])) cfg[o.key] = DEFAULTS[o.key];

// ---- Scene ------------------------------------------------------------------
const renderer = new T.WebGLRenderer({ canvas: $('#view'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap;
renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.82;
renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor'); renderer.xr.setFoveation(0.7);
const scene = new T.Scene(), camera = new T.PerspectiveCamera(70, 1, 0.05, 400), rig = new T.Group();
rig.add(camera); scene.add(rig);
const world = buildWorld(scene), sound = new Sound(), game = new Game(cfg);
game.auto = true; game.newMatch();

const ballMesh = new T.Mesh(new T.SphereGeometry(BALL_R, 28, 20), new T.MeshLambertMaterial({ map: ballTexture(), emissive: '#5a4300' }));
ballMesh.castShadow = true; scene.add(ballMesh);
function ballTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#ffd21f'; x.fillRect(0, 0, 256, 128); x.strokeStyle = '#1e2a30'; x.lineWidth = 5;
  x.beginPath(); for (let i = 0; i <= 256; i += 4) x.lineTo(i, 64 + Math.sin(i / 256 * Math.PI * 4) * 34); x.stroke();
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}
const spot = new T.Mesh(new T.CircleGeometry(0.075, 24).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#3a2c1c', transparent: true, opacity: 0.5, depthWrite: false })); spot.renderOrder = 2; scene.add(spot);
const TRAIL = 16, trail = new T.InstancedMesh(new T.SphereGeometry(1, 8, 6), new T.MeshBasicMaterial({ color: '#fff3b0', transparent: true, opacity: 0.32, depthWrite: false }), TRAIL); trail.frustumCulled = false; scene.add(trail);
const trailPts = Array.from({ length: TRAIL }, () => V(0, -5, 0));
const cue = new T.Mesh(new T.RingGeometry(0.9, 1, 40), new T.MeshBasicMaterial({ color: '#ffffff', transparent: true, side: T.DoubleSide, depthTest: false, toneMapped: false })); cue.renderOrder = 6; cue.visible = false; scene.add(cue);
const athletes = game.agents.map((a, i) => { const p = new Athlete(LOOKS[i], a.height); scene.add(p.group); return p; });

const score = new Board(2.3, 1.05, 1024), toast = new Board(2.6, 0.62, 1200), panel = new Panel(), menuTab = new Board(0.26, 0.1, 260);
menuTab.draw((x, W, H) => { x.beginPath(); x.roundRect(0, 0, W, H, 30); x.fillStyle = C.ink; x.fill(); x.font = '400 60px "Passion One", sans-serif'; x.textAlign = 'center'; x.fillStyle = C.ball; x.fillText('Menu', W / 2, H / 2 + 4); });
scene.add(score.mesh, toast.mesh, panel.mesh); rig.add(menuTab.mesh); toast.mesh.visible = false; menuTab.mesh.visible = false;
{ const post = new T.Mesh(new T.CylinderGeometry(0.035, 0.035, 3.3, 8).translate(0, -1.9, -0.03), new T.MeshLambertMaterial({ color: '#efe5d1' })); score.mesh.add(post); }

// Comfort shell: darkens the periphery while the game moves you, goes black between points.
const shell = new T.Mesh(new T.SphereGeometry(0.5, 32, 24), new T.ShaderMaterial({
  uniforms: { vig: { value: 0 }, fade: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false, side: T.BackSide,
  vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: 'uniform float vig, fade; varying vec3 d; void main(){ float a = acos(clamp(-normalize(d).z,-1.,1.)); gl_FragColor = vec4(.02,.05,.06, max(fade, vig*smoothstep(.42,.72,a))); }',
})); shell.renderOrder = 50; shell.frustumCulled = false; shell.visible = false; camera.add(shell);

// ---- Hands ------------------------------------------------------------------
const newHand = side => {
  const mesh = handMesh(side === 'left' ? -1 : 1), ray = new T.Mesh(new T.CylinderGeometry(0.0025, 0.0025, 1, 6).rotateX(Math.PI / 2).translate(0, 0, -0.5), new T.MeshBasicMaterial({ color: C.ball, depthTest: false })); ray.renderOrder = 21;
  mesh.visible = ray.visible = false; scene.add(mesh, ray);
  return { side, mesh, ray, active: false, block: 0, p0: V(), p1: V(), q0: new T.Quaternion(), q1: new T.Quaternion(), pos: V(), quat: new T.Quaternion(), iq: new T.Quaternion(), v: V(), w: V(), vel: V(), ang: V(), hist: [], fresh: true, src: null, menuBtn: false };
};
const hands = { left: newHand('left'), right: newHand('right') };
game.human.hands = [hands.right, hands.left];
let ballHand = 'left', menuOpen = false, playing = false, inVR = false;
const place = { ox: 0, oz: 0, yaw: 0, lift: 0, need: true };      // physical origin captured by "Recenter"

const GAIN = { dash: 1.5, amp: 2.6, room: 1 };
function placeRig(head) {
  const h = game.human, R = h.az - place.yaw, d = V(head.x - place.ox, 0, head.z - place.oz).applyAxisAngle(UP, R), l = d.length();
  // Steps are amplified past a small dead zone, so head bob stays 1:1.
  const k = (GAIN[game.cfg.feet] - 1) * T.MathUtils.smoothstep(l, 0.1, 0.4), o = V(place.ox, 0, place.oz).applyAxisAngle(UP, R);
  rig.rotation.y = R; rig.position.set(h.rig.x - o.x + d.x * k, place.lift, h.rig.z - o.z + d.z * k); rig.updateMatrixWorld(true);
  h.head.set(h.rig.x + d.x * (1 + k), head.y + place.lift, h.rig.z + d.z * (1 + k));
}
function recenter(pos, quat) {
  const f = V(0, 0, -1).applyQuaternion(quat);
  place.ox = pos.x; place.oz = pos.z; place.yaw = Math.atan2(-f.x, -f.z); place.need = false;
  place.lift = pos.y < 1.3 ? 1.62 - pos.y : 0;                     // seated: raise the view to standing height
  game.human.eye = pos.y + place.lift;
}

const _p = V(), _q = new T.Quaternion(), _m = new T.Matrix4(), FLIP = { right: new T.Quaternion(0, 0, 1, 0), left: new T.Quaternion(1, 0, 0, 0) };
function trackHand(h, src, frame, ref, time) {
  h.src = src; let gotV = false;
  if (src?.hand) {
    const J = n => { const s = src.hand.get(n), p = s && frame.getJointPose(s, ref); return p ? { p: V().copy(p.transform.position), r: p.radius } : null; };
    const w = J('wrist'), m = J('middle-finger-phalanx-proximal'), t = J('middle-finger-tip'), a = J('index-finger-phalanx-proximal'), b = J('pinky-finger-phalanx-proximal');
    if (!w || !m || !a || !b || !t) { h.active = false; h.mesh.visible = false; h.fresh = true; return; }
    const y = m.p.clone().sub(w.p).normalize(), z = b.p.clone().sub(a.p).multiplyScalar(h.side === 'right' ? 1 : -1); z.addScaledVector(y, -z.dot(y)).normalize();
    _q.setFromRotationMatrix(_m.makeBasis(V().crossVectors(y, z), y, z)); _p.copy(m.p).addScaledVector(y, -0.012);
    h.mesh.visible = true;
  } else {
    const pose = src?.gripSpace && frame.getPose(src.gripSpace, ref);
    if (!pose) { h.active = false; h.mesh.visible = false; h.fresh = true; return; }
    _q.copy(pose.transform.orientation).multiply(FLIP[h.side]);
    // The handle sits about 45 degrees off the pointing ray; an open hand lines up closer to the ray.
    _q.multiply(new T.Quaternion().setFromAxisAngle(V(1, 0, 0), (h.side === 'right' ? -1 : 1) * 0.55));
    _q.multiply(new T.Quaternion().setFromAxisAngle(V(0, 0, 1), -game.cfg.angle * Math.PI / 180));
    const off = V(-0.018, 0.022, 0).applyQuaternion(_q); _p.copy(pose.transform.position).add(off);
    if (pose.linearVelocity && pose.angularVelocity) {
      h.w.copy(pose.angularVelocity); h.v.copy(pose.linearVelocity).add(V().crossVectors(h.w, off)); gotV = h.v.lengthSq() > 1e-8;
    }
    h.mesh.visible = true;
  }
  // Velocity fallback: finite difference across about three frames of physical motion.
  const H = h.hist; H.push({ t: time, p: _p.clone(), q: _q.clone() }); while (H.length > 4) H.shift();
  if (h.fresh) { H.splice(0, H.length - 1); h.v.set(0, 0, 0); h.w.set(0, 0, 0); }
  if (!gotV && H.length > 1) {
    const a = H[0], b = H.at(-1), dt = Math.max(1e-3, b.t - a.t);
    h.v.copy(b.p).sub(a.p).divideScalar(dt);
    const dq = b.q.clone().multiply(a.q.clone().invert()); if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
    const ang = 2 * Math.acos(Math.min(1, dq.w)), s = Math.sqrt(Math.max(1e-9, 1 - dq.w * dq.w)); h.w.set(dq.x / s, dq.y / s, dq.z / s).multiplyScalar(ang / dt);
  }
  h.v.applyAxisAngle(UP, rig.rotation.y); h.w.applyAxisAngle(UP, rig.rotation.y);
  h.p0.copy(h.p1); h.q0.copy(h.q1);
  h.p1.copy(_p).applyMatrix4(rig.matrixWorld); h.q1.copy(rig.quaternion).multiply(_q);
  if (h.fresh || h.p0.distanceTo(h.p1) > 0.7) { h.p0.copy(h.p1); h.q0.copy(h.q1); }
  h.fresh = false; h.active = true;
  h.mesh.position.copy(h.p1); h.mesh.quaternion.copy(h.q1);
}
const buzz = (h, a, ms) => { try { h?.src?.gamepad?.hapticActuators?.[0]?.pulse(Math.min(1, a), ms); } catch { /* no haptics */ } };

function vrInput(frame, time, dt) {
  const ref = renderer.xr.getReferenceSpace(), vp = ref && frame.getViewerPose(ref); if (!vp) return;
  const hp = V().copy(vp.transform.position), hq = new T.Quaternion().copy(vp.transform.orientation);
  if (place.need) { recenter(hp, hq); openMenu(menuOpen); }
  placeRig(hp);
  const seen = {}; const ses = renderer.xr.getSession();
  for (const s of ses.inputSources) if (hands[s.handedness]) seen[s.handedness] = s;
  game.human.stick.set(0, 0, 0);
  let hot = null;
  for (const side of ['left', 'right']) {
    const h = hands[side], s = seen[side]; if (h.block > 0) h.block -= dt;
    trackHand(h, s, frame, ref, time);
    const gp = s?.gamepad;
    if (gp && !s.hand) {
      const x = gp.axes[2] || 0, y = gp.axes[3] || 0;
      if (Math.hypot(x, y) > 0.2 && !menuOpen) { const f = V(0, 0, -1).applyQuaternion(hq).applyAxisAngle(UP, rig.rotation.y); f.y = 0; f.normalize(); game.human.stick.addScaledVector(f, -y).addScaledVector(V(-f.z, 0, f.x), x).clampLength(0, 1); }
      const b = !!gp.buttons[5]?.pressed; if (b && !h.menuBtn) openMenu(!menuOpen); h.menuBtn = b;
    }
    // Pointer rays, only while there is something to point at.
    h.ray.visible = false; h.aim = null;
    const rp = s && frame.getPose(s.targetRaySpace, ref); if (!rp) continue;
    const o = V().copy(rp.transform.position).applyMatrix4(rig.matrixWorld), q = rig.quaternion.clone().multiply(new T.Quaternion().copy(rp.transform.orientation)), rc = new T.Raycaster(o, V(0, 0, -1).applyQuaternion(q));
    const target = menuOpen ? panel.mesh : menuTab.mesh, hit = target.visible && rc.intersectObject(target)[0];
    if (menuOpen || hit) { h.ray.visible = true; h.ray.position.copy(o); h.ray.quaternion.copy(q); h.ray.scale.z = hit ? hit.distance : 1.2; }
    if (hit) h.aim = menuOpen ? panel.pick(hit.uv) : 'menu';
    if (h.aim) hot = h.aim;
  }
  if (menuOpen && hot !== panel.hot) { panel.hot = hot; panel.draw(game.cfg, playing); }
}

function press(side) {                                             // trigger, grip or pinch down
  const h = hands[side]; if (!h) return; sound.start();
  if (h.aim === 'menu') return openMenu(true);
  if (menuOpen) { if (h.aim) { buzz(h, 0.3, 20); choose(h.aim); } return; }
  if (game.state === 'preServe' && game.isHuman(game.server)) ballHand = side;
  h.held = true;
}
function release(side) {
  const h = hands[side]; if (!h?.held) return; h.held = false;
  if (menuOpen || game.state !== 'preServe' || !game.isHuman(game.server) || ballHand !== side) return;
  const v = h.v.clone(); if (v.y < 0.6) return;                    // not a toss yet, keep holding
  if (game.cfg.assist !== 'off') { v.x *= 0.45; v.z *= 0.45; }
  h.block = 0.4; game.humanToss(v);
}

// ---- Menu and session -------------------------------------------------------
function openMenu(on) {
  menuOpen = on; panel.mesh.visible = on; menuTab.mesh.visible = inVR && !on;
  if (!on) return;
  const h = game.human, f = polar(h.az, -1); panel.draw(game.cfg, playing);
  panel.mesh.position.set(h.rig.x + f.x * 1.45, Math.max(1.35, h.eye - 0.12), h.rig.z + f.z * 1.45); panel.mesh.rotation.y = h.az;
}
function setOption(key, v) {
  game.cfg[key] = v; store.set(game.cfg); syncForm();
  if (key === 'hand') ballHand = v === 'right' ? 'left' : 'right';
}
function choose(id) {
  if (id.includes(':')) { const [k, v] = id.split(':'), o = OPTIONS.find(q => q.key === k), val = o.opts.find(q => String(q[0]) === v)[0], was = game.cfg[k]; setOption(k, val); if (k === 'mode' && was !== val) playing = false; panel.draw(game.cfg, playing); return; }
  if (id === 'resume') openMenu(false);
  if (id === 'new') { startMatch(); openMenu(false); }
  if (id === 'recenter') place.need = true;
  if (id === 'exit') renderer.xr.getSession()?.end();
}
function startMatch() { game.auto = false; playing = true; shell.material.uniforms.fade.value = inVR ? 1 : 0; ballHand = game.cfg.hand === 'right' ? 'left' : 'right'; say(null); game.newMatch(); drawScore(score, game); }

const VR_INIT = { requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking', 'bounded-floor'] };
async function enterVR() {
  const btn = $('#vr'); sound.start();
  try {
    const s = await navigator.xr.requestSession('immersive-vr', VR_INIT);
    s.addEventListener('end', () => { inVR = false; panel.mesh.visible = menuTab.mesh.visible = shell.visible = false; for (const h of Object.values(hands)) h.mesh.visible = h.ray.visible = h.active = false; toMenuPage(); });
    for (const e of ['selectstart', 'squeezestart']) s.addEventListener(e, ev => press(ev.inputSource.handedness));
    for (const e of ['selectend', 'squeezeend']) s.addEventListener(e, ev => release(ev.inputSource.handedness));
    await renderer.xr.setSession(s);
    renderer.xr.getReferenceSpace().addEventListener('reset', () => { place.need = true; });
    const rates = s.supportedFrameRates; if (rates?.length && s.updateTargetFrameRate) s.updateTargetFrameRate(rates.includes(90) ? 90 : Math.max(...rates)).catch(() => {});
    inVR = true; menuOpen = true; place.need = true; playing = false; shell.visible = true; document.body.dataset.mode = 'vr'; camera.clearViewOffset();
    game.auto = false; game.newMatch(); game.state = 'idle';
  } catch (e) { btn.disabled = false; $('#note').textContent = 'The headset refused to start VR (' + e.name + '). Check that the page has permission for VR, then try again.'; }
}

// ---- Mouse play -------------------------------------------------------------
const mouse = { x: 0, y: 0, want: null, swing: 0, look: V(0, 0.4, 0) };
addEventListener('pointermove', e => { mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = 1 - e.clientY / innerHeight * 2; });
$('#view').addEventListener('pointerdown', e => {
  if (document.body.dataset.mode !== 'mouse') return;
  mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = 1 - e.clientY / innerHeight * 2;
  if (game.state === 'preServe' && game.isHuman(game.server)) return game.humanToss(polar(game.human.az, -0.35).setY(3.1 * game.pace));
  mouse.want = { kind: e.button === 2 ? 'attack' : 'pass', left: 0.2 };
});
$('#view').addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.dataset.mode === 'mouse') toMenuPage(); if (e.code === 'Space' && document.body.dataset.mode === 'mouse') { mouse.want = { kind: 'attack', left: 0.2 }; e.preventDefault(); } });
function mousePlay(dt) {
  const h = game.human, R = h.az, hd = V(h.rig.x, h.eye, h.rig.z); h.head.copy(hd);
  if (mouse.want) { if (game.mouseHit(mouse.want.kind, mouse.x, 9.5 + mouse.y * 3)) { mouse.want = null; mouse.swing = 0.25; } else if ((mouse.want.left -= dt) <= 0) mouse.want = null; }
  rig.rotation.y = 0; rig.position.set(0, 0, 0); camera.position.copy(hd);
  // Watch the ball, but keep the net in view.
  const look = game.ball.p.clone().lerp(V(0, 0.35, 0), 0.45); look.y = Math.min(look.y, h.eye + 0.5);
  mouse.look.lerp(look, 1 - Math.exp(-dt * 7)); camera.lookAt(mouse.look);
  const m = hands.right.mesh, side = game.cfg.hand === 'left' ? -1 : 1, rest = hd.clone().add(polar(R, -0.45)).add(polar(R + Math.PI / 2, 0.24 * side)).setY(h.eye - 0.3);
  mouse.swing = Math.max(0, mouse.swing - dt);
  const near = game.humanLive && game.ball.p.distanceTo(hd) < 1.15, to = mouse.swing > 0.12 && game.hitPos ? game.hitPos : near ? rest.lerp(game.ball.p, 0.45) : rest;
  m.visible = true; m.position.lerp(to, 1 - Math.exp(-dt * (mouse.swing > 0 ? 40 : 14)));
  m.quaternion.setFromRotationMatrix(_m.makeBasis(polar(R, -1), V(0, 1, 0), V().crossVectors(polar(R, -1), V(0, 1, 0))));
}

// ---- Game events ------------------------------------------------------------
let toastT = 0;
function say(m, secs = 1.8) { toastT = m ? secs : 0; toast.mesh.visible = !!m && inVR; if (m) drawToast(toast, m); const el = $('#say'); el.textContent = m ? m.text : ''; el.dataset.tone = m?.tone || ''; }
game.on((type, d) => {
  if (type === 'net') { world.hitNet(d.p, d.speed); sound.play('net', d.p, d.speed); }
  else if (type === 'rim' || type === 'ground') sound.play(type, d.p, d.speed);
  else if (type === 'touch') { sound.play('hand', d.p, d.speed); if (d.hand) buzz(d.hand, 0.25 + d.speed / 14, 45); }
  else if (type === 'station') {
    for (const p of [score, toast]) { const r = p === score ? 6.2 : 3.6, q = polar(d.az + Math.PI, r); p.mesh.position.set(q.x, p === score ? 3.55 : 2.2, q.z); p.mesh.rotation.y = d.az; }
    trailPts.forEach(p => p.set(0, -5, 0));
  }
  if (game.auto) return;
  if (type === 'say') say(d, 2.4);
  if (type === 'fault') { say({ text: 'Fault', sub: d.why, tone: 'bad' }); sound.jingle(false); }
  if (type === 'point') {
    const good = d.team === 0, sp = game.cfg.mode === 'spike' && game.stats.lastSpeed ? `${(game.stats.lastSpeed * 2.237).toFixed(0)} mph` : '';
    if (d.over) { say({ text: good ? 'You win' : 'They win', sub: `${game.score[0]} to ${game.score[1]}. Longest rally: ${game.stats.best} net hits`, tone: good ? 'good' : 'bad' }, 6); playing = false; setTimeout(() => { if (!playing && !game.auto) inVR ? openMenu(true) : toMenuPage(); }, 4500); }
    else say({ text: d.drill ? (good ? 'Good' : 'Miss') : good ? 'Your point' : 'Their point', sub: d.why + (sp && good ? ', ' + sp : ''), tone: good ? 'good' : 'bad' });
    sound.jingle(good);
  }
  if (['touch', 'net', 'point', 'station', 'fault'].includes(type)) drawScore(score, game);
});

// ---- Frame loop -------------------------------------------------------------
let last = 0; const spin = new T.Quaternion();
renderer.setAnimationLoop((ms, frame) => {
  const time = ms / 1000, dt = Math.min(0.05, Math.max(0.001, time - last)); last = time;
  const mode = document.body.dataset.mode;
  if (inVR && frame) vrInput(frame, time, dt); else if (mode === 'mouse') mousePlay(dt);
  else if (mode === 'menu') { rig.position.set(0, 0, 0); rig.rotation.y = 0; const a = time * 0.05 + 2.6; camera.position.set(Math.sin(a) * 4.7, 1.75, Math.cos(a) * 4.7); camera.lookAt(0, 0.85, 0); }

  const paused = menuOpen || (inVR && renderer.xr.getSession()?.visibilityState !== 'visible');
  if (!paused) {
    if (game.state === 'preServe' && game.isHuman(game.server)) {  // ball rests in the tossing hand
      const h = hands[ballHand];
      if (inVR && h.active) game.ball.p.copy(h.p1).add(V(BALL_R + 0.014, 0, 0).applyQuaternion(h.q1));
      else game.ball.p.copy(game.human.head).add(polar(game.human.az, -0.5)).setY(game.human.eye - 0.45);
    }
    game.update(dt);
    if (inVR) game.human.hands.forEach(h => { h.pos.copy(h.p1); });
  }
  world.update(dt);

  const b = game.ball; ballMesh.position.copy(b.p);
  const wl = b.w.length(); if (wl > 0.1 && !menuOpen) ballMesh.quaternion.premultiply(spin.setFromAxisAngle(b.w.clone().divideScalar(wl), wl * dt * game.pace));
  spot.position.set(b.p.x, 0.012, b.p.z); spot.scale.setScalar(1 + b.p.y * 0.35); spot.material.opacity = 0.5 / (1 + b.p.y * 0.6);
  if (!menuOpen) { trailPts.pop(); trailPts.unshift(b.p.clone()); }
  const fast = Math.min(1, b.v.length() / 9);
  trailPts.forEach((p, i) => trail.setMatrixAt(i, _m.compose(p, _q.identity(), V(1, 1, 1).multiplyScalar(BALL_R * 0.85 * (1 - i / TRAIL) * fast)))); trail.instanceMatrix.needsUpdate = true;

  const showAll = game.auto, drill = game.cfg.mode;
  athletes.forEach((p, i) => {
    p.group.visible = i === 0 ? showAll : showAll || !(drill === 'spike' && i > 1);
    if (p.group.visible && !(menuOpen && playing)) p.update(game.agents[i], b.p, game.t, dt);
  });

  const q = game.cue, left = q ? q.t - game.t : -1;
  cue.visible = left > 0 && game.assist.cue && !game.auto && game.state === 'rally';
  if (cue.visible) { camera.getWorldPosition(_p); cue.position.copy(q.p); cue.lookAt(_p); const s = BALL_R * 1.25 + left * 0.34; cue.scale.setScalar(s); cue.material.opacity = Math.min(0.95, 1.1 - left * 0.8); cue.material.color.set(left < 0.12 ? C.ball : '#ffffff'); }

  const u = shell.material.uniforms, k = dt / 0.16; u.fade.value += Math.max(-k, Math.min(k, game.fade - u.fade.value));
  u.vig.value += ((game.human.moving > 0.3 ? 0.85 : 0) - u.vig.value) * (1 - Math.exp(-dt * 16));
  if (toastT > 0 && (toastT -= dt) <= 0) say(null);
  if (inVR) { const o = place, f = V(-0.62, 0, -0.62).applyAxisAngle(UP, o.yaw); menuTab.mesh.position.set(o.ox + f.x, game.human.eye - o.lift - 0.75, o.oz + f.z); menuTab.mesh.rotation.set(-0.7, o.yaw + 0.75, 0, 'YXZ'); }
  if (sound.ctx) { const cam = inVR ? renderer.xr.getCamera() : camera; sound.listener(cam.getWorldPosition(_p), V(0, 0, -1).transformDirection(cam.matrixWorld)); }
  renderer.render(scene, camera);
});

// ---- Web page ---------------------------------------------------------------
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 1 ? 88 : 66;
  // On the menu, center the court in the area the settings panel leaves free.
  const menu = document.body.dataset.mode === 'menu', wide = innerWidth > 900, w = innerWidth, h = innerHeight;
  if (menu) camera.setViewOffset(w, h, wide ? -250 : 0, wide ? 0 : h * 0.33, w, h); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
addEventListener('resize', () => { if (!renderer.xr.isPresenting) resize(); }); resize();
function toMenuPage() { document.body.dataset.mode = 'menu'; menuOpen = false; playing = false; say(null); hands.right.mesh.visible = false; game.auto = true; game.newMatch(); resize(); }
const form = $('#opts');
form.innerHTML = OPTIONS.map(o => `<fieldset data-k="${o.key}"><legend>${o.label}</legend>${o.opts.map(([v, l]) => `<label><input type="radio" name="${o.key}" value="${v}" id="o-${o.key}-${v}"><span>${l}</span></label>`).join('')}</fieldset>`).join('');
form.addEventListener('change', e => { const o = OPTIONS.find(q => q.key === e.target.name); setOption(o.key, o.opts.find(([v]) => String(v) === e.target.value)[0]); });
function syncForm() { for (const o of OPTIONS) { const el = document.getElementById(`o-${o.key}-${game.cfg[o.key]}`); if (el) el.checked = true; } }
syncForm();
$('#mouse').onclick = () => { sound.start(); document.body.dataset.mode = 'mouse'; resize(); startMatch(); };
$('#back').onclick = toMenuPage;
$('#vr').onclick = enterVR;
(async () => {
  let ok = false, blocked = false;
  try { ok = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'); } catch { blocked = true; }
  if (window.self !== window.top && !ok) blocked = true;
  $('#vr').disabled = !ok;
  $('#note').textContent = ok ? 'Clear a space about 2 by 2 meters and wear your wrist straps. You will swing hard.'
    : blocked ? 'VR is blocked inside this embedded page. Open the game at its own web address in the Meta Quest Browser.'
    : 'No VR headset found here. Open this page in the Meta Quest Browser to play in VR.';
  document.body.classList.toggle('novr', !ok);
})();
document.fonts?.ready.then(() => drawScore(score, game));
if (location.hash === '#test') window.rn = { game, hands, place, renderer, openMenu, choose, scene, camera, panel };
