// Cost of the audio thread part: renders one captured frame of a ride for
// some seconds and reports processor time, not wall time.
//   node tools/audio/bench.mjs [boat] [course] [view] [seconds of audio]
import {Ride,camera,dt} from './ride.mjs';
import {loadClips,RATE,BLOCK} from './render.mjs';
import {Scene} from '../../src/audio/scene.js';
import {hullSound} from '../../src/audio/boats.js';
import {makeWorld} from '../../src/audio/dsp/index.js';

const [boat='cat',course='keys',view='3',seconds='20']=process.argv.slice(2);
const clips=await loadClips(),ride=new Ride({boat,course,speed:25,throttle:1}),{train}=ride,scene=new Scene(),cam=camera(+view);
let frame;
for(let i=0;i<90;i++){
  ride.step();ride.aim(cam);
  frame=scene.frame({body:ride.body,boat:ride.boat,drives:ride.drives,sea:ride.sea,env:ride.env,camera:cam.lens,pilot:cam.pilot,powertrain:train,real:dt,rate:1,events:[]},0);
}
const {world}=makeWorld(RATE);
world.message({clips});world.message({boat:hullSound(ride.boat)});
const L=new Float32Array(BLOCK),R=new Float32Array(BLOCK),noise=new Float32Array(BLOCK).map(()=>Math.random()-.5);
const inputs=Array.from({length:train.engines.length*4},()=>noise);
const run=s=>{
  const a=process.cpuUsage(),n=Math.round(s*RATE/BLOCK);
  for(let k=0,t=run.t??0;k<n;k++,run.t=t+=BLOCK/RATE){
    if(k%6===0)world.message({frame:{...frame,at:t,emitters:frame.emitters,events:k%700===0?[{type:'slam',delay:0,crack:.8,bright:.6,in:1,boom:.8,hz:50,length:.2,splash:.4,fall:.2,tools:.1,weight:.6,strength:1,x:0,z:-2}]:[]}});
    world.render(inputs,L,R,t);
  }
  const u=process.cpuUsage(a);
  return (u.user+u.system)/1e4/s;
};
run(4);
const cost=[run(+seconds/3),run(+seconds/3),run(+seconds/3)];
console.log(boat,course,'view',view,'audio thread',cost.map(v=>v.toFixed(2)).join(' '),'% of a core, level',(world.stats.level+120).toFixed(1),'dB SPL');
