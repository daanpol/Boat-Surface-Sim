// Shared by the Waves editor, saved projects and the renderer.
export const opticsDefaults={seabed:'auto',bankDepth:2.2,islands:true,clarity:1,ior:1.339};
export const seabeds=[['auto','Automatic'],['sand','Sandbanks'],['deep','Deep water']];

export function usesSandbanks({seabed='auto',waterColor}){
  return seabed==='sand'||(seabed==='auto'&&(waterColor==='lagoon'||waterColor==='tropical'));
}

export const tropicalPreset={...opticsDefaults,waterColor:'lagoon',seabed:'sand',
  wave:.16,period:5.2,wind:2,choppiness:.40};

// Short, oblique wind sea for comparing crest shape at a fixed sea state.
export const windSeaPreset={wave:1.65,period:5.2,wind:12,choppiness:.67};
