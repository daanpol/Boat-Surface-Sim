import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Group,MathUtils,Vector3} from 'three';
import {makeDesign} from '../src/fleet.js';
import {Hydro} from '../src/hydro.js';
import {Drives} from '../src/drives.js';
import {WindLoad} from '../src/aero.js';
import {canard} from '../src/foils.js';

const {boat,items}=makeDesign('unlimited');
const body=()=>new Hydro(boat.triangles,boat);
const flat={sample(x,z,out){out.h=out.vx=out.vy=out.vz=0;return out}};
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7*Math.max(1,Math.abs(expected)),
  `Expected ${expected}, got ${actual}`);
const deg=MathUtils.radToDeg;

test('The port fin stays wet after the pads clear, opposes slip and loads differently in each turn',()=>{
  const b=body();
  const afloat=b.inspect(flat).finArea;
  assert.ok(afloat>0);
  b.pos.y=b.cg.y+.1;
  function slip(vx){
    b.v.set(vx,0,-36);
    const s=b.inspect(flat);
    // Only the fin is immersed. Compare the reported loads with the
    // actual wrench applied to the hull, including the offset drag.
    near(s.wetted,0);
    near(b.force.x,s.finSide);near(b.force.y+s.weight,s.finVertical);
    near(b.force.z,s.finDrag);near(-b.torque.y,s.finYaw);
    assert.ok(b.force.dot(b.v)<0);
    return {...s};
  }
  const straight=slip(0);
  assert.ok(straight.finArea>0&&straight.finArea<afloat);
  near(straight.finSide,0);
  assert.ok(straight.finDrag>0&&straight.finYaw<0,'Plate drag acts to port of the CG');
  const left=slip(2),right=slip(-2);
  assert.ok(left.finSide<0&&left.finVertical<0);
  assert.ok(right.finSide>0&&right.finVertical>0);
  assert.ok(-left.finSide>right.finSide,'The reverse face vents more readily');
  assert.ok(left.finYaw>straight.finYaw&&right.finYaw<straight.finYaw);
});

test('The fin responds to water-relative motion and releases cleanly when dry',()=>{
  const b=body();
  b.v.set(1.5,.4,-20);
  function flow(vx,vy,vz){return {sample(x,z,out){return Object.assign(out,{h:0,vx,vy,vz})}}}
  const reference={...b.inspect(flat)};
  const shifted=b.inspect(flow(1.5,.4,-20));
  assert.ok(shifted.finArea>0);
  const fields=['finSide','finVertical','finDrag','finYaw'];
  for(const key of fields)near(shifted[key],0);
  b.v.set(0,0,0);
  const current=b.inspect(flow(-1.5,-.4,20));
  for(const key of fields)near(current[key],reference[key]);
  b.pos.y=b.cg.y+1;
  const dry=b.inspect(flow(-1.5,-.4,20));
  for(const key of ['finArea',...fields])near(dry[key],0);
  near(b.foils.spill.length(),0);
});

test('A shelf under the port pontoon catches the fin before the keel, with no mirrored starboard contact',()=>{
  const b=body(),depth=b.designDraft+.50;
  const shelf=sign=>({...flat,bedHeight:x=>sign*x>1.8?-depth:-5});
  const port=shelf(-1),starboard=shelf(1);
  assert.ok(b.inspect(starboard).clearance>.45);
  assert.equal(b.stats.grounded,false);
  assert.equal(b.inspect(port).grounded,true);
  assert.ok(depth-b.stats.draft>.45,'The pressure hull still has clearance');
  b.v.y=-1;
  b.step(1/120,port);
  assert.ok(b.stats.groundN>0&&b.omega.z<0,'Upward support acts on the port side');
});

test('The rendered canard rotates about its aerodynamic pivot, lowering the trailing edge for nose up',()=>{
  const {wing,setAngle}=boat.hydroplane;
  const pivot=new Vector3(0,canard.y,canard.z);
  const aft=.75*canard.chord;
  for(const requested of [-60,-8,8,60,0]){
    setAngle(requested);
    near(wing.localToWorld(new Vector3()).distanceTo(pivot),0);
    const arm=wing.localToWorld(new Vector3(0,0,aft)).sub(pivot);
    near(arm.length(),aft);
    near(deg(Math.atan2(-arm.y,arm.z)),MathUtils.clamp(requested,-canard.limit,canard.limit));
  }
});

test('The flap has no artificial authority at rest, in matching wind or when flooded',()=>{
  const b=body(),air=new WindLoad(boat);
  b.foils.angle=10;
  function unloaded(wind=0){
    const s=air.apply(null,b,{wind,windDirection:0},flat);
    near(s.flapLift,0);near(s.flapDrag,0);near(s.flapPitch,0);
  }
  unloaded();
  b.v.z=-32;
  unloaded(32);
  const loaded=air.apply(null,b,{wind:0},flat);
  assert.ok(loaded.flapLift>0&&loaded.flapPitch>0);
  b.pos.y=-2;
  unloaded();
  b.reset();
  near(b.foils.angle,0);
});

test('Powered runs on flat water favour port turns and produce opposite pitch changes under flap control',t=>{
  const air=new WindLoad(boat),drives=new Drives(new Group());
  t.after(()=>drives.dispose());
  drives.rebuild(items,boat);
  function run(steer,flap){
    const b=body(),dt=1/60,input={throttle:1,steer:0};
    b.v.z=-23;
    b.prime(flat);
    const loads=()=>{
      const out=drives.update(dt,b,flat,input);
      air.apply(out,b,{wind:0},flat);
      return out;
    };
    const bow=()=>new Vector3(0,0,-1).applyQuaternion(b.q);
    const heading=f=>deg(Math.atan2(f.x,-f.z));
    // Identical four-second acceleration, then two seconds of command.
    for(let i=0;i<240;i++)b.step(dt,flat,loads);
    const start=heading(bow());
    input.steer=steer;b.foils.angle=flap;
    for(let i=0;i<120;i++)b.step(dt,flat,loads);
    const f=bow();
    assert.ok(b.v.length()>35&&new Vector3(0,1,0).applyQuaternion(b.q).y>.9);
    return {heading:heading(f)-start,pitch:deg(Math.asin(f.y)),...b.stats};
  }
  const neutral=run(0,0),port=run(-.35,0),starboard=run(.35,0);
  assert.ok(Math.abs(neutral.heading)<2);
  assert.ok(port.heading< -8&&starboard.heading>8);
  assert.ok(neutral.heading-port.heading>starboard.heading-neutral.heading);
  assert.ok(port.finSide<0&&starboard.finSide>0);
  const down=run(0,-10),up=run(0,10);
  assert.ok(down.flapPitch<0&&up.flapPitch>0);
  assert.ok(down.pitch<neutral.pitch-.01&&up.pitch>neutral.pitch+.01);
  t.diagnostic('Heading change in degrees, port / neutral / starboard '+
    [port,neutral,starboard].map(x=>x.heading.toFixed(2)).join(' / '));
  t.diagnostic('Pitch in degrees, −10° / neutral / +10° flap '+
    [down,neutral,up].map(x=>x.pitch.toFixed(3)).join(' / '));
});
