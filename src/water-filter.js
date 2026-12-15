// Use real trilinear mip chains and the WebGL anisotropic sampler on
// the three spectral bands, their foam history and the foam tile.
// Keep terrain heights, cutouts, external data and the hull grid exact.
export const filterSteps=[1,2,4,8,16];
const filteredMaps=['swellMap','windMap','capillaryMap','crestMap','foamMap'];

export function waterFilterLimit(renderer){
  // Three caches the extension query and returns 0 when unsupported.
  const limit=renderer.capabilities?.getMaxAnisotropy?.()??0;
  for(let i=filterSteps.length-1;i>0;i--)if(filterSteps[i]<=limit)return filterSteps[i];
  return 1;
}

export function applyWaterFilter(sea,renderer){
  const u=sea.uniforms;
  const limit=sea.filterLimit=waterFilterLimit(renderer);
  const level=Math.min(limit,sea.conditions.anisotropy??1);
  u.waterAnisotropy.value=level;
  // A resolution change can replace the spectra and foam history without
  // changing 'level'. Check the current objects, avoiding upload on steady
  // frames. Updating a sampler on a paused image needs a texture refresh.
  for(const name of filteredMaps){
    const map=u[name].value;
    if(map.anisotropy===level)continue;
    map.anisotropy=level;
    map.needsUpdate=true;
  }
}

// Explicit scalar LOD discards the direction of the footprint. Pass both
// material-space gradients for anisotropic taps. The mild sharpening bias
// follows the original spectral mip calibration. At 1x keep the legacy
// two-tap filter on high-resolution spectra, including its far-field fade.
export const waterFilterGLSL=/* glsl */`
uniform float waterAnisotropy;
vec4 waterMip(sampler2D band,vec2 uv,float lod,vec2 dx,vec2 dy){
  if(waterAnisotropy>1.)return textureGrad(band,uv,.74*dx,.74*dy);
  return textureLod(band,uv,max(0.,lod));
}
vec4 sampleSeaBand(sampler2D band,vec2 uv,float lod,vec2 reach,float split,vec2 dx,vec2 dy){
  if(waterAnisotropy>1. || split<.01 || lod<.01)
    return waterMip(band,uv,lod,dx,dy)-128./255.;
  float amount=min(split,lod);
  vec2 stepUV=reach*amount;
  return .5*(textureLod(band,uv-stepUV,lod-amount)
            +textureLod(band,uv+stepUV,lod-amount))-128./255.;
}
`;
