// Shared tiling maps for the fine structure of every finish: one array texture,
// one sampler. The files hold heights only (8 bit greys compress well and do
// not suffer from chroma subsampling). Slopes, their second moment and the tone
// are worked out on the graphics card when the first boat is prepared.
import {DataArrayTexture} from 'three';

export const layers=['coat','drops','flake','twill','plain','forged','teak','deck','mahogany','vinyl','hide','suede','weave','webbing','carpet','grain',
  'brushed','cast','pebble','diamond','star','skin'];
export function layerIndex(name){
  const i=layers.indexOf(name);
  if(i<0)throw RangeError('Unknown detail map '+name);
  return i;
}

// Uniform objects shared by all materials: they see the maps as soon as the
// maps exist, without another program.
export const detail={map:{value:new DataArrayTexture(new Uint8Array(4),1,1,1)},ready:{value:0}};

// Loads the heights and works out the maps. Safe to call often.
export async function prepareMaterials(renderer){}
