import * as T from 'three';
import {skyGLSL} from './atmosphere.js';
import {cloudLight} from './cloud-light.js';
import {sunVisibility} from './sun-mask.js';
import {weatherSky} from './weather.js';
import {ScreenPasses,screenMaterial} from './gpu-water.js';

// Everything that shines from above: clear sky, clouds, rain deck, lightning.
export const atmosphere=/* glsl */`
uniform vec3 sun, keyDir, keyRGB;
uniform float time, day, dusk, wind, night;
uniform vec2 windDir;
uniform bool inspectMode;
uniform sampler2D detailMap;
`+skyGLSL+cloudLight+sunVisibility+weatherSky;

// The whole sky in one small picture for the reflections. Its rows crowd at
// the horizon, where a low camera sees nearly all of its reflected light. The
// mip chain holds the blurred versions for rough water. The sun is not in it,
// the shader adds the glitter with its real size. Alpha is the clear share of
// the clouds.
const fragment=/* glsl */`
in vec2 uv0;
out vec4 light;
${atmosphere}
void main(){
  float a=6.28318530718*(uv0.x-.5),y=uv0.y*uv0.y,r=sqrt(max(0.,1.-y*y));
  vec3 ray=vec3(r*sin(a),max(y,.0004),r*cos(a));
  float open=1.;
  vec3 c=skyColor(ray);
  if(hasClouds&&!clearSky)c=traceClouds(c,ray,1.2,open);
  light=vec4(min(weatherLight(c,ray,1.),vec3(24.)),open);
}`;
export class SkyMirror{
  constructor(shared,hardware){
    this.target=new T.WebGLRenderTarget(hardware?1024:512,hardware?256:128,{type:T.HalfFloatType,
      wrapS:T.RepeatWrapping,minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,
      generateMipmaps:true,depthBuffer:false,anisotropy:16});
    this.target.texture.name='Sky for reflections';
    this.material=screenMaterial('Sky for reflections',fragment,shared);
  }
  render(renderer){
    this.passes??=new ScreenPasses(renderer);
    this.passes.batch(()=>this.passes.draw(this.material,this.target));
  }
  dispose(){this.passes?.dispose();this.target.dispose();this.material.dispose()}
}

export const skyMirrorGLSL=/* glsl */`
uniform sampler2D skyMirror;
// Mean light from a patch of sky. The ripples open the reflected ray by the
// given standard deviations in elevation and in azimuth, both in radians.
vec4 skyPatch(vec3 ray,float rise,float turn){
  float y=clamp(ray.y,0.,1.),e=asin(y);
  float high=sqrt(sin(min(1.5707,e+rise))),low=sqrt(sin(max(0.,e-rise)));
  return textureGrad(skyMirror,vec2(atan(ray.x,ray.z)*.15915494+.5,.5*(high+low)),
    vec2(.3183*turn/max(.08,sqrt(1.-y*y)),0.),vec2(0.,high-low));
}
`;
