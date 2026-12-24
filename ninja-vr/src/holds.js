// Grabbable things and the mechanisms that move them. All positions are in meters, y up, course runs toward -Z.
import * as THREE from 'three';
import { V, clamp } from './util.js';
const G = 9.81, _a = V(), _b = V(), _c = V(), _inv = new THREE.Matrix4();
let uid = 0;
export class Hold {
  // kind: bar | ledge | ball | rope | peg | ring | wall | net ; shape: seg(a,b,r) | sphere(c,r) | plane(c,n,u,v,hu,hv)
  constructor(o) { Object.assign(this, { id: ++uid, kind: 'bar', r: .025, drain: 1, friction: false, node: null, mech: null, mantle: null, enabled: true }, o); }
  center(out) { if (this.a) out.copy(this.a).add(this.b).multiplyScalar(.5); else out.copy(this.c); return this.node ? out.applyMatrix4(this.node.matrixWorld) : out; }
  // nearest grabbable point: returns distance from p to the surface, writes local anchor into `loc`
  nearest(p, loc) {
    _a.copy(p); if (this.node) _a.applyMatrix4(_inv.copy(this.node.matrixWorld).invert());
    if (this.a) { _b.copy(this.b).sub(this.a); const t = clamp(_c.copy(_a).sub(this.a).dot(_b) / _b.lengthSq(), 0, 1); loc.copy(this.a).addScaledVector(_b, t); return Math.max(0, _a.distanceTo(loc) - this.r); }
    if (this.n) { _b.copy(_a).sub(this.c); const du = clamp(_b.dot(this.u), -this.hu, this.hu), dv = clamp(_b.dot(this.v), -this.hv, this.hv); loc.copy(this.c).addScaledVector(this.u, du).addScaledVector(this.v, dv); return _a.distanceTo(loc); }
    loc.copy(this.c); return Math.max(0, _a.distanceTo(this.c) - this.r);
  }
  world(loc, out) { out.copy(loc); return this.node ? out.applyMatrix4(this.node.matrixWorld) : out; }
}
// ---- Pendulum: rings, ropes, cannonballs, wingnuts, hanging boards ----
export class Pendulum {
  constructor(node, pivot, len, { axis = 'xz', damp = .28, start = 0 } = {}) {
    Object.assign(this, { node, pivot: pivot.clone(), len, axis, dampK: damp, start }); this.reset();
  }
  reset() { this.x = 0; this.z = this.start; this.vx = 0; this.vz = 0; this.held = 0; this.apply(); }
  step(dt, body = 0) {
    const L = this.len + body, w = G / L, c = body ? .16 : this.dampK;
    if (this.axis !== 'z') { this.vx += (-w * Math.sin(this.x) - c * this.vx) * dt; this.x = clamp(this.x + this.vx * dt, -1.35, 1.35); } else { this.x = this.vx = 0; }
    this.vz += (-w * Math.sin(this.z) - c * this.vz) * dt; this.z = clamp(this.z + this.vz * dt, -1.35, 1.35);
    this.apply();
  }
  apply() { this.node.position.copy(this.pivot); this.node.rotation.set(this.z, 0, this.x, 'XZY'); this.node.updateMatrixWorld(true); }
}
// ---- Slider: a bar riding a dipped track (Double Dipper) ----
export class Slider {
  constructor(node, pts, { latch = true } = {}) { this.node = node; this.curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', .5); this.L = this.curve.getLength(); this.latch = latch; this.reset(); }
  reset() { this.s = 0; this.v = 0; this.held = 0; this.stopped = false; this.apply(); }
  step(dt, body) {
    this.kick = 0; if (!this.held && this.s <= 0) return;
    const t = this.curve.getTangentAt(clamp(this.s / this.L, 0, 1), _a);
    if (this.held) { this.v += (-G * t.y - .1 * this.v) * dt; if (this.s < .05 && this.v < .8) this.v = .8; } else this.v += (-G * t.y * .4 - 2 * this.v) * dt;
    this.s += this.v * dt;
    if (this.s >= this.L) { this.s = this.L; if (!this.stopped) { this.kick = this.v; this.stopped = true; } this.v = 0; }
    if (this.s < 0) { this.s = 0; this.v = 0; } this.apply();
  }
  apply() { this.curve.getPointAt(clamp(this.s / this.L, 0, 1), this.node.position); this.node.updateMatrixWorld(true); }
}
// ---- BarRig: a loose bar that sits in cradles. Salmon Ladder (vertical) and Flying Bar (horizontal) share it. ----
export class BarRig {
  constructor(node, slots, { half = .6, vertical = false } = {}) { this.node = node; this.slots = slots; this.half = half; this.vertical = vertical; this.isBarRig = true; this.reset(); }
  reset() { this.l = this.r = 0; this.free = false; this.held = 0; this.maxL = this.maxR = -1e9; this.t = 0; this.place(); }
  place() {
    const a = this.slots[this.l], b = this.slots[this.r]; this.node.position.copy(a).add(b).multiplyScalar(.5);
    this.node.rotation.set(0, 0, Math.atan2(b.y - a.y, this.half * 2)); this.node.updateMatrixWorld(true);
  }
  step() {}
}
// ---- Moving footing (Tic-Toc) ----
export class SwingPlatform {
  constructor(node, pivot, len, amp, speed, phase) { Object.assign(this, { node, pivot, len, amp, speed, phase }); this.reset(); }
  reset() { this.t = 0; this.apply(); }
  step(dt) { this.t += dt; this.apply(); }
  ahead(dt, out) { const a = this.amp * Math.sin((this.t + dt) * this.speed + this.phase); return out.set(this.pivot.x + Math.sin(a) * this.len, this.pivot.y - Math.cos(a) * this.len, this.pivot.z); }
  apply() { const a = this.amp * Math.sin(this.t * this.speed + this.phase); this.node.position.copy(this.pivot); this.node.rotation.set(0, 0, a); this.node.updateMatrixWorld(true); }
}
// ---- Footing: oriented boxes the player can stand on ----
export class Platform {
  constructor(o) { Object.assign(this, { hx: 1, hz: 1, node: null, type: 'solid', tilt: 0, checkpoint: -1, thick: .4 }, o); if (!this.node) { this.node = new THREE.Object3D(); this.node.position.copy(this.c); this.node.rotation.set(this.rx || 0, 0, this.rz || 0); this.node.updateMatrixWorld(true); this.off = V(); } this.off = this.off || V(); }
  local(p, out) { return out.copy(p).applyMatrix4(_inv.copy(this.node.matrixWorld).invert()).sub(this.off); }
  topAt(p, margin = 0) { // height of the surface under p, or null
    this.local(p, _a); if (Math.abs(_a.x) > this.hx + margin || Math.abs(_a.z) > this.hz + margin) return null;
    return _b.set(_a.x, 0, _a.z).add(this.off).applyMatrix4(this.node.matrixWorld).y;
  }
  center(out) { return out.copy(this.off).applyMatrix4(this.node.matrixWorld); }
}
