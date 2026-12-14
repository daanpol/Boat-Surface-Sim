import * as T from 'three';
import {createCloudRenderer,clouds} from '../vendor/cloud-lab/index.mjs';
import {cloudCamera,cloudState} from './cloud-state.js';
import cached from './clouds.png';
export const cloudList=Object.entries(clouds).map(([id,f])=>[id,f.name]);
const init=t=>{t.colorSpace=T.SRGBColorSpace;t.wrapS=T.RepeatWrapping;t.needsUpdate=true;return t};
export class CloudLayer{
  constructor(sea,gl,notify){
    this.sea=sea;this.notify=notify;this.next=0;
    const info=gl.getExtension('WEBGL_debug_renderer_info');
    this.software=!!(info&&/swiftshader|llvmpipe|software renderer/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
    new T.TextureLoader().load(cached,t=>{this.cached=init(t);if(!this.active)this.sea.setClouds(this.cached)});
    this.canvas=document.createElement('canvas');
    this.canvas.width=1280;this.canvas.height=320;this.last=null;
  }
  async update(env,time,now){
    if(env.xray||env.cloud==='clear'||this.failed)return;
    const state=cloudState(env.cloud,env.hour,env.wind,env.seed);
    const tag=state.cloud+'_'+state.seed+'_'+state.lighting;
    const cachedDefault=tag==='cumulus_18_alpine';
    // The local PNG is a Cloud Lab render of the initial conditions.
    // Software WebGL uses the cached day layer until a new sky is selected.
    if(this.software&&cachedDefault){
      if(this.active){this.sea.setClouds(this.cached);this.active=false;this.last=null}
      return;
    }
    if(this.busy||now<this.next||this.last===tag&&(this.software||Math.abs(time-this.at)<.6||env.wind===0&&state.elevation===this.elevation))return;
    this.busy=true;
    try{
      if(this.software){this.canvas.width=640;this.canvas.height=160}
      this.lab??=await createCloudRenderer(this.canvas);
      this.lab.draw(state,cloudCamera(state.cloud),time,{quality:0,history:.35});
      this.texture??=init(new T.CanvasTexture(this.canvas));this.texture.needsUpdate=true;
      this.sea.setClouds(this.texture);this.active=true;this.last=tag;this.next=now+740;this.at=time;this.elevation=state.elevation;
    }catch(error){
      this.failed=true;console.error(error);this.sea.setClouds(null);this.notify('Cloud Lab unavailable. Using the atmospheric sky.');
    }finally{this.busy=false}
  }
}
