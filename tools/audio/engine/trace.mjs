// Drive the real simulator without a picture and keep what the engines feel:
// throttle, speed through the water, immersion and shaft power at 60 Hz.
// The offline renders of the engine voices use these traces.
//
//   node tools/audio/engine/trace.mjs <out folder> [boat ...]
import fs from 'node:fs/promises';
import path from 'node:path';
import {Group,Scene} from 'three';
import {Hydro} from '../../../src/hydro.js';
import {Ocean} from '../../../src/ocean.js';
import {makeDesign} from '../../../src/fleet.js';
import {makeVessel} from '../../../src/vessel.js';
import {WindLoad} from '../../../src/aero.js';
import {Drives,makeDrive} from '../../../src/drives.js';

const dt=1/60,flat={sample(x,z,out){out.h=out.vx=out.vy=out.vz=0;return out}};
// A sea that throws each boat clear of the water now and then.
const seas={
  aster:{wave:.9,wind:9,period:5.2},warpath:{wave:1.1,wind:9,period:5.4},offshore:{wave:1.1,wind:9,period:5.4},
  b24:{wave:.8,wind:8,period:4.6},aquarama:{wave:.35,wind:5,period:3.6},sport:{wave:.5,wind:6,period:3.8},
  cat:{wave:.7,wind:7,period:4.6},pwc:{wave:.45,wind:6,period:3.4},f1:{wave:.14,wind:4,period:2.8},unlimited:{wave:.16,wind:4,period:3.2}
};
export function drive(id,scenario){
  const {boat,items}=id==='aster'?{boat:makeVessel(),items:[]}:makeDesign(id);
  if(id==='aster')for(const x of [-.61,.61])items.push({...makeDrive('stern',boat),x,hp:400});
  const env={wave:0,wind:0,period:4.9,direction:0,steepness:.72,choppiness:.5,swell:1,crestShape:1,seabed:'deep',islands:false,
    interaction:false,windage:true,...(scenario==='waves'?seas[id]:{})};
  const h=new Hydro(boat.triangles,boat),drives=new Drives(new Group()),air=new WindLoad(boat);
  let sea=flat;
  if(scenario==='waves'){sea=new Ocean(new Scene());sea.set(env)}
  drives.rebuild(items,boat);
  const input={throttle:0,steer:0,trim:0,lateral:0,bucket:0};
  const loads=()=>{const out=drives.update(dt,h,sea,input);air.apply(out,h,env,sea);return out};
  h.prime(sea);
  const rows=[],plan=scenario==='waves'?[[1,.15],[34,1]]:[[2,0],[id==='aster'?45:32,1],[8,0],[6,.5]];
  let t=0;
  for(const [seconds,target] of plan)for(let i=0;i<seconds*60;i++){
    input.throttle+=(target-input.throttle)*(1-Math.exp(-dt*5.2));
    // Hold the course with a gentle hand on the wheel.
    input.steer=Math.max(-.5,Math.min(.5,-2*(2*(h.q.w*h.q.y+h.q.x*h.q.z))*-1-.6*h.omega.y*-1));
    sea.time=t+=dt;
    h.step(dt,sea,loads);
    if(!Number.isFinite(h.v.lengthSq()))return rows;
    rows.push([input.throttle,h.stats.surge||0,...drives.telemetry.flatMap(x=>[x.immersion,x.shaftWatts,x.thrust])].map(v=>Math.round(v*1000)/1000));
  }
  return rows;
}
if(process.argv[1]&&import.meta.url.endsWith(path.basename(process.argv[1]))){
  const [out,...ids]=process.argv.slice(2);
  await fs.mkdir(out,{recursive:true});
  for(const id of ids.length?ids:Object.keys(seas))for(const scenario of ['flat','waves']){
    const t0=Date.now(),rows=drive(id,scenario);
    await fs.writeFile(path.join(out,id+'-'+scenario+'.json'),JSON.stringify(rows));
    const speed=rows.map(r=>r[1]),wet=rows.map(r=>r[2]);
    const at=Math.round((scenario==='flat'?2+(id==='aster'?45:32):30)*60)-1;
    console.log(id,scenario,'top',Math.max(...speed).toFixed(1),'m/s, at the end of full power',(speed[at]??NaN).toFixed(1),
      'dry share',(wet.filter(w=>w<.3).length/wet.length).toFixed(3),rows.length,'steps',((Date.now()-t0)/1000).toFixed(0),'s');
  }
}
