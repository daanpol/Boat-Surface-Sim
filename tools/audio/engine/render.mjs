// Render the engine voices without a browser, driven by the real powertrain.
//
//   node tools/audio/engine/render.mjs --out <folder> [--boat warpath,cat] [--scene idle,sweep,full,lift,jumps,away,start] [--stems]
//
// Writes <boat>-<scene>.wav (stereo, engines left and right of the middle, as
// heard a few metres behind the boat) and .json with the speed of the crank.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {Powertrain} from '../../../src/powertrain.js';
import {boats,engines,voiceDef,installation} from '../../../src/audio/engine/engines.js';
import {makeKit} from '../../../src/audio/engine/processor.js';

export const RATE=48000,STEP=RATE/60;
export const STEMS=['exhaust','intake','mech','prop'];
export const TRACES='C:/Claude Scratch/BoatSim/shots/sound-engine/traces/';
const twins=new Set(['aster','warpath','aquarama','offshore','cat']);

// Lever, speed share and wetness for every 1/60 s of a scene.
function trace(id,name){
  const file=TRACES+id+'-'+name+'.json';
  return fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):null;
}
// Height of an outlet at the waterline above small harbour ripples.
const ripple=t=>.012+.022*Math.sin(2.1*t)+.016*Math.sin(3.37*t+1)+.012*Math.sin(5.3*t+2.2);
export function scene(id,name){
  const rows=[],hold=(seconds,f)=>{const n=Math.round(seconds*60);for(let i=0;i<n;i++)rows.push(f(i/n,i/60))};
  const fit=boats[id];
  if(name==='idle')hold(5,(u,t)=>[0,0,1,ripple(t)]);
  if(name==='start')hold(12,(u,t)=>[0,0,1,ripple(t)]);
  if(name==='full')hold(5,()=>[1,1,1]);
  if(name==='mid')hold(4,()=>[.35,.62,1]);
  if(name==='sweep'){hold(1,()=>[0,0,1]);hold(12,u=>[.03+.97*u**1.6,.1+.9*u**1.1,1]);hold(1,()=>[1,1,1])}
  if(name==='lift'){hold(2,()=>[1,1,1]);hold(5,(u,t)=>[0,Math.exp(-t/3.2),1])}
  if(name==='jumps'){
    // Three leaves of the water, 0.35, 0.6 and 0.9 s long.
    hold(1.2,()=>[1,.95,1]);
    for(const air of [.35,.6,.9]){hold(air,()=>[1,.95,0]);hold(.12,u=>[1,.95,u*.8]);hold(1.1,()=>[1,.94,1])}
  }
  if(name==='away'){
    const t=trace(id,'flat');
    if(t)for(const [lever,surge,wet] of t.slice(60,60+14*60))rows.push([lever,Math.max(0,surge)/fit.speed,wet]);
    else hold(12,(u,t)=>[Math.min(1,t/.4),1-Math.exp(-t/5),1]);
  }
  if(name==='sea'){
    const t=trace(id,'waves');
    if(t)for(const [lever,surge,wet] of t.slice(12*60,24*60))rows.push([lever,Math.max(0,surge)/fit.speed,wet]);
  }
  return rows;
}

// One engine through one scene. Returns the stems and the crank speed.
export function play(id,rows,{index=0,count=1,cold=false,def={},voices}={}){
  const {Voice}=voices??makeKit(),fit=boats[id],boat=id==='aster'?{isAster:true}:{fleetId:id};
  const items=Array.from({length:Math.max(count,index+1)},(_,i)=>({type:fit.drive,x:i-.5*(count-1),y:.4,z:5,enabled:true}));
  const spec=engines[fit.engine],telemetry=items.map(()=>({immersion:1,ratedHp:spec.watts/745.6998715822702}));
  const train=new Powertrain({items,telemetry,boat}),body={stats:{surge:0}},engine=train.engines[index];
  if(cold)train.reset(true);
  else if(rows.length){
    // Arrive at the first row in balance.
    body.stats.surge=rows[0][1]*fit.speed;telemetry.forEach(t=>t.immersion=rows[0][2]);
    for(let i=0;i<600;i++)train.step(1/60,{throttle:rows[0][0]},body);
  }
  const voice=new Voice({...voiceDef(installation(fit.drive,boat),index),...def});
  const n=rows.length*STEP,out=Object.fromEntries(STEMS.map(k=>[k,new Float32Array(n)])),rpm=[];
  rows.forEach(([lever,v,wet,outlet],i)=>{
    body.stats.surge=v*fit.speed;telemetry.forEach(t=>t.immersion=wet);
    train.step(1/60,{throttle:lever},body);
    if(outlet!==undefined)engine.outlet=outlet-(index?.006:0);
    voice.set(stateOf(engine,v),i===0);
    const view={};
    for(const k of STEMS)view[k]=out[k].subarray(i*STEP,(i+1)*STEP);
    voice.render(STEP,view);
    rpm.push(engine.rpm);
  });
  return {out,rpm,engine};
}
export const stateOf=(e,way)=>({rpm:e.rpm,load:e.load,throttle:e.throttle,boost:e.boost,belt:e.belt,cut:e.cut,wet:e.wet,way:way??e.way??0,
  map:e.map,running:e.running,cranking:e.cranking,catching:e.catching,cold:e.cold,outlet:e.outlet,glide:.016,slip:e.slip,gear:e.gear,n1:e.n1,n2:e.n2,pace:1});

export function wav(file,channels,gain=0){
  const n=channels[0].length,c=channels.length;
  let peak=0;
  for(const x of channels)for(const v of x)if(Math.abs(v)>peak)peak=Math.abs(v);
  const g=gain||.89/Math.max(peak,1e-9),b=Buffer.alloc(44+2*n*c);
  b.write('RIFF',0);b.writeUInt32LE(36+2*n*c,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(c,22);
  b.writeUInt32LE(RATE,24);b.writeUInt32LE(RATE*2*c,28);b.writeUInt16LE(2*c,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(2*n*c,40);
  for(let i=0;i<n;i++)for(let k=0;k<c;k++)b.writeInt16LE(Math.round(32767*Math.max(-1,Math.min(1,g*channels[k][i]))),44+2*(i*c+k));
  fs.writeFileSync(file,b);
  return {peak,g};
}
// A listener four metres behind the boat: stems by distance, engines apart.
const NEAR={exhaust:1/4,intake:1/6.5,mech:1/6,prop:1/4.5};
export function mix(list){
  const n=list[0].out.exhaust.length,left=new Float32Array(n),right=new Float32Array(n);
  list.forEach(({out},i)=>{
    const pan=list.length>1?(i?.62:.38):.5,l=Math.cos(pan*Math.PI/2)*1.41,r=Math.sin(pan*Math.PI/2)*1.41;
    for(const k of STEMS){const x=out[k],g=NEAR[k];for(let s=0;s<n;s++){left[s]+=l*g*x[s];right[s]+=r*g*x[s]}}
  });
  return [left,right];
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const args={};
  for(let i=2;i<process.argv.length;i++){const a=process.argv[i].slice(2),b=process.argv[i+1];args[a]=b===undefined||b.startsWith('--')?true:(i++,b)}
  const out=args.out??'C:/Claude Scratch/BoatSim/shots/sound';
  fs.mkdirSync(out,{recursive:true});
  for(const id of args.boat?args.boat.split(','):Object.keys(boats))for(const name of (args.scene??'idle,sweep,full,lift,jumps,away').split(',')){
    const rows=scene(id,name);
    if(!rows.length)continue;
    const count=twins.has(id)?2:1,t0=process.cpuUsage();
    const list=Array.from({length:count},(_,index)=>play(id,rows,{index,count,cold:name==='start'}));
    const cpu=process.cpuUsage(t0).user/1e4/(rows.length/60)/count,base=path.join(out,id+'-'+name);
    const {g,peak}=wav(base+'.wav',mix(list));
    fs.writeFileSync(base+'.json',JSON.stringify({times:rows.map((_,i)=>+((i+.5)/60).toFixed(4)),rpm:list[0].rpm.map(v=>+v.toFixed(1)),gain:g}));
    if(args.stems)for(const k of STEMS)wav(base+'-'+k+'.wav',[list[0].out[k]]);
    const bad=STEMS.some(k=>list.some(l=>l.out[k].some(v=>!Number.isFinite(v))));
    console.log(id,name,(rows.length/60).toFixed(1)+' s','peak',(20*Math.log10(peak)+120).toFixed(1)+' dB','cpu',cpu.toFixed(1)+'% per engine',bad?'BAD NUMBERS':'');
  }
}
