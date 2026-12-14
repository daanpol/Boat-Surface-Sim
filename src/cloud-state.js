import {scene} from '../vendor/cloud-lab/index.mjs';

// White reference light. The texture stores scattering coefficients, not
// display colour. Time-of-day lighting is applied every frame in the sky.
export function cloudState(cloud,seed=18){
  return scene({cloud,seed,lighting:'alpine',bearing:-58,elevation:41,
    wind:1,density:.84,erosion:1.55,scattering:1,rays:0,exposure:0});
}
