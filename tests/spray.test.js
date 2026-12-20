import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Scene,Vector3} from 'three';
import {BowSpray,splashTip} from '../src/spray.js';
import {advanceDrop,sprayDrop} from '../src/spray-motion.js';
import {Hydro} from '../src/hydro.js';
import {makeVessel} from '../src/vessel.js';
import {Ocean} from '../src/ocean.js';
const dt=1/60;
const still={wind:0,direction:90,wave:0};
const surface={sample(x,z,o){o.h=o.vx=o.vy=o.vz=0},uniforms:{day:{value:1},dusk:{value:0}}};
const hull=makeVessel();
function setup(boat=hull){
  const scene=new Scene(),body=new Hydro(boat.triangles,boat);
  const spray=new BowSpray(scene);
  function emit(steps=1,env=still,sea=surface){
    for(let i=0;i<steps;i++){
      body.inspect(sea);
      spray.step(dt,body,sea,boat,env);
    }
    spray.draw(sea,720,false);
  }
  return {scene,body,spray,emit};
}
const alive=s=>s.particles.slice(0,s.count);
test('Vincent et al. Figure 8 reference wedge reproduces jet root, tip speed and trajectory',t=>{
  // Opening angle 102 degrees, transverse deadrise 39 degrees. Ratios
  // in the experimental figure are labelled to two decimal places.
  const W=1.6,beta=39*Math.PI/180;
  const jet=splashTip(W,beta);
  assert.ok(Math.abs(jet.rootSpeed/W-1.94)<.01);
  assert.ok(Math.abs(jet.speed/W-3.00)<.02);
  assert.ok(Math.abs(jet.angle*180/Math.PI-24)<1);
  assert.ok(Math.abs(Math.hypot(jet.vertical,jet.lateral)-jet.speed)<1e-10);
  assert.ok(Math.abs(jet.vertical+W-jet.lateral*Math.tan(beta))<1e-10);
  assert.ok(Math.abs(jet.vertical-1.958)<.005);
  assert.ok(Math.abs(jet.lateral-4.394)<.005);
  assert.deepEqual(splashTip(W,0),splashTip(W,Math.PI/6));
  assert.deepEqual(splashTip(W,Math.PI/2),splashTip(W,Math.PI/3));
  assert.equal(splashTip(-W,beta).speed,0);
  t.diagnostic('39° wedge at 1.6 m/s, root / tip / lateral / vertical (m/s) '+
    [jet.rootSpeed,jet.speed,jet.lateral,jet.vertical].map(x=>x.toFixed(3)).join(' / '));
});

test('Pure entry uses the wedge vector in the water frame without adding a second normal impulse',()=>{
  const beta=39*Math.PI/180,W=1.6,jet=splashTip(W,beta);
  const {body,spray}=setup();
  const half=.44,wy=.4,wx=-.3;
  body.stats.forwardContactZ=-5;
  body.bowCount=1;
  body.waterline=[half,0,-5,half,0,-4];
  body.bowContacts=[{offset:0,ax:half,bx:half,az:-5,bz:-4,
    vx:0,vy:-W,vz:0,wx,wy,wz:0,normalX:Math.sin(beta),normalY:-Math.cos(beta),
    deadrise:beta,impact:W*Math.cos(beta),slamImpulse:100,entryArea:.03}];
  Object.assign(body.stats,{bowImpulse:100,bowImpactN:100/dt,bowImpactPower:100/dt*W});
  spray.step(dt,body,surface,hull,still);
  assert.ok(spray.count>10);
  for(const p of alive(spray)){
    const speed=Math.hypot(p.vx-wx,p.vy-wy);
    assert.ok(speed>0&&speed<=jet.speed);
    assert.ok(Math.abs(Math.atan2(p.vy-wy,p.vx-wx)-jet.angle)<1e-10);
  }
});

test('No bow plume at rest, in matching current, in reverse, or clear of the surface',()=>{
  const {body,spray,emit}=setup();
  emit(20);assert.equal(spray.count,0);
  body.v.z=-12;
  emit(5,still,{...surface,sample(x,z,o){o.h=o.vx=o.vy=0;o.vz=-12}});
  assert.equal(spray.count,0);
  body.v.z=7;emit(5);assert.equal(spray.count,0);
  body.v.z=-10;body.pos.y=5;emit(5);assert.equal(spray.count,0);
  body.pos.y=-4;emit(5);assert.equal(spray.count,0);
});
test('Spray follows both sides of the actual bow waterline in a rotated world frame',()=>{
  const {body,spray,emit}=setup();
  body.q.setFromAxisAngle(new Vector3(0,1,0),1.33);
  body.pos.set(850,body.pos.y,-1024);
  body.v.set(0,0,-12).applyQuaternion(body.q);
  emit();
  const inv=body.q.clone().invert();
  assert.ok(spray.count>10);
  let port=false,starboard=false;
  for(const d of alive(spray)){
    const pos=new Vector3(d.x,d.y,d.z).sub(body.pos).applyQuaternion(inv).add(body.cg);
    assert.ok(pos.z<0&&pos.z>=body.stats.forwardContactZ-1e-6);
    assert.ok(d.y>0&&d.y<.09&&d.vy>0);
    if(pos.x<0)port=true;else starboard=true;
  }
  assert.ok(port&&starboard);
});
test('Water entry and a rising wave generate bursts without propulsion',()=>{
  const {body,spray,emit}=setup();
  body.v.y=3;emit(8);assert.equal(spray.count,0);
  body.v.y=-3;emit(1);assert.ok(spray.count>15);
  spray.reset();body.v.y=0;
  emit(1,still,{...surface,sample(x,z,o){o.h=o.vx=o.vz=0;o.vy=3}});
  assert.ok(spray.count>15);
});
test('Speed changes spray density. Pausing, X-ray, wind drift and reset are independent of hull forces',()=>{
  const a=setup(),b=setup();
  a.body.v.z=-4;b.body.v.z=-12;
  a.emit(10);b.emit(10);
  assert.ok(a.spray.emissions>0&&b.spray.emissions>a.spray.emissions);
  const {body,spray}=b;
  const before=body.force.clone(),count=spray.count;
  const first={...spray.particles[0]};
  spray.step(0,body,surface,hull,still);spray.draw(surface,720,true);
  assert.deepEqual(spray.particles[0],first);assert.equal(spray.mesh.visible,false);
  spray.draw(surface,720,false);
  assert.equal(spray.mesh.geometry.instanceCount,count);
  assert.ok(spray.buffer.array.subarray(0,count*10).every(Number.isFinite));
  assert.deepEqual(before,body.force);
  body.pos.y=5;body.inspect();
  spray.step(dt,body,surface,hull,{...still,wind:18});
  assert.ok(spray.particles[0].vx>first.vx);
  assert.ok(spray.particles[0].vy<first.vy);
  b.emit(110);assert.equal(spray.count,0);
  body.reset();body.v.z=-12;b.emit();assert.ok(spray.count>0);
  spray.reset();assert.equal(spray.count,0);assert.equal(spray.mesh.visible,false);
  spray.dispose();assert.equal(b.scene.children.length,0);
});
test('A long coarse barge waterline limits launch locations to the wetted bow',()=>{
  const boat={mass:10000,length:12,beam:3,height:2,cg:[0,.8,0],triangles:new BoxGeometry(3,2,12).translate(0,1,0).toNonIndexed().attributes.position.array};
  const {body,spray,emit}=setup(boat);
  body.v.set(0,-3,-9);emit();
  assert.ok(spray.count>0);
  assert.ok(alive(spray).every(d=>d.z<-3));
});
test('Steep Gerstner seas produce intermittent spray while a stopped vessel in calm water stays dry',()=>{
  const {body,spray,scene}=setup(),sea=new Ocean(scene);
  const env={direction:158,wave:1.5,period:4.7,choppiness:.87,wind:4};
  sea.set(env);
  let peak=0,lo=Infinity;
  for(let i=0;i<240;i++){
    sea.time=i*dt;body.step(dt,sea);
    spray.step(dt,body,sea,hull,env);
    peak=Math.max(peak,spray.count);lo=Math.min(lo,spray.count);
  }
  assert.ok(peak>50&&peak>lo+20);
  assert.ok(peak<=spray.particles.length);
  assert.ok(alive(spray).every(d=>Number.isFinite(d.x+d.y+d.z)));
  sea.dispose();spray.dispose();
});

// Keep speed, pose and waterline fixed while changing only the impulse,
// peak force and work reported by the pressure solver.
function controlledHit(load,speed=3,side=0){
  const {body,spray}=setup();
  body.v.z=-8;
  body.inspect(surface);
  const F=body.mass*9.80665*load;
  Object.assign(body.stats,{bowImpactN:F,bowImpulse:F*dt,bowImpactPower:F*speed});
  if(side){
    const contacts=body.bowContacts.slice(0,body.bowCount)
      .filter(c=>Math.sign(c.ax+c.bx)===side&&Math.max(c.az,c.bz)<body.stats.forwardContactZ+2);
    assert.ok(contacts.length);
    for(const c of contacts){
      c.slamImpulse=F*dt/contacts.length;
      c.entryArea=.15/contacts.length;
    }
  }
  spray.step(dt,body,surface,hull,still);
  return {body,spray};
}

test('Bow impulse and impact power control the new spray at identical speed and attitude',()=>{
  const a=controlledHit(0),b=controlledHit(.3,1),c=controlledHit(.3,6);
  const peak=s=>Math.max(...alive(s).map(d=>d.vy));
  assert.ok(b.spray.count>a.spray.count&&c.spray.count>b.spray.count);
  assert.ok(peak(c.spray)>peak(a.spray)*1.5);
  assert.deepEqual(c.body.force,a.body.force);
  assert.deepEqual(c.body.torque,a.body.torque);
  const initial=c.spray.intensity;
  Object.assign(c.body.stats,{bowImpulse:0,bowImpactPower:0,bowImpactN:0});
  c.spray.step(dt,c.body,surface,hull,still);
  assert.ok(c.spray.intensity>0&&c.spray.intensity<initial);
  c.spray.reset();assert.equal(c.spray.intensity,0);
  assert.equal(c.spray.pulse,0);
});

test('Local impulse and newly wet area concentrate a burst on the striking side',()=>{
  for(const side of [-1,1]){
    const {spray}=controlledHit(.55,4,side);
    const count=alive(spray).filter(d=>Math.sign(d.x)===side).length;
    assert.ok(count>.6*spray.count);
    assert.ok(count<spray.count);
  }
});

test('A faster water entry produces higher measured loads and higher spray in the integrated model',()=>{
  function impact(speed){
    const {body,spray}=setup();
    body.pos.y+=body.designDraft+.18;
    body.v.y=-speed;
    let force=0,peak=0,energy=0;
    for(let i=0;i<60;i++){
      body.step(dt,surface);
      force=Math.max(force,body.stats.bowImpactN);
      energy+=body.stats.bowImpactPower*dt;
      spray.step(dt,body,surface,hull,still);
      for(const d of alive(spray))peak=Math.max(peak,d.y);
    }
    return {force,energy,peak};
  }
  const low=impact(.2),high=impact(3.8);
  assert.ok(low.force>0&&high.force>low.force*2);
  assert.ok(high.energy>low.energy&&high.peak>low.peak*1.2);
});

test('Independent wind bends mist more than heavy drops and spray visibility works on a paused frame',()=>{
  const a=controlledHit(.4),b=controlledHit(.4);
  const {spray}=a;
  const before=structuredClone(alive(spray));
  spray.draw(surface,720,false,0);
  assert.equal(spray.mesh.visible,false);
  spray.draw(surface,720,false,1);
  const alpha=spray.buffer.array[8];
  spray.draw(surface,720,false,2);
  assert.equal(spray.buffer.array[8],2*alpha);
  assert.deepEqual(alive(spray),before);
  for(const s of [a,b])s.body.stats.forwardContactZ=null;
  spray.step(dt,a.body,surface,hull,{...still,wind:12,direction:270,windDirection:90});
  b.spray.step(dt,b.body,surface,hull,still);
  const air=alive(spray);
  const mist=air.findIndex(d=>d.mist),drop=air.findIndex(d=>!d.sheet&&!d.mist);
  const drift=i=>air[i].vx-b.spray.particles[i].vx;
  assert.ok(mist>=0&&drop>=0&&air.some(d=>d.sheet));
  assert.ok(drift(mist)>drift(drop)&&drift(drop)>0);
});

test('Sustained impacts cannot exhaust the pool or starve new spray on either side',()=>{
  const {body,spray}=controlledHit(1.2,8);
  let saturated=false;
  for(let i=0;i<55;i++){
    spray.step(dt,body,surface,hull,still);
    if(spray.count===3072)saturated=true;
    assert.ok(spray.count<=3072);
    const fresh=alive(spray).filter(d=>d.age===0);
    assert.ok(fresh.some(d=>d.x<0)&&fresh.some(d=>d.x>0));
  }
  assert.ok(saturated);
  assert.equal(new Set(spray.particles).size,3072);
});

test('A loaded surface-piercing skid fin throws mist and drops from its own wet centre, independent of bow entry',()=>{
  const {body,spray}=setup();
  body.foils={spill:new Vector3(-2,.084,1.3),emergence:1};
  Object.assign(body.stats,{finSide:0,finArea:.45,surge:40,forwardContactZ:null});
  const step=()=>spray.step(dt,body,surface,hull,still);
  step();assert.equal(spray.count,0);
  body.stats.finSide=-51000;
  step();
  const first=spray.particles.slice(0,spray.count);
  assert.ok(first.length>20);
  assert.ok(first.every(d=>d.x<-2&&d.waterY===.084&&d.vx<0&&d.vy>0&&d.vz<0));
  assert.ok(first.some(d=>d.mist)&&first.some(d=>d.sheet));
  const emitted=spray.emissions;
  body.foils.emergence=0;
  step();assert.equal(spray.emissions,emitted);
  body.foils.emergence=1;
  body.stats.finArea=0;
  step();assert.equal(spray.emissions,emitted);
  spray.dispose();
});

test('Reused spray parcels follow exact drag when step size, wind and drag change',()=>{
  const d=Object.assign(sprayDrop(),{x:2,y:3,z:-1,vx:-9,vy:12,vz:32,drag:1.75});
  let {x,y,z,vx,vy,vz}=d;
  for(let n=0;n<60;n++){
    if(n===21)d.drag=4.2;
    const h=n<34?dt:dt/2,wx=2*Math.sin(n),wz=Math.cos(n);
    const loss=1-Math.exp(-h*d.drag),travel=loss/d.drag;
    x+=vx*travel+wx*(h-travel);
    z+=vz*travel+wz*(h-travel);
    y+=vy*travel-9.80665*(h-travel)/d.drag;
    vx+=(wx-vx)*loss;vz+=(wz-vz)*loss;
    vy-=vy*loss+9.80665*travel;
    advanceDrop(d,h,wx,wz);
    assert.deepEqual([d.x,d.y,d.z,d.vx,d.vy,d.vz],[x,y,z,vx,vy,vz]);
  }
});
