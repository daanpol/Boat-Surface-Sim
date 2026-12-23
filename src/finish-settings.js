import {surfaces} from './hifi/surfaces.js';

// Families that the user can tune. The starting values come from the material
// table, so the sliders show what is drawn. A roughness offset retains the
// authored variation between rough and polished parts of one family.
const labels={paint:'Paint',gelcoat:'Gelcoat',carbon:'Carbon fibre',teak:'Teak',mahogany:'Varnished mahogany',leather:'Upholstery',
  fabric:'Fabric & webbing',rubber:'Rubber & foam',plastic:'Plastic',nonskid:'Non-skid',chrome:'Polished chrome',alloy:'Brushed metal',glass:'Glazing'};
export const finishes=Object.fromEntries(Object.entries(labels).map(([id,label])=>{
  const {coat,coatRough,sheen,metal=0}=surfaces[id].values;
  return [id,{label,metalness:metal,...(coat?{clearcoat:coat,clearcoatRoughness:Math.max(.05,coatRough)}:{}),...(sheen?{sheen}:{})}];
}));

export const finishRanges={
  roughness:['Roughness offset',-.5,.5],metalness:['Metalness',0,1],
  clearcoat:['Clearcoat',0,1],clearcoatRoughness:['Coat roughness',.05,1],
  sheen:['Sheen',0,1],detail:['Surface detail',0,2]
};
export function finishDefaults(id){
  const {label,...properties}=finishes[id];
  return {roughness:0,...properties,...(id==='glass'?{}:{detail:1})};
}

export function checkFinishes(profiles){
  const record=p=>p&&typeof p==='object'&&!Array.isArray(p);
  if(!record(profiles))throw Error('Invalid PBR materials.');
  for(const [id,settings] of Object.entries(profiles)){
    if(!Object.hasOwn(finishes,id)||!record(settings))throw Error('Invalid PBR finish.');
    // Projects of earlier versions may hold a value that a family no longer has.
    for(const [key,value] of Object.entries(settings)){
      if(!Object.hasOwn(finishRanges,key))throw Error('Invalid finish parameter.');
      const [,min,max]=finishRanges[key];
      if(!Number.isFinite(value)||value<min||value>max)throw Error('Invalid finish value.');
    }
  }
}
