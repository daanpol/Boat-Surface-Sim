// The finish of a part follows from the name of its material in the model:
// <surface>[_<variant>][_<label>], see design/materials.md. This table is the
// one place that says what a name means. Numbers are physical where a physical
// number exists: F0 through the index of refraction, slopes as tangents, sizes
// in metres.
//
// coat      strength and roughness of the clear layer
// base      roughness of the layer below the coat. Without a coat the model's
//           own roughness is used
// peel      slope of the orange peel in the coat
// layer     detail map, tile = its size in metres [across, along]
// relief    slope gain of the detail, rough and tone its share in roughness
//           and colour, follow how much of the relief reaches the coat
// brush     anisotropy 0..1 along V, or along U when across is set
// sheen     fibre glow at grazing angles, sheenRough its width
// board     width of a plank, boardTint spread of their colours, caulk width of
//           the seam between two, seam its colour, seamWood 1 when it is wood
//           under the same varnish and not black rubber
// long      share of a second, larger layer of grain that hides the repeat
// own       reflectance of the fibres in the colour of the wood
// scratch   depth of the hairline scratches that only show in a highlight
const surface=(values,variants={})=>({values:{coat:0,coatRough:.055,base:null,peel:0,layer:null,tile:[.1,.1],relief:0,rough:0,tone:0,
  follow:1,brush:0,across:false,sheen:0,sheenRough:.5,sheenTint:.3,scratch:0,ior:1.5,specular:1,flake:0,wetDark:0,board:0,boardTint:.08,caulk:0,seam:0x1c1c1d,seamWood:0,long:0,...values},variants});

export const surfaces={
  paint:surface({coat:1,coatRough:.045,base:.42,peel:.0065,specular:.5,follow:0,scratch:.35},{
    metallic:{flake:.55,layer:'flake',tile:[.04,.04],relief:.34,base:.24,metal:.62,specular:1},
    flake:{flake:1,layer:'flake',tile:[.1,.1],relief:.42,base:.17,metal:.9,specular:1},
    pearl:{flake:.35,layer:'flake',tile:[.03,.03],relief:.22,base:.3,metal:.3,specular:1},
    satin:{coatRough:.34,peel:.012,scratch:0},matte:{coat:.35,coatRough:.62,base:.7,peel:.02,scratch:0}
  }),
  gelcoat:surface({coat:1,coatRough:.062,base:.5,peel:.0135,specular:.5,follow:0,scratch:.55},{
    metallic:{flake:.55,layer:'flake',tile:[.04,.04],relief:.34,base:.26,metal:.6,specular:1},
    flake:{flake:1,layer:'flake',tile:[.1,.1],relief:.42,base:.18,metal:.9,specular:1}
  }),
  carbon:surface({coat:1,coatRough:.05,base:.33,layer:'twill',tile:[.032,.032],relief:.5,tone:.7,rough:.3,follow:.05,brush:.72,peel:.007,scratch:.4,specular:1.1,ior:1.55},{
    plain:{},forged:{layer:'forged',tile:[.16,.16],relief:.16,brush:.6},
    kevlar:{layer:'twill',brush:.4,base:.55,coat:.4,coatRough:.3},matte:{coat:.25,coatRough:.45,base:.42}
  }),
  teak:surface({layer:'teak',tile:[.11,.44],board:.055,relief:.5,tone:1,rough:.6,brush:.25,wetDark:.45},{
    deck:{caulk:.0052}
  }),
  mahogany:surface({coat:1,coatRough:.04,base:.36,layer:'mahogany',tile:[.18,.72],relief:.4,tone:1,rough:.4,follow:0,brush:.55,peel:.0055,scratch:.3,specular:1,own:.34,long:.5},{
    deck:{board:.038,boardTint:.12,caulk:.004,seam:0xd9a441,seamWood:1}
  }),
  leather:surface({layer:'vinyl',tile:[.1,.1],relief:.42,rough:.5,tone:.28,sheen:.28,sheenRough:.6,wetDark:.08},{
    vinyl:{},hide:{layer:'hide',tile:[.096,.096],relief:.5,sheen:.18,rough:.7,wetDark:.3},alcantara:{layer:'suede',tile:[.08,.08],relief:.5,tone:.6,sheen:.75,sheenRough:.42,sheenTint:.55,wetDark:.5},
    perforated:{holes:1},twill:{layer:'twill',tile:[.048,.048],relief:.35,tone:.2}
  }),
  fabric:surface({layer:'weave',tile:[.045,.045],relief:.6,tone:.5,rough:.3,sheen:.55,sheenRough:.65,wetDark:.5},{
    weave:{},webbing:{layer:'webbing',tile:[.048,.048],relief:.55,sheen:.35},carpet:{layer:'carpet',tile:[.09,.09],relief:.8,tone:.8,sheen:.4,sheenRough:.8},
    neoprene:{layer:'suede',tile:[.06,.06],relief:.3,tone:.25,sheen:.3},braid:{layer:'webbing',tile:[.018,.018],relief:.6}
  }),
  rubber:surface({layer:'grain',tile:[.05,.05],relief:.22,rough:.4,tone:.15,specular:.8,wetDark:.12},{
    eva:{layer:'suede',tile:[.07,.07],relief:.35,tone:.3,sheen:.12,sheenRough:.8},ribbed:{ribs:1}
  }),
  plastic:surface({layer:'grain',tile:[.04,.04],relief:.3,rough:.35,tone:.1,scratch:.2},{
    gloss:{coat:.6,coatRough:.05,relief:0,peel:.004,scratch:.9},satin:{relief:.12},dial:{relief:0,scratch:0,lit:1},label:{relief:0},clear:{relief:0,ink:1}
  }),
  chrome:surface({metal:1,peel:.0011,scratch:.3}),
  alloy:surface({metal:1,scratch:.4,layer:'cast',tile:[.04,.04],relief:.1,rough:.3},{
    brushed:{layer:'brushed',tile:[.3,.06],relief:.32,rough:.8,tone:.12,brush:.78,across:true},cast:{relief:.75,rough:.6,tone:.1,scratch:0},
    polished:{relief:0,rough:0,peel:.0016,scratch:.45},anodised:{relief:.12,rough:.2},machined:{layer:'brushed',tile:[.3,.04],relief:.5,brush:.7,across:true},blur:{blur:1}
  }),
  nonskid:surface({layer:'pebble',tile:[.12,.12],relief:.9,tone:.25,rough:.3,wetDark:.12},{
    pebble:{},diamond:{layer:'diamond',tile:[.048,.048]},star:{layer:'star',tile:[.056,.056]}
  }),
  glass:surface({glass:1,ior:1.52},{smoke:{glass:1,smoke:1},dial:{glass:1,dry:1},lamp:{glass:1,dry:1},mirror:{mirror:1,metal:1}}),
  screen:surface({screen:1,scratch:.5}),
  light:surface({lamp:1},{red:{},green:{},white:{},amber:{},blue:{}}),
  skin:surface({layer:'hide',tile:[.03,.03],relief:.4,rough:.4,tone:.15,sheen:.12,sheenRough:.4,ior:1.4,skin:1}),
  suit:surface({layer:'weave',tile:[.024,.024],relief:.5,tone:.35,rough:.2,sheen:.4,sheenRough:.6,wetDark:.4},{gloss:{coat:.3,coatRough:.35}})
};

const words=name=>String(name).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const lampColours=['red','green','white','amber','blue'];

// A Blender suffix (.001) or a label never changes the finish.
export function finishOf(name){
  const [first,...rest]=words(name);
  const id=Object.hasOwn(surfaces,first)?first:'plastic';
  const {values,variants}=surfaces[id];
  const variant=rest.filter(w=>Object.hasOwn(variants,w));
  const look=Object.assign({},values,...variant.map(w=>variants[w]));
  if(id==='light')look.colour=rest.find(w=>lampColours.includes(w))??'white';
  return {id,known:id===first,variant,look};
}
