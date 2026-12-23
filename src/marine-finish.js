// Finishes for geometry that is built in code and for the older Blender boats.
// They have no UV coordinates: the material projects its detail maps from the
// sides of a box in metres. The materials themselves live in hifi/materials.js.
import {finishes} from './finish-settings.js';
import {finishMaterial,setFinish,DoubleSide} from './hifi/materials.js';
import {glassMaterial} from './hifi/glass.js';
import {finishOf} from './hifi/surfaces.js';
import {Color,MeshStandardMaterial} from 'three';

// Names of the older parts say little. These rules give them the variant that
// a new model would name.
function variantOf(surface,roughness){
  if(surface==='alloy')return roughness<.2?'alloy_polished':'alloy_brushed';
  return surface;
}

export function yardMaterial(color,roughness,metalness,{surface,contact=false,side,...options}={}){
  const tint=new Color(color);
  if(!surface)return new MeshStandardMaterial({color:tint,roughness,metalness,...(side===undefined?{}:{side}),...options});
  if(!Object.hasOwn(finishes,surface))throw new RangeError('Unknown marine finish '+surface);
  if(surface==='glass'&&options.transparent)
    return glassMaterial('glass',finishOf('glass').look,{color:tint,opacity:options.opacity,roughness,side:side??DoubleSide,box:true});
  return finishMaterial(variantOf(surface,roughness),{color:tint,roughness,metalness,contact,box:true,side:side??DoubleSide,...options});
}
export {setFinish};
