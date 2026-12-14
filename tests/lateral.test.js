import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Vector3,Group,Scene} from 'three';
import {Hydro} from '../src/hydro.js';
import {makeVessel} from '../src/vessel.js';
import {Drives,makeDrive} from '../src/drives.js';
import {Ocean} from '../src/ocean.js';
const near=(x,y,tol=1e-7)=>assert.ok(Math.abs(x-y)<tol,x+' vs '+y);
const boat=makeVessel();
const dt=1/60;
function box(){
  const shell=new BoxGeometry(3,2,12).translate(0,1,0).toNonIndexed().attributes.position.array;
  return new Hydro(shell,{length:12,beam:3,height:2,mass:18000,rho:1000,cg:[0,.6,0]});
}
test('Immersed side area is counted once. Grip follows relative flow in both directions and vanishes in air',()=>{
  const h=box();
  h.v.set(1,0,-8);h.inspect();
  near(h.stats.sideArea,6);
  near(h.stats.leeway,Math.atan(1/8)*180/Math.PI);
  const a=h.stats.gripN;assert.ok(a<0);
  h.v.x=-1;h.inspect();near(h.stats.gripN,-a);
  h.v.z=8;h.inspect();near(h.stats.gripN,-a);
  h.inspect({sample(x,z,o){o.h=o.vy=0;o.vx=-1;o.vz=8;return o}});
  near(h.stats.sway,0);near(h.stats.gripN,0);near(h.stats.leeway,0);
  h.pos.y+=5;h.inspect();near(h.stats.sideArea,0);near(h.stats.gripN,0);
});
test('Lateral loads are dissipative, oppose yaw and follow a rotated hull',()=>{
  const h=box();
  h.omega.y=.4;h.v.z=-6;h.inspect();
  near(h.stats.gripN,0,.001);assert.ok(h.stats.gripYaw>0); // quadrature residual below 1 mN
  const y=new Vector3(0,1,0);
  h.v.x=.6;h.inspect();
  const force=h.stats.gripN,moment=h.stats.gripYaw;
  h.q.setFromAxisAngle(y,1.27);h.v.applyQuaternion(h.q);h.inspect();
  near(h.stats.gripN,force);near(h.stats.gripYaw,moment);
  const F=h.force.clone(),T=h.torque.clone();
  h.grip=0;h.inspect();
  assert.ok(F.sub(h.force).dot(h.v)+T.sub(h.torque).dot(h.omega)<0);
});
test('Bow impulse and power use the actual limited loads, peak survives inspection and expires',()=>{
  const h=new Hydro(boat.triangles,boat);
  h.pos.y+=1.3;
  let peak=0,impulse=0;
  for(let i=0;i<110;i++){
    const s=h.step(dt);
    assert.ok(s.bowImpactN>=0&&s.bowImpactN<=s.slamming+.0001);
    near(s.bowImpulse,s.bowImpactN*dt,.0001);
    if(s.bowImpactN>peak){
      peak=s.bowImpactN;assert.ok(s.bowImpactPower>0);
      h.inspect();near(h.stats.bowPeakN,peak);
    }
    impulse+=s.bowImpulse;
  }
  assert.ok(peak>1000&&impulse>100);
  h.pos.y+=50;
  for(let i=0;i<62;i++)h.step(dt);
  near(h.stats.bowPeakN,0);
  h.reset();near(h.stats.bowImpactN,0);
});
test('A primed moving start has no fictitious impact on a previously wet bow',()=>{
  const h=new Hydro(boat.triangles,boat);
  h.v.z=-8;h.prime();h.step(dt);
  near(h.stats.bowImpactN,0,.001);
});
// Fixed 60 Hz trials, starting at rest, with an undisturbed incident sea.
// Use horizontal heading and CG velocity, independently of display smoothing.
function maneuver(t,{grip=1,power=.82,helm=1,coast=false}={}){
  const sea=new Ocean(new Scene()),drives=new Drives(new Group());
  t.after(()=>{drives.dispose();sea.dispose()});
  sea.set({wave:0,wind:0,interaction:true});
  const h=new Hydro(boat.triangles,{...boat,grip});
  sea.interaction.reset();sea.time=0;h.inspect(sea);
  drives.rebuild([-.61,.61].map(x=>({...makeDrive('stern',boat),x})),boat);
  const cmd={throttle:power,steer:0,trim:0,lateral:0,bucket:0};
  const step=()=>{
    sea.time+=dt;
    h.step(dt,sea,()=>drives.update(dt,h,sea,cmd));
  };
  const deg=180/Math.PI,f=new Vector3(),r=new Vector3();
  const heading=()=>{
    f.set(0,0,-1).applyQuaternion(h.q);f.y=0;f.normalize();
    return Math.atan2(f.x,-f.z)*deg;
  };
  for(let i=0;i<600;i++)step();
  const start=heading(),approach=Math.hypot(h.v.x,h.v.z)*1.94384449;
  cmd.steer=helm;
  if(coast)cmd.throttle=0;
  let hdg2,maxSlip=0,heel=0,beta;
  for(let i=1;i<=(coast?120:900);i++){
    step();
    const hdg=heading();
    if(i===120)hdg2=(hdg-start+540)%360-180;
    beta=Math.abs(Math.atan2(h.v.dot(r.set(-f.z,0,f.x)),h.v.dot(f))*deg);
    maxSlip=Math.max(maxSlip,beta);
    heel=Math.max(heel,Math.abs(Math.asin(r.set(1,0,0).applyQuaternion(h.q).y)*deg));
  }
  const speed=Math.hypot(h.v.x,h.v.z),turn=-h.omega.y*deg;
  const result={grip,power,helm,coast,approach,hdg2,beta,maxSlip,heel,turn,leeway:h.stats.leeway,
    knots:speed*1.94384449,radius:speed*deg/Math.abs(turn)};
  t.diagnostic('Aster maneuver '+JSON.stringify(result));
  return result;
}
test('Aster turns at half helm with less sideways drift when hull grip is enabled',t=>{
  // Half helm keeps both grip settings in forward motion for a like-for-like comparison.
  const off=maneuver(t,{grip:0,helm:.5}),on=maneuver(t,{helm:.5});
  assert.ok(off.knots>15&&off.maxSlip<15&&on.knots>15);
  assert.ok(on.beta<.85*off.beta&&on.beta>1&&on.turn>2&&on.turn<9);
  assert.ok(Math.abs(on.leeway)<Math.abs(off.leeway));
});
test('At full helm and baseline grip, Aster turns under power without spinning out',t=>{
  for(const power of [.82,1]){
    const a=maneuver(t,{power});
    assert.ok(a.hdg2>12&&a.hdg2<32&&a.turn>7&&a.turn<18);
    assert.ok(a.knots>12&&a.radius>24&&a.radius<70);
    assert.ok(a.maxSlip<18&&a.heel<22);
  }
});
test('After going to neutral at speed, full right helm changes heading in two seconds',t=>{
  const a=maneuver(t,{coast:true});
  assert.ok(a.approach>17&&a.knots<a.approach);
  assert.ok(a.hdg2>3&&a.hdg2<10&&a.maxSlip<6);
});
