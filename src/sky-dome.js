import * as T from 'three';
import {skyLightGLSL} from './sky-probe.js';

// The visible sky. The same functions light the probe, the sea and the haze.
// Only this pass shows the discs of sun and moon and the stars.
const vertex=/* glsl */`
varying vec3 dir;
void main(){
  dir=position;
  gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;
  #ifdef USE_REVERSED_DEPTH_BUFFER
    gl_Position.z=0.;
  #endif
}`;
const fragment=/* glsl */`
varying vec3 dir;
uniform bool inspectMode;
uniform sampler2D detailMap;
${skyLightGLSL}
float cloudNoise(vec2 uv){return texture2D(detailMap,uv*(1./256.)).b;}
float cloudBank(vec2 p){
  const mat2 stepUV=mat2(1.76,-1.23,1.23,1.76);
  float density=.48*cloudNoise(p);p=stepUV*p+7.13;
  density+=.248*cloudNoise(p);p=stepUV*p+5.23;
  density+=.136*cloudNoise(p);p=stepUV*p+4.64;
  density+=.08*cloudNoise(p);p=stepUV*p+9.22;
  return density+.056*cloudNoise(p);
}
void main(){
  vec3 ray=normalize(dir);
  vec3 c=skyColor(ray);
  if(inspectMode){
    c=mix(vec3(.012,.036,.061),vec3(.001,.006,.02),smoothstep(-.05,.48,abs(ray.y)));
  }else{
    float sunDot=max(0.,dot(ray,sun));
    if(night>.001&&ray.y>0.){
      vec2 uv=ray.xz/(1.+ray.y)*480.;
      vec2 cell=floor(uv);
      float seed=fract(sin(dot(mod(cell,1000.),vec2(12.9898,78.233)))*43758.5453);
      float star=smoothstep(.991,1.,seed)*(1.-smoothstep(.0,.32,length(fract(uv)-.5)));
      c+=night*smoothstep(.0,.22,ray.y)*star*.75;
      float moonDot=max(0.,dot(ray,keyDir));
      c+=night*(.057*pow(moonDot,250.)+.91*smoothstep(.99987,.999903,moonDot))*vec3(.79,.85,1.);
    }
    // The disc is a quarter of a degree in radius and darker at its limb. It
    // is stored bright enough for the glare of the lens, far below the truth.
    float edge=max(.000001,.6*fwidth(sunDot)),away=clamp((1.-sunDot)/.000011,0.,1.);
    vec3 disc=solarBeam*(1800.*smoothstep(.999989-edge,.999989+edge,sunDot)*(1.-.42*away*away));
    // Coarse salt in the air: a corona of two or three degrees.
    float off=(1.-sunDot)*6500.;
    disc+=solarBeam*(2.6/pow(1.+off,1.35));
    float visible=1.;
    if(hasClouds&&!clearSky){
      c=traceClouds(c,ray,.0,visible);
    }else if(!clearSky&&ray.y>.001){
      vec2 uv=ray.xz*(2.5/(.065+ray.y))-time*windDir*wind*.0017;
      float f=cloudBank(uv);
      float a=smoothstep(.51,.68,f)*smoothstep(.008,.113,ray.y);
      vec3 cloud=mix(vec3(.019,.032,.069),vec3(.865,.923,.99),day);
      cloud=mix(cloud,vec3(.89,.37,.21)+vec3(.42,.2,.05)*sunDot,dusk*.8);
      cloud*=1.13-.42*smoothstep(.54,.77,f);
      c=mix(c,cloud,a*.75);
      visible=1.-a*.75;
    }
    c=weatherLight(c+disc*visible*visible*(1.-min(1.,1.3*overcast)),ray,0.);
  }
  gl_FragColor=vec4(c,0.);
  #include <colorspace_fragment>
}`;

export const skyMaterial=uniforms=>new T.ShaderMaterial({name:'Marine sky',uniforms,defines:{KEEL_SKY_VIEW:1},
  vertexShader:vertex,fragmentShader:fragment,side:T.BackSide,depthWrite:false,toneMapped:false});
