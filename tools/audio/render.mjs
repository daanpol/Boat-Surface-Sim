// Renders a scripted ride to sound files, in Node and much faster than real
// time. One ride, any number of listeners.
//
//   node tools/audio/render.mjs --boat cat --course keys --views 3,1,10 --out "C:/Claude Scratch/BoatSim/shots/sound/a"
//
// --script full | idle | cruise | jumps   --seconds 40   --env '{"wave":1}'
// --engine off | stand-in                 --solo engines|water|wind|heli|places
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {Ride,camera,dt} from './ride.mjs';
import {powertrain} from '../../src/powertrain.js';
import {Scene} from '../../src/audio/scene.js';
import {Blows,slamEvent} from '../../src/audio/blows.js';
import {Places} from '../../src/audio/places.js';
import {Mask} from '../../src/audio/mask.js';
import {hullSound} from '../../src/audio/boats.js';
import {makeWorld} from '../../src/audio/dsp/index.js';
import {slots} from '../../src/audio/slots.js';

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

// Lever and wheel over time: [from second, throttle, steer].
export const scripts={
  full:[[0,0,0],[4,1,0],[24,1,.55],[29,1,0],[34,0,0]],
  idle:[[0,0,0]],
  cruise:[[0,0,0],[2,.55,0]],
  jumps:[[0,1,0]],
  turns:[[0,1,0],[8,1,.7],[13,1,-.7],[18,1,0]]
};

// A stand-in for the engine voices: firing pulses with the right level.
class Standin{
  constructor(e){
    this.e=e;this.p=0;this.low=0;this.x=[0,1,2,3].map(()=>new Float32Array(BLOCK));this.s=7;
    this.loud=e.kind==='turbine'?122:e.places.exhaust.wet?112:127;
  }
  render(){
    const {e,x}=this,[exhaust,intake,mech,prop]=x;
    const fires=e.kind==='petrol2'?6:e.kind==='turbine'?0:({merc2100:2,rotax1630:1.5,d6:3,v10r:5}[e.id]??4);
    const level=10**((this.loud-26*(1-Math.min(1,.15+.85*e.load*Math.min(1,e.rpm/e.spec.rated)))-120)/20);
    const dp=fires*e.rpm/60/RATE;
    for(let i=0;i<BLOCK;i++){
      this.p+=dp;if(this.p>=1)this.p-=1;
      this.s=(Math.imul(this.s,1664525)+1013904223)|0;
      const n=this.s*4.656612873077393e-10;
      this.low+=.12*(n-this.low);
      const pulse=fires?2.6*Math.exp(-this.p*7)-.37:0;
      exhaust[i]=level*(pulse*.8+(fires?1.4:5)*this.low*(fires?Math.exp(-this.p*3):1));
      intake[i]=level*.2*n*(fires?Math.exp(-this.p*4):1);
      mech[i]=level*.08*n;prop[i]=level*.05*this.low;
    }
    return x;
  }
}

export async function renderRide({boat='cat',course='keys',view=[3],script='full',seconds=40,env={},engine='stand-in',solo,start={},onFrame}){
  const clips=await loadClips();
  const ride=new Ride({boat,course,env,...start});
  const train=powertrain(ride.drives);
  if(start.throttle)train.settle(ride.input,ride.body);
  const voices=engine==='off'?[]:train.engines.slice(0,4).map(e=>new Standin(e));
  const blows=new Blows(),plan=scripts[script];
  const ears=view.map(mode=>{
    const made=makeWorld(RATE);
    made.world.message({clips});made.world.message({boat:hullSound(ride.boat)});
    return {mode,cam:camera(mode),scene:new Scene(),places:new Places(),mask:new Mask(),world:made.world,out:[[],[]],trace:[]};
  });
  const L=new Float32Array(BLOCK),R=new Float32Array(BLOCK),total=Math.round(seconds*RATE/BLOCK);
  let next=0,frames=0;const log=[];
  const used=process.cpuUsage(),t0=performance.now();let dsp=0,front=0;
  for(let k=0;k<total;k++){
    const now=k*BLOCK/RATE;
    if(now>=next){
      const step=[...plan].reverse().find(p=>ride.time>=p[0])??plan[0];
      ride.control({throttle:step[1],steer:step[2]});
      ride.step();
      train.step(dt,ride.input,ride.body);
      blows.step(ride.body,dt);
      const hits=blows.take();
      log.push(...hits);
      const a=performance.now();
      for(const e of ears){
        ride.aim(e.cam);
        const {lens,pilot}=e.cam,events=hits.map(b=>slamEvent(b,ride.boat.length,0));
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
  const args={boat:'cat',course:'keys',views:'3,1',script:'full',seconds:40,out:'C:/Claude Scratch/BoatSim/shots/sound/render',engine:'stand-in'};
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
