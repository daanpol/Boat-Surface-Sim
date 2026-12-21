import {filterSteps} from './water-filter.js';

// Display controls live outside waterResolution. The latter still sets the
// output pixel budget, reflection maps, spectra and geometry independently.
export const graphicsDefaults={anisotropy:16,antiAliasing:'taa',rayShadows:'medium',waterReflections:'medium',reflectionRoughness:0,waterShadows:false,upscaler:'native',fsrSharpness:.6};
export const legacyGraphics={...graphicsDefaults,anisotropy:1,antiAliasing:'edge',rayShadows:'off',waterReflections:'off',waterShadows:true};
const rayQuality=[['medium','Ray traced · Medium'],['high','Ray traced · High']];
export const shadowOptions=[['off','Shadow maps'],...rayQuality];
export const reflectionOptions=[['off','Planar'],...rayQuality];
export const aaOptions=[['off','Off'],['edge','Edge filter'],['fxaa','FXAA'],['smaa','SMAA'],['taa','TAA'],
  ['msaa2','MSAA 2×'],['msaa4','MSAA 4×'],['msaa8','MSAA 8×']];
export const upscaleOptions=[['native','Native',1],['ultra','FSR 1 · Ultra Quality',1.3],
  ['quality','FSR 1 · Quality',1.5],['balanced','FSR 1 · Balanced',1.7],['performance','FSR 1 · Performance',2]];
export function renderScale(key){
  return 1/(upscaleOptions.find(([value])=>key===value)?.[2]??1);
}
export function checkGraphics(env){
  if(typeof env.waterShadows!=='boolean')throw Error('Invalid water shadows setting.');
  if(!filterSteps.includes(env.anisotropy))throw Error('Invalid water mipmap filtering level.');
  for(const [key,choices] of [['antiAliasing',aaOptions],['rayShadows',shadowOptions],
    ['waterReflections',reflectionOptions],['upscaler',upscaleOptions]]){
    if(!choices.some(([id])=>id===env[key]))throw Error('Invalid graphics setting.');
  }
  if(!Number.isFinite(env.reflectionRoughness)||env.reflectionRoughness<0||env.reflectionRoughness>1)throw Error('Invalid reflection roughness.');
  if(!Number.isFinite(env.fsrSharpness)||env.fsrSharpness<0||env.fsrSharpness>1)throw Error('Invalid FSR sharpness.');
}
export function multisampleCounts(gl,format){
  // The framebuffer needs a compatible depth resolve as well as color.
  const counts=f=>Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,f,gl.SAMPLES)??[]);
  const depth=counts(gl.DEPTH_COMPONENT32F);
  return counts(format).filter(n=>[2,4,8].includes(n)&&depth.includes(n)).sort((a,b)=>a-b);
}
