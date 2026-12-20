import * as T from 'three';
import {gunzipSync} from 'three/addons/libs/fflate.module.js';
import condensate from '../vendor/cdmx-eagle/convection.bin.gz';
import turbulence from '../vendor/cdmx-eagle/entrainment.bin.gz';
import probe from '../vendor/cdmx-eagle/kloof.bin.gz';
import airShader from './eagle-air.glsl';
import skyShader from './eagle-sky.glsl';

function texture(data,w,h,d=0){
  const bytes=gunzipSync(data);
  const red=d===48;
  if(bytes.length!==w*h*(d||1)*(red?1:4))throw Error('Incomplete CDMX sky field');
  const map=d?new T.Data3DTexture(bytes,w,h,d):new T.DataTexture(bytes,w,h);
  map.format=red?T.RedFormat:T.RGBAFormat;
  if(d)map.wrapS=map.wrapT=T.RepeatWrapping;
  if(d&&!red)map.wrapR=T.RepeatWrapping;
  if(!d)map.colorSpace=T.SRGBColorSpace;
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
    this.air=new T.WebGLRenderTarget(192,128,{depthBuffer:false});
    this.atmosphere=pass('CDMX atmospheric column',{sun:u.sun,aerosol:{value:1}},airShader);
    this.dome=pass('CDMX cloud survey',{
      sun:u.sun,eye:{value:new T.Vector3()},seconds:{value:0},samples:{value:24},
      seed:{value:18},coverage:u.cloudCover,air:{value:this.air.texture},
      condensate:texture(condensate,384,384,48),eddy:texture(turbulence,96,96,96),
      measured:texture(probe,4100,1028)
    },skyShader);
    this.mesh=new T.Mesh(new T.PlaneGeometry(2,2),this.dome);
    this.mesh.frustumCulled=false;
  }
  render(env,time,eye,software){
    const u=this.shared,quality=env.cloudDetail??1,r=this.renderer;
    const wind=u.windDir.value,dist=time*env.wind;
    // Sample on fixed world cells. A camera cut, a seek or a temporary
    // change of detail must return to exactly the same paused sky.
    const spacing=software?192:80;
    const snap=v=>Math.round(v/spacing)*spacing;
    const x=snap(eye.x-wind.x*dist),z=snap(eye.z-wind.y*dist);
    const y=Math.round(eye.y/16)*16;
    const clock=env.wind?Math.floor(time/(software?15:3))*(software?15:3):0;
    const size=(software?[448,640,960]:[1024,2048,3072])[quality];
    const column=[Math.round(u.sun.value.y*200),env.haze].join('/');
    const key=[column,Math.round(u.sun.value.x*100),Math.round(u.sun.value.z*100),
      env.seed,size,env.cloudCover,x,y,z,clock].join('/');
    const anchor=u.eagleOrigin.value;
    if(this.last===key)return this.target.texture;
    if(this.target?.width!==size){
      this.target?.dispose();
      this.target=new T.WebGLRenderTarget(size,2*Math.round(size*.3125),{
        wrapS:T.RepeatWrapping,depthBuffer:false,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter
      });
    }
    const previous=r.getRenderTarget();
    try{
      if(column!==this.column){
        this.atmosphere.uniforms.aerosol.value=env.haze??1;
        this.mesh.material=this.atmosphere;
        r.setRenderTarget(this.air);
        r.render(this.mesh,this.camera);
        this.column=column;
      }
      const f=this.dome.uniforms;
      f.eye.value.set(x,y,z);
      f.seed.value=env.seed;
      f.seconds.value=clock;
      f.samples.value=(software?[9,13,18]:[15,24,36])[quality];
      this.mesh.material=this.dome;
      r.setRenderTarget(this.target);
      r.render(this.mesh,this.camera);
      anchor.set(x,y,z,clock);
      this.last=key;
      return this.target.texture;
    }finally{r.setRenderTarget(previous)}
  }
}
