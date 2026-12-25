// Spectators near the athlete, in 3D. The same 32 people as the flat atlas (assets/crowd.webp), lighter meshes, animated on the GPU, one draw call.
// The nearest seats switch from the flat picture to a mesh through a dithered cross-fade, so the triangle budget is fixed however dense the stand is.
import * as THREE from 'three';
import { clamp } from './util.js';
export const NOISE = `float hh(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vn2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y); }`;
export const FOLD = `float fold(vec3 p){ // cloth relief: drape from shoulders, bunching at waist and elbows, creases at crotch and knees
  float a=atan(p.x,p.z+.3); float s=vW.x, q=vW.y; float w=vn2(p.xy*7.+uFace.w)*2.;
  float drape=sin(a*22.+w*3.+p.y*6.)*.35*smoothstep(1.35,1.05,p.y), bunch=sin(p.y*62.+w*5.+p.x*14.)*(smoothstep(.16,.0,abs(p.y-1.))*.7+.12), diag=sin((p.y+abs(p.x)*1.3)*44.+w*4.)*.35*smoothstep(.1,.24,abs(p.x));
  float knee=sin(p.y*70.+w*6.+abs(p.x)*30.)*(smoothstep(.12,0.,abs(p.y-.5))+smoothstep(.12,0.,abs(p.y-.13))*1.1+smoothstep(.14,0.,abs(p.y-.82))*.8)*.6;
  return s*(drape+bunch+diag+vn2(p.xy*26.)*.5)+q*(knee+vn2(p.xy*vec2(40.,14.))*.45); }`;
export const PAINT = `
{ vec3 p=vO; float skin=vW.z; vec2 f=p.xy-vec2(uFace.z*.0,0.); float front=smoothstep(.03,.05,p.z)*step(1.5,p.y);
  // shirt: hem, collar, sleeve and front print
  float sh=vW.x; diffuseColor.rgb*=mix(1.,.72,sh*smoothstep(.012,0.,abs(p.y-uHem-.02)));
  if(uKind>.5&&uKind<1.5){ diffuseColor.rgb=mix(diffuseColor.rgb,uPrint,sh*step(.5,fract(p.y*11.))*step(.06,p.z+.2)); }
  if(uKind>1.5&&uKind<2.5){ vec2 g=(p.xy-vec2(0.,1.24)); float bx=step(abs(g.x),.085)*step(abs(g.y),.05); float t=step(.32,hh(floor(g*vec2(70.,42.))+uFace.w))*step(.2,abs(fract(g.y*21.)-.5)*2.); diffuseColor.rgb=mix(diffuseColor.rgb,uPrint,sh*bx*t*step(.0,p.z)); }
  if(uKind>2.5&&uKind<3.5){ vec2 g=p.xy*17.; float k=step(.5,fract(g.x))*.5+step(.5,fract(g.y))*.5; diffuseColor.rgb=mix(diffuseColor.rgb,uPrint,sh*k*.7); }
  if(uKind>3.5){ float z=smoothstep(.006,.003,abs(p.x))*step(0.,p.z); diffuseColor.rgb*=1.-sh*z*.7; diffuseColor.rgb=mix(diffuseColor.rgb,uPrint,sh*smoothstep(.055,.045,abs(p.x))*step(1.3,p.y)*step(0.,p.z)*step(abs(p.x),(p.y-1.3)*.5)); }
  float dn=vW.y; diffuseColor.rgb*=mix(1.,.86+.28*vn2(p.xy*vec2(130.,60.)),dn); diffuseColor.rgb*=mix(1.,.6,dn*smoothstep(.004,.001,abs(abs(p.x)-.0))*step(.8,p.y));
  // face
  float fr=front*skin; vec2 e=vec2(abs(f.x)-.0325,f.y-1.662); float lid=e.y+e.x*e.x*18.; float eye=smoothstep(1.,.75,length(vec2(e.x/.0165,e.y/.0078))); float ir=smoothstep(.0072,.005,length(e)); 
  diffuseColor.rgb*=1.-fr*.42*exp(-(e.x*e.x/.0006+pow(e.y-.004,2.)/.00022));
  diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.62),mix(uIris,vec3(.004),smoothstep(.0035,.002,length(e))),ir),eye*fr);
  diffuseColor.rgb*=1.-fr*.75*smoothstep(.004,.0015,abs(length(vec2(e.x/.0165,e.y/.0078))-1.)*.008)*step(0.,e.y);
  vec2 b=vec2(abs(f.x)-.034,f.y-1.684+pow(abs(abs(f.x)-.034),1.6)*2.); diffuseColor.rgb=mix(diffuseColor.rgb,uBase*.8,fr*.8*smoothstep(.0045,.002,abs(b.y))*smoothstep(.024,.014,abs(b.x)));
  float my=1.594+f.x*f.x*uFace.x*9.; float op=uFace.y; float mw=.029; float mm=smoothstep(mw,mw-.006,abs(f.x)); float up=.004+op*.004, lo=.005+op*.018*(1.-pow(abs(f.x)/mw,2.));
  float lip=mm*smoothstep(up+.004,up,f.y-my)*smoothstep(lo+.005,lo+.001,my-f.y); diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.86,.5,.48),fr*lip);
  float inn=mm*smoothstep(up*.6,up*.3,f.y-my)*smoothstep(lo*.9,lo*.6,my-f.y)*op; vec3 teeth=mix(vec3(.05,.006,.006),vec3(.72,.69,.63),smoothstep(-lo*.42,-lo*.3,f.y-my)); diffuseColor.rgb=mix(diffuseColor.rgb,teeth,fr*inn);
  if(op<.05) diffuseColor.rgb*=1.-fr*mm*.6*smoothstep(.002,.0008,abs(f.y-my));
  diffuseColor.rgb*=1.-fr*.35*smoothstep(.006,.003,length(vec2(abs(f.x)-.007,f.y-1.621))); diffuseColor.rgb*=mix(vec3(1.),vec3(1.1,.9,.88),fr*exp(-dot(vec2(abs(f.x)-.043,f.y-1.625),vec2(abs(f.x)-.043,f.y-1.625))/.0004)*.7);
  float hr=1.-clamp(vW.x+vW.y+vW.z,0.,1.); if(p.y>1.3) diffuseColor.rgb*=mix(1.,.7+.6*vn2(vec2(atan(p.x,p.z)*42.,p.y*9.)),hr);
}`;
// Interleaved gradient noise: mesh keeps the pixels the flat picture drops, so the two always add up to one person.
export const DITHER = 'float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }';
const W = 16; // texels per person in the cast table
export function unpackPeople(buf) {
  const dv = new DataView(buf), n = dv.getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))); let o = 4 + n; o += (4 - o % 4) % 4; const take = (T, c) => { const a = new T(buf, o, c); o += a.byteLength; o += (4 - o % 4) % 4; return a; };
  h.geo = h.mesh.map(([v, i]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(take(Int16Array, v * 4), 4, true)); g.setAttribute('aN', new THREE.BufferAttribute(take(Int8Array, v * 4), 4, true)); g.setAttribute('aC', new THREE.BufferAttribute(take(Uint8Array, v * 4), 4, true)); g.setAttribute('aR', new THREE.BufferAttribute(take(Uint8Array, v * 4), 4, true)); g.setIndex(new THREE.BufferAttribute(take(Uint16Array, i), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3); g.boundingBox = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1)); return g; });
  const d = new Float32Array(32 * W * 4), put = (i, k, v) => d.set(v, (i * W + k) * 4); h.cast.forEach((c, i) => { c.col.forEach((q, k) => put(i, k, q)); put(i, 0, [...c.col[0], c.kind]); put(i, 8, c.face); put(i, 9, [c.yaw, c.scale, c.pose, c.wear]); c.j.forEach((q, k) => put(i, 10 + k, q)); });
  h.tex = new THREE.DataTexture(d, W, 32, THREE.RGBAFormat, THREE.FloatType); h.tex.needsUpdate = true;
  const z = new Uint8Array(64 * 64); let r = 7; for (let i = 0; i < z.length; i++) { r = (r * 16807) % 2147483647; z[i] = r & 255; } h.noise = new THREE.DataTexture(z, 64, 64, THREE.RedFormat); h.noise.wrapS = h.noise.wrapT = THREE.RepeatWrapping; h.noise.magFilter = h.noise.minFilter = THREE.LinearFilter; h.noise.needsUpdate = true; return h;
}
export const MAX = 64;
const VERT = `
#include <common>
#include <batching_pars_vertex>
attribute vec4 aN,aC,aR; uniform sampler2D tS,tP; uniform float t,hype,mood; uniform vec3 eye;
flat varying int vI; flat varying vec4 vM; varying vec3 vO,vP; varying vec4 vC,vN; varying vec4 vA; flat varying float vF,vWr; flat varying vec3 vT;
#include <fog_pars_vertex>
mat3 rx(float a){ float c=cos(a),s=sin(a); return mat3(1.,0.,0.,0.,c,s,0.,-s,c); } mat3 ry(float a){ float c=cos(a),s=sin(a); return mat3(c,0.,-s,0.,1.,0.,s,0.,c); } mat3 rz(float a){ float c=cos(a),s=sin(a); return mat3(c,s,0.,-s,c,0.,0.,0.,1.); }
void main(){
  int slot=int(getIndirectIndex(gl_DrawID)); vec4 s0=texelFetch(tS,ivec2(0,slot),0),s1=texelFetch(tS,ivec2(1,slot),0),s2=texelFetch(tS,ivec2(2,slot),0); int id=int(s2.x); vec4 inf=texelFetch(tP,ivec2(9,id),0);
  vec3 p=position.xyz*2.2,n=aN.xyz; vO=p; vC=aC; vI=id; float ph=s1.w,rnd=s2.z,pose=inf.z; vec3 o=s0.xyz; vec3 e=eye-o; float cam=atan(e.x,e.z),yaw=s0.w+inf.x;
  float joy=mood<0.?.1:hype, keen=smoothstep(.12+rnd*.5,.45+rnd*.5,joy); // everyone has their own threshold for getting excited
  float side=aR.z>.5?1.:-1.; int J=side>0.?13:10; vec3 S=texelFetch(tP,ivec2(J,id),0).xyz,E=texelFetch(tP,ivec2(J+1,id),0).xyz,Wj=texelFetch(tP,ivec2(J+2,id),0).xyz; vWr=inf.w; vA=vec4(aR.x,dot(p-S,E-S)/dot(E-S,E-S),dot(p-E,Wj-E)/dot(Wj-E,Wj-E),aR.y); mat3 F=mat3(1.),U=mat3(1.); float w=t*(4.6+rnd*3.2)+ph;
  if(pose<.5||(pose>1.5&&pose<2.5)){ float c=.5+.5*cos(w*2.2); F=ry(-side*.42*(1.-c*c*mix(.12,1.,keen))); U=rx(-.05*sin(w*1.1)*keen); }
  else if(pose<1.5){ F=rz(.3*sin(w*.8)*(.3+keen)); U=rx(.1*sin(w*1.6)*keen)*rz(.06*sin(w*.8)); }
  else if(pose<3.5&&side>0.){ F=rx((.18+.5*sin(w*1.3))*(.25+keen)); U=rx(.18*sin(w*1.3)*keen); }
  else if(pose<4.5&&pose>3.5){ F=rx(.4*sin(w*1.2+side*.4)*(.25+keen)); U=rx(.12*sin(w*1.2)*keen); }
  else if(pose>6.5){ float up=keen; U=rx(-1.05*up-.12*sin(w*1.3)*up)*rz(side*.18*up); F=rx(-1.35*up+.3*sin(w*1.3)*up); }
  else { U=rx(.04*sin(t*.9+ph)); }
  float wf=aR.y,wu=aR.x; p=mix(p,E+F*(p-E),wf); n=mix(n,F*n,wf); p=mix(p,S+U*(p-S),wu); n=mix(n,U*n,wu);
  float hd=smoothstep(1.44,1.56,position.y*2.2)*(1.-wu); float tw=cam-yaw; tw=atan(sin(tw),cos(tw)); float pit=atan(1.62+o.y-eye.y,length(e.xz)); mat3 H=ry(clamp(tw,-1.,1.)*.8+.07*sin(t*.5+ph*3.))*rx(clamp(pit,-.6,.5)*.75+.05*sin(t*(1.1+rnd)+ph)); vec3 K=vec3(0.,1.5,-.005); p=mix(p,K+H*(p-K),hd); n=mix(n,H*n,hd);
  float b=abs(sin(t*(4.5+rnd*2.)+ph))*joy*.16*step(.25,rnd),sw=sin(t*(1.1+rnd)+ph)*(.02+joy*.05); p.x+=sw*p.y*.5; p.y+=.006*sin(t*1.7+ph)*smoothstep(1.,1.4,p.y);
  mat3 B=ry(yaw); float sc=inf.y*s2.y; vec3 q=o+B*p*sc+vec3(0.,b,0.); vN=vec4(ry(-cam)*(B*n),aN.w); vP=ry(-cam)*(q-o); vM=vec4(pose,rnd,ph,cam); vF=s2.w; vT=s1.rgb*(1.+hype*.25*sin(t*3.+ph));
  vec4 mvPosition=viewMatrix*vec4(q,1.); gl_Position=projectionMatrix*mvPosition;
#include <fog_vertex>
}`;
const FRAG = `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D tP,tR; uniform float t,hype,mood; flat varying int vI; flat varying vec4 vM; varying vec3 vO,vP; varying vec4 vC,vN; varying vec4 vA; flat varying float vF,vWr; flat varying vec3 vT;
${DITHER}
vec3 vW,uPrint,uIris,uBase; vec4 uFace; float uKind; const float uHem=.87;
float hh(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vn2(vec2 p){ return texture2D(tR,p/64.).r; }
${FOLD}
vec4 cst(int k){ return texelFetch(tP,ivec2(k,vI),0); }
void main(){
  if(ign(gl_FragCoord.xy)>=vF) discard;
  vec4 c0=cst(0); vec4 k=vC; float hair=max(0.,1.-dot(k,vec4(1.))); float top=max(max(max(k.x,k.y),max(k.z,k.w)),hair); k=smoothstep(top-.35,top,k); hair=smoothstep(top-.35,top,hair); float s=dot(k,vec4(1.))+hair; k/=s; hair/=s; vW=k.xyz;
  float body=k.x+k.y+k.z; { // garment edges are exact lines on the body, not mesh edges
    float px=fwidth(vO.y)*.7+.0008, arm=smoothstep(.45,.55,vA.x), sl=mod(vWr,2.), sh=vWr>1.5?.455:-1.; vec2 nk=vec2(vO.x,vO.z+.012-max(0.,vO.z)*.25); float rn=length(nk);
    float bare=sl>.5?smoothstep(.985,1.015,vA.z):max(smoothstep(.70,.72,vA.y),step(.5,vA.w)); float col=max(smoothstep(px,-px,rn-.07)*step(1.3,vO.y),step(1.52,vO.y)); float up=smoothstep(-px,px,vO.y-uHem-.018), leg=smoothstep(px,-px,vO.y-sh);
    float skin=mix(mix(leg*(1.-up),col,step(1.25,vO.y)),bare,arm), shirt=(1.-skin)*mix(up,1.,arm); if(vO.y<.4){ float f=smoothstep(px,-px,vO.y-.09); body=1.-f; k.w=f; hair=0.; } k.xyz=body*vec3(shirt,max(0.,1.-skin-shirt),skin); vW=k.xyz; }
  uKind=c0.w; uPrint=cst(6).rgb; uIris=cst(7).rgb; uBase=cst(3).rgb*.7; uFace=cst(8); uFace.x*=mood<0.?-1.3:1.; uFace.y=mood<0.?.75:max(uFace.y*.75,smoothstep(.3,.7,hype))*(.8+.2*sin(t*3.+vM.z)); if(vM.y>.8) uFace.y*=.0;
  vec4 diffuseColor=vec4(c0.rgb*k.x+cst(1).rgb*k.y+cst(2).rgb*k.z+(vO.y<.4?cst(5).rgb:cst(4).rgb)*k.w+cst(3).rgb*hair,1.); vec3 skinC=diffuseColor.rgb;
  ${PAINT}
  float bl=fract(t*(.19+vM.y*.12)+vM.z); if(bl<.035&&vO.y>1.6) { vec2 e=vec2(abs(vO.x)-.0325,vO.y-1.662); diffuseColor.rgb=mix(diffuseColor.rgb,skinC*.8,k.z*step(.04,vO.z)*smoothstep(1.2,.9,length(e/vec2(.0165,.0085)))); }
  vec3 N=normalize(vN.xyz); { float h=fold(vO)*.0052; vec3 sx=dFdx(vP),sy=dFdy(vP),R1=cross(sy,N),R2=cross(N,sx); float dt=dot(sx,R1); vec3 gr=sign(dt)*(dFdx(h)*R1+dFdy(h)*R2); N=normalize(abs(dt)*N-gr+N*1e-9); }
  vec3 L=mix(vec3(.042,.042,.065),vec3(1.),N.y*.5+.5)*1.5+2.2*max(0.,dot(N,vec3(-.3536,.7071,.6128)))+.7*max(0.,dot(N,vec3(.6692,.4259,.6084)))+2.2*max(0.,dot(N,vec3(.6660,.5550,-.4995)))+1.2*max(0.,dot(N,vec3(-.6660,.5550,-.4995)));
  gl_FragColor=vec4(diffuseColor.rgb*L*vN.w*RECIPROCAL_PI*vT,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
}`;
export class NearCrowd {
  constructor(D, seats, shared) { // seats: arrays the flat crowd uses, so both show the same person in the same light
    this.D = D; this.s = seats; this.n = 0; this.last = new THREE.Vector3(1e6, 0, 0); const nv = D.mesh.reduce((a, m) => a + m[0], 0), ni = D.mesh.reduce((a, m) => a + m[1], 0); this.data = new Float32Array(MAX * 12); this.tex = new THREE.DataTexture(this.data, 3, MAX, THREE.RGBAFormat, THREE.FloatType);
    const U = this.u = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...shared, tS: { value: this.tex }, tP: { value: D.tex }, tR: { value: D.noise } }; const m = new THREE.ShaderMaterial({ fog: true, uniforms: U, vertexShader: VERT, fragmentShader: FRAG });
    const b = this.mesh = new THREE.BatchedMesh(MAX, nv, ni, m); b.frustumCulled = b.perObjectFrustumCulled = b.sortObjects = false; this.gid = D.geo.map(g => b.addGeometry(g)); const I = new THREE.Matrix4(); this.slots = []; for (let i = 0; i < MAX; i++) { b.addInstance(this.gid[0]); b.setMatrixAt(i, I); b.setVisibleAt(i, false); this.slots.push({ seat: -1, yaw: 0, g: -1, f: 0, vis: false, want: false, hi: false }); }
    const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); q.setIndex([0, 2, 1, 0, 3, 2]); q.instanceCount = MAX; this.blob = new THREE.Mesh(q, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: U, vertexShader: 'uniform sampler2D tS; varying vec2 q; varying float a; void main(){ vec4 s=texelFetch(tS,ivec2(0,gl_InstanceID),0); a=texelFetch(tS,ivec2(2,gl_InstanceID),0).w; q=position.xz; gl_Position=projectionMatrix*viewMatrix*vec4(s.xyz+vec3(position.x*.34,.012,position.z*.3),1.); if(a<=0.) gl_Position=vec4(2.); }', fragmentShader: 'varying vec2 q; varying float a; void main(){ float r=max(0.,1.-dot(q,q)); gl_FragColor=vec4(0.,0.,0.,.62*r*r*a); }' })); this.blob.frustumCulled = false; this.blob.renderOrder = 3;
    this.group = new THREE.Group(); this.group.add(b, this.blob); this.cand = []; this.pool = []; this.by = new Map();
  }
  // Each spectator fades over a third of a second when it joins or leaves the 3D set; `fade` tells the flat crowd what to hide.
  update(eye, fwd, dt, active, budget, far) {
    const { p, a, tint, fade } = this.s, C = this.cand, S = this.slots, by = this.by, D = this.data, b = this.mesh, jump = this.last.distanceToSquared(eye) > 4; this.last.copy(eye); C.length = 0; let k = 0;
    for (let i = 0; i < active; i++) { const x = p[i * 4] - eye.x, y = p[i * 4 + 1] - eye.y, z = p[i * 4 + 2] - eye.z, d = x * x + y * y + z * z; if (d < far * far) { const q = this.pool[k] ??= { i: 0, d: 0 }; k++; q.i = i; q.d = d; C.push(q); } }
    C.sort((x, y) => x.d - y.d); for (const q of S) q.want = false; const n = Math.min(budget, C.length); for (let j = 0; j < C.length && j < budget + 5; j++) { const s = by.get(C[j].i); if (s !== undefined) S[s].want = true; }
    let dirty = false, live = 0; const step = jump ? 1 : dt * 3; for (let s = 0; s < MAX; s++) { const q = S[s]; if (q.seat < 0) continue; const f = clamp(q.f + (q.want ? step : -step), 0, 1); if (f !== q.f) { q.f = f; fade.array[q.seat] = Math.round(f * 255); dirty = true; } if (f <= 0 && !q.want) { by.delete(q.seat); q.seat = -1; } else live++; }
    let free = 0; for (let j = 0; j < n && live < Math.min(MAX, budget + 8); j++) { const i = C[j].i; if (by.has(i)) continue; while (S[free].seat >= 0) free++; const q = S[free], X = p[i * 4], Z = p[i * 4 + 2]; live++; by.set(i, free); q.seat = i; q.f = jump ? 1 : .01; fade.array[i] = Math.round(q.f * 255); dirty = true; q.yaw = Math.atan2(eye.x - X, eye.z - Z); q.hi = false; D.set([X, p[i * 4 + 1], Z, q.yaw, tint[i * 3], tint[i * 3 + 1], tint[i * 3 + 2], p[i * 4 + 3], a[i * 4], a[i * 4 + 1], a[i * 4 + 2], q.f], free * 12); }
    for (let s = 0; s < MAX; s++) {
      const q = S[s], o = s * 12; if (q.seat < 0) { if (q.vis) { b.setVisibleAt(s, false); q.vis = false; } D[o + 11] = 0; continue; }
      const x = D[o] - eye.x, y = D[o + 1] + 1 - eye.y, z = D[o + 2] - eye.z, d = Math.hypot(x, y, z), cam = Math.atan2(-x, -z); let e = cam - q.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); q.yaw += Math.abs(e) > .12 ? (e - Math.sign(e) * .12) * (1 - Math.exp(-dt * 1.6)) : 0; D[o + 3] = q.yaw; D[o + 11] = q.f;
      q.hi = d < (q.hi ? 8.6 : 8); const g = this.gid[D[o + 8] * 2 + (q.hi ? 0 : 1)]; if (g !== q.g) { b.setGeometryIdAt(s, g); q.g = g; } const vis = d < 2.5 || x * fwd.x + y * fwd.y + z * fwd.z > d * .05; if (vis !== q.vis) { b.setVisibleAt(s, vis); q.vis = vis; }
    }
    this.n = live; this.tex.needsUpdate = true; if (dirty) fade.needsUpdate = true;
  }
  dispose() { this.mesh.dispose(); this.mesh.material.dispose(); this.tex.dispose(); }
}
