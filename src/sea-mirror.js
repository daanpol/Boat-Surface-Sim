import * as T from 'three';
import {skyGLSL,airGLSL,airlightGLSL} from './atmosphere.js';
import {depthGLSL,matchDepth} from './scene-depth.js';
import {ScreenPasses,screenMaterial} from './gpu-water.js';
import {renderPlanar,mirrorScale,mirrorProjection} from './ray-reflections.js';
import {colourTarget} from './targets.js';

// What stands above the water, as the water sees it. A camera under the surface
// draws the scene once. A second, small pass adds the haze between the water
// and each object and notes how far away it is. Both land in one picture with
// mips: the surface blurs it by the waves it cannot resolve, and bends the
// image of a hull next to it less than that of a far shore.
const fragment=/* glsl */`
in vec2 uv0;
out highp vec4 seen;
uniform sampler2D scene,sceneDepth;
uniform mat4 unproject;
uniform vec3 mirrorEye;
uniform float mirrorLevel;
uniform int layer;
${depthGLSL}
#ifdef HAZE
uniform vec3 sun;
${skyGLSL}
${airGLSL}
${airlightGLSL}
#endif
void main(){
  vec4 c=texture(scene,uv0);
  float z=texture(sceneDepth,uv0).x;
  if(c.a<.004||nearness(z)<=0.){seen=vec4(0.);return;}
  vec4 h=unproject*vec4(uv0*2.-1.,clipDepth(z),1.);
  vec3 at=h.xyz/h.w,ray=at-mirrorEye;
  vec3 water=mirrorEye+ray*clamp((mirrorLevel-mirrorEye.y)/max(1e-3,ray.y),0.,1.);
  if(layer==1){seen=vec4(c.a/(1.+distance(at,water)),c.a,0.,1.);return;}
  vec3 light=c.rgb/c.a;
  #ifdef HAZE
    light=airlight(light,water,at);
  #endif
  seen=vec4(min(light,vec3(60.))*c.a,c.a);
}`;

const highest=140;
export class SeaMirror{
  constructor(uniforms,format,renderer){
    this.uniforms=uniforms;this.format=format;
    this.camera=new T.PerspectiveCamera();
    // Layer 3 holds cheap stand-ins that only the water sees.
    this.camera.layers.enable(3);
    matchDepth(renderer,this.camera);
    this.plane=new T.Plane();this.clip=new T.Vector4();this.corner=new T.Vector4();
    this.look=new T.Vector3();this.clearColour=new T.Color();
    this.width=1;this.height=1;
  }
  setWidth(width){
    this.width=Math.ceil(width*mirrorScale);this.height=Math.ceil(width*.625*mirrorScale);
    this.target?.setSize(this.width,this.height);
    if(this.picture){this.picture.setSize(this.width,this.height,2);this.allocated=false}
  }
  _create(){
    const {width:w,height:h}=this;
    this.target=colourTarget(w,h,this.format,true);
    this.target.texture.name='Mirrored scene';
    this.picture=new T.WebGLArrayRenderTarget(w,h,2,{type:this.format.type,format:T.RGBAFormat,depthBuffer:false,
      minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,generateMipmaps:true,anisotropy:16});
    this.picture.texture.name='Mirror of the sea';
    const u=this.uniforms;
    u.mirrorMap.value=this.picture.texture;
    this.material=screenMaterial('Mirror of the sea',fragment,{...u,scene:{value:this.target.texture},
      sceneDepth:{value:this.target.depthTexture},unproject:{value:new T.Matrix4()},mirrorEye:{value:this.camera.position},layer:{value:0}},
      u.airMedium?{HAZE:1}:{});
  }
  // Place the camera under the surface and cut away what lies below it.
  aim(camera,level,reversed){
    const cam=this.camera;
    cam.position.copy(camera.position);cam.position.y=2*level-camera.position.y;
    cam.up.set(0,1,0).applyQuaternion(camera.quaternion);cam.up.y*=-1;
    camera.getWorldDirection(this.look);this.look.y*=-1;
    cam.lookAt(this.look.add(cam.position));
    cam.updateMatrixWorld();
    cam.projectionMatrix.multiplyMatrices(mirrorProjection,camera.projectionMatrix);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    this.uniforms.mirrorVP.value.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
    const plane=this.plane.setComponents(0,1,0,.032-level).applyMatrix4(cam.matrixWorldInverse);
    const clip=this.clip.set(...plane.normal,plane.constant);
    // The far corner opposite the plane keeps the far end of the depth range.
    const far=this.corner.set(Math.sign(clip.x),Math.sign(clip.y),reversed?0:1,1).applyMatrix4(cam.projectionMatrixInverse);
    clip.multiplyScalar((reversed?-1:2)/clip.dot(far));
    const projection=cam.projectionMatrix.elements;
    for(let i=0;i<4;i++)projection[4*i+2]=clip.getComponent(i)+(reversed?1:-1)*projection[4*i+3];
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }
  // From below, or from so high that a shore is a few pixels, the sky will do.
  useful(camera,level){
    const height=camera.position.y-level;
    return camera.isPerspectiveCamera===true&&height>.05&&height<highest;
  }
  // `hidden` are the sea and the sky themselves, `parts` what rays draw instead.
  render(renderer,scene,camera,{level,hidden,parts}){
    const u=this.uniforms;
    u.mirrorOn.value=false;
    if(!this.useful(camera,level))return false;
    if(!this.target)this._create();
    this.aim(camera,level,renderer.capabilities?.reversedDepthBuffer===true);
    const target=renderer.getRenderTarget(),automatic=renderer.shadowMap.autoUpdate;
    const alpha=renderer.getClearAlpha(),background=scene.background;
    renderer.getClearColor(this.clearColour);
    for(const o of hidden)o.visible=false;
    renderer.shadowMap.autoUpdate=false;
    scene.background=null;
    try{
      renderer.setRenderTarget(this.target);renderer.setClearColor(0,0);
      if(!renderer.autoClear)renderer.clear();
      renderPlanar(scene,renderer,this.camera,parts);
    }finally{
      scene.background=background;
      renderer.setRenderTarget(target);renderer.setClearColor(this.clearColour,alpha);
      renderer.shadowMap.autoUpdate=automatic;
      for(const o of hidden)o.visible=true;
    }
    this._develop(renderer);
    u.mirrorOn.value=true;
    return true;
  }
  _develop(renderer){
    const u=this.material.uniforms,cam=this.camera;
    this.passes??=new ScreenPasses(renderer);
    u.unproject.value.multiplyMatrices(cam.matrixWorld,cam.projectionMatrixInverse);
    this.passes.batch(()=>{
      for(const layer of [0,1]){
        u.layer.value=layer;
        // three makes the mips of every layer at once: wait for the last.
        this.picture.texture.generateMipmaps=layer===1||!this.allocated;
        this.passes.draw(this.material,this.picture,layer);
      }
      this.picture.texture.generateMipmaps=this.allocated=true;
    });
  }
  dispose(){for(const x of [this.target,this.picture,this.material,this.passes])x?.dispose()}
}

export const seaMirrorGLSL=/* glsl */`
uniform highp sampler2DArray mirrorMap;
uniform mat4 mirrorVP;
uniform bool mirrorOn;
// The mirrored scene along a reflected ray, colour times cover and cover. rise
// and turn are the spread of the ray in radians, up and sideways.
vec4 mirrored(vec4 base,vec3 ray,float rise,float turn){
  if(base.w<=0.)return vec4(0.);
  vec2 here=.5+.5*base.xy/base.w;
  // How far away is what this water sees? The soft picture also answers beside
  // the rim of a hull, where a wave may still show it.
  vec2 far_=textureLod(mirrorMap,vec3(here,1.),3.).rg;
  if(far_.g<.02)far_=textureLod(mirrorMap,vec3(here,1.),5.5).rg;
  float reach=far_.g>.002?clamp(far_.g/far_.r-1.,.2,1500.):60.;
  vec3 side=normalize(vec3(ray.z,0.,-ray.x)+vec3(1e-5,0.,0.));
  vec4 a=base+mirrorVP*vec4(ray*reach,0.);
  vec4 b=a+mirrorVP*vec4(0.,3.*rise*reach,0.,0.),c=a+mirrorVP*vec4(side*(3.*turn*reach),0.);
  if(min(a.w,min(b.w,c.w))<=0.)return vec4(0.);
  vec2 uv=a.xy/a.w,up=.5*(b.xy/b.w-uv),across=.5*(c.xy/c.w-uv);
  uv=.5+.5*uv;
  vec2 edge=min(uv,1.-uv);
  return smoothstep(0.,.03,min(edge.x,edge.y))*textureGrad(mirrorMap,vec3(uv,0.),across,up);
}
`;
