// The wave tiles, the Gerstner slopes and the foam use real trilinear mip chains
// with the anisotropic sampler of WebGL. Terrain heights, cutouts, external data
// and the hull grid stay exact.
export const filterSteps=[1,2,4,8,16];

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
  sea.waves.filter(level);
  sea.swellField.filter(level);
  // A resolution change can replace the foam without changing 'level'. Check
  // the current object. A paused image needs a texture refresh to show it.
  const map=u.foamMap.value;
  if(map.anisotropy===level)return;
  map.anisotropy=level;
  map.needsUpdate=true;
}
