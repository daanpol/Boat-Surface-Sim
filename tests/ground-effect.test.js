import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {WindLoad} from '../src/aero.js';
import {Hydro} from '../src/hydro.js';
import {makeDesign} from '../src/fleet.js';

const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7*Math.max(1,Math.abs(expected)),
  `Expected ${expected}, got ${actual}`);
const flat={sample(x,z,out){out.h=out.vx=out.vy=out.vz=0;return out}};
const noTunnel=s=>{
  for(const key of ['tunnelLift','tunnelDrag','tunnelPitch','tunnelRoll'])near(s[key],0);
};

function trial(id){
  const {boat}=makeDesign(id);
  const body=new Hydro(boat.triangles,boat),air=new WindLoad(boat);
  // Keep the bottom of the pads at the waterline in a level planing pose.
  body.pos.y=body.cg.y;
  body.v.z=-32;
  function run(env={},sea=flat,out=null){
    const stats=air.apply(out,body,{wind:0,...env},sea);
    return {...stats,force:air.force.clone(),torque:air.torque.clone()};
  }
  return {body,run};
}

for(const id of ['unlimited','cat','f1']){
  test(id+' tunnel pressure follows relative airflow, water clearance and the air-load switches',()=>{
    const {body,run}=trial(id);
    const level=run();
    assert.ok(level.tunnelLift>0&&level.tunnelDrag>0&&level.tunnelGap>0);
    near(level.tunnelRoll,0);
    // At fixed clearance and incidence, halving airspeed quarters pressure.
    const tailwind=run({wind:16,windDirection:0});
    near(tailwind.tunnelLift,.25*level.tunnelLift);
    near(tailwind.tunnelDrag,.25*level.tunnelDrag);
    const disabled=run({groundEffect:false});
    noTunnel(disabled);
    assert.ok(disabled.airForward<0,'Base air drag should remain');
    const off=run({windage:false});
    noTunnel(off);
    near(off.force.length(),0);near(off.torque.length(),0);
    noTunnel(run({wind:32,windDirection:0}));
    body.v.z=0;
    noTunnel(run());
    body.v.z=-32;
    body.pos.y+=30;
    const aloft=run();
    near(aloft.tunnelGap,level.tunnelGap+30);
    assert.ok(aloft.tunnelLift>=0&&aloft.tunnelLift<.01*level.tunnelLift);
    body.pos.y=-4;
    noTunnel(run());
  });
}

test('Opposite cross slopes under the tunnel reverse the roll moment at fixed hull attitude',()=>{
  const {run}=trial('cat');
  const slope=k=>({sample(x,z,out){flat.sample(x,z,out);out.h=k*x;return out}});
  const port=run({},slope(-.07)),starboard=run({},slope(.07));
  assert.ok(port.tunnelRoll<0&&starboard.tunnelRoll>0,'The lower-clearance side must lift more');
  near(port.tunnelRoll,-starboard.tunnelRoll);
  near(port.tunnelLift,starboard.tunnelLift);
  near(port.tunnelPitch,starboard.tunnelPitch);
  const baseline=run({groundEffect:false},slope(.07));
  near(starboard.torque.z-baseline.torque.z,starboard.tunnelRoll);
});

test('Moving the CG changes tunnel moments by the force times the offset without changing pressure',()=>{
  const {body,run}=trial('f1');
  const first=run();
  // Keep the hull fixed in world coordinates. Moving the moment origin
  // by d changes torque by -d × F. X is starboard and Z points aft.
  const offset=new Vector3(.07,.08,.23);
  body.cg.add(offset);body.pos.add(offset);
  const moved=run();
  near(moved.tunnelGap,first.tunnelGap);
  near(moved.tunnelLift,first.tunnelLift);
  near(moved.tunnelDrag,first.tunnelDrag);
  near(moved.tunnelPitch-first.tunnelPitch,offset.z*first.tunnelLift-offset.y*first.tunnelDrag);
  near(moved.tunnelRoll-first.tunnelRoll,-offset.x*first.tunnelLift);
});

test('Tunnel and canard forces and pitch moments add to existing loads exactly once',()=>{
  const {body,run}=trial('unlimited');
  body.foils.angle=8;
  const base=run({groundEffect:false});
  assert.ok(base.flapLift>0&&base.flapPitch>0);
  const out={force:new Vector3(3,5,7),torque:new Vector3(11,13,17)};
  const s=run({groundEffect:true},flat,out);
  assert.ok(s.flapLift>base.flapLift,'Near-surface canard lift should increase');
  assert.ok(Math.abs(s.tunnelPitch)>0);
  near(s.force.y,s.tunnelLift+s.flapLift+s.deckLift+s.tailLift);
  near(s.force.z-base.force.z,s.tunnelDrag+s.flapDrag-base.flapDrag);
  near(s.torque.x-base.torque.x,s.tunnelPitch+s.flapPitch-base.flapPitch);
  near(out.force.sub(s.force).distanceTo(new Vector3(3,5,7)),0);
  near(out.torque.sub(s.torque).distanceTo(new Vector3(11,13,17)),0);
  const off=run({windage:false});
  noTunnel(off);
  near(off.flapLift,0);near(off.force.length(),0);near(off.torque.length(),0);
});

test('Ground effect leaves conventional hull air loads unchanged',()=>{
  for(const id of ['pwc','sport']){
    const {run}=trial(id);
    const on=run(),off=run({groundEffect:false});
    near(on.force.y,0);
    assert.ok(on.airForward<0);
    assert.deepEqual(on.force,off.force);
    assert.deepEqual(on.torque,off.torque);
  }
});
