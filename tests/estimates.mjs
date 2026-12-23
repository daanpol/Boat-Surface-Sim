// Reproduce the worked examples in ESTIMATES.md, with no GUI or external inputs.
import {Group,Scene,Vector3} from 'three';
import {Hydro} from '../src/hydro.js';
import {makeVessel} from '../src/vessel.js';
import {WindLoad} from '../src/aero.js';
import {Ocean} from '../src/ocean.js';
import {Drives,makeDrive} from '../src/drives.js';
import {splashTip,BowSpray} from '../src/spray.js';
import {EmitterList} from '../src/spray/emitters.js';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const exportCSV=process.argv.includes('--csv');
const csv=['Hs_m,wave_bearing_deg,time_s,speed_kn,bow_slam_N,bow_impulse_Ns,bow_power_W,spray_parcels_per_s'];
const boat=makeVessel(),B=boat.beam,weight=boat.mass*9.80665;
const h=new Hydro(boat.triangles,boat),air=new WindLoad(boat),r=Math.PI/180;
const fixed=v=>Number(v.toFixed(4));
for(const bearing of [180,0,90,135]){
  const m=air.apply(null,h,{wind:10,windDirection:bearing});
  console.log('Wind',bearing,...[m.airFrontArea,m.airSideArea,m.airForward,m.airSide,m.airHeel,m.airYaw].map(fixed));
}
const tip=splashTip(1.6,39*r);
console.log('Wedge',tip);
const targets=[[3,3,.18],[3,6,.12],[4,3,.21],[4,6,.15]];
const cases=[];
for(const [fn,trim,target] of targets){
  const U=fn*Math.sqrt(9.80665*B);
  h.q.setFromAxisAngle(new Vector3(1,0,0),trim*r);
  h.v.set(0,0,-U);
  let lo=-.6,hi=2;
  for(let i=0;i<36;i++){
    h.pos.y=.5*(lo+hi);h.inspect();
    if(h.force.y>0)lo=h.pos.y;else hi=h.pos.y;
  }
  h.v.set(U*Math.sin(5*r),0,-U*Math.cos(5*r));
  h.grip=0;h.inspect();const bare=-h.force.x/weight;
  h.grip=1;h.inspect();const total=-h.force.x/weight;
  const speed2=fn*fn*Math.cos(5*r)**2;
  const extra=(total-bare)*(1+.70*speed2);
  cases.push({speed2,bare,extra,target});
  console.log('Drift reference',fn,trim,...[target,bare,total].map(fixed));
}
const rms=k=>Math.sqrt(cases.reduce((v,s)=>v+(s.target-s.bare-s.extra/(1+k*s.speed2))**2,0)/cases.length);
const grid=Array.from({length:201},(_,i)=>i/100);
console.log('Approximate fit',grid.sort((a,b)=>rms(a)-rms(b))[0],'RMS',fixed(rms(.70)));
assert.ok(rms(.70)<.025);

// Matched hydrostatic launch, twin drives. Air resistance included in all
// four runs. Discard the first ten seconds of acceleration and settling.
const scene=new Scene(),sea=new Ocean(scene),list=new EmitterList(),spray=new BowSpray(list),dt=1/60;
const drives=new Drives(new Group());
for(const [wave,dir] of [[0,180],[1.25,180],[1.25,165],[1.25,195]]){
  h.reset();h.grip=1;sea.interaction.reset();sea.time=0;spray.reset();
  const env={wave,wind:8,direction:dir,windDirection:180,period:4.7,choppiness:.90,steepness:.72,windage:true,interaction:true};
  sea.set(env);
  h.prime(sea);
  drives.rebuild([-.61,.61].map(x=>({...makeDrive('stern',boat),x})),boat);
  const cmd={throttle:.82,steer:0,trim:0,lateral:0,bucket:0};
  const action=()=>{
    const out=drives.update(dt,h,sea,cmd);air.apply(out,h,env,sea);return out;
  };
  const peaks=[],speeds=[],counts=[];
  let peak=0,at=0,J=0,P=0;
  for(let i=1;i<=1800;i++){
    sea.time=i*dt;const s=h.step(dt,sea,action);
    list.clear();spray.step(dt,h,sea,boat);
    const born=(list.clusters+list.drops+list.mists)/dt;
    if(i<=600)continue;
    if(s.bowImpactN>peak){peak=s.bowImpactN;J=s.bowImpulse;P=s.bowImpactPower;at=sea.time}
    if(exportCSV)csv.push([wave,dir,sea.time,Math.hypot(h.v.x,h.v.z)*1.94384449,
      s.bowImpactN,s.bowImpulse,s.bowImpactPower,born].map(fixed).join(','));
    peaks.push(s.bowImpactN);
    counts.push(born);
    speeds.push(Math.hypot(h.v.x,h.v.z)*1.94384449);
  }
  const percentile=(a,p)=>a.sort((a,b)=>a-b)[Math.floor((a.length-1)*p)];
  console.log('Sea',wave,dir,'median kn, P95 kN, peak kN, peak time, Ns, kW, peak parcels per s',
    ...[percentile(speeds,.5),percentile(peaks,.95)*.001,peak*.001,at,J,P*.001,Math.max(...counts)].map(fixed));
  assert.ok(Number.isFinite(peak+at+J+P));
}
sea.dispose();
if(exportCSV)await writeFile(new URL('../examples/Aster-estimates.csv',import.meta.url),csv.join('\n')+'\n');
