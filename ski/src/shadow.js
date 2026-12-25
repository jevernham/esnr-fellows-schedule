// The skier's own shadow. A small sun-space mask is drawn each frame from the skis, the gloves and
// poles, and an unseen body posed from the head and hands. The snow shader reads it as a soft shadow.
// Only the mask of what blocks the sun is needed, because snow is the only thing that receives it.
import * as THREE from '../vendor/three.module.min.js';
import { SUN } from './gfx.js';
import { COM } from './player.js';

const SIZE = 512, HALF = 2.3;                       // texels; half-width of the covered area in metres
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), D = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), S = new THREE.Vector3(), P0 = new THREE.Vector3(), T0 = new THREE.Matrix4(), T1 = new THREE.Matrix4(), T2 = new THREE.Matrix4();

export class SkierShadow {
  constructor(renderer, player) {
    this.r = renderer; this.player = player;
    this.rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { format: THREE.RedFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, samples: 4 });
    this.cam = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 0.1, 40); this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false;
    const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: `void main(){ mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix;
        #endif
        gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.0); }`, fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' });
    this.links = []; const link = (o) => { if (!o.isMesh) return; const m = new THREE.Mesh(o.geometry, mat); m.matrixAutoUpdate = false; m.frustumCulled = false; this.scene.add(m); this.links.push([m, o]); };
    for (const g of [...player.skis, ...player.hands]) g.children.forEach((o) => { if (o !== g.sleeve) link(o); });
    this.body = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), mat, 12); this.body.frustumCulled = false; this.scene.add(this.body);
    this.u = { uShT: { value: this.rt.texture }, uShM: { value: new THREE.Matrix4() }, uBlob: { value: new THREE.Vector4(0, 0, 1, 0) }, uBlobD: { value: new THREE.Vector2(0, -1) } };
    this.clear = new THREE.Color(0);
  }
  /** Stretch a unit sphere between two points. */
  limb(i, a, b, r, depth = r) { C.subVectors(b, a); const l = C.length() || 0.01; Q.setFromUnitVectors(UP, C.divideScalar(l)); M.compose(D.addVectors(a, b).multiplyScalar(0.5), Q, S.set(r, l / 2 + r * 0.75, depth)); this.body.setMatrixAt(i, M); }

  pose(head, yaw, sk, rot) {
    // Work in the rider's own upright frame, then turn the finished body about the centre of mass.
    P0.set(sk.p.x, sk.p.y + COM, sk.p.z); T1.makeRotationFromQuaternion(rot); T0.makeTranslation(P0.x, P0.y, P0.z).multiply(T1); this.body.matrixWorld.copy(T0).multiply(T2.makeTranslation(-P0.x, -P0.y, -P0.z)); const inv = T1.copy(this.body.matrixWorld).invert(); head = head.clone().applyMatrix4(inv);
    const { skis, hands } = this.player, rx = Math.cos(yaw), rz = Math.sin(yaw), fx = rz, fz = -rx;
    const knees = skis.map((g) => new THREE.Vector3(0, 0.74, -0.07).applyMatrix4(g.matrix).applyMatrix4(inv)), km = knees[0].clone().add(knees[1]).multiplyScalar(0.5);
    const crouch = Math.max(0, Math.min(1, 1 - (head.y - km.y - 0.25) / 0.68)), hip = km.clone().lerp(head, 0.36); hip.x -= fx * (0.10 + 0.24 * crouch); hip.z -= fz * (0.10 + 0.24 * crouch); hip.y = Math.max(hip.y, km.y + 0.10);
    const neck = head.clone(); neck.y -= 0.20; neck.x -= fx * 0.07; neck.z -= fz * 0.07; let n = 0;
    A.copy(head); A.y -= 0.08; B.copy(head); B.y += 0.05; this.limb(n++, A, B, 0.125);                 // helmet
    A.copy(neck); A.y -= 0.12; this.limb(n++, hip, A, 0.20, 0.15);                                     // torso
    for (const s of [-1, 1]) {
      const i = s < 0 ? 0 : 1, sh = new THREE.Vector3(neck.x + rx * s * 0.19, neck.y - 0.08, neck.z + rz * s * 0.19), h = new THREE.Vector3().setFromMatrixPosition(hands[i].matrixWorld).applyMatrix4(inv);
      if (!hands[i].visible || h.distanceTo(sh) > 0.95) h.set(sh.x + rx * s * 0.1 + fx * 0.3, sh.y - 0.42, sh.z + rz * s * 0.1 + fz * 0.3);
      const el = sh.clone().lerp(h, 0.5); el.y -= 0.12; el.x += rx * s * 0.07; el.z += rz * s * 0.07; A.copy(neck); A.y -= 0.06;
      this.limb(n++, A, sh, 0.085); this.limb(n++, sh, el, 0.058); this.limb(n++, el, h, 0.047); this.limb(n++, new THREE.Vector3(hip.x + rx * s * 0.09, hip.y, hip.z + rz * s * 0.09), knees[i], 0.088);
    }
    this.body.count = n; this.body.instanceMatrix.needsUpdate = true;
  }

  render(head, yaw, sk, rot) {
    this.pose(head, yaw, sk, rot); const r = this.r;
    for (const [m, o] of this.links) { m.visible = o.visible && o.parent.visible; const g = o.parent; m.matrixWorld.copy(this.player.skis.includes(g) ? g.matrix : g.matrixWorld); }
    A.set(sk.p.x, sk.p.y + 0.85, sk.p.z); this.cam.position.copy(A).addScaledVector(SUN, 20); this.cam.up.copy(UP); this.cam.lookAt(A); this.cam.updateMatrixWorld();
    // xy: mask coordinates 0..1. z: metres beyond the skier, away from the sun.
    this.u.uShM.value.set(0.5 / HALF, 0, 0, 0.5, 0, 0.5 / HALF, 0, 0.5, 0, 0, -1, -20, 0, 0, 0, 1).multiply(this.cam.matrixWorldInverse);
    const gap = Math.max(0, sk.gap); this.u.uBlob.value.set(sk.p.x, sk.p.z, 1 + Math.min(2.6, gap * 0.42), sk.crashed ? 0 : (0.42 + 0.38 * Math.min(1, gap)) / (1 + gap * 0.03)); this.u.uBlobD.value.set(Math.sin(sk.heading), -Math.cos(sk.heading));
    const xr = r.xr.enabled, prev = r.getRenderTarget(), old = r.getClearColor(new THREE.Color()), oa = r.getClearAlpha(); r.xr.enabled = false; r.setRenderTarget(this.rt); r.setClearColor(this.clear, 1); r.clear(true, false, false); r.render(this.scene, this.cam); r.setRenderTarget(prev); r.setClearColor(old, oa); r.xr.enabled = xr;
  }
}

/** Offset of the blur level per metre of throw: the sun is 0.53 degrees wide, softened a little for haze. */
export const SHADOW_GLSL = /* glsl */`
uniform sampler2D uShT; uniform vec4 uBlob; uniform vec2 uBlobD; varying vec3 vL;
float skierSun(){
  if (vL.z < -2.0 || vL.z > 60.0 || any(lessThan(vL.xy, vec2(0.0))) || any(greaterThan(vL.xy, vec2(1.0)))) return 1.0;
  float lod = clamp(log2(1.0 + max(0.0, vL.z) * ${(0.013 * SIZE / (2 * HALF)).toFixed(3)}), 0.35, 5.5);
  return 1.0 - textureLod(uShT, vL.xy, lod).r * (1.0 - smoothstep(35.0, 60.0, vL.z));
}
/** A soft patch straight below the skier. The low sun throws the true shadow off to one side, so this is
 *  the cue for height: it spreads and fades on the way up and gathers in for the landing. Exaggerated on purpose. */
float skierSky(vec2 p){ vec2 d = p - uBlob.xy; vec2 q = vec2(d.x * uBlobD.y - d.y * uBlobD.x, dot(d, uBlobD)) / (vec2(0.40, 0.92) * uBlob.z); return uBlob.w * exp(-dot(q, q) * dot(q, q)); }
`;
