// Match simulation: rules, AI players, assisted footwork. No DOM access.
import { Vector3 } from '../vendor/three.module.min.js';
import * as P from './physics.js';

export const TEAM = i => i < 2 ? 0 : 1;             // 0 you, 1 partner, 2 and 3 opponents
export const MATE = i => i ^ 1;
export const PACE = { 60: 0.6, 75: 0.75, 90: 0.9, 100: 1 };
export const SKILL = {
  easy:   { aim: 0.085, touch: 0.13, slip: 0.09, react: 0.30, run: 3.6, power: [8, 10.5], bite: 0.45, serve: [8.5, 10], serveErr: 0.055 },
  medium: { aim: 0.066, touch: 0.10, slip: 0.055, react: 0.24, run: 4.3, power: [9, 13], bite: 0.72, serve: [10, 12.5], serveErr: 0.045 },
  hard:   { aim: 0.05, touch: 0.07, slip: 0.03, react: 0.19, run: 5.0, power: [10, 16], bite: 0.95, serve: [11.5, 15], serveErr: 0.04 },
};
export const ASSIST = {
  strong: { inflate: 0.035, net: 0.75, pull: 0.65, retoss: true, cue: true },
  light:  { inflate: 0.018, net: 0.28, pull: 0.3, retoss: false, cue: true },
  off:    { inflate: 0, net: 0, pull: 0, retoss: false, cue: false },
};
export const DEFAULTS = { mode: 'match', pace: 75, skill: 'easy', assist: 'strong', feet: 'dash', points: 11, hand: 'right', angle: 0 };

const TAU = Math.PI * 2;
const wrap = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
export const polar = (az, r, y = 0) => new Vector3(Math.sin(az) * r, y, Math.cos(az) * r);
const azOf = p => Math.atan2(p.x, p.z);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const UP_REACH = 0.8;                               // horizontal arm reach of an AI player

export class Game {
  constructor(cfg = {}, rng = Math.random) {
    this.cfg = { ...DEFAULTS, ...cfg };
    this.rng = rng;
    this.auto = false;                              // AI plays seat 0 too (attract mode, tests)
    this.listeners = [];
    this.ball = P.makeBall();
    this.agents = [0, 1, 2, 3].map(i => ({
      i, pos: polar(i * Math.PI / 2, 2.4), vel: new Vector3(), target: polar(i * Math.PI / 2, 2.4),
      plan: null, swing: null, height: 1.78 + [0, 0.02, -0.03, 0.06][i], az: 0,
    }));
    // The human: `rig` is where the virtual legs have carried you, `head` comes from the headset.
    this.human = { rig: polar(0, 2.4), head: polar(0, 2.4, 1.65), eye: 1.65, hands: [], dash: null, stick: new Vector3() };
    this.t = 0; this.state = 'idle'; this.fade = 0;
    this.newMatch();
  }
  on(fn) { this.listeners.push(fn); }
  emit(type, data = {}) { for (const f of this.listeners) f(type, data); }
  gauss() { return Math.sqrt(-2 * Math.log(1 - this.rng())) * Math.cos(TAU * this.rng()); }
  isHuman(i) { return i === 0 && !this.auto; }
  get skill() { return SKILL[this.cfg.skill]; }
  get assist() { return ASSIST[this.cfg.assist]; }
  get pace() { return this.auto ? 0.8 : PACE[this.cfg.pace]; }
  posOf(i) { return this.isHuman(i) ? this.human.head : this.agents[i].pos; }

  // ---- Match flow -----------------------------------------------------------
  newMatch(cfg) {
    if (cfg) Object.assign(this.cfg, cfg);
    this.score = [0, 0];
    this.seats = [0, 1, 2, 3].map(i => i * Math.PI / 2);   // azimuth per player; partners adjacent
    this.order = [0, 2, 1, 3];                             // serving order alternates teams
    this.turn = this.rng() < 0.5 || this.cfg.mode !== 'match' ? 0 : 1;
    this.stats = { rally: 0, best: 0, touches: 0, topSpeed: 0, aces: 0, reps: 0, good: 0 };
    this.winner = -1;
    this.beginPoint();
  }
  get server() { return this.order[this.turn]; }
  get receiver() {                                         // whoever sits opposite the server
    const a = this.seats[this.server] + Math.PI;
    return [0, 1, 2, 3].reduce((b, i) => Math.abs(wrap(this.seats[i] - a)) < Math.abs(wrap(this.seats[b] - a)) ? i : b, 0);
  }

  beginPoint(faults = 0) {
    this.faults = faults;
    this.serving = true; this.serveHit = false; this.touches = 0; this.last = -1; this.netHits = 0;
    this.rally = 0; this.cooldown = 0; this.pendingHit = null; this.serveApex = 0; this.hitPos = null;
    this.ball.v.set(0, 0, 0); this.ball.w.set(0, 0, 0);
    const mode = this.cfg.mode;
    if (mode === 'serve') this.turn = 0;
    if (mode === 'defend') this.turn = 1;
    const srv = this.server;
    for (const a of this.agents) {
      const r = a.i === srv ? P.SERVE_R + 0.3 : a.i === this.receiver ? 3.0 : 2.5;
      a.az = this.seats[a.i]; a.pos.copy(polar(a.az, r)); a.target.copy(a.pos); a.vel.set(0, 0, 0);
      a.plan = null; a.swing = null;
    }
    const h = this.human;
    h.az = this.seats[0]; h.dash = null;
    h.rig.copy(this.agents[0].pos);
    if (!this.auto) h.head.set(h.rig.x, h.eye, h.rig.z);
    this.possession = TEAM(this.receiver);
    this.emit('station', { az: h.az });
    if (mode === 'spike') return this.beginFeed();
    this.state = 'preServe'; this.timer = 1.1;
    if (this.isHuman(srv)) this.emit('say', { text: faults ? 'Second serve' : 'Your serve', sub: this.assist.cue ? 'Toss, then hit down onto the net' : '' });
    else if (this.isHuman(this.receiver)) this.emit('say', { text: faults ? 'Second serve' : 'Your receive', sub: 'Serve coming from across the net' });
  }
  beginFeed() {                                            // spike practice: partner sets, you hit
    this.serving = false; this.possession = 0; this.touches = 1; this.last = 0;
    this.agents[1].pos.copy(polar(this.seats[1] * 0.75, 1.9)); this.agents[1].target.copy(this.agents[1].pos);
    this.human.rig.copy(polar(this.human.az, 1.65)); this.human.head.set(this.human.rig.x, this.human.eye, this.human.rig.z);
    this.emit('station', { az: this.human.az });
    this.state = 'feed'; this.timer = 1.2;
  }

  point(team, why) {
    if (this.state === 'dead' || this.state === 'over') return;
    this.state = 'dead'; this.timer = 2.1;
    const drill = this.cfg.mode !== 'match';
    this.stats.best = Math.max(this.stats.best, this.rally);
    if (drill) {
      this.stats.reps++; if (team === 0) this.stats.good++;
      this.emit('point', { team, why, drill: true });
      return;
    }
    this.score[team]++;
    const srvTeam = TEAM(this.server);
    if (team === srvTeam) {                                // server holds and swaps to face the other receiver
      const s = this.server, m = MATE(s);
      [this.seats[s], this.seats[m]] = [this.seats[m], this.seats[s]];
    } else this.turn = (this.turn + 1) % 4;
    const [a, b] = this.score, n = this.cfg.points;
    if (Math.max(a, b) >= n && Math.abs(a - b) >= 2) { this.winner = a > b ? 0 : 1; this.state = 'over'; this.timer = 0; }
    this.emit('point', { team, why, over: this.state === 'over' });
  }
  serveFault(why) {
    if (this.state === 'dead') return;
    if (this.cfg.mode === 'serve') return this.point(1, 'Fault: ' + why.toLowerCase());
    if (this.faults === 0) {
      this.state = 'dead'; this.timer = 1.7; this.faults = 1; this.refault = true;
      this.emit('fault', { why });
    } else this.point(1 - TEAM(this.server), 'Double fault: ' + why.toLowerCase());
  }

  // ---- Main update ----------------------------------------------------------
  update(dt) {
    dt = Math.min(dt, 0.05);
    const s = dt * this.pace;
    this.moveHuman(dt, s);
    if (this.state === 'dead') {
      this.timer -= dt; this.fade = this.timer < 0.22 && !this.auto ? 1 : 0;
      this.physics(dt, false);
      this.moveAgents(s);
      if (this.timer <= 0) { const f = this.refault ? 1 : 0; this.refault = false; this.beginPoint(f); }
      return;
    }
    this.fade = 0;
    if (this.state === 'over') { this.physics(dt, false); this.moveAgents(s); return; }
    if (this.state === 'idle') return;
    this.t += s;
    if (this.cooldown > 0) this.cooldown -= dt;
    this.moveAgents(s);
    if (this.state === 'preServe') return this.updatePreServe(dt);
    if (this.state === 'feed') {
      this.ball.p.copy(this.agents[1].pos).add(new Vector3(0, 1.05, 0)).addScaledVector(polar(this.agents[1].az, 1), -0.3);
      if ((this.timer -= dt) <= 0) { this.state = 'rally'; this.touches = 1; this.last = 0; this.aiContact(1, 'set'); }
      return;
    }
    this.physics(dt, true);
    if (this.state === 'toss' || this.state === 'rally') this.runPlans();
  }

  updatePreServe(dt) {
    const srv = this.server;
    this.timer -= dt;
    if (this.isHuman(srv)) return;                         // main.js holds the ball in your off hand
    const a = this.agents[srv], inn = polar(a.az, 1).negate();
    this.ball.p.copy(a.pos).addScaledVector(inn, 0.42); this.ball.p.y = 1.3;
    a.swing = { kind: 'hold', at: this.ball.p, t: this.t };
    if (this.timer <= 0) {
      this.ball.v.set(inn.x * 0.25, 3.5, inn.z * 0.25);
      this.state = 'toss'; this.emit('toss', { by: srv });
      a.plan = { kind: 'serve', t: this.t + 0.55, point: this.ball.p.clone().setY(1.74), stand: a.pos.clone() };
    }
  }
  /** The human lets go of the ball. v is hand velocity in real time. */
  humanToss(v) {
    if (this.state !== 'preServe' || !this.isHuman(this.server)) return;
    this.ball.v.copy(v).divideScalar(this.pace);
    if (this.ball.v.length() > 7) this.ball.v.setLength(7);
    this.ball.w.set(0, 0, 0); this.state = 'toss'; this.cooldown = 0.12;
    this.emit('toss', { by: 0 });
  }

  physics(dt, live) {
    if (this.state === 'preServe' || this.state === 'feed') return;
    const n = Math.max(1, Math.ceil(dt / 0.0015)), h = dt / n, s = h * this.pace, b = this.ball;
    for (let k = 1; k <= n; k++) {
      const y = b.p.y;
      P.fly(b, s);
      if (this.serveHit && this.serving && this.netHits && Math.hypot(b.p.x, b.p.z) < 2.6) this.serveApex = Math.max(this.serveApex, b.p.y);
      const ev = P.collide(b, y, this.rng);
      if (ev && (live || ev.type !== 'rest')) { this.emit(ev.type, { ...ev, p: b.p }); if (live) this.onSurface(ev); if (this.state === 'dead' || this.state === 'over') live = false; }
      if (live && !this.auto) this.humanHands(k / n);
    }
  }

  // ---- Rules ----------------------------------------------------------------
  onSurface(ev) {
    const hitTeam = 1 - this.possession;                   // after a net bounce, possession has flipped
    if (this.state === 'toss') {                           // tossed ball never struck
      if (this.isHuman(this.server) && this.assist.retoss) { this.beginPoint(this.faults); return; }
      return this.serveFault('Missed toss');
    }
    if (ev.type === 'net') {
      if (this.netHits > 0 && this.touches === 0) return this.serving ? this.serveFault('Double bounce on the net') : this.point(this.possession, 'Double bounce on the net');
      if (!this.serving) this.possession = 1 - this.possession;
      this.netHits = 1; this.touches = 0; this.last = -1; this.rally++;
      if (this.serving && ev.pocket) return this.serveFault('Pocket serve');
      if (this.cfg.mode === 'spike') this.drillLanding = true;
      this.plan('net');
      return;
    }
    if (ev.type === 'rim') {
      const why = ev.under ? 'Under the net' : 'Hit the rim';
      if (this.serving) return this.serveFault(why);
      return this.netHits && this.touches === 0 ? this.point(this.possession, why) : this.point(1 - this.possession, why);
    }
    // Ground
    if (this.serving) {
      if (!this.netHits) return this.serveFault('Missed the net');
      if (ev.rho < P.NHZ_R) return this.serveFault('Dropped inside the no-hit zone');
      if (this.serveApex > 1.55) return this.serveFault('Above the shoulder');
      if (TEAM(this.server) === 0) this.stats.aces++;
      return this.point(TEAM(this.server), 'Ace');
    }
    if (this.netHits && this.touches === 0) {
      if (ev.rho < P.NHZ_R) return this.point(this.possession, 'Dropped inside the no-hit zone');
      return this.point(hitTeam, this.cfg.mode === 'spike' ? 'Clean hit' : 'Not returned');
    }
    this.point(1 - this.possession, 'Ball down');
  }

  /** Bookkeeping for a legal-or-not touch by player i. Returns false when the rally ended. */
  touch(i, info = {}) {
    const team = TEAM(i);
    if (this.state === 'toss') {
      this.state = 'rally'; this.serveHit = true; this.netHits = 0; this.last = i;
      this.possession = 1 - team; this.touches = 0; this.lastHitter = i;
      this.emit('touch', { i, serve: true, ...info });
      return true;
    }
    if (this.serving && this.serveHit) {
      if (this.serveApex > 1.55 && this.isHuman(i) === false && this.cfg.skill !== 'easy') { this.serveFault('Above the shoulder'); return false; }
      this.serving = false;
    }
    if (i === this.last) { this.emit('touch', { i, ...info }); this.point(1 - team, 'Double touch'); return false; }
    if (this.touches >= 3) { this.emit('touch', { i, ...info }); this.point(1 - team, 'Four touches'); return false; }
    this.touches++; this.last = i; this.lastHitter = i; this.netHits = 0; this.serveApex = 0;
    this.stats.touches++;
    this.emit('touch', { i, n: this.touches, ...info });
    return true;
  }

  /** May the human legally play the ball right now? */
  get humanLive() {
    if (this.auto) return false;
    if (this.state === 'toss') return this.isHuman(this.server);
    if (this.state !== 'rally' || this.possession !== 0) return false;
    if (this.serving) return this.serveHit && this.netHits > 0 && this.receiver === 0;
    if (this.touches === 0) return this.netHits > 0;
    return this.last !== 0 && this.touches < 3;
  }

  // ---- Human contact --------------------------------------------------------
  humanHands(f) {
    if (this.cooldown > 0 || !this.humanLive) return;
    for (const h of this.human.hands) {
      if (!h.active || h.block > 0) continue;
      h.pos.lerpVectors(h.p0, h.p1, f);
      if (h.pos.distanceToSquared(this.ball.p) > 0.09) continue;
      h.quat.slerpQuaternions(h.q0, h.q1, f); h.iq.copy(h.quat).invert();
      // Hands move in real time, the ball in game time: slower pace makes your arm faster.
      h.vel.copy(h.v).divideScalar(this.pace); h.ang.copy(h.w).divideScalar(this.pace);
      const speed = P.hitWithHand(this.ball, h, this.assist.inflate);
      if (speed > 0) { this.afterHumanHit(speed, h); return; }
    }
  }
  /** Mouse play: hit the ball straight away with a planned shot. dir is -1..1. */
  mouseHit(kind, dir, power) {
    if (!this.humanLive || this.cooldown > 0) return false;
    const b = this.ball;
    if (b.p.distanceTo(new Vector3(this.human.head.x, this.human.eye - 0.35, this.human.head.z)) > 1.25) return false;
    const attack = this.state === 'toss' || kind === 'attack' || this.touches === 2;
    let v = null;
    if (attack) {
      const right = polar(this.human.az + Math.PI / 2, 1);
      v = P.solveDirect(b.p, right.multiplyScalar(dir * 0.3), power) || P.solveDirect(b.p, new Vector3(), power * 0.8);
    } else v = P.solveLob(b.p, this.setTarget(0, 1, this.touches), 2.7);
    if (!v) return false;
    b.v.copy(v); b.w.set(0, 0, 0);
    this.afterHumanHit(power, null);
    return true;
  }
  afterHumanHit(speed, hand) {
    this.cooldown = 0.18;
    const b = this.ball, serve = this.state === 'toss';
    if (!this.touch(0, { speed, hand, p: b.p })) return;
    if (hand && this.assist.net) this.assistShot(serve);
    this.stats.lastSpeed = b.v.length(); this.stats.topSpeed = Math.max(this.stats.topSpeed, b.v.length());
    this.hitPos = b.p.clone();
    this.plan('touch');
  }
  assistShot(serve) {
    const b = this.ball, A = this.assist, sp = b.v.length(), pr = P.predict(b, { maxNet: 0, maxT: 2.2 });
    const wantsNet = serve || this.touches === 3 || (b.v.y < -0.5 && sp > 4);
    if (wantsNet) {
      if (sp < 3) return;
      // Where does it cross the net plane? Pull near misses onto the net.
      let q = null;
      for (const s of pr.path) if (s.v.y < 0 && s.p.y < P.NET_Y + 0.09) { q = s.p; break; }
      q ||= pr.land;
      const rho = Math.hypot(q.x, q.z), safe = 0.3;
      if (rho <= safe || rho > P.NET_R + A.net) return;
      const v = P.solveDirect(b.p, new Vector3(q.x / rho * safe, 0, q.z / rho * safe), Math.max(sp, 5));
      if (v && v.angleTo(b.v) < (A.net > 0.5 ? 0.6 : 0.25)) b.v.copy(v);
    } else if (this.touches < 3 && b.v.y > 0) {
      const mate = this.agents[1].pos, apex = Math.max(2.3, b.p.y + b.v.y * b.v.y / 19.6);
      const land = pr.path.findLast(s => s.p.y > 1.4)?.p || pr.land;
      const want = land.clone().lerp(this.setTarget(0, 1, this.touches - 1), A.pull); want.y = 1.5;
      if (flat(want, mate) > 5) return;
      const v = P.solveLob(b.p, want, Math.min(apex, 3.6));
      b.v.lerp(v, A.pull > 0.5 ? 0.85 : 0.5);
    }
  }

  // ---- Shot planning --------------------------------------------------------
  /** Where player `from` should put the ball for `to`, given touches already used. */
  setTarget(from, to, used) {
    if (this.isHuman(to)) {                                // in front of your hitting shoulder
      const c = this.human.head, r = Math.hypot(c.x, c.z), az = azOf(c), side = this.cfg.hand === 'left' ? -1 : 1;
      const spot = this.cfg.feet === 'dash' ? clamp(r, 1.55, 2.3) : Math.max(r, 1.45);
      const t = polar(az, spot - 0.42); t.addScaledVector(polar(az + Math.PI / 2, 1), 0.16 * side);
      t.y = clamp(this.human.eye * (used >= 1 ? 1.1 : 1.02), 1.2, 2.2);
      return t;
    }
    // Pick the azimuth to attack from. The ball leaves on the far side of the net.
    const foe = TEAM(from) === 1, mate = this.posOf(to);
    let az = azOf(mate) + (this.rng() - 0.5) * 0.9;
    if (foe && !this.auto) {
      const lane = this.rng() < 0.62 ? azOf(this.human.head) + (this.rng() - 0.5) * 0.5 : azOf(this.agents[1].pos);
      az = lane + Math.PI;
      const d = wrap(az - azOf(mate)); az = azOf(mate) + clamp(d, -1.3, 1.3);
    }
    if (!foe && !this.auto) {                              // keep our attack lane off the human
      const h = azOf(this.human.head), d = wrap(az - h);
      az = h + clamp(Math.abs(d), 0.75, 2.1) * (d < 0 ? -1 : 1);
    }
    const t = polar(az, 1.25); t.y = 1.75;
    return t;
  }

  /** Scores a predicted path for a defender: <1 reachable, lower is easier. Picks the best contact. */
  bestContact(i, path, kind, bounced = false) {
    const human = this.isHuman(i), a = human ? this.human.head : this.agents[i].pos, S = this.skill;
    const dash = this.cfg.feet === 'dash', scale = human ? this.human.eye / 1.65 : 1;
    const run = human ? 3.6 : TEAM(i) === 0 ? 4.6 : S.run, react = human ? 0.1 : S.react;
    const ideal = kind === 'spike' ? 1.95 : kind === 'set' ? 1.6 : 1.1;
    let best = null;
    for (const s of path) {
      if (s.t < react + 0.05) continue;
      if (kind === 'dig' ? !bounced && s.net < 1 : s.net > 0) continue;
      const r = Math.hypot(s.p.x, s.p.z), y = s.p.y / scale;
      if (y < 0.3 || y > 2.15 || (kind === 'dig' && r < 0.95) || r > P.COURT_R) continue;
      if (kind !== 'dig' && s.v.y > 0) continue;
      // Stand outside the ball, clear of the no-hit zone.
      const az = azOf(s.p), stand = polar(az, Math.max(r + 0.42, P.NHZ_R + 0.12));
      if (human) { const side = this.cfg.hand === 'left' ? -1 : 1; stand.addScaledVector(polar(az + Math.PI / 2, 1), -0.2 * side); }
      const d = Math.max(0, flat(stand, a) - (human ? 0.12 : 0.25));
      const reach = human && !dash ? d / (this.cfg.feet === 'amp' ? 1.1 : 0.55) : Math.max(d / (run * (s.t - react)), human ? d / 1.9 : 0);
      const cost = reach + Math.abs(y - ideal) * (kind === 'spike' ? 0.7 : 0.45) + (human ? Math.max(0, 0.75 - y) * 1.5 : 0) + (s.t < 0.35 ? 0.4 : 0);
      if (!best || cost < best.cost) best = { cost, reach, t: s.t, p: s.p.clone(), stand, d };
    }
    return best;
  }

  /** Decide who plays the next ball. Called at every contact and net bounce. */
  plan(cause) {
    for (const a of this.agents) a.plan = null;
    this.cue = null;
    if (this.state !== 'rally') return;
    const b = this.ball, pr = P.predict(b, { maxNet: 1 });
    this.track = pr;
    let goesToNet = cause === 'touch' && pr.netT > 0;
    if (goesToNet && !this.serving && this.touches < 3 && b.v.y > 1) {
      // A loose pass drifting over the net: the teammate plays it if they can get there first.
      const c = this.bestContact(MATE(this.last), pr.path, this.touches === 2 ? 'spike' : 'set');
      if (c && c.reach < 1.1) goesToNet = false;
    }
    let team, kind, pool;
    if (cause === 'net' || goesToNet || (this.serving && this.serveHit)) {
      team = cause === 'net' ? this.possession : this.serving ? this.possession : 1 - this.possession;
      kind = 'dig'; pool = this.serving ? [this.receiver] : [team * 2, team * 2 + 1];
      if (!goesToNet && cause !== 'net') return;           // serve that will miss the net
      if (this.cfg.mode === 'spike' || (this.cfg.mode === 'serve')) pool = [];
    } else {
      team = this.possession; if (this.touches >= 3) return;
      kind = this.touches === 2 ? 'spike' : 'set'; pool = [MATE(this.last)];
      if (this.cfg.mode === 'defend' && this.last === 0) { this.goodDig(); return; }
    }
    if (cause === 'touch') this.reposition(pr, goesToNet);
    let pick = null;
    for (const i of pool) {
      const c = this.bestContact(i, pr.path, kind, cause === 'net');
      if (!c) continue;
      let cost = c.cost;
      if (this.isHuman(i)) cost *= 0.75; else if (this.cfg.mode === 'defend' && i === 1) cost += 5;
      if (!pick || cost < pick.cost) pick = { i, cost, c };
    }
    if (!pick) return;
    const { i, c } = pick;
    if (this.isHuman(i)) {
      this.cue = { p: c.p, t: this.t + c.t, kind };
      if (cause === 'touch' || c.d > 0.35) this.dashTo(c.stand, c.t);
    } else {
      this.agents[i].plan = { kind, t: this.t + c.t, point: c.p, stand: c.stand, reach: c.reach };
      this.agents[i].target.copy(c.stand);
    }
    this.emit('plan', { i, kind });
  }
  goodDig() {
    const land = P.predict(this.ball, { maxNet: 0 });
    const m = land.path.some(s => s.v.y < 0 && s.p.y > 1 && s.p.y < 1.9 && flat(s.p, this.agents[1].pos) < 2.6);
    this.point(m ? 0 : 1, m ? 'Playable pass' : 'Off target');
  }

  /** Send everyone without a job to a sensible spot. */
  reposition(pr, attack) {
    if (attack) {                                          // ball heading to the net: defenders cover the lane
      const out = pr.path.find(s => s.net > 0 && Math.hypot(s.p.x, s.p.z) > 1) || pr.path.at(-1);
      const lane = azOf(out.p), hit = this.lastHitter, def = 1 - TEAM(hit);
      for (const i of [def * 2, def * 2 + 1]) {
        if (this.isHuman(i)) continue;
        const mate = this.posOf(MATE(i)), side = wrap(azOf(mate) - lane) > 0 ? -1 : 1;
        this.agents[i].target.copy(polar(lane + side * 0.6, 2.5));
      }
      for (const i of [TEAM(hit) * 2, TEAM(hit) * 2 + 1]) { // hitters clear out of the lane
        if (this.isHuman(i)) { if (this.cfg.mode !== 'spike') this.dashTo(polar(azOf(this.human.head), 2.35), 0.9, 0.25); continue; }
        const d = wrap(azOf(this.agents[i].pos) - lane);
        this.agents[i].target.copy(polar(lane + (Math.abs(d) < 0.9 ? (d < 0 ? -1 : 1) * 1.1 : d), 2.4));
      }
    } else {
      const team = this.possession, def = 1 - team, az = azOf(this.ball.p);
      for (const i of [def * 2, def * 2 + 1]) {            // defenders spread opposite the ball
        if (this.isHuman(i)) continue;
        const hum = !this.auto && MATE(i) === 0;
        let a = az + Math.PI + (i % 2 ? 0.55 : -0.55);
        if (hum) { const h = azOf(this.human.head), d = wrap(az + Math.PI - h); a = h + (d < 0 ? -1 : 1) * clamp(Math.abs(d) + 0.5, 0.9, 1.9); }
        this.agents[i].target.copy(polar(a, 2.45));
      }
      if (!this.isHuman(this.last)) {                      // passer opens up for the next touch
        const a = this.agents[this.last]; a.target.copy(polar(azOf(a.pos), clamp(Math.hypot(a.pos.x, a.pos.z), 1.7, 2.4)));
      }
    }
  }

  runPlans() {
    for (const a of this.agents) {
      const pl = a.plan;
      if (!pl || this.isHuman(a.i)) continue;
      if (pl.t - this.t < 0.3) a.swing = { kind: pl.kind, at: pl.point, t: pl.t };
      if (this.t < pl.t) continue;
      a.plan = null;
      const d = flat(a.pos, this.ball.p);
      const fumble = pl.kind === 'serve' ? 0 : this.skill.slip * (pl.kind === 'dig' ? 1 : 0.4) + Math.max(0, (pl.reach || 0) - 0.55) * 0.9;
      if (d > UP_REACH + 0.25 || this.ball.p.y > 2.4 || this.rng() < fumble) { this.emit('whiff', { i: a.i }); continue; }
      this.aiContact(a.i, pl.kind, pl.reach);
      return;
    }
  }

  aiContact(i, kind, stress = 0) {
    const b = this.ball, S = this.skill, a = this.agents[i], used = this.touches;
    if (!this.touch(i, { speed: kind === 'spike' || kind === 'serve' ? 9 : 4, p: b.p })) return;
    a.swing = { kind, at: b.p.clone(), t: this.t, done: true };
    b.w.set(0, 0, 0);
    let v = null;
    if (kind === 'serve') v = this.aiServe(i);
    else if (kind === 'spike') v = this.aiSpike(i);
    else {
      const m = MATE(i), t = this.setTarget(i, m, used), n = S.touch * (1 + 2 * Math.max(0, stress - 0.4)) * (this.isHuman(m) ? 0.6 : 1);
      t.x += this.gauss() * n * 1.6; t.z += this.gauss() * n * 1.6;
      v = P.solveLob(b.p, t, (used >= 1 ? 2.75 : 2.6) * (this.isHuman(m) ? this.human.eye / 1.65 : 1) + this.gauss() * 0.1);
    }
    if (v) b.v.copy(v);
    this.hitPos = b.p.clone();
    this.plan('touch');
  }
  noisy(v, sigma) {
    const s = v.length(), side = new Vector3(v.z, 0, -v.x).normalize(), up = new Vector3().crossVectors(v, side).normalize();
    return v.addScaledVector(side, this.gauss() * sigma * s).addScaledVector(up, this.gauss() * sigma * s);
  }
  /** Try shots through the real physics and pick one as difficult as the skill level wants. */
  search(i, speeds, targets, defenders, want, ok) {
    const b = this.ball; let best = null;
    for (const sp of speeds) for (const q of targets) {
      const v = P.solveDirect(b.p, q, sp);
      if (!v) continue;
      const pr = P.predict({ p: b.p, v, w: b.w });
      if (pr.netT < 0 || pr.end !== 'ground' || Math.hypot(pr.land.x, pr.land.z) < P.NHZ_R + 0.15) continue;
      if (ok && !ok(pr)) continue;
      let hard = 9, low = 0;
      for (const d of defenders) {
        const c = this.bestContact(d, pr.path, 'dig'); if (!c) continue;
        if (this.isHuman(d)) low = Math.max(0, 0.85 - c.p.y) * 1.6;      // don't make a headset wearer squat
        hard = Math.min(hard, c.reach);
      }
      const e = Math.abs(hard - want) + low + this.rng() * 0.12;
      if (!best || e < best.e) best = { e, v, hard };
    }
    return best;
  }
  aiSpike(i) {
    const S = this.skill, foe = TEAM(i) === 1, def = foe ? [0, 1] : [2, 3], [lo, hi] = S.power;
    const speeds = [lo, (lo + hi) / 2, hi], qs = [[0, 0], [0.26, 0], [-0.26, 0], [0, 0.24], [0, -0.24], [0.17, 0.17], [-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17]].map(([x, z]) => new Vector3(x, 0, z));
    const best = this.search(i, speeds, qs, def, foe ? S.bite * (0.6 + 0.5 * this.rng()) : 0.5 + 0.4 * this.rng());
    const v = best?.v || P.solveDirect(this.ball.p, new Vector3(), 8) || new Vector3(0, 2, 0);
    return this.noisy(v, S.aim);
  }
  aiServe(i) {
    const S = this.skill, [lo, hi] = S.serve, qs = [];
    const tame = this.faults ? 0.9 : 1;
    for (let k = 0; k < 6; k++) qs.push(new Vector3((this.rng() - 0.5) * 0.4, 0, (this.rng() - 0.5) * 0.4));
    const low = pr => pr.path.every(s => s.net < 1 || Math.hypot(s.p.x, s.p.z) > 2.6 || s.p.y < 1.45);
    const best = this.search(i, [lo * tame, (lo + hi) / 2 * tame, hi * tame], qs, [this.receiver], S.bite * 0.8, low);
    const v = best?.v || P.solveDirect(this.ball.p, new Vector3(), lo);
    return this.noisy(v, S.serveErr * (this.faults ? 0.5 : 0.8));
  }

  // ---- Movement -------------------------------------------------------------
  moveAgents(dt) {
    for (const a of this.agents) {
      if (this.isHuman(a.i)) { a.pos.set(this.human.head.x, 0, this.human.head.z); a.az = azOf(a.pos); continue; }
      const run = TEAM(a.i) === 0 ? 4.6 : this.skill.run;
      const dx = a.target.x - a.pos.x, dz = a.target.z - a.pos.z, d = Math.hypot(dx, dz);
      // Go around the set, never through it.
      let tx = dx, tz = dz;
      const r = Math.hypot(a.pos.x, a.pos.z);
      if (r < 1.5 && d > 0.6 && (dx * a.pos.x + dz * a.pos.z) < 0) {
        const s = Math.sign(a.pos.x * dz - a.pos.z * dx) || 1;
        tx += -a.pos.z / r * s * d * 1.4; tz += a.pos.x / r * s * d * 1.4;
        const push = (1.5 - r) * 3 * d; tx += a.pos.x / r * push; tz += a.pos.z / r * push;
      }
      const l = Math.hypot(tx, tz) || 1, sp = Math.min(run, d * 9), k = 1 - Math.exp(-dt * 11);
      a.vel.x += (tx / l * sp - a.vel.x) * k; a.vel.z += (tz / l * sp - a.vel.z) * k;
      a.pos.addScaledVector(a.vel, dt);
      const nr = Math.hypot(a.pos.x, a.pos.z);
      if (nr < 0.95 && nr > 1e-3) { a.pos.x *= 0.95 / nr; a.pos.z *= 0.95 / nr; }
      a.az = azOf(a.pos);
    }
    // Keep bodies from overlapping (the human's space matters most).
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      const A = this.agents[i], B = this.agents[j], d = flat(A.pos, B.pos), min = 0.85;
      if (d > min || d < 1e-3) continue;
      const k = (min - d) / d * 0.5, x = (B.pos.x - A.pos.x) * k, z = (B.pos.z - A.pos.z) * k;
      if (this.isHuman(i)) { B.pos.x += 2 * x; B.pos.z += 2 * z; } else { A.pos.x -= x; A.pos.z -= z; B.pos.x += x; B.pos.z += z; }
    }
  }
  /** Your virtual legs: one short, constant-speed move per ball. */
  dashTo(stand, inTime, delay = 0.08) {
    if (this.auto || this.cfg.feet !== 'dash') return;
    const h = this.human, d = new Vector3(stand.x - h.head.x, 0, stand.z - h.head.z), len = d.length();
    if (len < 0.22) return;
    const dist = Math.min(len, 1.9), dur = clamp(dist / 4.2, 0.16, Math.max(0.18, inTime * 0.75 - delay));
    h.dash = { v: d.multiplyScalar(dist / len / dur), left: dur, wait: delay };
  }
  moveHuman(dt, s) {
    const h = this.human; h.moving = 0;
    if (this.auto) return;
    const go = (v, t) => { h.rig.addScaledVector(v, t); h.head.x += v.x * t; h.head.z += v.z * t; h.moving = v.length(); };
    if (h.dash) {
      if (h.dash.wait > 0) h.dash.wait -= s;
      else { const t = Math.min(s, h.dash.left); go(h.dash.v, t); if ((h.dash.left -= t) <= 1e-6) h.dash = null; }
    } else if (h.stick.lengthSq() > 0.01) go(h.stick, dt * 3);
  }
}
