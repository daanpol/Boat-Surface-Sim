import * as T from 'three';
import {skyGLSL} from './atmosphere.js';
import {cloudLight} from './cloud-light.js';
import {weatherSky} from './weather.js';

// Image based light from the sky that is actually overhead. The marine sky
// with its clouds, sun halo and rain is captured into a cube, the sea below
// the horizon included, and prefiltered into the layout that three expects
// for a PMREM. The sun disc stays out: the directional light carries it.
//
// The work is one small draw per frame. A full refresh takes one cycle of
// faces and roughness levels, about a third of a second. A cut (a new hour, a
// pause, another formation) refreshes everything at once.

// Everything the sky functions read. Shared by every pass that shades a ray
// that leaves for the sky.
export const skyLightGLSL=/* glsl */`
uniform vec3 sun, keyDir, keyRGB;
uniform float time, day, dusk, wind, night;
uniform vec2 windDir;
${skyGLSL}
${cloudLight}
${weatherSky}
// Radiance of the open sky without the sun disc.
vec3 openSky(vec3 ray,float lod){
  vec3 c=skyColor(ray);
  if(hasClouds&&!clearSky)c=withClouds(c,ray,lod);
  return weatherLight(c,ray,lod);
}
`;
export const skyUniforms=['sun','keyDir','keyRGB','time','day','dusk','wind','night','windDir','skyRadiance','solarBeam',
  'hasClouds','clearSky','cloudDeck','cloudLayer','foamMap','cloudCover','cloudDetail','cloudEye','eagleDome','eagleOrigin',
  'cloudPrevious','cloudBlend','cloudAir','rainRate','overcast','flash','boltMap','strike'];

const size=256,levels=Math.log2(size);
const width=3*size,height=4*size;
// Roughness that three assigns to each level, finest first. The last level
// serves both diffuse light and fully rough reflections: store the exact
// cosine average there.
const roughness=[.0539,.0762,.1078,.1524,.2155,.305,.4,.5333,.6667,.8,1];

const triangle='varying vec2 cell;void main(){cell=.5+.5*position.xy;gl_Position=vec4(position.xy,0.,1.);}';

const capture=/* glsl */`
varying vec2 cell;
uniform int face;
uniform vec3 seaBody,sunLight;
uniform float seaSlope;
${skyLightGLSL}
vec3 cubeRay(vec2 p){
  if(face==0)return vec3(1.,-p.y,-p.x);
  if(face==1)return vec3(-1.,-p.y,p.x);
  if(face==2)return vec3(p.x,1.,p.y);
  if(face==3)return vec3(p.x,-1.,-p.y);
  if(face==4)return vec3(p.x,-p.y,1.);
  return vec3(-p.x,-p.y,-1.);
}
// The sea as a hull sees it from close by: mean reflection of a rough
// surface, light leaving the water and the sun glitter of Cox and Munk.
vec3 seaBelow(vec3 ray){
  float mu=max(.004,-ray.y),spread=sqrt(seaSlope);
  float facing=sqrt(mu*mu+.55*seaSlope);
  float f=.02+.98*pow(1.-min(1.,facing),5.);
  f=f/(1.+1.6*spread*f*(1.-mu));
  vec3 up=normalize(vec3(ray.x,mu+.75*spread,ray.z));
  vec3 colour=mix(seaBody,openSky(up,3.2),f);
  vec3 h=normalize(sun-ray);
  float tan2=(1.-h.y*h.y)/max(1.e-4,h.y*h.y);
  float lobe=exp(-tan2/seaSlope)/(3.141593*seaSlope*pow(max(.05,h.y),4.));
  float fresnel=.02+.98*pow(1.-clamp(dot(h,sun),0.,1.),5.);
  float glitter=fresnel*lobe/(4.*max(.06,mu));
  return colour+sunLight*min(glitter,2.4)*smoothstep(0.,.05,sun.y);
}
void main(){
  vec3 ray=normalize(cubeRay(2.*cell-1.));
  vec3 above=openSky(normalize(vec3(ray.x,max(ray.y,.0015),ray.z)),1.);
  vec3 colour=above;
  if(ray.y<.006)colour=mix(seaBelow(ray),above,smoothstep(-.006,.006,ray.y));
  gl_FragColor=vec4(clamp(colour,0.,120.),1.);
}`;

// Filtered importance sampling from the mips of the captured cube.
const prefilter=/* glsl */`
uniform samplerCube source;
uniform vec3 tile; // lower left corner and face size in texels
uniform float rough;
uniform int count;
vec3 faceRay(vec2 p,int face){
  if(face==0)return vec3(1.,p.y,p.x);
  if(face==1)return vec3(-p.x,1.,-p.y);
  if(face==2)return vec3(-p.x,p.y,1.);
  if(face==3)return vec3(-1.,p.y,-p.x);
  if(face==4)return vec3(-p.x,-1.,p.y);
  return vec3(p.x,p.y,-1.);
}
void main(){
  vec2 p=gl_FragCoord.xy-tile.xy;
  vec2 which=floor(p/tile.z);
  vec2 uv=(p-which*tile.z-1.)/(tile.z-2.);
  vec3 n=normalize(faceRay(2.*uv-1.,int(which.x+3.*which.y)));
  if(rough<.06){gl_FragColor=vec4(textureLod(source,n,0.).rgb,1.);return;}
  vec3 side=normalize(cross(abs(n.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.),n)),up=cross(n,side);
  bool diffuse=rough>.99;
  float a=rough*rough,texel=12.566371/(6.*${size}.*${size}.);
  vec3 sum=vec3(0.);
  float total=0.;
  for(int i=0;i<256;i++){
    if(i>=count)break;
    float u=(float(i)+.5)/float(count),phi=6.2831853*fract(float(i)*.61803399);
    vec3 ray;
    float weight=1.,pdf;
    if(diffuse){
      float r=sqrt(u);
      ray=side*(r*cos(phi))+up*(r*sin(phi))+n*sqrt(1.-u);
      pdf=sqrt(1.-u)*.31830989;
    }else{
      float c2=(1.-u)/(1.+(a*a-1.)*u),c=sqrt(c2),s=sqrt(1.-c2);
      vec3 h=side*(s*cos(phi))+up*(s*sin(phi))+n*c;
      ray=2.*c*h-n;
      weight=dot(n,ray);
      if(weight<=0.)continue;
      float d=c2*(a*a-1.)+1.;
      pdf=a*a/(3.141593*d*d)*.25;
    }
    float lod=.5*log2(1./(float(count)*max(pdf,1.e-5)*texel))+.7;
    sum+=weight*textureLod(source,ray,clamp(lod,0.,${levels}.)).rgb;
    total+=weight;
  }
  gl_FragColor=vec4(sum/max(total,1.e-4),1.);
}`;

const pass=(name,fragmentShader,uniforms)=>new T.ShaderMaterial({name,uniforms,fragmentShader,vertexShader:triangle,
  depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false});

// Where level n lives in the packed target.
function tile(level){
  const face=Math.max(16,size>>level),extra=Math.max(0,level-(levels-4));
  return [extra*48,4*(size-face),face];
}

export class SkyProbe{
  constructor(sea){
    this.sea=sea;
    this.cube=new T.WebGLCubeRenderTarget(size,{type:T.HalfFloatType,generateMipmaps:true,
      minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,colorSpace:T.LinearSRGBColorSpace,depthBuffer:false});
    this.cube.texture.name='Captured sky';
    this.target=new T.WebGLRenderTarget(width,height,{type:T.HalfFloatType,minFilter:T.LinearFilter,magFilter:T.LinearFilter,
      generateMipmaps:false,colorSpace:T.LinearSRGBColorSpace,depthBuffer:false});
    this.target.texture.name='Sky light';
    this.target.texture.mapping=T.CubeUVReflectionMapping;
    this.target.scissorTest=true;
    const U=value=>({value}),shared={};
    for(const key of skyUniforms)shared[key]=sea.uniforms[key];
    this.capture=pass('Sky capture',capture,{...shared,face:U(0),seaBody:U(new T.Vector3()),sunLight:U(new T.Vector3()),seaSlope:U(.02)});
    this.filter=pass('Sky light filter',prefilter,{source:U(this.cube.texture),tile:U(new T.Vector3()),rough:U(0),count:U(32)});
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    this.screen=new T.Mesh(geometry,this.capture);
    this.screen.frustumCulled=false;
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    this.step=0;this.steps=6+roughness.length;
  }
  get texture(){return this.target.texture}
  _run(renderer,step){
    if(step<6){
      // Build the mips once, after the last face.
      this.cube.texture.generateMipmaps=step===5;
      this.screen.material=this.capture;
      this.capture.uniforms.face.value=step;
      renderer.setRenderTarget(this.cube,step);
    }else{
      const level=step-6,[x,y,face]=tile(level),u=this.filter.uniforms;
      this.screen.material=this.filter;
      u.tile.value.set(x,y,face);
      u.rough.value=roughness[level];
      u.count.value=level===0?1:level<4?32:level<roughness.length-1?96:160;
      this.target.viewport.set(x,y,3*face,2*face);
      this.target.scissor.copy(this.target.viewport);
      renderer.setRenderTarget(this.target);
    }
    renderer.render(this.screen,this.camera);
  }
  // sunLight: irradiance of the sun at normal incidence. body: radiance that
  // leaves the water. key: anything whose change must show at once.
  update(renderer,{sunLight,body,slope,key,paused}){
    const u=this.capture.uniforms;
    u.sunLight.value.copy(sunLight);u.seaBody.value.copy(body);u.seaSlope.value=slope;
    const cut=this.key!==key||(paused&&!this.held);
    this.key=key;this.held=paused;
    if(paused&&!cut)return;
    const old=renderer.getRenderTarget(),clear=renderer.autoClear;
    renderer.autoClear=false;
    try{
      if(cut){
        for(let i=0;i<this.steps;i++)this._run(renderer,i);
        this.step=0;
      }else{
        this._run(renderer,this.step);
        this.step=(this.step+1)%this.steps;
      }
    }finally{renderer.autoClear=clear;renderer.setRenderTarget(old)}
  }
  dispose(){
    this.cube.dispose();this.target.dispose();
    this.capture.dispose();this.filter.dispose();this.screen.geometry.dispose();
  }
}

// Defines that <cube_uv_reflection_fragment> needs in a custom shader.
export function probeDefines(texture){
  const h=texture.image.height,max=Math.log2(h)-2;
  return {ENVMAP_TYPE_CUBE_UV:1,CUBEUV_TEXEL_WIDTH:1/(3*Math.max(2**max,112)),CUBEUV_TEXEL_HEIGHT:1/h,CUBEUV_MAX_MIP:max.toFixed(1)};
}
