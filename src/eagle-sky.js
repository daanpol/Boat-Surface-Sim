import * as T from 'three';
import {gunzipSync} from 'three/addons/libs/fflate.module.js';
import condensate from '../vendor/cdmx-eagle/convection.bin.gz';
import turbulence from '../vendor/cdmx-eagle/entrainment.bin.gz';
import skyShader from './eagle-sky.glsl';

function texture(data,w,h,d){
  const bytes=gunzipSync(data);
  const red=d===48;
  if(bytes.length!==w*h*d*(red?1:4))throw Error('Incomplete CDMX sky field');
  const map=new T.Data3DTexture(bytes,w,h,d);
  map.format=red?T.RedFormat:T.RGBAFormat;
  map.wrapS=map.wrapT=T.RepeatWrapping;
  if(!red)map.wrapR=T.RepeatWrapping;
  map.minFilter=map.magFilter=T.LinearFilter;
  map.needsUpdate=true;
  return {value:map};
}
const pass=(name,uniforms,fragmentShader)=>new T.ShaderMaterial({
  name,uniforms,fragmentShader,depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,
  vertexShader:'varying vec2 vUV;void main(){vUV=uv;gl_Position=vec4(position.xy,0.,1.);}'
});

// A survey fills half of an atlas. While the previous half is still in use, it
// is drawn in strips over several frames, so it never shows up as a slow frame.
export const strips=12;
const fade=.42;

// Render a whole hemisphere to the existing cloud sampler. Between surveys,
// reproject rays at cloud height, including when a reflection leaves the viewport.
export class EagleSky{
  constructor(renderer,u){
    this.renderer=renderer;this.shared=u;
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    this.dome=pass('Marine cloud survey',{
      sun:{value:new T.Vector3()},eye:{value:new T.Vector3()},seconds:{value:0},samples:{value:24},
      offset:{value:new T.Vector2()},coverage:u.cloudCover,haze:{value:1},storm:{value:0},depth:{value:0},
      condensate:texture(condensate,384,384,48),eddy:texture(turbulence,96,96,96)
    },skyShader);
    u.cloudEddies.value=this.dome.uniforms.eddy.value;
    this.mesh=new T.Mesh(new T.PlaneGeometry(2,2),this.dome);
    this.mesh.frustumCulled=false;
    this.fadeStart=-Infinity;
  }
  // Everything one survey needs, fixed when it begins.
  _plan(env,time,eye,software){
    const u=this.shared,quality=env.cloudDetail??1;
    const wind=u.windDir.value,dist=time*env.wind;
    // Sample on fixed world cells. A camera cut, a seek or a temporary
    // change of detail must return to exactly the same paused sky.
    const spacing=software?256:96;
    const snap=v=>Math.round(v/spacing)*spacing;
    const x=snap(eye.x-wind.x*dist),z=snap(eye.z-wind.y*dist);
    const y=Math.round(eye.y/16)*16;
    const interval=software?20:5;
    const clock=env.wind?Math.floor(time/interval)*interval:0;
    const size=(software?[448,640,960]:[1536,3072,4096])[quality];
    const storm=u.cloudAir.value.y;
    const depth=T.MathUtils.lerp(env.cloud==='tower'?2530:1430,1020,storm);
    const light=u.keyDir.value;
    const quantize=v=>Math.round(v*36);
    const sun=[quantize(light.x),quantize(light.y),quantize(light.z)];
    const formation=[env.haze,storm,depth,env.seed,size,env.cloudCover].join('/');
    return {x,y,z,clock,size,storm,depth,sun,formation,spacing,haze:env.haze??1,seed:env.seed,
      samples:(software?[9,13,18]:[18,39,62])[quality],key:[formation,...sun,x,y,z,clock].join('/')};
  }
  // Rows from..to of a survey, as fractions of its half of the atlas.
  _draw(plan,slot,from,to){
    const {renderer:r,target}=this,f=this.dome.uniforms,previous=r.getRenderTarget(),clear=r.autoClear;
    try{
      f.eye.value.set(plan.x,plan.y,plan.z);
      f.sun.value.set(...plan.sun).normalize();
      f.depth.value=plan.depth;f.storm.value=plan.storm;f.haze.value=plan.haze;
      // Hash before converting to float so neighbouring 32-bit seeds differ.
      const seed=plan.seed-18;
      f.offset.value.set(1.07257+(Math.imul(seed,0x6f913db1)>>>0)/4294967296,
        1.314046+(Math.imul(seed,0xbfa79cc9)>>>0)/4294967296);
      f.seconds.value=plan.clock;f.samples.value=plan.samples;
      const half=plan.size/2,y0=Math.round(from*half),y1=Math.round(to*half);
      target.viewport.set(0,slot*half,plan.size,half);
      target.scissor.set(0,slot*half+y0,plan.size,y1-y0);
      // The mips are of use only once the last row is there.
      target.texture.generateMipmaps=to===1;
      r.autoClear=false;
      r.setRenderTarget(target);
      r.render(this.mesh,this.camera);
    }finally{r.autoClear=clear;r.setRenderTarget(previous)}
  }
  _show(plan,slot,time,blend){
    const u=this.shared,anchor=u.eagleOrigin.value;
    u.cloudPrevious.value.copy(anchor);
    this.fadeStart=blend?time:-Infinity;
    u.cloudBlend.value.set(slot,blend?1:0);
    anchor.set(plan.x,plan.y,plan.z,550+plan.depth*.21);
    this.formation=plan.formation;this.last=plan.key;
  }
  render(env,time,eye,software,paused=false){
    const u=this.shared,plan=this._plan(env,time,eye,software);
    const anchor=u.eagleOrigin.value,blend=u.cloudBlend.value;
    // Keep two surveys in one sampler. Wind and travel are continuous at
    // the survey boundaries, even in a water shader with no spare samplers.
    // Edits, seeks and paused inspections should instead resolve immediately.
    const dt=time-this.time;
    this.time=time;
    if(this.target?.width!==plan.size){
      this.target?.dispose();this.job=null;
      this.target=new T.WebGLRenderTarget(plan.size,plan.size,{
        wrapS:T.RepeatWrapping,depthBuffer:false,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter
      });
      this.target.scissorTest=true;
      this.last=null;
    }
    const gradual=!paused&&this.last!=null&&plan.formation===this.formation&&dt>=0&&dt<.5&&
      Math.hypot(anchor.x-plan.x,anchor.y-plan.y,anchor.z-plan.z)<plan.spacing*5;
    if(!gradual){
      this.job=null;this.fadeStart=-Infinity;
      if(this.last!==plan.key||blend.x!==0||blend.y>0&&paused){
        this._draw(plan,0,0,1);this._show(plan,0,time,false);
      }
      blend.y=0;
      return this.target.texture;
    }
    blend.y=1-T.MathUtils.smoothstep(time-this.fadeStart,0,fade);
    if(this.job){
      const {job}=this;
      this._draw(job.plan,job.slot,job.row/strips,(job.row+1)/strips);
      if(++job.row===strips){this._show(job.plan,job.slot,time,true);this.job=null}
    }else if(this.last!==plan.key&&blend.y===0)this.job={plan,slot:1-blend.x,row:0};
    return this.target.texture;
  }
}
