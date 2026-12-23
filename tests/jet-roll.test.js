import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Vector3,Quaternion,Euler} from 'three';
import {Drives,makeDrive} from '../src/drives.js';
import {DriveSpray} from '../src/drive-spray.js';
import {recorder,parcelsOf,flight,total} from './spray-reference.js';

const dt=1/60,boat={length:12,beam:3.5,mass:8500,designDraft:.535};
function rig(t,roll){
  const scene=new Group(),drives=new Drives(scene),{list,take}=recorder(),spray=new DriveSpray(list);
  let rows=[];
  const item={...makeDrive('jet',boat),x:.58,roll};
  drives.rebuild([item],boat);drives.select(0);
  t.after(()=>drives.dispose());
  const body={pos:new Vector3(0,.325,0),v:new Vector3(),omega:new Vector3(),
    cg:new Vector3(0,.86,1.425),q:new Quaternion(),rho:1025};
  const sea={bedHeight:()=>-20,sample(x,z,w){w.vx=w.vy=w.vz=w.h=0;return w}};
  function step(steer=1,throttle=1){
    const loads=drives.update(dt,body,sea,{throttle,steer});
    spray.step(dt,body,sea,drives);
    rows=take();
    return loads;
  }
  return {body,sea,item,step,drives,spray,g:drives.units[0],rows:()=>rows};
}
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8, x+' vs '+y);
function same(a,b){
  near(a.x,b.x);near(a.y,b.y);near(a.z,b.z);
}

test('Rolling a straight jet leaves the thrust axis unchanged. Steering rotates with the installation',t=>{
  for(const angle of [0,30,-30,90,-90,180]){
    const {step,item,body}=rig(t,angle);
    body.pos.y-=.2; // Keep the intake fully immersed even when inverted.
    const thrust=item.thrust,roll=angle*Math.PI/180;
    same(step(0).force,new Vector3(0,0,-thrust));
    const steered=new Vector3(-.5*Math.cos(roll),-.5*Math.sin(roll),-Math.sqrt(.75)).multiplyScalar(thrust);
    same(step().force,steered);
    same(step(1,-1).force,steered.multiplyScalar(-.58));
  }
});

test('The outlet, preview arrow, spray axis, bucket lip and moment arm share one installed frame',t=>{
  const {step,g,body,spray,item,rows}=rig(t,27.5);
  item.bucket=.25;
  body.q.setFromEuler(new Euler(.012,.43,-.057,'YXZ'));
  const load=step(-.78);
  const source=spray.sources[0];
  const local=g.joint.localToWorld(g.outlet.clone());
  const arm=local.clone().sub(body.cg).applyQuaternion(body.q);
  same(source.point,arm.clone().add(body.pos));
  same(load.torque,new Vector3().crossVectors(arm,load.force));
  same(source.axis,load.force.clone().normalize().negate());
  same(source.axis,g.joint.getWorldDirection(new Vector3()).applyQuaternion(body.q));
  same(source.right,new Vector3(1,0,0).transformDirection(g.joint.matrixWorld).applyQuaternion(body.q));
  same(g.arrow.localToWorld(new Vector3()),local);
  same(g.arrow.getWorldDirection(new Vector3()).applyQuaternion(body.q),load.force.clone().normalize());
  same(body.appendages[2],g.gate.localToWorld(new Vector3(-.22,-.304,.16)));
  near(source.up.dot(source.axis),0);
  near(source.up.dot(source.right),0);
  assert.ok(total(rows())>0);
});

test('Rolled jet intakes sample matching lateral offsets and redirect lift on the unsteered rooster tail',t=>{
  const lateral=[];
  for(const angle of [-30,30]){
    const {item,sea,step,rows}=rig(t,angle);
    const positions=[],sample=sea.sample;
    sea.sample=(x,z,w)=>{positions.push([x,z]);return sample(x,z,w)};
    step(0);
    near(positions[0][0],item.x+.19*Math.sin(angle*Math.PI/180));
    near(positions[0][1],item.z-.53-1.425);
    const drops=parcelsOf(rows());
    lateral.push(drops.reduce((sum,p)=>sum+p.vx,0)/drops.length);
  }
  assert.ok(lateral[0]>.5&&lateral[1]<-.5);
});

test('Downward streams have enough lifetime to strike the surface and seed foam',t=>{
  const {step,rows,body}=rig(t,-90);
  body.pos.y-=.1;
  let hits=0;
  for(let i=0;i<12;i++){
    step();
    const drops=parcelsOf(rows());
    assert.ok(drops.some(d=>d.vy< -1.5));
    for(const d of drops)if(flight(d).time<d.row.life)hits++;
  }
  assert.ok(hits>0);
});

test('An inverted, retracted bucket can touch the bottom on its outer scoop before the lip',t=>{
  const {step,g,body}=rig(t,180);
  step(0);
  const pts=body.appendages;
  assert.equal(pts.length,6);
  assert.ok(pts[4].y<pts[2].y-.17);
  same(pts[4],g.gate.localToWorld(new Vector3(-.21,-.105,.334)));
});

test('Opposite 15° jets cancel vertical force but their steering couple acts on hull roll',t=>{
  const {drives,item,body,sea}=rig(t,0);
  const x=.59,angle=Math.PI/12;
  const pair=[{...item,x:-x,roll:15},{...item,x,roll:-15}];
  drives.rebuild(pair,boat);
  const {force,torque}=drives.update(dt,body,sea,{steer:1,throttle:1});
  const across=-item.thrust*Math.cos(angle);
  near(force.x,across);
  near(force.y,0);
  near(force.z,-Math.sqrt(3)*item.thrust);
  // Move the roll reference from the CG to the height of the pump axes.
  const couple=torque.z+(item.y-body.cg.y)*across;
  near(couple,x*item.thrust*Math.sin(angle));
  t.diagnostic('Mount-height roll moment at full 30° helm (N m) '+couple.toFixed(1));
});
