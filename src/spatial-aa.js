import {Color,NoColorSpace,UnsignedByteType,WebGLRenderTarget} from 'three';
import {FXAAPass} from 'three/addons/postprocessing/FXAAPass.js';
import {SMAAPass} from 'three/addons/postprocessing/SMAAPass.js';

function makeSMAA(){
  const pass=new SMAAPass();
  // The r180 pass defaults to float targets. Edges and blending weights
  // fit into normalized bytes even on the simulator's RGBA8 fallback.
  pass._edgesRT.texture.type=pass._weightsRT.texture.type=UnsignedByteType;
  // r180 casts both crossing-edge offsets to float, which discards the
  // Y component of ivec2(0,1) and offsets ivec2(1,0) on *both* axes.
  const weights=pass._materialWeights;
  weights.fragmentShader=weights.fragmentShader.replace('float( offset ) * resolution','vec2( offset ) * resolution');
  // The edge detector discards quiet pixels. Start with a black mask
  // every frame even if the caller disabled automatic clears.
  pass.clear=true;
  return pass;
}

// Both filters sample display-encoded RGB. NoColorSpace keeps WebGL from
// decoding or encoding a second time. SMAA linearizes its own blend taps.
export class SpatialAA {
  constructor(){
    this.clearColour=new Color();
  }
  resolve(renderer,texture,mode,width,height){
    if(mode!=='fxaa'&&mode!=='smaa')return texture;
    let pass;
    if(mode==='smaa'){
      const s=this.smaa??=makeSMAA();
      // The two embedded PNGs decode asynchronously. Use FXAA until
      // both lookups have uploaded, including when opening a local HTML.
      if(s._areaTexture.version&&s._searchTexture.version)pass=s;
    }
    if(!pass)pass=this.fxaa??=new FXAAPass();
    const target=this.target??=new WebGLRenderTarget(width,height,{
      depthBuffer:false,colorSpace:NoColorSpace
    });
    target.setSize(width,height);
    pass.setSize(width,height);
    const old=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel();
    const auto=renderer.autoClear,alpha=renderer.getClearAlpha();
    renderer.getClearColor(this.clearColour);
    try{
      renderer.autoClear=false;
      if(pass===this.smaa)renderer.setClearColor(0,0);
      pass.render(renderer,target,{texture});
    }finally{
      renderer.autoClear=auto;
      if(pass===this.smaa)renderer.setClearColor(this.clearColour,alpha);
      renderer.setRenderTarget(old,face,level);
    }
    return target.texture;
  }
  dispose(){
    this.fxaa?.dispose();
    this.smaa?.dispose();
    this.target?.dispose();
    this.fxaa=this.smaa=this.target=null;
  }
}
