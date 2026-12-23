// Overrides are per family. A small offset retains authored variation
// between rough and polished parts in the same family.
export const finishes={
  paint:   {label:'Paint & gelcoat',metalness:.06,clearcoat:.84,clearcoatRoughness:.14},
  carbon:  {label:'Carbon fibre',metalness:.08,clearcoat:.75,clearcoatRoughness:.16},
  teak:    {label:'Teak',metalness:0},
  mahogany:{label:'Varnished mahogany',metalness:0,clearcoat:.95,clearcoatRoughness:.105},
  leather: {label:'Upholstery',metalness:0,sheen:.28},
  chrome:  {label:'Polished chrome',metalness:1},
  alloy:   {label:'Brushed metal',metalness:.95},
  rubber:  {label:'Rubber',metalness:0},
  glass:   {label:'Glazing',metalness:0,clearcoat:.48,clearcoatRoughness:.075}
};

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
    const defaults=finishDefaults(id);
    for(const [key,value] of Object.entries(settings)){
      if(!Object.hasOwn(defaults,key))throw Error('Invalid finish parameter.');
      const [,min,max]=finishRanges[key];
      if(!Number.isFinite(value)||value<min||value>max)throw Error('Invalid finish value.');
    }
  }
}
