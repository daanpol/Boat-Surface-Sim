import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Vector3} from 'three';
import {Hydro} from '../src/hydro.js';

const g=9.80665,dt=1/60;
// In fresh water this 24 t pontoon draws exactly 0.75 m.
const mesh=new BoxGeometry(4,2,8).translate(0,1,0).toNonIndexed().attributes.position.array;
function box(){
  return new Hydro(mesh,{length:8,beam:4,height:2,mass:24000,cg:[0,.9,0],rho:1000});
}
function sea(bedHeight){
  return {
    bedHeight,level:0,current:0,
    sample(x,z,out){
      out.h=this.level;
      out.vx=out.vy=0;
      out.vz=this.current;
      return out;
    }
  };
}
function near(actual,expected,tolerance=1e-7){
  assert.ok(Math.abs(actual-expected)<tolerance,`${actual} vs ${expected} ± ${tolerance}`);
}

test('A shelf supports the missing displacement and a rising tide refloats the hull',()=>{
  const h=box(),water=sea(()=>-.5),s=h.stats;
  for(let i=0;i<60;i++)h.step(dt,water);
  assert.equal(s.grounded,true);
  near(s.depth,.5);
  near(s.clearance,0);
  near(h.pos.y-h.cg.y,-.5,.001);
  near(s.groundN,(24000-1000*4*8*.5)*g,800);
  near(s.buoyancy+s.groundN,s.weight,800);

  for(let i=1;i<=150;i++){
    water.level=i/300;
    h.step(dt,water);
    if(i===60)near(s.groundN,(24000-1000*4*8*.7)*g,800);
  }
  near(s.depth,1);
  assert.equal(s.grounded,false);
  near(s.groundN,0);
  near(s.clearance,.25,.04);
});

test('A dry hull settles without creeping under a pull below static friction',()=>{
  const land=sea(()=>.1),h=box();
  for(let i=0;i<30;i++)h.step(dt,land);
  assert.ok(h.v.length()<.005);
  const pull={force:new Vector3(0,0,-.45*h.mass*g)};
  for(let i=0;i<60;i++)h.step(dt,land,pull);
  near(h.pos.y-h.cg.y,.1,.001);
  near(Math.hypot(h.pos.x,h.pos.z),0,.005);
  assert.ok(h.v.length()<.005);
});

test('Dry sliding dissipates energy with similar braking along and across the hull',()=>{
  const land=sea(()=>.1);
  for(const [x,z] of [[1,0],[0,-1],[.6,-.8]]){
    const h=box();
    h.v.set(3*x,0,3*z);
    for(let i=0;i<30;i++)h.step(dt,land);
    near(h.stats.wetted,0);
    near(h.stats.groundN,h.mass*g,.02*h.mass*g);
    // At 3 m/s the sliding coefficient is 0.37 in any direction.
    near(Math.hypot(h.v.x,h.v.z),3-.37*g*.5,.1);
    for(let i=0;i<45;i++)h.step(dt,land);
    near(Math.hypot(h.v.x,h.v.z),0,.01);
    near(Math.hypot(h.pos.x,h.pos.z),3**2/(2*.37*g),.1);
  }
});

test('A ridge between panel corners lifts the hull and rolls it away from contact',()=>{
  for(const side of [-1,1]){
    const h=box();
    const ridge=sea((x,z)=>-Math.min(3,.5+2*(x-side)**2+.75*z*z));
    // The CG and every original hull vertex are over deep water.
    const s=h.step(dt,ridge);
    near(s.depth,2.5);
    near(s.clearance,0);
    near(h.pos.y-h.cg.y,-.5,.001);
    assert.ok(s.grounded && s.groundN>0);
    assert.ok(side*h.omega.z>.005);
  }
});

test('A protruding stern drive can touch down while the keel is still clear',()=>{
  const h=box(),water=sea(()=>-1.1);
  near(h.inspect(water).clearance,.35);
  h.appendages=[new Vector3(0,-.5,4)];
  const s=h.step(dt,water);
  near(s.clearance,0);
  assert.ok(s.grounded && s.groundN>0);
  near(h.pos.y-h.cg.y,-.6);
  assert.ok(h.omega.x<0);
});

test('Squat and added resistance peak near the depth wave speed and follow the current',()=>{
  const h=box(),water=sea(()=>-2),deep=sea(()=>-30);
  function loads(speed){
    h.v.z=-speed;
    h.inspect(deep);
    const baseline=h.force.clone();
    const {shallowDragN,squatN,clearance}=h.inspect(water);
    near(clearance,1.25);
    near(h.force.z-baseline.z,shallowDragN);
    near(h.force.y-baseline.y,-squatN);
    return {drag:shallowDragN,squat:squatN};
  }
  assert.deepEqual(loads(0),{drag:0,squat:0});
  const slow=loads(1),critical=loads(Math.sqrt(g*2)),fast=loads(10);
  for(const key of ['drag','squat']){
    assert.ok(critical[key]>slow[key] && slow[key]>0);
    assert.ok(critical[key]>fast[key] && fast[key]>=0);
  }
  water.current=deep.current=-1;
  assert.deepEqual(loads(1),{drag:0,squat:0});
  assert.deepEqual(loads(2),slow);
});

test('Removing the bed clears all contact and shallow-water diagnostics',()=>{
  for(const ocean of [sea(),sea(()=>-Infinity)]){
    const h=box();
    h.v.z=-2;
    const s=h.step(dt,sea(()=>-.5));
    assert.ok(s.groundN>0 && s.shallowDragN>0 && s.squatN>0);
    h.step(dt,ocean);
    assert.equal(s.depth,null);
    assert.equal(s.clearance,null);
    assert.equal(s.grounded,false);
    for(const key of ['groundN','shallowDragN','squatN'])assert.equal(s[key],0);
    assert.ok(h.v.y<0);
  }
});
