import {Camera} from 'three';

// Depth of the scene buffers. Where the device offers EXT_clip_control the
// renderer stores reversed floating-point depth: 1 at the near plane, 0 at
// infinity. One buffer then resolves a gauge needle and a mountain at 90 km.
// Every pass reads depth through these functions, so both conventions work.
export const depthGLSL=/* glsl */`
#ifndef KEEL_SCENE_DEPTH
#define KEEL_SCENE_DEPTH
#ifdef USE_REVERSED_DEPTH_BUFFER
  float nearness(float z){return z;}
  float clipDepth(float z){return z;}
  float windowDepth(float near01){return near01;}
#else
  float nearness(float z){return 1.-z;}
  float clipDepth(float z){return 2.*z-1.;}
  float windowDepth(float near01){return 1.-near01;}
#endif
#endif
`;

// three rebuilds a projection the first time it meets a camera under reversed
// depth. The bare camera of a full-screen pass has nothing to rebuild, and a
// camera with a hand-made matrix or a cached shadow map must not wait for that.
Camera.prototype.updateProjectionMatrix??=function(){};
export function matchDepth(renderer,...cameras){
  const reversed=renderer?.capabilities?.reversedDepthBuffer===true;
  for(const camera of cameras)if(camera.reversedDepth!==reversed){
    camera._reversedDepth=reversed;
    camera.updateProjectionMatrix();
  }
}

// three r180 forgets one thing under reversed depth: a polygon offset that
// lifts a decal towards the eye pushes it away. Turn the sign where it lands.
export function matchOffsets(renderer){
  const gl=renderer.getContext();
  if(!renderer.capabilities?.reversedDepthBuffer||gl.keelOffsets)return;
  const offset=gl.polygonOffset.bind(gl);
  gl.polygonOffset=(factor,units)=>offset(-factor,-units);
  gl.keelOffsets=true;
}

// Distance along the view axis = planes.x/(nearness+planes.y). An empty
// pixel has nearness 0 and lands on the far plane.
export function depthPlanes(camera,out){
  const ratio=camera.near/(camera.far-camera.near);
  out.x=camera.far*ratio;out.y=ratio;
  return out;
}
