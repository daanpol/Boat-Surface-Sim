import * as T from 'three';
import {stateGLSL} from './kernel.js';

// How large a parcel is and how much water it still shows, by age. One law for
// the light, the view and the picture.
export const shapeGLSL=/* glsl */`
${stateGLSL}
uniform vec3 familyGain;   // visibility of hull, drive and crest spray
float radiusOf(int kind,vec4 c,float age){
  float seed=seedOf(c);
  if(kind==MIST)return c.x+.34*sqrt(age)+.034*age;
  if(kind==CREST)return c.x+(.35+.5*seed)*age;
  return c.x*(.75+.75*smoothstep(0.,.07,age))+(.085+.12*seed)*pow(age,.8);
}
// A sheet is clear water at first. Its cross section grows as it shatters.
float areaOf(int kind,vec4 c,float age){
  float rest=age/c.z,area=c.y*familyGain[familyOf(c)];
  if(kind==MIST)return area*smoothstep(0.,.45,age)*(1.-smoothstep(.40,1.,rest));
  if(kind==CREST)return area*smoothstep(0.,.05,age)*(1.-smoothstep(.45,1.,rest));
  return area*(.16+.84*smoothstep(.01,.16,age))*(1.-smoothstep(.82,1.,rest));
}
bool parcelAt(int id,out vec4 a,out vec4 b,out vec4 c,out vec4 d,out int kind){
  ivec2 at=ivec2(id%textureSize(parcelA,0).x,id/textureSize(parcelA,0).x);
  a=texelFetch(parcelA,at,0);
  if(a.w<0.)return false;
  b=texelFetch(parcelB,at,0);c=texelFetch(parcelC,at,0);d=texelFetch(parcelD,at,0);
  kind=kindOf(c);
  return true;
}
const vec4 offscreen=vec4(2.,2.,2.,1.);
`;

// Optical depth is kept in eight layers along a direction. A parcel is shared
// between the two nearest layers, a lookup adds the layers in front of a point.
const layerGLSL=/* glsl */`
void sliceWeights(float z,out vec4 a,out vec4 b){
  float at=clamp(z*8.-.5,0.,7.);
  a=max(vec4(0.),1.-abs(at-vec4(0.,1.,2.,3.)));
  b=max(vec4(0.),1.-abs(at-vec4(4.,5.,6.,7.)));
}
float depthBefore(vec4 a,vec4 b,float z){
  float at=z*8.-.5;
  return dot(a,clamp(at-vec4(-.5,.5,1.5,2.5),0.,1.))+dot(b,clamp(at-vec4(3.5,4.5,5.5,6.5),0.,1.));
}`;

// Light arrives along the sun map, whose axes follow the track of the boat.
export const sunGLSL=/* glsl */`
uniform sampler2D sunNear,sunFar;
uniform vec3 plumeOrigin;
uniform vec4 sunAxis[3];   // axis / extent, offset
vec3 sunPlace(vec3 p){
  vec4 q=vec4(p-plumeOrigin,1.);
  return vec3(dot(q,sunAxis[0]),dot(q,sunAxis[1]),dot(q,sunAxis[2]));
}
${layerGLSL}
// Spray between the sun and p, and along the whole ray.
vec2 sunDepth(vec3 p){
  vec3 s=sunPlace(p);
  // Spray beyond the border of the map is missing in it. Fade out before.
  vec2 edge=smoothstep(.5,.43,abs(s.xy-.5));
  float inside=edge.x*edge.y;
  if(inside<=0.)return vec2(0.);
  vec4 a=textureLod(sunNear,s.xy,0.),b=textureLod(sunFar,s.xy,0.);
  return inside*vec2(depthBefore(a,b,s.z),dot(a+b,vec4(1.)));
}`;

export const viewGLSL=/* glsl */`
uniform sampler2D viewNear,viewFar;
uniform vec2 viewRange;    // log(nearest), 1 / log(farthest / nearest)
float viewSlice(float distanceM){return (log(max(distanceM,.01))-viewRange.x)*viewRange.y;}
// Share of the light from p that crosses the spray in front of it.
float viewClear(vec2 uv,float distanceM){
  uv=clamp(uv,0.,1.);
  vec4 a=textureLod(viewNear,uv,0.),b=textureLod(viewFar,uv,0.);
  // Kept above zero: the weights of a pixel are divided by their sum.
  return exp(-min(8.,depthBefore(a,b,viewSlice(distanceM))));
}`;

// Radiance of white, lit spray. Sun and sky are given as the radiance of a
// white board that faces them, so spray and gelcoat share one scale.
export const radianceGLSL=/* glsl */`
uniform vec3 sunWhite,skyWhite,sunDir;
// Drops far larger than the wavelength, 1/sr: a strong forward lobe over a
// weak, even background. It integrates to one over the sphere.
float dropPhase(float mu){return .02337/pow(1.6084-1.56*mu,1.5)+.0199;}
// Returns the share of the sun and of the sky, which is all that ever differs.
vec2 sprayGlow(vec3 ray,vec2 depth,float bulk){
  float mu=dot(ray,sunDir);
  // Thin spray shows single scattering: dim with the sun behind you, a glow
  // against it. In thick spray light bounces from drop to drop and comes out
  // white on every side, with a slow fall towards the shaded side.
  float thick=1.-exp(-.50*max(depth.y,.6*bulk));
  // The layer that holds the parcel counts half of it as cover. Take it off.
  float deep=max(0.,depth.x-.30);
  float once=3.14159*dropPhase(mu)*exp(-.85*deep);
  float often=thick*(1.48-.18*mu)/(1.+1.0*deep+.10*deep*deep);
  float open=mix(1.,.36+.64*exp(-.36*deep),thick);
  return vec2(once+often,open);
}`;

// Depth of the scene as a distance along the view axis. Works with ordinary
// and with reversed depth buffers.
export const sceneGLSL=/* glsl */`
uniform highp sampler2D sceneDepth;
uniform vec4 unproject;    // elements 10, 11, 14, 15 of the inverse projection
float sceneDistance(ivec2 at){
  float z=texelFetch(sceneDepth,at,0).r;
  #ifndef USE_REVERSED_DEPTH_BUFFER
    z=2.*z-1.;
  #endif
  return -(unproject.x*z+unproject.z)/max(1e-9,unproject.y*z+unproject.w);
}`;

const layers=['near','far'];
const additive={transparent:true,depthTest:false,depthWrite:false,toneMapped:false,blending:T.CustomBlending,
  blendSrc:T.OneFactor,blendDst:T.OneFactor,blendSrcAlpha:T.OneFactor,blendDstAlpha:T.OneFactor,side:T.DoubleSide};

const splatFragment=/* glsl */`
layout(location=0) out vec4 nearLayers;
layout(location=1) out vec4 farLayers;
in vec2 spot;
flat in float tau;
flat in vec4 sliceA,sliceB;
void main(){
  float r=1.-dot(spot,spot);
  if(r<=0.)discard;
  float w=tau*r*r;
  nearLayers=w*sliceA;farLayers=w*sliceB;
}`;

// Optical depth on a disc of radius h that holds the cross section S. The
// profile (1-r²)² has a mean of 1/3, hence the factor.
const splatCommon=/* glsl */`
out vec2 spot;
flat out float tau;
flat out vec4 sliceA,sliceB;
float discDepth(float area,float h){return .95493*area/(h*h);}
vec2 cornerOf(){return vec2(gl_VertexID&1,(gl_VertexID>>1)&1)*2.-1.;}
`;

const sunVertex=/* glsl */`
${shapeGLSL}
${sunGLSL}
${splatCommon}
uniform vec2 sunTexels;    // m per texel along both axes
uniform vec2 sunExtent;    // m
void main(){
  vec4 a,b,c,d;int kind;
  if(!parcelAt(gl_VertexID>>2,a,b,c,d,kind)||kind==DROP){gl_Position=offscreen;return;}
  float area=areaOf(kind,c,a.w);
  vec3 s=sunPlace(a.xyz);
  if(area<1e-6||any(greaterThan(abs(s-.5),vec3(.55)))){gl_Position=offscreen;return;}
  float h=max(1.35*radiusOf(kind,c,a.w),1.3*max(sunTexels.x,sunTexels.y));
  spot=cornerOf();
  tau=discDepth(area,h);
  sliceWeights(s.z,sliceA,sliceB);
  gl_Position=vec4(2.*s.xy-1.+2.*spot*h/sunExtent,0.,1.);
}`;

const eyeVertex=/* glsl */`
${shapeGLSL}
${layerGLSL}
${viewGLSL}
${splatCommon}
uniform float viewHeight;  // texels
uniform vec3 thinning;     // see the picture layers
void main(){
  vec4 a,b,c,d;int kind;
  if(!parcelAt(gl_VertexID>>2,a,b,c,d,kind)||kind==DROP){gl_Position=offscreen;return;}
  vec3 p=mat3(viewMatrix)*(a.xyz-cameraPosition);
  float area=areaOf(kind,c,a.w),z=-p.z;
  if(area<1e-6||z<.25){gl_Position=offscreen;return;}
  float unit=2.*z/(viewHeight*projectionMatrix[1][1]);
  float h=max(1.35*radiusOf(kind,c,a.w),1.25*unit);
  spot=cornerOf();
  tau=discDepth(area,h)*nearFade(z,thinning);
  sliceWeights(viewSlice(z),sliceA,sliceB);
  p.xy+=spot*h;
  gl_Position=projectionMatrix*vec4(p,1.);
  gl_Position.z=0.;
}`;

// Spray thins out towards the lens. Up close it is separate drops, and the
// chase camera must still see its boat.
export const thinGLSL=/* glsl */`
float nearFade(float z,vec3 thinning){
  return smoothstep(.5,3.2,z)*mix(1.,smoothstep(thinning.x,thinning.y,z),thinning.z);
}`;

function layerTarget(name,width,height){
  const t=new T.WebGLRenderTarget(width,height,{count:2,type:T.HalfFloatType,format:T.RGBAFormat,
    minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:false,generateMipmaps:false});
  t.textures.forEach((x,i)=>{x.name=name+' '+layers[i]});
  return t;
}

// Self shadow and visibility of the plume.
export class PlumeLight{
  constructor(state){
    const U=value=>({value});
    this.sun=layerTarget('Spray towards the sun',768,384);
    this.eye=layerTarget('Spray towards the eye',2,2);
    this.uniforms={sunNear:U(this.sun.textures[0]),sunFar:U(this.sun.textures[1]),
      plumeOrigin:U(new T.Vector3()),sunAxis:U([new T.Vector4(),new T.Vector4(),new T.Vector4()]),
      viewNear:U(this.eye.textures[0]),viewFar:U(this.eye.textures[1]),viewRange:U(new T.Vector2(0,1)),
      thinning:U(new T.Vector3(0,1,0)),familyGain:U(new T.Vector3(1,1,1))};
    const own={...state,...this.uniforms,sunTexels:U(new T.Vector2()),sunExtent:U(new T.Vector2()),viewHeight:U(1)};
    this.own=own;
    const mesh=(name,vertexShader)=>{
      const m=new T.Mesh(new T.BufferGeometry(),new T.ShaderMaterial({name,vertexShader,fragmentShader:splatFragment,uniforms:own,glslVersion:T.GLSL3,...additive}));
      m.frustumCulled=false;
      return m;
    };
    this.sunPass=mesh('Spray towards the sun',sunVertex);
    this.eyePass=mesh('Spray towards the eye',thinGLSL+eyeVertex);
    this.axis=[new T.Vector3(),new T.Vector3(),new T.Vector3()];this.point=new T.Vector3();
  }

  setGeometry(quads){this.sunPass.geometry=this.eyePass.geometry=quads}

  // Fit the map to a box along the track: from the bow to the end of the tail.
  aim(sunDir,origin,heading,box){
    const [u,v,w]=this.axis,{uniforms:own}=this;
    w.copy(sunDir).negate();
    // The long side of the map follows the track as seen from the sun.
    u.set(heading.x,0,heading.y).addScaledVector(w,-u.dot(w));
    if(u.lengthSq()<1e-3)u.set(w.z,0,-w.x);
    u.normalize();v.crossVectors(w,u);
    own.plumeOrigin.value.copy(origin);
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
    for(let i=0;i<8;i++){
      const along=i&1?box.ahead:-box.astern,across=i&2?box.side:-box.side,up=i&4?box.top:-1;
      const p=this.point.set(heading.x*along-heading.y*across,up,heading.y*along+heading.x*across);
      this.axis.forEach((axis,k)=>{const d=p.dot(axis);lo[k]=Math.min(lo[k],d);hi[k]=Math.max(hi[k],d)});
    }
    this.axis.forEach((axis,k)=>{
      const span=hi[k]-lo[k];
      own.sunAxis.value[k].set(axis.x/span,axis.y/span,axis.z/span,-lo[k]/span);
    });
    this.own.sunExtent.value.set(hi[0]-lo[0],hi[1]-lo[1]);
    this.own.sunTexels.value.set((hi[0]-lo[0])/this.sun.width,(hi[1]-lo[1])/this.sun.height);
  }

  _draw(renderer,pass,target,camera){
    renderer.setRenderTarget(target);
    renderer.setClearColor(0,0);
    renderer.clear(true,false,false);
    renderer.render(pass,camera);
  }
  castShadow(renderer,camera){this._draw(renderer,this.sunPass,this.sun,camera)}

  // Eight layers with a constant ratio between nearest and farthest spray.
  look(renderer,camera,size,nearest,farthest,scale=.16){
    const w=Math.max(2,Math.round(size.x*scale)),h=Math.max(2,Math.round(size.y*scale));
    this.eye.setSize(w,h);
    this.own.viewHeight.value=h;
    this.uniforms.viewRange.value.set(Math.log(nearest),1/Math.log(Math.max(1.5,farthest/nearest)));
    this._draw(renderer,this.eyePass,this.eye,camera);
  }

  dispose(){
    this.sun.dispose();this.eye.dispose();
    this.sunPass.material.dispose();this.eyePass.material.dispose();
  }
}
