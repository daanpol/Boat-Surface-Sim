import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3, Quaternion } from 'three';
import { Drives, makeDrive } from '../src/drives.js';

const boat = { length:12, beam:3.5, height:1.9, mass:8500, designDraft:0.535 };
const sea = { sample(x,z,out) { out.h=out.vx=out.vy=out.vz=0; } };
const near = (a,b,eps=1e-8) => assert.ok(Math.abs(a-b) < eps, a+' ≠ '+b);
function trial(...types) {
  const parent = new Group();
  const body = {
    pos:new Vector3(0,0.86-boat.designDraft,0), q:new Quaternion(),
    cg:new Vector3(0,0.86,1.425), v:new Vector3(), omega:new Vector3(),
    mass:boat.mass, rho:1025
  };
  const drives = new Drives(parent);
  const items = types.map(type => makeDrive(type,boat));
  drives.rebuild(items,boat);
  const run = (input={},water=sea) => drives.update(1/60,body,water,input);
  return {parent,body,drives,items,run};
}

test('Opposed outdrives balance yaw, produce correctly signed pitch and allow independent shutoff', () => {
  const {run,items} = trial('stern','stern');
  items[0].x = -0.61;
  items[1].x = 0.61;
  const {force,torque} = run({throttle:1});
  near(force.z,-28000);
  near(torque.y,0);
  near(torque.x,28000*0.78);
  items[0].enabled = false;
  run({throttle:1});
  near(force.z,-14000);
  near(torque.y,14000*0.61);
  run({throttle:-1});
  near(force.z,14000*0.72);
});

test('Steering and trim use body axes, with force and moment rotated to world axes', () => {
  const {body,run,drives} = trial('stern');
  const input = {throttle:0.6,steer:1,trim:8};
  const {force,torque} = run(input);
  assert.ok(torque.y < 0 && torque.x > 0 && force.y < 0);
  near(drives.telemetry[0].steer,28);
  body.q.setFromAxisAngle(new Vector3(0,1,0),1.2);
  const f = force.clone().applyQuaternion(body.q), t = torque.clone().applyQuaternion(body.q);
  run(input);
  near(f.distanceTo(force),0);
  near(t.distanceTo(torque),0);
});

test('Jet bucket captures forward thrust, including neutral and automatic reverse', () => {
  const {run,items,drives,parent} = trial('jet');
  const gate = parent.getObjectByName('Reverse bucket');
  const {force} = run({throttle:1});
  near(force.z,-items[0].thrust);
  near(gate.rotation.x,-Math.PI/2);
  run({throttle:1,bucket:1/1.58});
  near(force.length(),0);
  run({throttle:-1});
  near(force.z,items[0].thrust*0.58);
  near(gate.rotation.x,0);
  near(drives.telemetry[0].bucket,1);
  items[0].bucket=1;
  run({throttle:1});
  near(force.z,items[0].thrust*0.58);
});

test('Thruster heading selects lateral or longitudinal demand and off-center yaw', () => {
  const {items,run} = trial('electric');
  const {force,torque} = run({throttle:1});
  near(force.length(),0);
  run({lateral:1});
  near(force.x,items[0].thrust);
  assert.ok(torque.y < 0);
  items[0].heading=0;
  run({throttle:1});
  near(force.z,-items[0].thrust);
  near(torque.y,0);
});

test('Ventilation kills thrust and power tapers with advance relative to water', () => {
  const {body,run,items} = trial('stern');
  const {force} = run({throttle:1});
  body.v.z = -20;
  run({throttle:1});
  assert.ok(-force.z < items[0].thrust*9.5/20);
  run({throttle:1},{sample(x,z,out){ sea.sample(x,z,out); out.vz=-20; }});
  near(force.z,-items[0].thrust);
  body.pos.y+=5;
  run({throttle:1});
  near(force.length(),0);
});

test('Ducktail raises stern, dissipates energy and samples asymmetric immersion', () => {
  const {body,run,drives} = trial('ducktail');
  const {force,torque} = run();
  near(force.length(),0);
  body.v.z = -10;
  run();
  assert.ok(torque.x < 0 && force.y > 0 && force.dot(body.v)<0);
  near(torque.z,0);
  run({},{sample(x,z,out){ sea.sample(x,z,out); out.h=x>0?0:-2; }});
  near(drives.telemetry[0].immersion,0.5);
  assert.ok(torque.z > 0);
  body.pos.y+=2;
  run();
  near(force.length(),0);
});

test('Drive editor selection, moving parts, rebuilt geometry and cleanup', () => {
  const {parent,drives,run,items} = trial('stern','jet','electric','ducktail');
  drives.select(1);
  run({throttle:1});
  assert.ok(drives.units[1].arrow.visible);
  assert.ok(!drives.units[0].marker.visible);
  assert.ok(parent.getObjectByName('Propeller').rotation.z!==0);
  parent.traverse(node => {
    if (node.geometry) {
      node.geometry.computeBoundingSphere();
      assert.ok(Number.isFinite(node.geometry.boundingSphere.radius));
    }
  });
  drives.rebuild(items.slice(0,1),boat);
  assert.equal(drives.selected,-1);
  assert.equal(drives.group.children.length,1);
  drives.dispose();
  assert.equal(parent.children.length,0);
});

test('Aft appendages resist yaw at neutral throttle while coasting', () => {
  const {body,run} = trial('stern','jet');
  body.v.z = -12;
  body.omega.y = 0.1;
  const {force,torque} = run();
  assert.ok(torque.y<0);
  assert.ok(force.dot(body.v)+torque.dot(body.omega)<0);
});

test('Coasting sterndrive turns with the helm, mirrors at opposite lock and reverses in astern flow',()=>{
  const {body,run,drives}=trial('stern');
  body.v.z=-6;
  near(run({steer:0}).force.length(),0);
  const {force,torque}=run({steer:1});
  const right=force.clone(),moment=torque.clone(),t=drives.telemetry[0];
  assert.ok(right.x<0&&right.z>0&&moment.y<0);
  near(t.thrust,0);near(t.legSide,right.x);near(t.yawMoment,-moment.y);
  run({steer:-1});
  near(force.x,-right.x);near(force.z,right.z);
  near(torque.x,moment.x);near(torque.y,-moment.y);near(torque.z,-moment.z);
  body.v.z=6;
  run({steer:1});
  near(force.clone().add(right).length(),0);
  near(torque.clone().add(moment).length(),0);
  body.v.z=-12;
  run({steer:1});
  near(force.distanceTo(right.multiplyScalar(4)),0);
});

test('A steered leg responds to flow past the moving hull and disappears in co-moving water',()=>{
  const {body,run,drives}=trial('stern');
  const current=(x,z)=>({sample(_x,_z,out){out.h=out.vy=0;out.vx=x;out.vz=z;}});
  const helm={steer:.75};
  const fixed=run(helm,current(0,7)).force.clone();
  assert.ok(fixed.x<0);
  body.v.set(1,0,-7);
  const {force,torque}=run(helm,current(1,0));
  near(force.distanceTo(fixed),0);
  run(helm,current(1,-7));
  near(force.length(),0);near(torque.length(),0);near(drives.telemetry[0].legSide,0);
});

test('A wet skeg can steer with a ventilated propeller and stops when the whole leg emerges',()=>{
  const {body,run,drives}=trial('stern');
  body.v.z=-9;
  const helm={throttle:1,steer:1},t=drives.telemetry[0];
  run(helm);
  const submerged=t.legWet;
  body.pos.y+=.675;
  const {force,torque}=run(helm);
  near(t.immersion,0);near(t.thrust,0);
  assert.ok(t.legWet>0&&t.legWet<submerged);
  assert.ok(t.legSide<0&&t.yawMoment>0);
  near(force.x,t.legSide);near(torque.y,-t.yawMoment);
  body.pos.y+=.3;
  run(helm);
  near(t.legWet,0);near(t.legSide,0);near(t.yawMoment,0);
  near(force.length(),0);near(torque.length(),0);
});

test('Zero projected leg area leaves vectored thrust intact while a disabled drive clears all loads',()=>{
  const {body,run,items,drives}=trial('stern');
  body.v.z=-8;
  const d=items[0],t=drives.telemetry[0],input={throttle:.65,steer:.8};
  const {force,torque}=run(input);
  const thrust=t.thrust,area=d.legArea,leg=t.legSide,x=force.x;
  assert.ok(thrust>0&&leg<0&&x<leg);
  d.legArea=0;
  run(input);
  near(t.thrust,thrust);near(t.legSide,0);near(force.x,x-leg);
  run({steer:1});
  near(force.length(),0);near(torque.length(),0);
  d.legArea=area;d.enabled=false;
  run(input);
  near(t.thrust,0);near(t.legSide,0);near(t.yawMoment,0);
  near(force.length(),0);near(torque.length(),0);
  d.enabled=true;run(input);
  near(t.legSide,leg);near(t.thrust,thrust);
});

test('Per-unit starboard yaw moments sum to the signed total across mixed propulsion and plates',()=>{
  const {body,run,items,drives}=trial('stern','stern','jet','electric','ducktail');
  items.forEach((d,i)=>d.x=(i-2)*.5);
  body.v.set(.7,0,-9);
  body.omega.set(.02,-.25,.04);
  const {torque}=run({throttle:.8,steer:.62,lateral:-1,trim:4});
  const stats=drives.telemetry;
  assert.ok(stats.every(t=>Number.isFinite(t.yawMoment)&&Math.abs(t.yawMoment)>1));
  assert.ok(stats.slice(2).every(t=>t.legSide===0));
  near(stats.reduce((sum,t)=>sum+t.yawMoment,0),-torque.y);
});

test('Leg force and moment rotate with a turning hull under trim and angular motion',()=>{
  const {body,run,drives,items}=trial('stern');
  items[0].x=-.61;
  body.v.set(.35,-.3,-7);
  body.omega.set(.13,-.08,.06);
  const helm={steer:.6,trim:7};
  const {force,torque}=run(helm),t=drives.telemetry[0];
  const F=force.clone(),T=torque.clone(),side=t.legSide,yaw=t.yawMoment;
  assert.ok(Math.abs(side)>1&&Math.abs(yaw)>1);
  const rot=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),-2.28);
  body.q.copy(rot);body.v.applyQuaternion(rot);body.omega.applyQuaternion(rot);
  run(helm);
  near(force.distanceTo(F.applyQuaternion(rot)),0);
  near(torque.distanceTo(T.applyQuaternion(rot)),0);
  near(t.legSide,side);near(t.yawMoment,yaw);
});

test('Neutral steering cannot add rigid-body energy, including a light boat with two immersed legs',()=>{
  const {body,items,run}=trial('stern','stern');
  items[0].x=-.61;items[1].x=.61;
  for(const mass of [.2,8500]){
    const I=body.inertia=new Vector3(12,13,1.3).multiplyScalar(mass);
    body.mass=mass;
    for(const z of [-18,0,10])for(const steer of [-1,-.5,0,.5,1]){
      body.v.set(.9,-.08,z);body.omega.set(-.05,.25,.3);
      const {force,torque}=run({steer,trim:-7});
      const power=force.dot(body.v)+torque.dot(body.omega);
      const rate=force.lengthSq()/mass+torque.dot(torque.clone().divide(I));
      assert.ok(power<0);
      assert.ok(power+.5*rate/60<=0,'The impulse must not overshoot and increase energy');
    }
  }
});
