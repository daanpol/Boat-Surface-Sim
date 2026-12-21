import * as T from 'three';
import {foamRetention,foamHeightGLSL} from './foam.js';
import {crestGLSL,localCrestGLSL} from './crest-shape.js';

// A moving window stores white water in metres. Only the concentration
// drifts with the wind, so a swell can travel on beyond its foam trail.
// Keep two bytes of history so long decays do not stall at high frame rates.
const shader=(count,waveworks)=>`
${waveworks?.shader??''}
uniform sampler2D previous;
uniform vec2 centre,shift;
uniform float span,retain,threshold,chop;
uniform int waveCount;
uniform vec4 harmonics[${count}];
uniform vec2 orbital[${count}];
varying vec2 vUV;
${crestGLSL}
${foamHeightGLSL}
${localCrestGLSL}
void main(){
  vec2 p=centre+(vUV-.5)*span;
  float old=0.;
  vec2 uv=vUV+shift;
  if(retain>0.&&max(abs(uv.x-.5),abs(uv.y-.5))<.5){
    old=dot(texture2D(previous,uv).rg,vec2(256.,1.))/257.;
  }
  vec3 jac=vec3(1.,0.,1.);
  float eta=0.,squares=0.;
  for(int i=0;i<${count};i++){
    if(i>=waveCount)break;
    vec4 k=harmonics[i];
    float theta=dot(p,k.xy)+k.w;
    float freq=length(k.xy);
    vec4 profile=pairedProfile(cos(theta),sin(theta),0.,nearCrest.xy);
    float orbit=profile.w,line=k.z*profile.x;
    eta+=line;
    squares+=line*line;
    vec2 d=k.xy/freq;
    jac-=vec3(k.x*d.x,k.x*d.y,k.y*d.y)*(chop*orbital[i].x*k.z*orbit);
  }
  float compression=1.-jac.x*jac.z+jac.y*jac.y;
  #ifdef KEEL_WAVEWORKS
    float h=0.,speed=0.;
    vec2 slope=vec2(0.);
    wwSurface(p,.15,h,slope,compression,speed);
  #endif
  // Match the nonlinear height of the Gerstner surface. The trail is
  // advected independently once born, even after its crest moves on.
  eta=nearCrest.w*(eta+nearCrest.z*(eta*eta-squares));
  float fresh=crestGate(eta)*smoothstep(threshold,threshold+.16,compression);
  float v=floor(max(fresh,old*retain)*65535.);
  gl_FragColor=vec4(floor(v/256.),mod(v,256.),0.,255.)/255.;
}`;
export class CrestTrails{
  constructor(shared,hardware,waveworks=null,size=hardware?384:160){
    const target=()=>new T.WebGLRenderTarget(size,size,{depthBuffer:false});
    this.read=target();this.write=target();
    this.span=128;
    this.rect=shared.trailWindow.value;
    this.map=shared.trailMap;
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    const uniforms=this.uniforms={...waveworks?.uniforms,centre:{value:new T.Vector2()},shift:{value:new T.Vector2()},
      previous:{value:null},span:{value:this.span},retain:{value:0},threshold:{value:0}};
    for(const k of ['harmonics','orbital','waveCount','nearCrest','crestBias','chop','foamHeight'])uniforms[k]=shared[k];
    this.mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      name:'Swell foam history',uniforms,fragmentShader:shader(shared.harmonics.value.length/4,waveworks),
      vertexShader:'varying vec2 vUV;void main(){vUV=uv;gl_Position=vec4(position.xy,0.,1.);}',
      depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false
    }));
    this.mesh.frustumCulled=false;
  }
  reset(){this.last=undefined;this.rect.z=0}
  update(renderer,sea,p){
    const s=sea.conditions,t=sea.visualTime??sea.time;
    if(t===this.last)return;
    const u=this.uniforms,dt=t-this.last;
    const x=Math.round(p.x/4)*4,z=Math.round(p.z/4)*4;
    u.retain.value=foamRetention(dt,s.crestLife);
    const drift=u.retain.value?dt*s.wind*.016*s.crestDrift:0;
    u.shift.value.set(x-this.rect.x,z-this.rect.y).addScaledVector(sea.uniforms.windDir.value,-drift).divideScalar(this.span);
    u.centre.value.set(x,z);
    u.threshold.value=.045+.145*s.crestThreshold;
    u.previous.value=this.read.texture;
    const target=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(this.write);
      renderer.render(this.mesh,this.camera);
      [this.read,this.write]=[this.write,this.read];
      this.map.value=this.read.texture;
      this.rect.set(x,z,1/this.span);
      this.last=t;
    }finally{renderer.setRenderTarget(target)}
  }
  dispose(){
    this.read.dispose();this.write.dispose();this.mesh.geometry.dispose();this.mesh.material.dispose();
  }
}
