import {waveRates} from './wave-clock.js';
// The original, unsuffixed fields are layer 1 in existing .keel projects.
export const layerKey=(key,i)=>i===0?key:key+(i+1);
export const resolutions=[4,8,12,16,24];
export const layerRanges={
  wave:[0,8],period:[1,20],swell:[0,2],direction:[0,360],wind:[0,40],spread:[0,2],
  choppiness:[0,1],steepness:[0,1],waveScale:[.25,4],waveSpeed:[0,3],waveDepth:[0,500],
  waveOffset:[-60,60],waveLoop:[0,240],waveSeed:[0,9999],shortest:[0,10],opposition:[0,1]
};
const extra={waveEnabled:true,waveResolution:16,waveScale:1,waveSpeed:1,waveDepth:0,
  waveOffset:0,waveLoop:0,waveSeed:0,shortest:0,opposition:0};
export const singleLayer={...extra,waveEnabled2:false,waveEnabled3:false};
const appearanceDefaults={waveTopColor:'auto',waveTopThreshold:.27,waveTopGain:1,foamBlur:1,foamHeight:.35};
export const waveDefaults={...extra,...appearanceDefaults,waveFPS:30,normalSpeed:1,normalScale:1,normalDirection:0,normalCross:1,
  crestLife:.75,crestThreshold:1,crestAmount:1,crestDrift:1,crestBreakup:1};
for(const [i,profile] of [
  [1,{wave:.45,period:7.6,direction:116,wind:3,spread:.55,swell:.4,choppiness:.25,steepness:.55,waveSeed:173}],
  [2,{wave:.12,period:2.4,direction:248,wind:6,spread:1.2,swell:0,choppiness:.78,steepness:.7,waveSeed:391}]
]){
  for(const [key,value] of Object.entries({...extra,...profile,waveEnabled:false}))
    waveDefaults[layerKey(key,i)]=value;
}
const fields=[...Object.keys(layerRanges),'waveEnabled','waveResolution'];
export const layerKeys=[0,1,2].flatMap(i=>fields.map(k=>layerKey(k,i)));
export function waveLayers(s){
  const layers=[];
  for(let i=0;i<3;i++){
    if(!(s[layerKey('waveEnabled',i)]??i===0))continue;
    const profile={i};
    for(const k of fields)profile[k]=s[layerKey(k,i)]??extra[k];
    layers.push(profile);
  }
  return layers;
}

// Variances add for independent spectra. Report period and bearing of the
// strongest system, even when the first two layers are switched off.
export function seaState(s){
  let dominant=0,peak=-1,variance=0,steepness=0;
  for(let i=0;i<3;i++){
    if(!(s[layerKey('waveEnabled',i)]??i===0))continue;
    const h=s[layerKey('wave',i)]??0;
    variance+=h*h;
    if(h>0)steepness=Math.max(steepness,s[layerKey('steepness',i)]??0);
    if(h>peak){peak=h;dominant=i}
  }
  const i=dominant;
  return {wave:Math.sqrt(variance),steepness,direction:s[layerKey('direction',i)],
    period:s[layerKey('period',i)]*Math.sqrt(s[layerKey('waveScale',i)]??1),
    choppiness:s[layerKey('choppiness',i)]??.5,depth:s[layerKey('waveDepth',i)]||Infinity};
}

const controls={
  waveTopThreshold:[0,1],waveTopGain:[0,3],foamBlur:[0,2],foamHeight:[0,12],
  waveFPS:waveRates,windLinked:null,windDirection:[0,360],crestShape:[0,2],reach:[0,2],normalIntensity:[0,2],
  normalScale:[.2,5],normalSpeed:[0,3],normalDirection:[0,360],normalCross:[0,2],
  microWaves:[0,2],detail:[0,1.5],crossRipples:[0,2],causticGain:[0,2],
  foamOpacity:[0,1],wakeFoam:[0,2],hullFoam:[0,2],foamLife:[.5,9],whitecaps:[0,2],
  shoreFoam:[0,2],crestLife:[.1,15],crestThreshold:[0,2],crestAmount:[0,4],crestDrift:[0,4],crestBreakup:[0,2],
  crestSprayGain:[0,2]
};
for(let i=0;i<3;i++){
  for(const [key,range] of Object.entries(layerRanges))controls[layerKey(key,i)]=range;
  controls[layerKey('waveEnabled',i)]=null;
  controls[layerKey('waveResolution',i)]=resolutions;
}
export function checkWaveSettings(env,project=false){
  const color=env?.waveTopColor;
  if(color!=='auto'&&!(typeof color==='string'&&/^#[a-f0-9]{6}$/i.test(color)))
    throw Error('Invalid wave setting · waveTopColor');
  const values={waveTopColor:color};
  for(const [k,range] of Object.entries(controls)){
    if(project&&!(k in waveDefaults))continue; // existing project fields have their own legacy bounds
    const v=env?.[k];
    const valid=range===null?typeof v==='boolean':range.length>2?range.includes(v):
      Number.isFinite(v)&&v>=range[0]&&v<=range[1]&&(!k.startsWith('waveSeed')||Number.isInteger(v));
    if(!valid)throw Error('Invalid wave setting · '+k);
    values[k]=v;
  }
  return values;
}
export function wavePreset(env,name){
  return {format:'KEEL waves',version:1,name:name.trim().slice(0,64)||'My sea',settings:checkWaveSettings(env)};
}
export function readWavePreset(data){
  if(data?.format!=='KEEL waves'||data.version!==1||typeof data.name!=='string')throw Error('Choose a KEEL wave preset.');
  return wavePreset({...appearanceDefaults,waveFPS:waveDefaults.waveFPS,...data.settings},data.name);
}
