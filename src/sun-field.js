import * as T from 'three';
import {sunVisibility} from './sun-mask.js';

// Where the sun reaches the ground. One map around the camera, 24 km across,
// holds what clouds and mountains take away: R the share of the beam that
// passes the clouds at sea level, G the height below which a ridge hides the
// sun, B half the width of that edge. One texture and one function for every
// surface, for the haze and for the sea.
const size=512,span=24000;
export const sunFieldUniforms={sunField:{value:null},sunFieldRect:{value:new T.Vector4()},sunFieldRay:{value:new T.Vector3(0,1,0)}};
export const sunFieldGLSL=/* glsl */`
#ifndef KEEL_SUN_FIELD
#define KEEL_SUN_FIELD
uniform sampler2D sunField;
uniform vec4 sunFieldRect; // corner, 1/span. z = 0 switches it off
uniform vec3 sunFieldRay;  // metres of ground per metre of height, along the beam
float ridgeOpen(vec3 p){
  if(sunFieldRect.z<=0.)return 1.;
  vec2 uv=(p.xz-sunFieldRect.xy)*sunFieldRect.z,edge=min(uv,1.-uv);
  vec2 ridge=textureLod(sunField,clamp(uv,.002,.998),0.).gb;
  float lit=smoothstep(-ridge.y,ridge.y,p.y-ridge.x);
  return mix(1.,lit,smoothstep(-.6,.0,min(edge.x,edge.y)));
}
// Visible share of the sun at a point: clouds and ridges.
float sunOpen(vec3 p){
  if(sunFieldRect.z<=0.)return 1.;
  vec2 foot=p.xz-sunFieldRay.xz*max(0.,p.y);
  vec2 uv=(foot-sunFieldRect.xy)*sunFieldRect.z,edge=min(uv,1.-uv);
  float cloud=textureLod(sunField,clamp(uv,0.,1.),0.).r;
  return mix(1.,cloud,smoothstep(0.,.06,min(edge.x,edge.y)))*ridgeOpen(p);
}
#endif
`;

// Every lit material of three gets the map without a hook of its own: extra
// uniforms, shared by reference, join the set that three clones for it.
const chunk=T.ShaderChunk;
if(!chunk.lights_pars_begin.includes('KEEL_SUN_FIELD')){
  chunk.lights_pars_begin+=sunFieldGLSL;
  const lit=new Set(['standard','physical','lambert','phong','toon'].map(k=>T.ShaderLib[k]?.uniforms));
  const clone=T.UniformsUtils.clone;
  T.UniformsUtils.clone=source=>lit.has(source)?Object.assign(clone(source),sunFieldUniforms):clone(source);
}

const fragment=/* glsl */`
varying vec2 at;
uniform vec3 sun;
uniform vec4 field;   // corner and span of this map
uniform vec2 focus;   // where the beam must stay strong
uniform vec3 eye;
uniform sampler2D ridge;
uniform vec4 ridgeRect;
uniform bool ridgeOn;
${sunVisibility}
void main(){
  vec2 p=field.xy+at*field.z;
  float gate=incidentSun(vec3(p.x-eye.x,-eye.y,p.y-eye.z),eye.y);
  // A race is lit by hard sun. Let the clouds darken the water and the coast
  // around the boat more than the boat itself.
  float near=1.-smoothstep(60.,700.,distance(p,focus));
  gate=mix(1.,gate,mix(.88,.42,near));
  vec2 high=vec2(-1.e4,1.);
  if(ridgeOn){
    vec2 uv=(p-ridgeRect.xy)*ridgeRect.zw;
    if(all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.))))high=textureLod(ridge,uv,0.).rg;
  }
  gl_FragColor=vec4(gate,high.x,max(1.,high.y),1.);
}`;

export class SunField{
  constructor(sea){
    this.sea=sea;
    this.target=new T.WebGLRenderTarget(size,size,{type:T.HalfFloatType,minFilter:T.LinearFilter,magFilter:T.LinearFilter,
      generateMipmaps:false,depthBuffer:false,colorSpace:T.LinearSRGBColorSpace});
    this.target.texture.name='Sun on the ground';
    const U=value=>({value}),shared=sea.uniforms;
    this.uniforms={sun:shared.sun,sunMask:shared.sunMask,cloudShadow:shared.cloudShadow,field:U(new T.Vector4()),focus:U(new T.Vector2()),
      eye:U(new T.Vector3()),ridge:U(null),ridgeRect:U(new T.Vector4()),ridgeOn:U(false)};
    this.mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({name:'Sun on the ground',uniforms:this.uniforms,fragmentShader:fragment,
      vertexShader:'varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}',
      depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false}));
    this.mesh.frustumCulled=false;
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    this.wait=0;
  }
  // focus: the boat. The clouds drift slowly, so every fourth frame is enough.
  render(renderer,camera,focus,{cut=false,paused=false}={}){
    const {sea}=this,u=this.uniforms,s=sunFieldUniforms,ridge=sea.ridgeShade,up=sea.uniforms.sun.value.y;
    const active=(sea.uniforms.cloudShadow.value||!!ridge)&&up>0&&!sea.conditions.xray;
    if(!active){s.sunFieldRect.value.z=0;this.drawn=false;return}
    const version=[ridge?.version,paused&&sea.visualTime].join('/');
    const cutNow=cut||!this.drawn||this.version!==version;
    if(cutNow||(!paused&&++this.wait>=4)){
      this.wait=0;this.drawn=true;this.version=version;
      const texel=span/size,snap=v=>Math.round(v/texel)*texel;
      const x=snap(camera.position.x)-span/2,z=snap(camera.position.z)-span/2;
      u.field.value.set(x,z,span,0);u.focus.value.set(focus.x,focus.z);u.eye.value.copy(camera.position);
      u.ridgeOn.value=!!ridge;
      if(ridge){u.ridge.value=ridge.texture;u.ridgeRect.value.set(ridge.x,ridge.z,1/ridge.width,1/ridge.depth)}
      const old=renderer.getRenderTarget();
      try{renderer.setRenderTarget(this.target);renderer.render(this.mesh,this.camera)}
      finally{renderer.setRenderTarget(old)}
      s.sunField.value=this.target.texture;
      this.rect=[x,z,1/span];
      const sun=sea.uniforms.sun.value,k=1/Math.max(.04,sun.y);
      s.sunFieldRay.value.set(sun.x*k,0,sun.z*k);
    }
    s.sunFieldRect.value.set(...this.rect,0);
  }
  // Other scenes on the same renderer, such as the boat chooser, have no sky.
  off(){sunFieldUniforms.sunFieldRect.value.z=0}
  dispose(){this.off();this.target.dispose();this.mesh.geometry.dispose();this.mesh.material.dispose()}
}
