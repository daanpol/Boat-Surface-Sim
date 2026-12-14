import {zipSync,unzipSync,strToU8,strFromU8} from 'three/addons/libs/fflate.module.js';
import {readModel,prepareModel} from './import.js';
import {makeDrive} from './drives.js';
import {makeVessel} from './vessel.js';
import {download} from './instruments.js';
import {cloudList} from './clouds.js';
import {weigh} from './mass-ui.js';

export const waterColors=[
  ['atlantic','Atlantic blue'],['coastal','Coastal jade'],
  ['tropical','Tropical turquoise'],['lagoon','Clear lagoon'],['nordic','Nordic slate']
];
export const toneMaps=[['agx','AgX filmic'],['neutral','Neutral'],['off','Off']];
export const cloudDetails=[[0,'Performance'],[1,'High'],[2,'Ultra']];
const lightingDefaults={toneMap:'agx',exposure:0,cloudDetail:1,cloudCover:1,
  haze:1,fog:.12,fogHeight:55,rays:1,rain:0,lightning:0};
const surfaceDefaults={blur:.75,ao:1,gi:1,reach:1,microWaves:1,waterColor:'atlantic',whitecaps:1,detail:1};
const loadDefaults={grip:1,sprayGain:1,driveSprayGain:1,crestSprayGain:1,windLinked:true,windDirection:32,airCdFront:.55,airCdAft:.60,airCdSide:.90};
const audioDefaults={volume:.55,engineVolume:.8,waterVolume:.75};
export const defaults={...loadDefaults,wave:.3,period:4.7,steepness:.72,choppiness:.5,wind:4,direction:32,hour:15.5,cloud:'cumulus',seed:18,xray:false,cycle:0,windage:true,interaction:true,...surfaceDefaults,...audioDefaults,...lightingDefaults};
export async function exportProject(boat,items,env){
  const {name,mass,cg,inertia,loads,rho,source}=boat;
  const files={},meta={version:1,name,mass,cg,inertia,loads,rho,items,env};
  if(source){
    meta.import={options:source.options,names:source.files.map(f=>f.name)};
    for(const [i,f] of source.files.entries())files['model/'+i]=new Uint8Array(await f.arrayBuffer());
  }
  files['keel.json']=strToU8(JSON.stringify(meta,null,2));
  download(zipSync(files,{level:3}),name.replace(/[^\w-]/g,'_')+'.keel');
}
export async function importProject(file){
  const bytes=new Uint8Array(await file.arrayBuffer());
  let total=0;
  const files=unzipSync(bytes,{filter:item=>{
    total+=item.originalSize;
    if(total>600e6)throw Error('Project exceeds the 600 MB extraction limit.');
    return /^(keel\.json|model\/\d+)$/.test(item.name);
  }});
  if(!files['keel.json'])throw Error('Missing keel.json');
  const spec=JSON.parse(strFromU8(files['keel.json']));
  const {version,name,mass,cg,inertia,loads,rho,items}=spec;
  // Only backfill controls introduced after v1. Older projects have a 50% spectrum.
  const env={...loadDefaults,choppiness:defaults.choppiness,interaction:defaults.interaction,...surfaceDefaults,...audioDefaults,...lightingDefaults,...spec.env};
  if(env.windLinked)env.windDirection=env.direction;
  if(!Number.isFinite(env.blur)||env.blur<0||env.blur>2)throw Error('Invalid motion blur strength.');
  if(!toneMaps.some(([id])=>id===env.toneMap)||!Number.isFinite(env.exposure)||env.exposure< -3||env.exposure>3)
    throw Error('Invalid tone mapping or exposure.');
  if(!cloudDetails.some(([id])=>id===env.cloudDetail)||!Number.isFinite(env.cloudCover)||env.cloudCover<0||env.cloudCover>1.5)
    throw Error('Invalid cloud detail or coverage.');
  for(const [key,min,max] of [['haze',0,3],['fog',0,1],['fogHeight',5,250],['rays',0,2]]){
    if(!Number.isFinite(env[key])||env[key]<min||env[key]>max)throw Error('Invalid atmosphere setting.');
  }
  if(!Number.isFinite(env.rain)||env.rain<0||env.rain>100||
     !Number.isFinite(env.lightning)||env.lightning<0||env.lightning>1)
    throw Error('Invalid rain or lightning setting.');
  for(const key of Object.keys(audioDefaults)){
    if(!Number.isFinite(env[key])||env[key]<0||env[key]>1)throw Error('Invalid sound level.');
  }
  for(const key of ['ao','gi','reach','grip','sprayGain','driveSprayGain','crestSprayGain','airCdFront','airCdAft','airCdSide']){
    if(env[key]<0||env[key]>2)throw Error('Invalid load, light or surface setting.');
  }
  if(env.windDirection<0||env.windDirection>360)throw Error('Invalid wind bearing.');
  const triple=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite);
  const known=['stern','jet','electric','ducktail'];
  const valid=d=>known.includes(d.type)&&typeof d.enabled==='boolean'&&
    ['x','y','z','thrust','steer','trim','heading','bucket','width','chord'].every(k=>Number.isFinite(d[k]));
  if(version!==1||typeof name!=='string'||!Number.isFinite(mass)||!Number.isFinite(rho)||rho<=0||mass<=0||!triple(cg)||
    (inertia&&(!triple(inertia)||Math.min(...inertia)<=0))||(loads&&(!Array.isArray(loads)||loads.length&&!weigh(loads)))||
    !Array.isArray(items)||!items.every(valid)||!Object.keys(defaults).every(k=>typeof env[k]===typeof defaults[k]&&(typeof env[k]!=='number'||Number.isFinite(env[k])))||
    ![...cloudList.map(v=>v[0]),'clear'].includes(env.cloud))throw Error('Incomplete or incompatible project.');
  if(env.wave<0||env.wave>8||env.period<1||env.period>20||env.wind<0||env.wind>40||env.steepness<0||env.steepness>1||env.choppiness<0||env.choppiness>1||env.hour<0||env.hour>=24)throw Error('Invalid sea settings.');
  if(env.microWaves<0||env.microWaves>2||!waterColors.some(([id])=>id===env.waterColor)||env.whitecaps<0||env.whitecaps>2||env.detail<0||env.detail>1.5)
    throw Error('Invalid water appearance settings.');
  let boat;
  if(spec.import){
    const {options,names}=spec.import;
    const source=names.map((n,i)=>new File([files['model/'+i]],n));
    const raw=await readModel(source);
    boat=prepareModel(raw.group,options);
    boat.source={files:source,options};
  }else boat=makeVessel();
  for(const d of items)if(d.type==='stern'){
    const base=makeDrive('stern',boat);
    d.legArea??=base.legArea;d.legSpan??=base.legSpan;
    if(!Number.isFinite(d.legArea)||d.legArea<0||d.legArea>100||
       !Number.isFinite(d.legSpan)||d.legSpan<.01||d.legSpan>50)
      throw Error('Invalid sterndrive leg dimensions.');
  }
  return {boat:Object.assign(boat,{name,mass,cg,inertia,loads,rho}),items,env:Object.fromEntries(Object.keys(defaults).map(k=>[k,env[k]]))};
}
