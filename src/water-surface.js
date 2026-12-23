import {swellGLSL} from './crest-shape.js';
import {waveMapGLSL} from './gpu-water.js';
import {gridGLSL} from './water-mesh.js';
import {bedGLSL} from './sandbanks.js';
import {sunVisibility} from './sun-mask.js';

// Waves on a shoal cannot grow beyond this share of the depth. Applies to the
// significant height, not to each crest as though it were a breaker of its own.
export const breaker=.60;

// Both stages of the surface read these. Material coordinates are the places
// where the water would rest. They are kept relative to an anchor near the eye,
// because a phone number of metres leaves no digits for a ripple.
export const windFrameGLSL=/* glsl */`
uniform vec2 windDir;
uniform vec4 bandGain;
uniform vec2 bandOrigin[8];
uniform float crossRipples,crossTurn;
vec2 toWind(vec2 p){return vec2(dot(p,windDir),windDir.x*p.y-windDir.y*p.x);}
vec2 fromWind(vec2 w){return windDir*w.x+vec2(-windDir.y,windDir.x)*w.y;}
${waveMapGLSL}`;

export const waterVertex=(count,waveworks)=>/* glsl */`
#include <common>
#ifdef KEEL_WATER_SHADOWS
#include <shadowmap_pars_vertex>
#ifdef KEEL_WATER_RAYS
// The cloud transmission varies over tens of metres. Sample it here to
// keep the water fragment shader within the 16-sampler WebGL 2 minimum.
uniform vec3 sun;
varying float vertexSun;
${sunVisibility}
#endif
#endif
uniform float localHs,waveReach,mirrorLevel;
uniform vec4 hullZone,hostRect,responseRect;
uniform bool inspectMode;
uniform float responseScale;
uniform sampler2D hostMap,responseMap;
uniform mat4 mirrorVP;
varying vec2 localXZ,materialXZ,rippleXZ,foamVelocity,hullSlope;
varying vec4 resolvedSwell,reprojection,cameraClip;
varying float swellGain,waterSpeed;
varying vec3 hullWave,world,waveN;
${waveworks?.shader??''}
${gridGLSL}
${swellGLSL(count)}
${bedGLSL}
${windFrameGLSL}

// The metre-long part of the wind sea also shapes the silhouette. Read the
// height at a mip level with about two texels per quad.
float windLift(vec2 q){
  float texels=float(textureSize(seaWaves,0).x),sum=0.;
  for(int i=0;i<2;i++){
    if(bandGain[i]==0.)continue;
    float lod=max(0.,log2(meshPitch*texels*bandSpan[i])+.6);
    mat2 a=turnAway(bandTurn[i])*bandSpan[i],b=turnAway(bandTurn[i]+crossTurn)*bandSpan[i];
    float h=textureLod(seaWaves,vec3(a*q+bandOrigin[i],float(i)),lod).b;
    if(crossRipples>0.)h=(h+crossRipples*.8*textureLod(seaWaves,vec3(b*q+bandOrigin[i+4],float(i)),lod).b)
                         *inversesqrt(1.+.64*crossRipples*crossRipples);
    sum+=bandGain[i]*h;
  }
  return sum;
}
vec4 cellCorners(sampler2D map,ivec2 a){
  return vec4(texelFetch(map,a,0).r,texelFetch(map,a+ivec2(1,0),0).r,
              texelFetch(map,a+ivec2(0,1),0).r,texelFetch(map,a+ivec2(1,1),0).r);
}
float bilinear(vec4 c,vec2 t){return mix(mix(c.x,c.y,t.x),mix(c.z,c.w,t.x),t.y);}

void main(){
  vec2 p=seaGrid();
  localXZ=p;
  materialXZ=p+anchor;
  float range=min(length(materialXZ-hullZone.xy),length(materialXZ-cameraPosition.xz));
  Swell w=sumSwell(materialXZ,max(0.,meshPitch-.16));
  vec3 s=worldSlope(w);
  p+=w.offset;
  vec2 at=p+anchor,slope=s.xy;
  // Sheltered water behind a shoal takes only a share of the incoming sea.
  float share=seaShare(at),eta=w.height,squeeze=s.z;
  // Ripples and foam ride on the water, which moves less there as well.
  rippleXZ=p-share*w.offset;
  waterSpeed=w.rise;
  foamVelocity=share*w.flow;
  #ifdef KEEL_WAVEWORKS
    wwSurface(at,max(0.,meshPitch-.16),eta,slope,squeeze,waterSpeed);
  #endif
  // The representative spectrum can reach a shallower shoal or dry beach.
  // Sample the bed at the displaced position, as in the inverse query.
  float depth=max(0.,seaDepth(at,range));
  swellGain=share*min(1.,${breaker.toFixed(2)}*depth/max(.000001,localHs*share));
  if(!inspectMode)swellGain*=mix(1.,waveReach,smoothstep(42.,160.,range));
  slope*=swellGain;squeeze*=swellGain;eta*=swellGain;waterSpeed*=swellGain;
  float blend=0.;
  if(hostRect.z>0.){
    vec2 uv=(at-hostRect.xy)/hostRect.z+.5;
    blend=smoothstep(0.,.08,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)));
    if(blend>0.){
      vec2 f=uv*(hostRect.w-1.),t=fract(f);
      vec4 c=cellCorners(hostMap,ivec2(f));
      vec2 g=vec2(mix(c.y-c.x,c.w-c.z,t.y),mix(c.z-c.x,c.w-c.y,t.x))*(hostRect.w-1.)/hostRect.z;
      waterSpeed*=1.-blend;
      eta=mix(eta,bilinear(c,t),blend);
      slope=mix(slope,g,blend);
      squeeze*=1.-blend;
    }
  }
  resolvedSwell=vec4(slope,squeeze,eta);
  // Keep the exact load surface along the hull. The boat rests on that.
  if(!inspectMode&&hostRect.z==0.&&meshPitch<14.)
    eta+=smoothstep(hullZone.z,hullZone.w,length(at-hullZone.xy))*min(1.,.5*depth)*windLift(toWind(rippleXZ));
  // Sample the same height correction as Ocean.sample, including X-ray.
  hullWave=vec3(0.);
  hullSlope=vec2(0.);
  if(responseRect.z>0.){
    vec2 cell=(at-responseRect.xy)/responseRect.z+.5*responseRect.w;
    if(all(greaterThanEqual(cell,vec2(0.)))&&all(lessThan(cell,vec2(responseRect.w-1.)))){
      ivec2 ij=ivec2(cell);
      vec2 t=fract(cell);
      vec4 c=cellCorners(responseMap,ij);
      float rise=bilinear(c,t);
      eta+=rise;
      // Interpolate central differences at the four cell corners. Keeping
      // the normals continuous avoids square highlights on the wake faces.
      if(all(greaterThanEqual(ij,ivec2(1)))&&all(lessThan(ij,ivec2(responseRect.w-2.)))){
        float l=mix(texelFetch(responseMap,ij+ivec2(-1,0),0).r,texelFetch(responseMap,ij+ivec2(-1,1),0).r,t.y);
        float r=mix(texelFetch(responseMap,ij+ivec2(2,0),0).r,texelFetch(responseMap,ij+ivec2(2,1),0).r,t.y);
        float f=mix(texelFetch(responseMap,ij+ivec2(0,-1),0).r,texelFetch(responseMap,ij+ivec2(1,-1),0).r,t.x);
        float k=mix(texelFetch(responseMap,ij+ivec2(0,2),0).r,texelFetch(responseMap,ij+ivec2(1,2),0).r,t.x);
        hullSlope=.5*vec2(mix(mix(c.y,c.w,t.y)-l,r-mix(c.x,c.z,t.y),t.x),
                          mix(mix(c.z,c.w,t.x)-f,k-mix(c.x,c.y,t.x),t.y))/responseRect.z;
      }
      // Foam and overlays depend on physical height, never the number
      // of samples in the patch. Gradients still use the real cell size.
      hullWave=vec3(rise/responseScale,length(hullSlope),rise);
    }
  }
  if(depth<1.e5)eta=mix(clamp(eta,-.95*depth,depth),eta,blend);
  world=vec3(at.x,eta,at.y);
  waveN=normalize(vec3(-slope.x-hullSlope.x,1.,-slope.y-hullSlope.y));
  #if defined(KEEL_WATER_SHADOWS) && defined(KEEL_WATER_RAYS)
    vertexSun=incidentSun(world-cameraPosition,cameraPosition.y);
  #endif
  #ifdef KEEL_WATER_SHADOWS
  vec4 worldPosition=vec4(world,1.);
  vec3 transformedNormal=mat3(viewMatrix)*waveN;
  #include <shadowmap_vertex>
  #endif
  reprojection=mirrorVP*vec4(at.x,mirrorLevel,at.y,1.);
  // Subtract the camera before anything is rounded.
  vec3 view=vec3(p+(anchor-cameraPosition.xz),eta-cameraPosition.y).xzy;
  gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*view,1.);
  cameraClip=gl_Position;
}
`;
