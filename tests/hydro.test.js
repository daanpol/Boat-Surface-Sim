import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Vector3 } from 'three';
import { Hydro } from '../src/hydro.js';

const g=9.80665;
const config={length:8, beam:4, height:2, mass:24000, cg:[0,.9,0], rho:1000};
function box(changes={}) {
  const c={...config,...changes};
  const faces=new BoxGeometry(c.beam,c.height,c.length)
    .translate(0,c.height/2,0).toNonIndexed().attributes.position.array;
  return new Hydro(faces,c);
}
function near(actual,expected,tol=1e-7) {
  assert.ok(Math.abs(actual-expected)<tol, `${actual} should equal ${expected} within ${tol}`);
}

test('Archimedes and the waterline on a 12-triangle rectangular pontoon',()=>{
  const h=box(), s=h.stats;
  near(h.capacity,64);
  near(h.volumeAt(.31),.31*32);
  near(h.designDraft,.75);
  near(s.draft,.75);
  near(s.buoyancy,24000*g);
  near(s.volume,24);
  near(s.wetted,32+24*.75);
  near(s.waterlineBeam,4);
  near(s.waterlineLength,8);
  near(h.force.length(),0);
  near(h.torque.length(),0);
  let perimeter=0;
  for(let i=0;i<h.waterline.length;i+=6) {
    const [x,y,z,X,Y,Z]=h.waterline.slice(i,i+6);
    near(y,0); near(Y,0);
    perimeter+=Math.hypot(X-x,Z-z);
  }
  near(perimeter,24);
});

test('Level freshwater and seawater drafts differ, and overload produces sinking force',()=>{
  near(box({rho:1025}).designDraft,.75*1000/1025);
  const h=box({mass:70000});
  assert.equal(h.stats.overloaded,true);
  near(h.stats.volume,64);
  near(h.force.y,-6000*g);
});

test('Barycentric centre of pressure reproduces initial transverse GM',()=>{
  const h=box();
  const angle=1e-5, T=.75, KG=.9, B=4;
  const GM=T/2+B*B/(12*T)-KG;
  h.q.setFromAxisAngle(new Vector3(0,0,1),angle);
  h.inspect();
  near(-h.torque.z/(h.mass*g*angle),GM,1e-8);
  near(h.torque.x,0); near(h.torque.y,0);
  near(h.force.x,0); near(h.force.z,0);
});

test('Changing the CG changes the righting moment, not the displacement',()=>{
  const h=box({cg:[.2,.9,.4]});
  near(h.stats.volume,24);
  near(h.torque.z,-.2*h.mass*g);
  near(h.torque.x,.4*h.mass*g);
  h.pos.y-=3;
  h.inspect();
  near(h.stats.volume,64);
  near(h.torque.z,-.2*64000*g);
  assert.equal(h.waterline.length,0);
});

test('Dry flight, gravity and thrust impulses about CG',()=>{
  const h=box(), dt=1/60;
  h.pos.y=5;
  h.step(dt,undefined,{force:new Vector3(0,0,-3000), torque:new Vector3(0,500,0)});
  near(h.stats.volume,0);
  near(h.stats.wetted,0);
  near(h.v.y,-g*dt); near(h.v.z,-3000/h.mass*dt);
  near(h.omega.y,500/h.inertia.y*dt);
  assert.equal(h.waterline.length,0);
});

test('World angular momentum survives free rotation of an asymmetric hull',()=>{
  const h=box();
  const momentum=()=>h.omega.clone().applyQuaternion(h.q.clone().invert())
    .multiply(h.inertia).applyQuaternion(h.q);
  h.pos.y=20;
  h.omega.set(.1,.2,.3);
  const initial=momentum();
  for(let i=0;i<60;i++) h.step(1/60);
  near(momentum().distanceTo(initial),0,1e-6);
  near(h.q.length(),1);
});

test('Tangential ITTC drag and normal drag use water-relative velocity',()=>{
  const h=box();
  h.v.z=-4;
  const s=h.inspect();
  assert.ok(h.force.z>0 && s.pressure>0 && s.friction>0);
  const Re=4*8/1.15e-6, Cf=.075/(Math.log10(Re)-2)**2;
  near(s.friction,.5*1000*Cf*4**2*(32+2*.75*8));
  h.inspect({sample(x,z,out) {out.h=out.vx=out.vy=0; out.vz=-4;}});
  near(s.pressure,0); near(s.friction,0); near(h.force.length(),0);
});

test('Water entry produces a bounded impulse and the hull settles after a 2 m drop',()=>{
  const h=box(), rest=h.pos.y;
  h.pos.y+=2;
  let peak=0;
  for(let i=0;i<15*60;i++) {
    h.step(1/60);
    peak=Math.max(peak,h.stats.slamming);
    assert.ok(h.v.length()<7);
  }
  assert.ok(peak>h.mass*g);
  near(h.pos.y,rest,.002); near(h.v.y,0,.005);
});

test('Low displacement impact limiter prevents drag from adding energy',()=>{
  const h=box({mass:500});
  h.pos.y+=2;
  let scale=1;
  for(let i=0;i<360;i++) {
    h.step(1/120);
    scale=Math.min(scale,h.stats.dragScale);
    assert.ok(h.v.length()<7);
  }
  assert.ok(scale<1);
  near(h.stats.volume,.5,.001);
});

test('Traveling wave clips the correct world waterline and drives 6-DOF motion',()=>{
  const h=box();
  let time=0;
  const sea={sample(x,z,out) {
    const phase=.25*x+.3*z-1.6*time;
    out.h=.15*Math.cos(phase);
    out.vy=.24*Math.sin(phase);
    out.vx=.153*Math.cos(phase);
    out.vz=.184*Math.cos(phase);
  }};
  let peak=0;
  for(let i=0;i<360;i++) {
    time+=1/60;
    h.step(1/60,sea);
    peak=Math.max(peak,h.omega.length());
    for(let n=1;n<h.waterline.length;n+=3) assert.ok(Math.abs(h.waterline[n])<=.150001);
    near(h.q.length(),1);
  }
  assert.ok(peak>.005 && peak<1);
  assert.ok(h.v.length()>.005 && h.v.length()<2);
  h.reset();
  near(h.v.length(),0); near(h.omega.length(),0); near(h.stats.volume,24);
});
