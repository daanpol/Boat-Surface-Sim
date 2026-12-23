// Picture, sound and head settings chosen in the settings screen outlive the
// session. Experiments in the workshop do not: those belong to a project file.
import {defaults,audioDefaults,pilotDefaults,resolutionDefaults} from '../storage.js';
import {graphicsDefaults,checkGraphics} from '../graphics.js';

export const kept=[...Object.keys({...graphicsDefaults,...audioDefaults,...pilotDefaults,...resolutionDefaults}),'blur','sprayVolume','cloudDetail','film','filmMix','grain','halation','vignette'].filter(k=>k in defaults);
const store='keel.env.v1';
export function keepEnv(env){
  const own=Object.fromEntries(kept.filter(k=>env[k]!==defaults[k]).map(k=>[k,env[k]]));
  try{localStorage.setItem(store,JSON.stringify(own))}catch{}
}
export function keptEnv(raw){
  try{
    raw??=JSON.parse(localStorage.getItem(store)??'{}');
    const own=Object.fromEntries(kept.filter(k=>typeof raw[k]===typeof defaults[k]&&(typeof raw[k]!=='number'||Number.isFinite(raw[k]))).map(k=>[k,raw[k]]));
    checkGraphics({...defaults,...own});
    return own;
  }catch{return {}}
}
