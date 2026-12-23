import {filmDefaults,checkFilm} from './film.js';
import {checkFinishes} from './finish-settings.js';
import {waveDefaults,checkWaveSettings} from './wave-settings.js';
import {graphicsDefaults,legacyGraphics,checkGraphics} from './graphics.js';
import {zipSync,unzipSync,strToU8,strFromU8} from 'three/addons/libs/fflate.module.js';
import {readModel,prepareModel} from './import.js';
import {makeDrive,hasLeg,bollardThrust} from './drives.js';
import {makeDesign} from './fleet.js';
import {readEngineSamples,writeEngineSamples} from './engine-samples.js';
import {makeVessel} from './vessel.js';
import {download} from './instruments.js';
import {cloudList} from './clouds.js';
import {weigh,eyeLimit} from './mass-ui.js';
import {opticsDefaults,seabeds} from './water-settings.js';
import {resolutionDefaults,waterTriangleCounts,checkMapSizes} from './water-resolution.js';
export {resolutionDefaults};

export const waterColors=[
  ['atlantic','Atlantic blue'],['coastal','Coastal jade'],
  ['tropical','Tropical turquoise'],['lagoon','Clear lagoon'],['nordic','Nordic slate']
];
export const toneMaps=[['aces','ACES Filmic'],['agx','AgX filmic'],['neutral','Neutral'],['off','Off']];
export const cloudDetails=[[0,'Performance'],[1,'High'],[2,'Ultra']];
export const sprayVolumes=[['off','Off'],['performance','Performance'],['high','High'],['ultra','Ultra']];
export const waterResolutions=[['standard','Standard'],['high','High'],['ultra','Ultra']];
export const wakeResolutions=[128,256,512,1024,2048,4096].map(n=>[n,n+' × '+n]);
export const spectralResolutions=[[0,'Auto'],...wakeResolutions];
export const triangleOptions=[[0,'Auto'],...waterTriangleCounts.map(n=>[n,n.toLocaleString('en-GB')])];
export const wakeSpacings=[[0,'Auto'],...[2,4,5,8,10,20,40].map(cm=>[cm/100,cm+' cm'])];
const lightingDefaults={...filmDefaults,finishes:Object.freeze({}),contactAO:1,toneMap:'aces',exposure:0,cloudDetail:1,cloudCover:1,
  haze:1,fog:.12,fogHeight:55,rays:1,rain:0,lightning:0,cirrus:1,autoExposure:true,bloom:1};
export const lightFoam={foamOpacity:.80,wakeFoam:.75,hullFoam:.70,foamLife:5};
export const originalFoam={foamOpacity:1,wakeFoam:1,hullFoam:1,foamLife:9};
const surfaceDefaults={...waveDefaults,crossRipples:1,shoreFoam:1,causticGain:1,spread:1,blur:.75,sprayVolume:'high',ao:1,gi:1,reach:1,normalIntensity:1,microWaves:1,waterColor:'atlantic',whitecaps:1,detail:1,...opticsDefaults};
const loadDefaults={groundEffect:true,grip:1,sprayGain:1,driveSprayGain:1,crestSprayGain:1,windLinked:true,windDirection:32,airCdFront:.55,airCdAft:.60,airCdSide:.90};
export const audioDefaults={volume:.55,engineVolume:.8,waterVolume:.75,windVolume:.65,heliVolume:.75};
export const pilotDefaults={
  headMotion:true,headMeter:true,headStrength:1,headRoll:.55,headPitch:.35,lookAhead:.35,neckStiffness:1
};
export const pilotRanges={
  headStrength:[0,2],headRoll:[0,1],headPitch:[0,1],lookAhead:[0,1],neckStiffness:[.5,2]
};
export const defaults={...graphicsDefaults,swell:1,crestShape:1,...loadDefaults,wave:.3,period:4.7,steepness:.72,choppiness:.5,wind:4,direction:32,hour:15.5,cloud:'eagle',seed:18,xray:false,cycle:0,windage:true,interaction:true,...surfaceDefaults,...lightFoam,...audioDefaults,...lightingDefaults,...resolutionDefaults,...pilotDefaults};
export async function exportProject(boat,items,env){
  const {name,mass,cg,inertia,loads,rho,source,helmOverride}=boat;
  const files={},meta={version:1,name,mass,cg,inertia,loads,rho,items,env,helmOverride};
  if(boat.fleetId)meta.fleetId=boat.fleetId;
  writeEngineSamples(boat,meta,files);
  if(source){
    meta.import={options:source.options,names:source.files.map(f=>f.name)};
    for(const [i,f] of source.files.entries())files['model/'+i]=new Uint8Array(await f.arrayBuffer());
  }
  files['keel.json']=strToU8(JSON.stringify(meta,null,2));
  download(zipSync(files,{level:3}),name.replace(/[^\w-]/g,'_')+'.keel');
}
// The caller may unpack the stock model of a saved design before it is rebuilt.
export async function importProject(file,prepare=async()=>{}){
  const bytes=new Uint8Array(await file.arrayBuffer());
  let total=0;
  const files=unzipSync(bytes,{filter:item=>{
    total+=item.originalSize;
    if(total>600e6)throw Error('Project exceeds the 600 MB extraction limit.');
    return /^(keel\.json|model\/\d+|engine\/[012])$/.test(item.name);
  }});
  if(!files['keel.json'])throw Error('Missing keel.json');
  const spec=JSON.parse(strFromU8(files['keel.json']));
  const {version,name,mass,cg,inertia,loads,rho,items,helmOverride}=spec;
  // Projects predating grid controls used 128² pressure coupling and
  // followed the water preset for their visual spectrum.
  const env={...loadDefaults,choppiness:defaults.choppiness,interaction:defaults.interaction,...surfaceDefaults,...audioDefaults,...lightingDefaults,
    // The oldest files predate the selector and used AgX.
    toneMap:'agx',...resolutionDefaults,...originalFoam,wakeResolution:128,spectralResolution:0,...legacyGraphics,swell:0,crestShape:0,...pilotDefaults,...spec.env};
  // Old projects grouped wind with water. Preserve their silent mix.
  if(spec.env?.waterVolume===0){
    if(!('windVolume' in spec.env))env.windVolume=0;
    if(!('heliVolume' in spec.env))env.heliVolume=0;
  }
  checkGraphics(env);
  checkFilm(env);
  checkFinishes(env.finishes);
  checkMapSizes(env);
  for(const [key,[min,max]] of Object.entries(pilotRanges)){
    if(!Number.isFinite(env[key])||env[key]<min||env[key]>max)throw Error('Invalid pilot motion setting.');
  }
  if(!Number.isFinite(env.crestShape)||env.crestShape<0||env.crestShape>2)throw Error('Invalid crest sharpness.');
  if(!Number.isFinite(env.swell)||env.swell<0||env.swell>2)throw Error('Invalid long swell strength.');
  if(env.windLinked)env.windDirection=env.direction;
  if(!Number.isFinite(env.blur)||env.blur<0||env.blur>2)throw Error('Invalid motion blur strength.');
  if(!sprayVolumes.some(([id])=>id===env.sprayVolume))throw Error('Invalid volumetric spray quality.');
  if(!waterResolutions.some(([id])=>id===env.waterResolution))throw Error('Invalid water resolution.');
  if(!triangleOptions.some(([id])=>id===env.waterTriangles))throw Error('Invalid water triangle count.');
  if(!spectralResolutions.some(([id])=>id===env.spectralResolution))throw Error('Invalid spectral resolution.');
  if(!wakeResolutions.some(([id])=>id===env.wakeResolution))throw Error('Invalid hull wave grid size.');
  if(!wakeSpacings.some(([id])=>id===env.wakeSpacing))throw Error('Invalid hull wave grid spacing.');
  if(!toneMaps.some(([id])=>id===env.toneMap)||!Number.isFinite(env.exposure)||env.exposure< -3||env.exposure>3)
    throw Error('Invalid tone mapping or exposure.');
  if(!cloudDetails.some(([id])=>id===env.cloudDetail)||!Number.isFinite(env.cloudCover)||env.cloudCover<0||env.cloudCover>1.5)
    throw Error('Invalid cloud detail or coverage.');
  for(const [key,min,max] of [['haze',0,3],['fog',0,1],['fogHeight',5,250],['rays',0,2],['cirrus',0,2],['bloom',0,2]]){
    if(!Number.isFinite(env[key])||env[key]<min||env[key]>max)throw Error('Invalid atmosphere setting.');
  }
  if(!Number.isFinite(env.rain)||env.rain<0||env.rain>100||
     !Number.isFinite(env.lightning)||env.lightning<0||env.lightning>1)
    throw Error('Invalid rain or lightning setting.');
  for(const key of Object.keys(audioDefaults)){
    if(!Number.isFinite(env[key])||env[key]<0||env[key]>1)throw Error('Invalid sound level.');
  }
  for(const key of ['ao','contactAO','gi','reach','grip','sprayGain','driveSprayGain','crestSprayGain','airCdFront','airCdAft','airCdSide']){
    if(!Number.isFinite(env[key])||env[key]<0||env[key]>2)throw Error('Invalid load, light or surface setting.');
  }
  if(env.windDirection<0||env.windDirection>360)throw Error('Invalid wind bearing.');
  const triple=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite);
  if(helmOverride!==undefined&&!triple(helmOverride))throw Error('Invalid pilot eye position.');
  const known=['stern','jet','electric','ducktail','mercury','arneson','shaft'];
  const valid=d=>d&&known.includes(d.type)&&typeof d.enabled==='boolean'&&
    (d.finBias===undefined||(d.type==='arneson'&&Number.isFinite(d.finBias)&&d.finBias>=0&&d.finBias<=3))&&
    (d.hp===undefined||(d.type!=='ducktail'&&Number.isFinite(d.hp)&&d.hp>=0&&d.hp<=100000))&&
    ['x','y','z','thrust','steer','trim','heading','bucket','width','chord'].every(k=>Number.isFinite(d[k]));
  if(version!==1||typeof name!=='string'||!Number.isFinite(mass)||!Number.isFinite(rho)||rho<=0||mass<=0||!triple(cg)||
    (inertia&&(!triple(inertia)||Math.min(...inertia)<=0))||(loads&&(!Array.isArray(loads)||loads.length&&!weigh(loads)))||
    !Array.isArray(items)||!items.every(valid)||!Object.keys(defaults).every(k=>typeof env[k]===typeof defaults[k]&&(typeof env[k]!=='number'||Number.isFinite(env[k])))||
    ![...cloudList.map(v=>v[0]),'clear'].includes(env.cloud))throw Error('Incomplete or incompatible project.');
  if(env.wave<0||env.wave>8||env.period<1||env.period>20||env.wind<0||env.wind>40||env.steepness<0||env.steepness>1||env.choppiness<0||env.choppiness>1||env.hour<0||env.hour>=24)throw Error('Invalid sea settings.');
  checkWaveSettings(env,true);
  if(['normalIntensity','crossRipples','shoreFoam','causticGain','spread'].some(key=>env[key]<0||env[key]>2))
    throw Error('Invalid ocean surface setting.');
  if(env.foamOpacity<0||env.foamOpacity>1||env.wakeFoam<0||env.wakeFoam>2||
     env.hullFoam<0||env.hullFoam>2||env.foamLife<.5||env.foamLife>9)
    throw Error('Invalid foam setting.');
  if(env.microWaves<0||env.microWaves>2||!waterColors.some(([id])=>id===env.waterColor)||env.whitecaps<0||env.whitecaps>2||env.detail<0||env.detail>1.5)
    throw Error('Invalid water appearance settings.');
  if(!seabeds.some(([id])=>id===env.seabed)||env.bankDepth<.1||env.bankDepth>12||
     env.clarity<.25||env.clarity>2||env.ior<1.30||env.ior>1.40)
    throw Error('Invalid seabed or water optics settings.');
  for(const d of items)if(d.type==='jet'){
    if(d.roll===undefined)d.roll=0;
    if(!Number.isFinite(d.roll)||Math.abs(d.roll)>180)throw Error('Invalid waterjet roll angle.');
  }
  let boat;
  if(spec.import && spec.fleetId!==undefined)throw Error('Ambiguous vessel source.');
  if(spec.import){
    const {options,names}=spec.import;
    const source=names.map((n,i)=>new File([files['model/'+i]],n));
    const raw=await readModel(source);
    boat=prepareModel(raw.group,options);
    boat.source={files:source,options};
  }else{
    await prepare(spec.fleetId??'aster');
    boat=spec.fleetId===undefined?makeVessel():makeDesign(spec.fleetId).boat;
  }
  if(helmOverride!==undefined){
    if(helmOverride.some(v=>Math.abs(v)>eyeLimit(boat)))throw Error('Pilot eye position is out of range.');
    boat.helmOverride=helmOverride;
  }
  readEngineSamples(boat,spec,files);
  for(const d of items)if(d.hp!==undefined)d.thrust=Math.round(bollardThrust(d,boat,rho));
  for(const d of items)if(hasLeg(d)){
    const base=makeDrive(d.type,boat);
    d.legArea??=base.legArea;d.legSpan??=base.legSpan;
    if(!Number.isFinite(d.legArea)||d.legArea<0||d.legArea>100||
       !Number.isFinite(d.legSpan)||d.legSpan<.01||d.legSpan>50)
      throw Error('Invalid sterndrive leg dimensions.');
  }
  return {boat:Object.assign(boat,{name,mass,cg,inertia,loads,rho}),items,env:Object.fromEntries(Object.keys(defaults).map(k=>[k,env[k]]))};
}
