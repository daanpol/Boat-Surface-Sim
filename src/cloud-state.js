import {scene} from '../vendor/cloud-lab/index.mjs';
export const cloudCamera=type=>({position:['sea','stratocumulus'].includes(type)?[0,-0.65,0]:[19,.04,10],yaw:0,pitch:0,fov:65});
export function cloudState(type,hour,wind,seed=18){
  const day=Math.abs(hour-12);
  const lighting=day>6.7?'moon':day>5.85?'ember':day>4.7?(hour<12?'dawn':'gold'):'alpine';
  return scene({cloud:type,seed,lighting,bearing:hour>12?-128:128,elevation:day>6.7?22:Math.round(Math.max(2,55*Math.cos(day*Math.PI/12))/3)*3,wind:wind*.22,haze:0.72,density:0.72,erosion:1.55,scattering:1.05,rays:0.33,exposure:lighting==='moon'?-1.35:0.15});
}
