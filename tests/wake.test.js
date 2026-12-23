import test from 'node:test';
import assert from 'node:assert/strict';
import {Wake} from '../src/wake.js';
import {Hydro} from '../src/hydro.js';
import {makeVessel} from '../src/vessel.js';
import {Vector3} from 'three';
const hull=makeVessel();
function setup(t){
  const material={uniforms:{},fragmentShader:'/* KEEL_WAKE_NORMAL */\n/* KEEL_WAKE_COLOUR */'};
  const sea={water:{material}},wake=new Wake(),body=new Hydro(hull.triangles,hull);
  const advance=(dt=1/60)=>{
    body.inspect();
    wake.update(dt,body,sea,hull);
  };
  t.after(()=>wake.dispose());
  return {advance,wake,body,material};
}
// Largest load of the round stamps that cover a place, channel by channel.
function at(wake,x,z,list=wake.foam.wash){
  const out=[0,0,0,0],a=list.data.array;
  for(let i=0;i<7*list.count;i+=7){
    const d=1-((x-a[i])**2+(z-a[i+1])**2)/a[i+2]**2;
    if(d>0)for(let k=0;k<4;k++)out[k]=Math.max(out[k],a[i+3+k]*d*d*(3-2*d));
  }
  return out;
}

test('Hull entry produces local foam from clipped forward edges at zero throttle',t=>{
  const {advance,wake,body}=setup(t);
  const quiet=()=>{advance();assert.equal(wake.foam.wash.count,0)};
  quiet();
  body.v.y=3;quiet();
  body.v.y=-3;advance();
  assert.ok(wake.foam.wash.count>0);
  const line=body.waterline;
  let struck=0;
  for(let k=0;k<body.bowCount;k++){
    const c=body.bowContacts[k],i=c.offset;
    if(c.impact>1&&Math.min(c.az,c.bz)<body.stats.forwardContactZ+2){
      const foam=at(wake,(line[i]+line[i+3])*.5,(line[i+2]+line[i+5])*.5);
      if(foam[0]>.3&&foam[2]>.2)struck++;
    }
  }
  assert.ok(struck>0);
  assert.equal(wake.used,0);
  body.pos.y=10;quiet();
});

test('The wake retains old turn headings, fades at rest and does not advance on pause',t=>{
  const {advance,wake,body,material}=setup(t);
  body.v.set(0,0,-10);
  for(let i=0;i<36;i++){body.pos.addScaledVector(body.v,.05);advance(.05)}
  const stern=body.cg.clone().negate().add(body.pos);stern.z+=hull.length*.46;
  const aft=at(wake,stern.x,stern.z+4);
  assert.ok(aft[1]>.35&&aft[3]>.3);
  const angle=new Vector3(0,1,0);
  for(let i=0;i<26;i++){
    body.q.setFromAxisAngle(angle,-1.2*i/25);
    body.v.set(0,0,-10).applyQuaternion(body.q);
    body.pos.addScaledVector(body.v,.05);
    advance(.05);
  }
  assert.ok(at(wake,stern.x,stern.z+4)[1]>.17);
  assert.ok(wake.history.some(h=>h.dx===0)&&wake.history.some(h=>h.dx>.8));
  assert.match(material.fragmentShader,/wakeFroth=/);
  const {count}=wake.foam.wash,{clock}=wake;
  advance(0);
  assert.equal(wake.foam.wash.count,count,'a pause keeps the picture');assert.equal(wake.clock,clock);
  wake.visible=false;advance(0);assert.equal(wake.rect.z,0);
  wake.visible=true;
  body.v.set(0,0,0);advance(10);assert.equal(wake.foam.wash.count,0);
  wake.dispose();assert.equal(material.uniforms.trailMask,undefined);
  assert.doesNotMatch(material.fragmentShader,/wakeFroth/);
});

test('A sea that shades its own foam only gets the masks, an older one also the colour',t=>{
  const install=fragmentShader=>{
    const material={uniforms:{},fragmentShader},wake=new Wake();
    t.after(()=>wake.dispose());
    wake.update(0,{},{water:{material}},hull);
    return material.fragmentShader;
  };
  const marks='/* KEEL_WAKE_NORMAL */\n/* KEEL_WAKE_COLOUR */';
  const old=install(marks),shared=install('float wakeFroth=0.;'+marks);
  assert.equal(old.match(/float wakeFroth/g).length,1);
  assert.equal(shared.match(/float wakeFroth/g).length,1);
  assert.match(old,/lightWake/);assert.doesNotMatch(shared,/lightWake/);
  assert.match(shared,/wakeAge/);assert.match(shared,/wakeSlick/);
});

test('The foam left behind has the same density at any speed and any step',t=>{
  const lay=(speed,dt)=>{
    const {wake,body,advance}=setup(t);
    body.v.set(0,0,-speed);
    let froth=0,way=0;
    for(let i=0;i<Math.round(4/dt);i++){
      body.pos.addScaledVector(body.v,dt);way+=speed*dt;advance(dt);
      const {data,count}=wake.foam.trail;
      for(let k=0;k<count;k++)froth+=data.array[7*k+3]*data.array[7*k+2]**2;
    }
    return froth/way;
  };
  const slow=lay(12,1/60),fast=lay(40,1/60),coarse=lay(40,1/15);
  assert.ok(slow>0&&Math.abs(fast/slow-1)<.08&&Math.abs(coarse/fast-1)<.05,`${slow} ${fast} ${coarse}`);
});
