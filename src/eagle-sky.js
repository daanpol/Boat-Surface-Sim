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
  }
  render(env,time,eye,software,paused=false){
    const u=this.shared,quality=env.cloudDetail??1,r=this.renderer;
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
    const sx=quantize(light.x),sy=quantize(light.y),sz=quantize(light.z);
    const formation=[env.haze,storm,depth,env.seed,size,env.cloudCover].join('/');
    const key=[formation,sx,sy,sz,x,y,z,clock].join('/');
    const anchor=u.eagleOrigin.value;
    const blend=u.cloudBlend.value;
    // Keep two surveys in one sampler. Wind and travel are continuous at
    // the survey boundaries, even in a water shader with no spare samplers.
    // Edits, seeks and paused inspections should instead resolve immediately.
    const dt=time-this.time;
    this.time=time;
    if(paused)this.fadeStart=-Infinity;
    if(this.last===key&&(!paused||blend.x===0)){
      blend.y=1-T.MathUtils.smoothstep(time-this.fadeStart,0,.42);
      return this.target.texture;
    }
    const transition=!paused&&formation===this.formation&&dt>0&&dt<.5&&
      Math.hypot(anchor.x-x,anchor.y-y,anchor.z-z)<spacing*1.6;
    const slot=transition?1-blend.x:0;
    if(this.target?.width!==size){
      this.target?.dispose();
      this.target=new T.WebGLRenderTarget(size,size,{
        wrapS:T.RepeatWrapping,depthBuffer:false,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter
      });
      this.target.scissorTest=true;
    }
    const previous=r.getRenderTarget();
    try{
      const f=this.dome.uniforms;
      f.eye.value.set(x,y,z);
      f.sun.value.set(sx,sy,sz).normalize();
      f.depth.value=depth;
      f.storm.value=storm;
      f.haze.value=env.haze??1;
      // Hash before converting to float so neighbouring 32-bit seeds differ.
      const seed=env.seed-18;
      f.offset.value.set(1.07257+(Math.imul(seed,0x6f913db1)>>>0)/4294967296,
        1.314046+(Math.imul(seed,0xbfa79cc9)>>>0)/4294967296);
      f.seconds.value=clock;
      f.samples.value=(software?[9,13,18]:[18,39,62])[quality];
      this.target.viewport.set(0,slot*size/2,size,size/2);
      this.target.scissor.copy(this.target.viewport);
      r.setRenderTarget(this.target);
      r.render(this.mesh,this.camera);
      u.cloudPrevious.value.copy(anchor);
      this.fadeStart=transition?time:-Infinity;
      blend.set(slot,transition?1:0);
      anchor.set(x,y,z,550+depth*.21);
      this.formation=formation;
      this.last=key;
      return this.target.texture;
    }finally{r.setRenderTarget(previous)}
  }
}
