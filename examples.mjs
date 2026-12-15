import {tropicalPreset} from './src/water-settings.js';
import {makeVessel} from './src/vessel.js';
import {Hydro} from './src/hydro.js';
import {makeDrive} from './src/drives.js';
import {writeFile,mkdir} from 'node:fs/promises';
import {zipSync,strToU8} from 'three/addons/libs/fflate.module.js';
const demo=makeVessel();
const sim=new Hydro(demo.triangles,demo);
demo.designDraft=sim.designDraft;
const {mass,cg}=demo;
const env={ao:1,gi:1,reach:1,microWaves:1,waterColor:'atlantic',detail:1,whitecaps:1,wave:.3,period:4.7,steepness:.72,choppiness:.5,wind:4,direction:32,hour:15.5,cloud:'cumulus',seed:18,xray:false,cycle:0,windage:true};
const twin=(kind,offset)=>[-offset,offset].map(x=>({...makeDrive(kind,demo),x}));
await mkdir('examples',{recursive:true});
async function sample(name,items,options){
  const settings={version:1,name,mass,cg,rho:1025,items,env:{...env,...options}};
  const zip=zipSync({'keel.json':strToU8(JSON.stringify(settings,null,2))});
  await writeFile('examples/'+name+'.keel',zip);
}
await sample('Aster-Jets',[...twin('jet',.59),{...makeDrive('electric',demo),y:.255,z:-2.2}],{hour:17.8,wave:.17,wind:2,waterColor:"tropical",detail:.86});
await sample('Aster-Rolled-Jets',twin('jet',.59).map(j=>({...j,roll:j.x<0?15:-15})),
  {...tropicalPreset,hour:13.6,cloudCover:.7,waterResolution:'high',wakeResolution:256,interaction:true});
await sample('Aster-Trim',[...twin('stern',.58),...twin('ducktail',1.14).map(t=>({...t,y:.41,width:.43,chord:.49,trim:3}))],{wave:.45,wind:6,period:5});
await sample('Aster-Static',[],{wave:0,wind:0,choppiness:0,xray:true});
await sample('Aster-Wake',twin('stern',.61),{wave:0,wind:0,choppiness:0,interaction:true});
await sample('Aster-Chop',twin('stern',.61),{wave:1.15,period:4.7,wind:7,direction:166,choppiness:.92,waterColor:"coastal",whitecaps:1.28});
await sample('Aster-Storm',twin('stern',.61),{
  wave:4.5,period:9,choppiness:.9,wind:23,direction:32,windLinked:false,windDirection:130,
  crestSprayGain:1.35,waterColor:'nordic',hour:16.5,cloudCover:1.4,cloudDetail:2,
  exposure:-.3,toneMap:'agx'
});
await sample('Aster-Sunshafts',twin('stern',.61),{
  wave:.82,period:6,choppiness:.63,wind:6,direction:32,
  hour:17.5,cloudCover:1.2,cloudDetail:2,haze:.95,fog:.20,fogHeight:110,rays:1.6,
  toneMap:'agx',exposure:-.3
});
await sample('Aster-Thunderstorm',twin('stern',.61),{
  wave:2.65,period:7.8,choppiness:.9,wind:17,direction:32,windLinked:false,windDirection:105,
  rain:48,lightning:.8,hour:17.45,exposure:-.8,waterColor:'nordic',fog:.10,fogHeight:95,
  crestSprayGain:1.30,cloudCover:1.25,cloudDetail:1,toneMap:'agx'
});
await sample('Aster-Turn',twin('stern',.61),{wave:0,wind:0,windage:false,interaction:true,grip:1});
await sample('Aster-Ripples',[],{wave:0,wind:7,windage:false,cloud:'clear',interaction:false,detail:0,whitecaps:0,microWaves:1.6});
await sample('Aster-Lagoon',twin('stern',.61),{wave:.46,wind:5.7,period:5.1,direction:158,waterColor:'lagoon',choppiness:.63,reach:1.35,microWaves:1.1,gi:1.2});
await sample('Aster-Sandbanks',twin('stern',.61),{...tropicalPreset,hour:13.6,cloudCover:.7});
const tri=demo.triangles, vertices=new Map(),faces=[];
for(let i=0;i<tri.length;i+=9){
  const face=[];
  for(let j=0;j<9;j+=3){
    const xyz=[...tri.slice(i+j,i+j+3)].join(' ');
    if(!vertices.has(xyz))vertices.set(xyz,vertices.size+1);
    face.push(vertices.get(xyz));
  }
  faces.push('f '+face.join(' '));
}
await writeFile('examples/Aster-Hull.obj',['# Keel closed demonstrator shell, metres, +Y up, -Z bow','o AsterHull',...[...vertices.keys()].map(s=>'v '+s),...faces].join('\n')+'\n');
