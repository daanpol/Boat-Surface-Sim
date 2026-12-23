import {bankGLSL} from './sandbanks.js';
import {windFrameGLSL} from './water-surface.js';
import {colourTarget} from './cinema.js';
import * as T from 'three';
import {depthGLSL} from './scene-depth.js';

// Depth-resolved water-column lighting. Use the actual scene depth so a hull
// passing the lens stays crisp while objects across the basin lose contrast.
// A camera below the free surface sees a second, inverted mirror at the
// interface. The Snell cone and mirror are shaded in water-light.js.
const vertex=/* glsl */`
varying vec2 screen;
void main(){
  screen=uv;
  gl_Position=vec4(position.xy,0.,1.);
}`;
const fragment=/* glsl */`
${depthGLSL}
varying vec2 screen;
uniform sampler2D frame,depthMap,foamMap;
uniform mat4 invProject,eyeToWorld;
uniform vec3 sun,keyDir,sunPower,skyPower,extinction;
uniform float time,day,eyeDepth,mirrorLevel,flash,overcast,waterIOR;
uniform vec2 anchor;
${windFrameGLSL}
${bankGLSL}
void main(){
  float stored=texture2D(depthMap,screen).x,depth=1.-nearness(stored);
  vec4 hit=invProject*vec4(screen*2.-1.,clipDepth(stored),1.);
  vec3 ray=normalize(mat3(eyeToWorld)*hit.xyz);
  float path=depth>.999999?110.:min(110.,length(hit.xyz)/max(.000001,hit.w));
  vec3 origin=eyeToWorld[3].xyz;
  bool isBed=false;
  if(shallows>0.){
    float floorHit=traceBed(origin,ray,path,0.);
    if(floorHit<path){
      isBed=true;
      path=floorHit;
    }
  }
  vec3 point=origin+ray*path;
  vec3 sunlight=sunInWater();
  vec2 project=sunlight.xz/max(.2,sunlight.y);
  float direct=day*smoothstep(.01,.64,sun.y)*(1.-.86*overcast);
  float down=max(.0,mirrorLevel-point.y);
  float viewUp=smoothstep(-.42,.78,ray.y);
  float trans=exp(-.060*(eyeDepth+max(0.,-ray.y)*min(path,24.)*.8));
  // Integrate small variations in incident light down the view ray,
  // stopping at the first visible surface. Motion is in world coordinates.
  float veil=0.;
  float segment=min(23.,path);
  for(int j=0;j<5;j++){
    vec3 loc=origin+ray*((float(j)+.5)*.2*segment);
    vec2 patchUV=loc.xz+(mirrorLevel-loc.y)*project;
    vec2 light=textureLod(foamMap,.022*patchUV+time*vec2(.002,-.0017),2.).rb;
    veil+=.2*max(.0,.65*light.x+.35*light.y-.35);
  }
  float forward=pow(max(0.,dot(ray,sunlight)),5.);
  // Light that is left at the depth of the lens, scattered once more towards
  // it. Looking up there is more of it, and more again around the sun.
  vec3 skyIn=skyPower,sunIn=sunPower*max(0.,keyDir.y);
  pickWater(origin.xz);
  vec3 dim=dimming;
  vec3 here=(sunIn+skyIn)*exp(-dim*eyeDepth);
  vec3 fog=here*(upward*(1.2+7.*viewUp)+.012*viewUp*exp(-3.*dim));
  fog+=sunIn*exp(-dim*eyeDepth*1.3)*(.004+.05*veil)*(.10+.90*viewUp+1.8*forward)*direct*exp(-2.*dim);
  vec4 raw=texture2D(frame,screen);
  vec3 rgb;
  float pixelWidth=max(.001,2.*path*invProject[1].y/float(textureSize(frame,0).y));
  vec3 normal=cross(dFdx(point),dFdy(point));
  float mu=max(.0,dot(normal,sunlight)/max(.0000001,length(normal)));
  if(isBed){
    rgb=bedRadiance(point,pixelWidth,sunIn*.96,skyIn*.93);
  }else{
    rgb=raw.rgb*exp(-down*vec3(.14,.059,.038));
    if(depth<.999999 && direct*mu>.0001 && down>.01){
      float sunPath=max(0.,-point.y)/max(.2,sunlight.y);
      vec2 entry=point.xz+sunPath*sunlight.xz;
      float focus=focusedLight(entry,sunPath,pixelWidth/max(.35,mu));
      rgb*=1.+(focus-1.)*direct*mu*hullSun(entry,sunPath)*vec3(.42,.53,.56);
    }
  }
  vec3 light=depth>.999999&&!isBed?vec3(0.):exp(-extinction*path);
  vec3 result=mix(fog,rgb,light);
  gl_FragColor=vec4(result,depth<1.?raw.a:0.);
  #include <colorspace_fragment>
}`;

export class WaterColumn{
  constructor(shared,format){
    const uniforms={};
    for(const k of ['anchor','windDir','bandGain','bandOrigin','crossRipples','crossTurn','seaWaves','bandSpan','bandTurn','islandsOn','hullMask','hullRect','lensActivity','causticGain','sun','bedMap','bedKind','bedMud','bedRect','bankDepth','waterIOR','extinction',
      'seaAbsorb','seaScatter','seaBody','inshoreAbsorb','inshoreScatter','inshoreBody','sunPower','skyPower','shallows','flash','overcast','foamMap','keyDir','time','day','eyeDepth','mirrorLevel'])
      uniforms[k]=shared[k];
    this.target=colourTarget(1,1,format,true);
    this.size=new T.Vector2();
    Object.assign(uniforms,{
      frame:{value:this.target.texture},depthMap:{value:this.target.depthTexture},
      invProject:{value:new T.Matrix4()},eyeToWorld:{value:new T.Matrix4()}
    });
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    this.screen=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      name:'Underwater light',uniforms,vertexShader:vertex,fragmentShader:fragment,
      depthWrite:false,depthTest:false,toneMapped:false
    }));
    this.screen.frustumCulled=false;
  }
  render(renderer,scene,camera,sky){
    const sceneTarget=renderer.getRenderTarget();
    if(sceneTarget)this.size.set(sceneTarget.width,sceneTarget.height);
    else renderer.getDrawingBufferSize(this.size);
    const samples=sceneTarget?.samples??0;
    if(samples!==this.target.samples){this.target.dispose();this.target.samples=samples}
    this.target.setSize(this.size.x,this.size.y);
    const u=this.screen.material.uniforms;
    u.invProject.value.copy(camera.projectionMatrixInverse);
    u.eyeToWorld.value.copy(camera.matrixWorld);
    const previous=renderer.getRenderTarget(),visible=sky.visible;
    try{
      sky.visible=false;
      renderer.setRenderTarget(this.target);
      renderer.render(scene,camera);
    }finally{
      sky.visible=visible;
      renderer.setRenderTarget(previous);
    }
    renderer.render(this.screen,this.camera);
  }
  dispose(){
    this.target.dispose();
    this.screen.material.dispose();
    this.screen.geometry.dispose();
  }
}
