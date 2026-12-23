// The files the owner listens to: one boat through its typical moments, with
// the real hull, cameras, water and mix.
//
//   node tools/audio/engine/listen.mjs aquarama [folder] [part of a name]
import fs from 'node:fs/promises';
import path from 'node:path';
import {renderRide,writeWav} from '../render.mjs';

const plans={
  aquarama:[
    ['1-start-and-idle-at-the-jetty',{course:'como',view:[9],seconds:22,env:{wave:.05},start:{cold:true},script:[[0,0,0]]}],
    ['2-pulling-away-over-the-hump',{course:'como',view:[1],seconds:26,env:{wave:.07},start:{},script:[[0,0,0],[2.5,.12,0],[5,.5,0],[7,1,0]]}],
    ['3-cruise-at-the-helm',{course:'como',view:[3],seconds:22,env:{wave:.1},start:{speed:17,throttle:.36},script:[[0,.36,0],[11,.42,.12],[16,.36,0]]}],
    ['4-full-speed-pass-by',{course:'como',view:[10],seconds:26,env:{wave:.08},start:{speed:24,throttle:1},script:[[0,1,0]]}],
    ['5-throttles-closed',{course:'como',view:[9],seconds:22,env:{wave:.07},start:{speed:22,throttle:.8},script:[[0,.8,0],[5,0,0]]}]
  ]
};
const [boat='aquarama',folder='C:/Claude Scratch/BoatSim/shots/sound/listen',part='']=process.argv.slice(2);
await fs.mkdir(folder,{recursive:true});
for(const [name,plan] of plans[boat])if(name.includes(part)){
  const speeds=[];
  const r=await renderRide({boat,...plan,onFrame:(e,f,ride,train)=>speeds.push([ride.time,...train.engines.map(x=>x.rpm),...train.engines.map(x=>x.outlet)])});
  const x=r.ears[0].channels,file=path.join(folder,boat+'-'+name+'.wav');
  let peak=0;
  for(const c of x)for(const v of c)peak=Math.max(peak,Math.abs(v));
  await writeWav(file,x);
  await fs.writeFile(file.replace('.wav','.json'),JSON.stringify({times:speeds.map(s=>s[0]),rpm:speeds.map(s=>s[1]),second:speeds.map(s=>s[2]),outlet:speeds.map(s=>s[speeds[0].length-2])}));
  console.log(file,'peak',(20*Math.log10(peak)).toFixed(1),'dBFS, loudness trace',r.ears[0].trace.filter((_,i)=>i%20===0).map(t=>t[1]?.toFixed?.(0)).join(' '));
}
