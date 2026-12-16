import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Scene,Vector3} from 'three';
import {Hydro} from '../src/hydro.js';
import {Ocean} from '../src/ocean.js';
import {makeDesign} from '../src/fleet.js';
import {makeVessel} from '../src/vessel.js';
import {WindLoad} from '../src/aero.js';
import {Drives,makeDrive} from '../src/drives.js';
import {adventures} from '../src/courses.js';

const dt=1/60,g=9.80665;
const flat={sample(x,z,out){out.h=out.vx=out.vy=out.vz=0;return out}};

function trial(t,id,conditions){
  const {boat,items}=id==='aster'?{boat:makeVessel(),items:[]}:makeDesign(id);
  if(id==='aster')for(const x of [-.61,.61])items.push({...makeDrive('stern',boat),x,hp:260});
  const h=new Hydro(boat.triangles,boat),drives=new Drives(new Group()),air=new WindLoad(boat);
  const env={wave:0,wind:0,period:4.9,direction:48,steepness:.72,choppiness:.5,
    swell:1,crestShape:1,seabed:'deep',islands:false,interaction:true,...conditions};
  const sea=conditions?new Ocean(new Scene()):flat;
  if(conditions)sea.set(env);
  drives.rebuild(items,boat);
  t.after(()=>{drives.dispose();sea.dispose?.()});
  const input={throttle:1,steer:0,trim:0,lateral:0,bucket:0};
  const loads=()=>{
    const out=drives.update(dt,h,sea,input);
    air.apply(out,h,env,sea);
    return out;
  };
  let frame=0;
  h.prime(sea);
  function run(steps){
    for(let i=0;i<steps;i++){
      if(conditions)sea.time=++frame*dt;
      h.step(dt,sea,loads);
    }
    return {...h.stats};
  }
  return {h,sea,input,run,drives};
}

test('Planing reference follows loaded waterline length, using forward speed relative to water',t=>{
  const {h:short}=trial(t,'sport'),{h:long}=trial(t,'warpath');
  assert.ok(short.designWaterline<long.designWaterline);
  for(const h of [short,long]){
    assert.equal(h.designWaterline,h.stats.waterlineLength);
    assert.equal(h.referenceSpeed,Math.sqrt(g*h.designWaterline));
    h.v.z=-short.referenceSpeed;
    h.inspect();
  }
  assert.equal(short.stats.planing,1);
  assert.ok(long.stats.planing<.7);
  const speed=short.referenceSpeed;
  const current={sample(x,z,out){flat.sample(x,z,out);out.vz=-speed;return out}};
  assert.equal(short.inspect(current).planing,0);
  short.v.set(30,0,0);
  assert.equal(short.inspect().planing,0);
  short.v.z=15;
  assert.equal(short.inspect().planingLift,0);
  short.v.set(0,0,-15);
  short.pos.y+=5;
  short.omega.z=1;
  const dry=short.inspect();
  assert.equal(dry.wetted+dry.waveDrag+dry.planingLift,0);
  assert.equal(dry.onPlane,false);
  assert.equal(short.torque.length(),0);
  assert.equal(short.referenceSpeed,speed);
});

test('Powered Aquarama sheds its bow crest, rides on dynamic pressure and settles after throttle release',t=>{
  const {h,sea,run,input}=trial(t,'aquarama',{});
  // Locate the actual generated crest either side of the hull. Exclude
  // the stern wake. This check is independent of the bow-wave readout.
  function crest(){
    const water={},p=new Vector3();
    let height=0,station=0,stem=0;
    for(let i=-25;i<=25;i++)for(let j=-50;j<=0;j++){
      const z=j*.1;
      p.set(i*.1,0,z).sub(h.cg).applyQuaternion(h.q).add(h.pos);
      water.h=water.vx=water.vy=water.vz=0;
      const rise=sea.interaction.add(p.x,p.z,water).h;
      if(rise>height){height=rise;station=z}
      if(z<=-3.6)stem=Math.max(stem,rise);
    }
    return {height,station,stem};
  }
  input.throttle=.62;
  const slow=run(60),bow=crest();
  const hump=run(60);
  const fast=run(240),side=crest();
  assert.ok(bow.stem>.06&&bow.station<slow.forwardContactZ);
  assert.ok(hump.waveDrag>1500&&hump.waveDrag>slow.waveDrag);
  assert.ok(fast.waveDrag<1&&fast.surge>14&&fast.onPlane);
  assert.ok(fast.planingLift>fast.weight*.52&&fast.buoyancy<fast.weight*.4);
  assert.ok(fast.wetted<slow.wetted*.6&&fast.forwardContactZ>slow.forwardContactZ+1.4);
  assert.ok(side.station>bow.station+2&&side.height>.035&&side.stem<bow.stem*.2);
  assert.ok(fast.bowWave<slow.bowWave*.5);
  t.diagnostic(JSON.stringify({bow,side,slowWet:slow.wetted,fastWet:fast.wetted}));
  input.throttle=0;
  const coast=run(12*60);
  assert.ok(!coast.onPlane&&coast.wetted>fast.wetted*1.6&&coast.buoyancy>.85*coast.weight);
  assert.equal(h.reset().planingLift,0);
  assert.equal(h.stats.onPlane,false);
});

test('Running hulls keep incoming waves and damp only the generated field at the panels',t=>{
  const {h,sea}=trial(t,'aquarama',{wave:.35});
  h.v.z=-18;
  sea.time=.5;
  const field=sea.interaction;
  field.advance(dt,h,sea);
  const ambient=sea.sample(h.pos.x,h.pos.z,{});
  assert.ok(Math.hypot(ambient.vx,ambient.vy,ambient.vz)>.01);
  field.height.fill(.25);
  field.south.fill(-1);
  field.active=true;
  h.inspect(sea);
  assert.equal(h.stats.froude,(18+ambient.vz)/h.referenceSpeed);
  const v=h.vertices[0],x=h.pos.x+v.x,z=h.pos.z+v.z;
  const incident=sea.sample(x,z,{},0),visible=sea.sample(x,z,{});
  assert.ok(Math.abs(visible.h-incident.h-.25)<1e-6);
  assert.ok(Math.abs(h.pos.y+v.y+v.d-incident.h-.02)<1e-6);
  assert.ok(Math.abs(v.vz-incident.vz+.08)<1e-6);
  assert.equal(v.vy,incident.vy);
});

for(const id of ['aquarama','sport','offshore','warpath','pwc','aster','cat','f1','unlimited']){
  for(const dir of [-1,1])test(id+' banks into the '+(dir>0?'starboard':'port')+' turn and levels on release',t=>{
    const course=adventures.find(a=>a.id===({aquarama:'como',f1:'f1',unlimited:'hydro'})[id]);
    const {h,input,run,drives}=trial(t,id,course?.env);
    const approach=run(7*60);
    if(h.referenceSpeed)assert.ok(approach.onPlane&&approach.surge>h.referenceSpeed*1.3);
    const up=new Vector3(),right=new Vector3();
    const heel=()=>Math.atan2(-right.set(1,0,0).applyQuaternion(h.q).y,
      up.set(0,1,0).applyQuaternion(h.q).y)*180/Math.PI;
    let peak=0,turn=0,held=0;
    input.steer=dir;
    for(let i=0;i<5*60;i++){
      run(1);
      if(i===0)assert.ok(dir*drives.heelMoment>0,'Initial steering torque must lower the inside rail');
      const bank=heel();
      if(i>=4*60)held+=bank/60;
      if(Math.abs(bank)>Math.abs(peak))peak=bank;
      turn-=h.omega.y*dt*180/Math.PI;
    }
    assert.ok(dir*turn>10&&dir*turn<260&&h.stats.surge>5);
    input.steer=0;
    run(3*60);
    const released=heel();
    t.diagnostic(JSON.stringify({speed:approach.surge,peak,held,turn,released}));
    assert.ok(dir*peak>1&&Math.abs(peak)<30);
    assert.ok(dir*held>(h.referenceSpeed?4:.5));
    assert.ok(Math.abs(released)<Math.abs(held)*.55+.5);
  });
}

test('Oblique bottom loading is dissipative at either yaw and roll rate',t=>{
  const {h}=trial(t,'aquarama');
  for(const heading of [0,1.3])for(const rate of [-1,0,1])for(const sway of [-2,0,2]){
    h.q.setFromAxisAngle(new Vector3(0,1,0),heading);
    const aft=new Vector3(0,0,1).applyQuaternion(h.q);
    h.v.set(sway,0,-15).applyQuaternion(h.q);
    h.omega.copy(aft).multiplyScalar(rate);
    h.grip=0;h.inspect();
    const f=h.force.clone(),m=h.torque.clone();
    h.grip=1;h.inspect();
    f.sub(h.force).negate();m.sub(h.torque).negate();
    assert.ok(f.dot(h.v)+m.dot(h.omega)<=1e-6);
    assert.ok(Math.abs(h.stats.gripHeel+m.dot(aft))<1e-6);
    assert.ok(Math.abs(h.stats.gripYaw+m.y)<1e-6);
  }
});
