// Renders a scripted ride to sound files, in Node and much faster than real
// time. One ride, any number of listeners.
//
//   node tools/audio/render.mjs --boat cat --course keys --views 3,1,10 --out "C:/Claude Scratch/BoatSim/shots/sound/a"
//
// --script full | idle | cruise | jumps   --seconds 40   --env '{"wave":1}'
// --engine off | on                       --solo engines|water|wind|heli|places
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {Ride,camera,dt,scripts,follow} from './ride.mjs';
import {Scene} from '../../src/audio/scene.js';
import {Blows,slamEvent} from '../../src/audio/blows.js';
import {Places} from '../../src/audio/places.js';
import {Mask} from '../../src/audio/mask.js';
import {hullSound} from '../../src/audio/boats.js';
import {makeWorld} from '../../src/audio/dsp/index.js';
import {makeKit} from '../../src/audio/engine/processor.js';
import {voiceDef} from '../../src/audio/engine/engines.js';

export const RATE=48000,BLOCK=128;
export const views=['orbit','chase','fixed','helm','starboard','overhead','flyby','under','bow','stern','pass','heli'];

// The cuts of the build, decoded once per change by the Python helper.
export async function loadClips(){
  const folder=path.join(os.tmpdir(),'keel-clips'),table=JSON.parse(await fs.readFile('assets/audio/world.json','utf8')),clips={};
  const stale=[];
  for(const group of Object.keys(table)){
    const from='assets/audio/world-'+group+'.opus',to=path.join(folder,'world-'+group+'.f32');
    const [a,b]=await Promise.all([fs.stat(from),fs.stat(to).catch(()=>null)]);
    if(!b||b.mtimeMs<a.mtimeMs)stale.push(from);
  }
  if(stale.length)execFileSync('python',['-I','tools/audio/decode.py',folder,...stale],{stdio:'inherit'});
  for(const [group,rows] of Object.entries(table)){
    const raw=await fs.readFile(path.join(folder,'world-'+group+'.f32'));
    const all=new Float32Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
    for(const [name,[start,length,level]] of Object.entries(rows))
      clips[name]={data:all.subarray(Math.round(start*RATE),Math.round((start+length)*RATE)),level};
  }
  return clips;
}

export async function writeWav(file,channels,rate=RATE){
  const n=channels[0].length,c=channels.length,b=Buffer.alloc(44+n*c*3);
  b.write('RIFF',0);b.writeUInt32LE(36+n*c*3,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(c,22);
  b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*c*3,28);b.writeUInt16LE(c*3,32);b.writeUInt16LE(24,34);b.write('data',36);b.writeUInt32LE(n*c*3,40);
  for(let i=0,o=44;i<n;i++)for(let k=0;k<c;k++,o+=3)b.writeIntLE(Math.max(-8388608,Math.min(8388607,Math.round(channels[k][i]*8388607))),o,3);
  await fs.mkdir(path.dirname(file),{recursive:true});
  await fs.writeFile(file,b);
}

// The real engine voices, straight from their classes.
const STEMS=['exhaust','intake','mech','prop'];
let kit;
export function engineVoice(e,index){
  kit??=makeKit();
  const voice=new kit.Voice(voiceDef(e.fit,index)),out=Object.fromEntries(STEMS.map(k=>[k,new Float32Array(BLOCK)])),list=Object.values(out);
  let first=true;
  return {
    speed:e.fit.speed,
    update(way=0){
      voice.set({rpm:e.rpm,load:e.load,throttle:e.throttle,boost:e.boost,belt:e.belt,cut:e.cut,wet:e.wet,way:e.way??way,map:e.map,
        running:e.running,glide:.016,slip:e.slip,gear:e.gear,n1:e.n1,n2:e.n2,pace:1},first);
      first=false;
    },
    render(){voice.render(BLOCK,out);return list}
  };
}

export async function renderRide({boat='cat',course='keys',view=[3],script='full',seconds=40,env={},engine='on',solo,start={},onFrame}){
  const clips=await loadClips();
  const ride=new Ride({boat,course,env,...start});
  const {train}=ride;
  const voices=engine==='off'?[]:train.engines.slice(0,4).map(engineVoice);
  const blows=new Blows(),plan=scripts[script];
  const hull=hullSound(ride.boat);
  const ears=view.map(mode=>{
    const made=makeWorld(RATE);
    made.world.message({clips});made.world.message({boat:hull});
    return {mode,cam:camera(mode),scene:new Scene(),places:new Places(),mask:new Mask(),world:made.world,out:[[],[]],trace:[]};
  });
  const L=new Float32Array(BLOCK),R=new Float32Array(BLOCK),total=Math.round(seconds*RATE/BLOCK);
  let next=0,frames=0;const log=[];
  const used=process.cpuUsage(),t0=performance.now();let dsp=0,front=0;
  for(let k=0;k<total;k++){
    const now=k*BLOCK/RATE;
    if(now>=next){
      follow(ride,plan);
      blows.step(ride.body,dt);
      const hits=blows.take();
      log.push(...hits);
      const a=performance.now();
      for(const e of ears){
        ride.aim(e.cam);
        const {lens,pilot}=e.cam,events=hits.map(b=>slamEvent(b,hull.blow,0));
        e.scene.blowAt=hits.length?[hits.at(-1).x,hits.at(-1).z]:e.scene.blowAt;
        const right=e.scene.listener.right.set(1,0,0).applyQuaternion(lens.quaternion);
        const place=e.places.step({course:ride.course,env:ride.env,eye:lens.position,right,dt});
        events.push(...place.events,...e.mask.step(dt,e.scene.ear?.mask,ride.neck.loads));
        const frame=e.scene.frame({body:ride.body,boat:ride.boat,drives:ride.drives,sea:ride.sea,env:ride.env,camera:lens,pilot,powertrain:train,
          real:dt,rate:1,events,calls:place.calls,beds:place.beds,echo:place.echo,blow:hits.reduce((m,b)=>Math.max(m,b.strength),0)},now);
        if(solo)for(const key of ['engines','water','wind','heli','places'])if(!solo.includes(key))frame.volume[key]=0;
        e.world.message({frame});
        onFrame?.(e,frame,ride,train);
      }
      front+=performance.now()-a;
      for(const v of voices)v.update(Math.max(0,ride.body.stats.surge||0)/v.speed);
      next+=dt;frames++;
    }
    const inputs=[];
    voices.forEach((v,i)=>v.render().forEach((x,j)=>{inputs[i*4+j]=x}));
    const a=performance.now();
    for(const e of ears){
      e.world.render(inputs,L,R,now);
      e.out[0].push(L.slice());e.out[1].push(R.slice());
      if(k%38===0)e.trace.push([now,e.world.stats.level,e.world.stats.ear,e.world.stats.limit]);
    }
    dsp+=performance.now()-a;
  }
  const flat=list=>{const x=new Float32Array(list.length*BLOCK);list.forEach((b,i)=>x.set(b,i*BLOCK));return x};
  ride.dispose();
  return {ears:ears.map(e=>({mode:e.mode,name:views[e.mode],channels:e.out.map(flat),trace:e.trace})),blows:log,
    cost:{dsp:dsp/seconds/10/ears.length,front:front/frames/ears.length,wall:(performance.now()-t0)/1000,cpu:process.cpuUsage(used).user/1e6}};
}

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve('tools/audio/render.mjs')){
  const args={boat:'cat',course:'keys',views:'3,1',script:'full',seconds:40,out:'C:/Claude Scratch/BoatSim/shots/sound/render',engine:'on'};
  for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
  const r=await renderRide({boat:args.boat,course:args.course==='none'?undefined:args.course,view:args.views.split(',').map(Number),script:args.script,
    seconds:+args.seconds,env:args.env?JSON.parse(args.env):{},engine:args.engine,solo:args.solo,start:args.start?JSON.parse(args.start):{}});
  for(const e of r.ears){
    const file=path.join(args.out,`${args.boat}-${args.script}-${e.name}${args.solo?'-'+args.solo:''}.wav`);
    await writeWav(file,e.channels);
    console.log(file,'levels dB SPL',e.trace.filter((_,i)=>i%30===0).map(t=>(t[1]+120).toFixed(0)).join(' '));
  }
  console.log('blows',r.blows.length,'strongest',r.blows.map(b=>b.strength).sort((a,b)=>b-a).slice(0,8).map(v=>v.toFixed(2)).join(' '));
  console.log('cost: audio thread',r.cost.dsp.toFixed(2),'% of a core per listener, frame',r.cost.front.toFixed(3),'ms, wall',r.cost.wall.toFixed(0),'s, cpu',r.cost.cpu.toFixed(0),'s');
}
