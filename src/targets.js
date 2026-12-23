import * as T from 'three';

// Half floats hold 11 significant bits over 30 stops, more than any display
// can show, and blend and filter on every WebGL 2 device. The final pass
// dithers, so a clear sky keeps smooth gradients in 8-bit output.
export function candidateFormats(gl){
  const half=gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float');
  const choices=[];
  if(half)choices.push({type:T.HalfFloatType,filter:T.LinearFilter,label:'RGBA16F · 16-bit float per channel'});
  choices.push({type:T.UnsignedByteType,filter:T.LinearFilter,label:'RGBA8 · 8-bit per channel fallback'});
  return choices;
}

export function colourTarget(w,h,format,withDepth=false){
  const {type,filter}=format;
  const target=new T.WebGLRenderTarget(w,h,{
    type,format:T.RGBAFormat,colorSpace:T.LinearSRGBColorSpace,
    minFilter:filter,magFilter:filter,generateMipmaps:false,
    depthTexture:withDepth?new T.DepthTexture(w,h,T.FloatType):null
  });
  return target;
}

// Copy colour and depth between targets of one format. Reading a multisampled
// source resolves it.
export function copyTarget(renderer,source,target){
  target.setSize(source.width,source.height);
  renderer.initRenderTarget(target);
  const gl=renderer.getContext(),{properties,state}=renderer;
  const from=properties.get(source),to=properties.get(target);
  state.bindFramebuffer(gl.READ_FRAMEBUFFER,from.__webglMultisampledFramebuffer??from.__webglFramebuffer);
  state.bindFramebuffer(gl.DRAW_FRAMEBUFFER,to.__webglFramebuffer);
  const {width:w,height:h}=source;
  gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT,gl.NEAREST);
  state.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
  state.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
}

// Validate the real colour + depth configuration before using it. A failure
// here leaves a lower precision path available instead of a black screen.
export function chooseFormat(renderer){
  const gl=renderer.getContext(),prior=renderer.getRenderTarget();
  for(const f of candidateFormats(gl)){
    const probe=colourTarget(4,4,f,true);
    try{
      renderer.setRenderTarget(probe);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE)return f;
    }finally{
      renderer.setRenderTarget(prior);
      probe.dispose();
    }
  }
  throw Error('A WebGL 2 colour and depth buffer is required.');
}
