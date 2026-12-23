// One blow in still water, layer by layer: peak level in dB SPL at the ear.
//   node tools/audio/blow-test.mjs [boat] [view] [out.wav]
import {Ride,camera,dt} from './ride.mjs';
import {loadClips,RATE,BLOCK,writeWav} from './render.mjs';
import {Scene} from '../../src/audio/scene.js';
import {slamEvent} from '../../src/audio/blows.js';
import {hullSound} from '../../src/audio/boats.js';
import {makeWorld} from '../../src/audio/dsp/index.js';
const [id='cat',view='3',file]=process.argv.slice(2),clips=await loadClips();
const ride=new Ride({boat:id,env:{wave:0,wind:0}}),scene=new Scene(),cam=camera(+view),L=new Float32Array(BLOCK),R=new Float32Array(BLOCK);
for(let i=0;i<60;i++){ride.step();ride.aim(cam)}
const frame=(events,t)=>scene.frame({body:ride.body,boat:ride.boat,drives:ride.drives,sea:ride.sea,env:ride.env,camera:cam.lens,pilot:cam.pilot,powertrain:null,real:dt,rate:1,events,blow:0},t);
const layers={all:e=>e,crack:e=>({...e,boom:0,splash:0,tools:0,in:0}),ring:e=>({...e,boom:0,splash:0,tools:0,crackOff:1}),boom:e=>({...e,crack:0,splash:0,tools:0}),splash:e=>({...e,crack:0,boom:0,tools:0}),tools:e=>({...e,crack:0,boom:0,splash:0})};
const out=[[],[]];
for(const [strength,edge,flight] of [[.1,.05,0],[.3,.12,0],[1,.5,0],[2,.9,.3],[4,1.5,.6]]){
  const row=[];
  for(const [name,pick] of Object.entries(layers)){
    const {world}=makeWorld(RATE);world.message({clips});world.message({boat:hullSound(ride.boat)});
    const e=pick(slamEvent({strength,edge,flight,x:0,z:-1.5,speed:25,mass:ride.boat.mass},hullSound(ride.boat).blow,0));
    if(e.crackOff)world.hull.shots.play=()=>{};
    let peak=0;
    world.message({frame:frame([],0)});
    for(let k=0;k<1.6*RATE/BLOCK;k++){
      const t=k*BLOCK/RATE;
      if(k===60)world.message({frame:frame([e],t)});
      world.render([],L,R,t);
      if(k>=60)for(let i=0;i<BLOCK;i++)peak=Math.max(peak,Math.abs(world.bus.blow[0][i]+world.bus.water[0][i]));
      if(name==='all'){out[0].push(L.slice());out[1].push(R.slice())}
    }
    row.push(name+' '+(120+20*Math.log10(peak+1e-9)).toFixed(0));
  }
  console.log(id,'view',view,'strength',strength,row.join('  '));
}
const flat=l=>{const x=new Float32Array(l.length*BLOCK);l.forEach((b,i)=>x.set(b,i*BLOCK));return x};
if(file)await writeWav(file,out.map(flat));
