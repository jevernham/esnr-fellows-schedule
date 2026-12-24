// Pool surface: one opaque draw. Reflects a box-projected capture of the course, refracts an analytic tiled floor with caustics.
import * as THREE from 'three';
import { waterNormals } from './textures.js';
export function makeWater(w, len, z0, y, env, look) {
  const u = { tN: { value: waterNormals() }, tEnv: { value: env.texture }, probe: { value: env.pos }, bMin: { value: env.min }, bMax: { value: env.max }, t: { value: 0 }, deep: { value: new THREE.Color(look.deep) }, lampA: { value: new THREE.Color(look.lampA).multiplyScalar(look.lamp) }, lampB: { value: new THREE.Color(look.lampB).multiplyScalar(look.lamp) }, amb: { value: look.amb }, hw: { value: w / 2 }, envI: { value: look.envI ?? 1 }, rip: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -99, 0)) }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } };
  const m = new THREE.ShaderMaterial({ uniforms: u, fog: true, vertexShader: `varying vec3 wp; #include <common>\n#include <fog_pars_vertex>\nvoid main(){ vec4 w = modelMatrix*vec4(position,1.); wp=w.xyz; vec4 mvPosition=viewMatrix*w; gl_Position=projectionMatrix*mvPosition;\n#include <fog_vertex>\n}`.replace('varying vec3 wp; ', 'varying vec3 wp;\n'),
    fragmentShader: `varying vec3 wp; uniform sampler2D tN; uniform samplerCube tEnv; uniform vec3 probe,bMin,bMax,deep,lampA,lampB; uniform float t,amb,hw,envI; uniform vec4 rip[4];
#include <common>
#include <fog_pars_fragment>
vec2 nm(vec2 p){ return texture2D(tN,p).xy*2.-1.; }
void main(){
  vec3 V=cameraPosition-wp; float dist=length(V); V/=dist; vec2 p=wp.xz;
  vec2 d=nm(p*.21+vec2(.018,.011)*t)*.9+nm(p*.47+vec2(-.021,.026)*t)*.7+nm(p*1.13+vec2(.03,-.034)*t)*.4;
  float k=.085/(1.+dist*.018);
  vec3 N=vec3(d.x*k,1.,d.y*k);
  for(int i=0;i<4;i++){ float a=t-rip[i].z; if(a<5.&&a>0.){ vec2 r=p-rip[i].xy; float l=length(r)+.001, w=l-a*1.9; N.xz+=r/l*sin(w*9.)*exp(-w*w*1.6)*exp(-a*1.1)*rip[i].w; } }
  N=normalize(N);
  float nv=max(dot(N,V),0.); float F=.02+.98*pow(1.-nv,5.);
  vec3 R=reflect(-V,N); R.y=abs(R.y)+.02;
  vec3 q=max((bMax-wp)/R,(bMin-wp)/R); float h=min(min(q.x,q.y),q.z); vec3 L=wp+R*h-probe;
  vec3 refl=textureLod(tEnv,vec3(-L.x,L.yz),min(.4+dist*.03,3.)).rgb*envI;
  vec3 T=refract(-V,N,.752); float pl=1.5/max(-T.y,.25); vec2 f=wp.xz+T.xz*pl;
  vec2 g=abs(fract(f/.3)-.5), aa=fwidth(f/.3)+.01; float line=max(smoothstep(.47-aa.x,.47+aa.x,g.x),smoothstep(.47-aa.y,.47+aa.y,g.y))*exp(-dist*.06);
  vec2 wq=f+nm(f*.31+vec2(.013,.02)*t)*.55; float c1=nm(wq*.23+vec2(.011,-.016)*t).x, c2=nm(wq*.29-vec2(.014,.009)*t+.37).y; float ca=(pow(1.-min(abs(c1)*1.7,1.),4.)+pow(1.-min(abs(c2)*1.7,1.),4.))*.62*exp(-dist*.035);
  vec3 alb=mix(deep,deep*.55,line)*(1.+.12*sin(floor(f.x/.3)*12.9+floor(f.y/.3)*78.2));
  float zc=mod(f.y,3.2)-1.6; vec3 li=vec3(amb);
  float a1=1./(.35+(f.x+hw)*(f.x+hw)+zc*zc), a2=1./(.35+(f.x-hw)*(f.x-hw)+zc*zc);
  li+=lampA*a1+lampB*a2; li*=.8+ca*.6;
  vec3 refr=alb*li*exp(-pl*vec3(.62,.2,.13));
  vec3 c=mix(refr,refl,F);
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}` });
  const g = new THREE.PlaneGeometry(w, len); g.rotateX(-Math.PI / 2); const mesh = new THREE.Mesh(g, m); mesh.position.set(0, y, z0 - len / 2); let ri = 0;
  mesh.userData = { tick(t) { u.t.value = t; }, splash(x, z, a) { u.rip.value[ri].set(x, z, u.t.value, a); ri = (ri + 1) % 4; } }; return mesh;
}
