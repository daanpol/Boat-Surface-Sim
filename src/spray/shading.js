import * as T from 'three';
import {stateGLSL} from './kernel.js';
import {depthGLSL} from '../scene-depth.js';
import {sunFieldGLSL} from '../sun-field.js';

// How large a parcel is and how much water it still shows, by age. One law for
// the light, the view and the picture.
export const shapeGLSL=/* glsl */`
${stateGLSL}
uniform vec3 familyGain;   // visibility of hull, drive and crest spray
float radiusOf(int kind,vec4 c,float age){
  float seed=seedOf(c);
  if(kind==MIST)return c.x+.34*sqrt(age)+.034*age;
  if(kind==CREST)return c.x+(.22+.42*seed)*age;
  return c.x*(.75+.75*smoothstep(0.,.07,age))+(familyOf(c)==1?.065+.10*seed:.085+.12*seed)*pow(age,.8);
}
// A sheet is clear water at first. Its cross section grows as it shatters.
float areaOf(int kind,vec4 c,float age){
  float rest=age/c.z,area=c.y*familyGain[familyOf(c)];
  if(kind==MIST)return area*smoothstep(0.,.45,age)*(1.-smoothstep(.40,1.,rest));
  if(kind==CREST)return area*smoothstep(0.,.05,age)*(1.-smoothstep(.45,1.,rest));
  return area*mix(.05,1.,familyOf(c)==1?smoothstep(.01,.09,age):smoothstep(.015,.17,age))*(1.-smoothstep(.82,1.,rest));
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

// The sun map keeps moments of the water along each ray: how much, how deep on
// average and how spread out. Depth is measured from the upright plane through
// the track, in units of the plume's width, so a thin curtain is resolved as
// well as a broad cloud. One target, any thickness.
export const sunGLSL=/* glsl */`
uniform sampler2D sunMap;
uniform vec3 plumeOrigin;
uniform vec4 sunAxis[3];   // axis / extent, offset
uniform vec3 sunScale;     // extent of the map along both axes and unit of depth, m
uniform mat4 worldToHull;
uniform vec3 hullLow,hullHigh,sunInHull; // box of the boat in its own frame
vec3 sunPlace(vec3 p){
  vec4 q=vec4(p-plumeOrigin,1.);
  return vec3(dot(q,sunAxis[0]),dot(q,sunAxis[1]),dot(q,sunAxis[2]));
}
// Spray between the sun and p, and along the whole ray.
vec2 sunDepth(vec3 p){
  vec3 s=sunPlace(p);
  // Spray beyond the border of the map is missing in it. Fade out before.
  vec2 edge=smoothstep(.5,.43,abs(s.xy-.5));
  float inside=edge.x*edge.y;
  if(inside<=0.)return vec2(0.);
  vec4 m=textureLod(sunMap,s.xy,0.);
  if(m.r<1e-4)return vec2(0.);
  float mean=m.g/m.r,spread=sqrt(max(m.b/m.r-mean*mean,.0004));
  // Water spread evenly over a slab has a half width of 1.73 deviations.
  float before=smoothstep(-1.9,1.9,(s.z-mean)/spread);
  return inside*m.r*vec2(before,1.);
}
// Thick spray is lit like a surface. Its sunny side lies where the water of a
// ray begins, and the slope of that surface shows folds and columns even with
// the sun behind the camera. 1 faces the sun, 0 is parallel to its rays.
float frontOf(vec2 at,float own){
  vec4 m=textureLod(sunMap,at,0.);
  if(m.r<.12)return own;
  float mean=m.g/m.r;
  return mean-1.6*sqrt(max(m.b/m.r-mean*mean,.0004));
}
float sunFacing(vec3 p){
  vec2 at=sunPlace(p).xy,stepM=vec2(.34),d=stepM/sunScale.xy;
  float own=frontOf(at,1e3);
  if(own>900.)return 1.;
  vec2 slope=vec2(frontOf(at+vec2(d.x,0.),own)-frontOf(at-vec2(d.x,0.),own),
                  frontOf(at+vec2(0.,d.y),own)-frontOf(at-vec2(0.,d.y),own))*sunScale.z/(2.*stepM);
  return inversesqrt(1.+dot(slope,slope));
}
${sunFieldGLSL}
// Length of the sun ray inside the boat, with a soft edge. 1 is open sun.
float hullLight(vec3 p){
  vec3 q=(worldToHull*vec4(p,1.)).xyz,inv=1./mix(vec3(-1.),vec3(1.),step(0.,sunInHull))/max(abs(sunInHull),vec3(1e-4));
  vec3 a=(hullLow-q)*inv,b=(hullHigh-q)*inv,lo=min(a,b),hi=max(a,b);
  float chord=min(hi.x,min(hi.y,hi.z))-max(0.,max(lo.x,max(lo.y,lo.z)));
  return (1.-.86*smoothstep(0.,.9,chord))*sunOpen(p);
}`;

export const viewGLSL=/* glsl */`
${layerGLSL}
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
vec2 sprayGlow(vec3 ray,vec2 depth,float bulk,float open,float facing){
  float mu=dot(ray,sunDir);
  // Thin spray shows single scattering: dim with the sun behind you, a glow
  // against it. In thick spray light bounces from drop to drop and comes out
  // white on every side, with a slow fall towards the shaded side.
  float thick=1.-exp(-.50*max(depth.y,.6*bulk));
  float deep=depth.x;
  float once=3.14159*dropPhase(mu)*exp(-.85*deep);
  float often=thick*(1.70-.20*mu)*mix(1.,.22+.78*facing,.85*thick)/(1.+1.15*deep+.22*deep*deep);
  float dome=mix(1.,.42+.58*exp(-.30*deep),thick)*(.72+.28*open);
  return vec2((once+often)*open,dome);
}`;

// Depth of the scene as a distance along the view axis.
export const sceneGLSL=/* glsl */`
${depthGLSL}
uniform highp sampler2D sceneDepth;
uniform vec4 unproject;    // elements 10, 11, 14, 15 of the inverse projection
float sceneDistance(ivec2 at){
  float z=clipDepth(texelFetch(sceneDepth,at,0).r);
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
uniform vec2 sunTexels;    // m per texel along both axes
uniform vec2 sunExtent;    // m
out vec2 spot;
flat out vec3 moments;
void main(){
  vec4 a,b,c,d;int kind;
  gl_Position=offscreen;
  if(!parcelAt(gl_VertexID>>2,a,b,c,d,kind)||kind==DROP)return;
  // Old mist and spindrift are too thin to shade anything.
  if(kind==CREST||(kind==MIST&&a.w>2.5))return;
  float area=areaOf(kind,c,a.w);
  vec3 s=sunPlace(a.xyz);
  if(area<1e-6||any(greaterThan(abs(s.xy-.5),vec2(.55))))return;
  float h=max(1.3*radiusOf(kind,c,a.w),1.3*max(sunTexels.x,sunTexels.y)),z=clamp(s.z,-3.,3.);
  spot=vec2(gl_VertexID&1,(gl_VertexID>>1)&1)*2.-1.;
  moments=.95493*area/(h*h)*vec3(1.,z,z*z);
  gl_Position=vec4(2.*s.xy-1.+2.*spot*h/sunExtent,0.,1.);
}`;
const sunFragment=/* glsl */`
layout(location=0) out vec4 layer;
in vec2 spot;
flat in vec3 moments;
void main(){
  float r=1.-dot(spot,spot);
  if(r<=0.)discard;
  layer=vec4(moments*(r*r),0.);
}`;

const eyeVertex=/* glsl */`
${shapeGLSL}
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
  // deep: the card can add up and filter 32 bit floats.
  constructor(state,deep=false){
    const U=value=>({value});
    this.sun=new T.WebGLRenderTarget(1024,512,{type:deep?T.FloatType:T.HalfFloatType,format:T.RGBAFormat,
      minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:false,generateMipmaps:false});
    this.sun.texture.name='Spray towards the sun';
    this.eye=layerTarget('Spray towards the eye',2,2);
    this.uniforms={sunMap:U(this.sun.texture),
      sunScale:U(new T.Vector3(1,1,1)),worldToHull:U(new T.Matrix4()),hullLow:U(new T.Vector3()),hullHigh:U(new T.Vector3()),sunInHull:U(new T.Vector3(0,1,0)),
      plumeOrigin:U(new T.Vector3()),sunAxis:U([new T.Vector4(),new T.Vector4(),new T.Vector4()]),
      viewNear:U(this.eye.textures[0]),viewFar:U(this.eye.textures[1]),viewRange:U(new T.Vector2(0,1)),
      thinning:U(new T.Vector3(0,1,0)),familyGain:U(new T.Vector3(1,1,1))};
    const own={...state,...this.uniforms,sunTexels:U(new T.Vector2()),sunExtent:U(new T.Vector2()),viewHeight:U(1)};
    this.own=own;
    const mesh=(name,vertexShader,fragmentShader)=>{
      const m=new T.Mesh(new T.BufferGeometry(),new T.ShaderMaterial({name,vertexShader,fragmentShader,uniforms:own,glslVersion:T.GLSL3,...additive}));
      m.frustumCulled=false;
      return m;
    };
    this.sunPass=mesh('Spray towards the sun',sunVertex,sunFragment);
    this.eyePass=mesh('Spray towards the eye',thinGLSL+eyeVertex,splatFragment);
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
    for(const k of [0,1]){
      // No finer than 8 cm per texel. Small plumes would only cost more.
      const least=.08*(k?this.sun.height:this.sun.width),more=Math.max(0,least-(hi[k]-lo[k]))/2;
      lo[k]-=more;hi[k]+=more;
      const axis=this.axis[k],span=hi[k]-lo[k];
      own.sunAxis.value[k].set(axis.x/span,axis.y/span,axis.z/span,-lo[k]/span);
    }
    // Depth from the upright plane through the track. Its normal is level. A
    // sun that shines along the track never meets the plane, so stay away.
    const nx=-heading.y,nz=heading.x,dot=axis=>axis.x*nx+axis.z*nz;
    const facing=dot(w),steep=(facing<0?-1:1)*Math.max(.35,Math.abs(facing)),width=Math.max(3,box.side);
    const q=this.point.copy(w).addScaledVector(u,dot(u)/steep).addScaledVector(v,dot(v)/steep);
    own.sunAxis.value[2].set(q.x/width,q.y/width,q.z/width,0);
    own.sunScale.value.set(hi[0]-lo[0],hi[1]-lo[1],width);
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
