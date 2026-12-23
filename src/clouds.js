import * as T from 'three';
import {createCloudRenderer,clouds} from '../vendor/cloud-lab/index.mjs';
import {cloudState} from './cloud-state.js';
import cached from './clouds.png';

const marine=[['eagle','Trade cumulus'],['tower','Cumulus towers'],['shelf','Storm shelf']];
export const marineFormation=type=>marine.some(([id])=>id===type);
export const cloudList=[...marine,...Object.entries(clouds).map(([id,f])=>[id,f.name])];
const deck=type=>type==='stratocumulus'||type==='sea';
const init=t=>{
  // The channels are linear scattering coefficients. Premultiply before
  // mip generation to keep the fine edges bright in rough reflections.
  t.colorSpace=T.NoColorSpace;t.premultiplyAlpha=true;
  t.wrapS=T.RepeatWrapping;t.needsUpdate=true;
  return t;
};

export class CloudLayer{
  constructor(sea,gl,notify,createEagle){
    this.createEagle=createEagle;
    this.sea=sea;this.notify=notify;this.next=0;
    const info=gl.getExtension('WEBGL_debug_renderer_info');
    this.software=!!(info&&/swiftshader|llvmpipe|software renderer/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
    new T.TextureLoader().load(cached,t=>{
      this.cached=init(t);
      if(!this.active)this.sea.setClouds(this.cached);
    },undefined,()=>{this.cacheFailed=true});
    this.canvas=document.createElement('canvas');
  }

  async update(env,time,now,eye,paused=false){
    if(env.xray||env.cloud==='clear'||env.cloudCover===0){this.request=null;return}
    const quality=env.cloudDetail??1, type=env.cloud;
    const tag=[type,env.seed,quality].join('/');
    this.request=tag;
    const volume=marineFormation(type);
    if(volume&&this.createEagle&&!this.eagleFailed){
      try{
        this.eagle??=this.createEagle();
        const map=this.eagle.render(env,time,eye,this.software,paused);
        this.sea.setClouds(map,false,true);
        this.last=tag;this.active=true;return;
      }catch(error){
        this.eagleFailed=true;console.warn(error);this.notify("Marine sky unavailable. Using cumulus.");
      }
    }
    if(volume){this.sea.setClouds(this.cached);this.active=false;this.last=null;return}
    // The full-resolution reference formation is pre-integrated. Its
    // lighting and wind advection are evaluated live, including at night.
    if(type==='cumulus'&&env.seed===18&&!this.cacheFailed){
      if(this.cached&&this.active){this.sea.setClouds(this.cached);this.active=false;this.last=null}
      return;
    }
    if(this.busy||this.failed||now<this.next)return;
    const changed=this.last!==tag;
    if(!changed&&(this.software||Math.abs(time-this.at)<1.2||!env.wind))return;
    this.busy=true;
    try{
      this.lab??=await createCloudRenderer(this.canvas);
      if(this.request!==tag)return;
      // Software GL keeps one trace per formation. On a GPU use a slower
      // volume update for billowing, plus continuous advection in the sky.
      const width=(this.software?[672,1008,1536]:[1152,2016,3072])[quality];
      const height=Math.round(width*(deck(type)?.25:.21875));
      if(this.canvas.width!==width||this.canvas.height!==height){
        this.texture?.dispose();this.texture=null;
        this.canvas.width=width;this.canvas.height=height;
      }
      const state=cloudState(type,env.seed);
      this.lab.draw(state,null,time*env.wind*.18,{quality,history:.45,accumulate:!changed&&time>this.at});
      this.texture??=init(new T.CanvasTexture(this.canvas));this.texture.needsUpdate=true;
      if(this.request!==tag)return;
      this.sea.setClouds(this.texture,deck(type));this.active=true;this.last=tag;
      this.next=now+500;this.at=time;
    }catch(error){
      this.failed=true;console.warn(error);this.sea.setClouds(this.cached);
      this.notify('Cloud Lab unavailable. Using the default sky.');
    }finally{this.busy=false}
  }
}
