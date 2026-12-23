import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Scene,Vector3} from 'three';
import {BowSpray,splashTip} from '../src/spray.js';
import {Hydro} from '../src/hydro.js';
import {makeVessel} from '../src/vessel.js';
import {Ocean} from '../src/ocean.js';
import {recorder,parcelsOf,total,waterOf,flight} from './spray-reference.js';

const dt=1/60;
const surface={sample(x,z,o){o.h=o.vx=o.vy=o.vz=0},uniforms:{day:{value:1},dusk:{value:0}}};
const hull=makeVessel();
function setup(boat=hull){
  const body=new Hydro(boat.triangles,boat),{list,take}=recorder(),spray=new BowSpray(list);
  // Rows of the last step, with everything emitted before it in `born`.
  const rig={body,spray,list,born:0,emit(steps=1,sea=surface){
    let rows=[];
    for(let i=0;i<steps;i++){
      body.inspect(sea);
      spray.step(dt,body,sea,boat);
      rows=take();rig.born+=total(rows);
    }
    return rows;
  },step(){spray.step(dt,body,surface,boat);const rows=take();rig.born+=total(rows);return rows}};
  return rig;
}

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

test('Pure entry throws the wedge jet in the water frame, never faster than its tip',()=>{
  const beta=39*Math.PI/180,W=1.6,jet=splashTip(W,beta);
  const rig=setup(),{body}=rig,half=.44,wy=.4,wx=-.3;
  body.stats.forwardContactZ=-5;
  body.bowCount=1;
  body.waterline=[half,0,-5,half,0,-4];
  body.bowContacts=[{offset:0,ax:half,bx:half,az:-5,bz:-4,
    vx:0,vy:-W,vz:0,wx,wy,wz:0,normalX:Math.sin(beta),normalY:-Math.cos(beta),
    deadrise:beta,impact:W*Math.cos(beta),slamImpulse:100,entryArea:.03}];
  Object.assign(body.stats,{bowImpulse:100,bowImpactN:100/dt,bowImpactPower:100/dt*W});
  const rows=rig.step();
  assert.ok(total(rows)>10);
  const parcels=parcelsOf(rows).filter(p=>p.vy-wy>0);
  for(const p of parcels){
    const speed=Math.hypot(p.vx-wx,p.vy-wy);
    assert.ok(speed>0&&speed<=jet.speed*1.35,'speed '+speed);
    assert.ok(p.vx-wx>0,'away from the hull');
  }
  // The burst itself leaves along the jet, within its spread.
  const burst=rows.at(-1),angle=Math.atan2(burst.riseY*.86,Math.hypot(burst.sideX,burst.sideZ)*.86);
  assert.ok(Math.abs(angle-jet.angle)<.2,'angle '+angle);
});

test('No spray at rest, in matching current, in reverse, or clear of the surface',()=>{
  const rig=setup(),{body}=rig,none=(steps,sea)=>{rig.born=0;rig.emit(steps,sea);assert.equal(rig.born,0)};
  none(20);
  body.v.z=-12;none(5,{...surface,sample(x,z,o){o.h=o.vx=o.vy=0;o.vz=-12}});
  body.v.z=7;none(5);
  body.v.z=-10;body.pos.y=5;none(5);
  body.pos.y=-4;none(5);
});

test('Spray follows both sides of the actual bow waterline in a rotated world frame',()=>{
  const rig=setup(),{body}=rig;
  body.q.setFromAxisAngle(new Vector3(0,1,0),1.33);
  body.pos.set(850,body.pos.y,-1024);
  body.v.set(0,0,-12).applyQuaternion(body.q);
  const rows=rig.emit(3),inv=body.q.clone().invert();
  assert.ok(total(rows)>10);
  let port=false,starboard=false;
  for(const row of rows)for(const t of [0,1]){
    const p=new Vector3(row.originX+t*row.edgeX,row.originY,row.originZ+t*row.edgeZ).sub(body.pos).applyQuaternion(inv).add(body.cg);
    assert.ok(p.z<0&&p.z>=body.stats.forwardContactZ-1e-3);
    if(p.x<0)port=true;else starboard=true;
  }
  assert.ok(port&&starboard);
  // Water leaves outboard on its own side, upward, and never astern of rest.
  for(const p of parcelsOf(rows)){
    const v=new Vector3(p.vx,p.vy,p.vz).applyQuaternion(inv),at=new Vector3(p.x,p.y,p.z).sub(body.pos).applyQuaternion(inv).add(body.cg);
    assert.ok(v.x*at.x>0&&v.y>0&&v.z<.5&&v.z>=-12*1.2);
  }
});

test('Water entry and a rising wave generate bursts without propulsion',()=>{
  const rig=setup(),{body,spray}=rig;
  body.v.y=3;rig.emit(8);assert.equal(rig.born,0);
  body.v.y=-3;rig.emit(3);assert.ok(rig.born>15);
  spray.reset();body.v.y=0;rig.born=0;
  rig.emit(3,{...surface,sample(x,z,o){o.h=o.vx=o.vz=0;o.vy=3}});
  assert.ok(rig.born>15);
});

test('Speed raises water and parcels. Pausing emits nothing, forces are untouched, reset repeats the run',()=>{
  const a=setup(),b=setup();
  a.body.v.z=-4;b.body.v.z=-12;
  const slow=a.emit(10),fast=b.emit(10);
  assert.ok(a.born>0&&b.born>a.born&&waterOf(fast)>2*waterOf(slow));
  const {body,spray,list}=b,before=body.force.clone();
  spray.step(0,body,surface,hull);
  assert.equal(list.count,0);
  assert.deepEqual(before,body.force);
  spray.reset();const first=b.emit(6);
  spray.reset();const again=b.emit(6);
  assert.ok(first.length>0);
  assert.deepEqual(first,again);
});

test('A long coarse barge waterline limits launch locations to the wetted bow',()=>{
  const boat={mass:10000,length:12,beam:3,height:2,cg:[0,.8,0],triangles:new BoxGeometry(3,2,12).translate(0,1,0).toNonIndexed().attributes.position.array};
  const rig=setup(boat);
  rig.body.v.set(0,-3,-9);
  const rows=rig.emit(2);
  assert.ok(rows.length>0);
  assert.ok(rows.every(r=>r.originZ<-3&&r.originZ+r.edgeZ<-3));
});

test('Steep Gerstner seas produce intermittent spray while a stopped vessel in calm water stays dry',t=>{
  const rig=setup(),{body,spray,list}=rig,sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({direction:158,wave:1.5,period:4.7,choppiness:.87,wind:4});
  let peak=0,lo=Infinity;
  for(let i=0;i<240;i++){
    sea.time=i*dt;body.step(dt,sea);
    spray.step(dt,body,sea,hull);
    assert.ok(list.data.subarray(0,list.count*52).every(Number.isFinite));
    peak=Math.max(peak,list.clusters);lo=Math.min(lo,list.clusters);
    list.clear();
  }
  assert.ok(peak>20&&peak>2*lo+20,`${lo} to ${peak}`);
});

// Keep speed, pose and waterline fixed while changing only the impulse,
// peak force and work reported by the pressure solver.
function controlledHit(load,speed=3,side=0){
  const rig=setup(),{body}=rig;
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
  return {...rig,rows:rig.step()};
}

test('Bow impulse and impact power control the new spray at identical speed and attitude',()=>{
  const a=controlledHit(0),b=controlledHit(.3,1),c=controlledHit(.3,6);
  const top=s=>Math.max(...s.rows.map(r=>r.riseY*r.rise1));
  assert.ok(total(b.rows)>total(a.rows)&&total(c.rows)>total(b.rows));
  assert.ok(waterOf(c.rows)>waterOf(b.rows));
  assert.ok(top(c)>top(a)*1.3);
  assert.deepEqual(c.body.force,a.body.force);
  assert.deepEqual(c.body.torque,a.body.torque);
  const {spray,body}=c,initial=spray.intensity;
  Object.assign(body.stats,{bowImpulse:0,bowImpactPower:0,bowImpactN:0});
  c.step();
  assert.ok(spray.intensity>0&&spray.intensity<initial);
  spray.reset();assert.equal(spray.intensity,0);
  assert.equal(spray.pulse,0);
});

test('Local impulse and newly wet area concentrate a burst on the striking side',()=>{
  for(const side of [-1,1]){
    const {rows}=controlledHit(.55,4,side),same=total(rows.filter(r=>Math.sign(r.originX)===side));
    assert.ok(same>.6*total(rows)&&same<total(rows));
  }
});

test('A faster water entry produces higher measured loads and higher spray in the integrated model',()=>{
  function impact(speed){
    const {body,spray,list}=setup();
    body.pos.y+=body.designDraft+.18;
    body.v.y=-speed;
    let force=0,peak=0,energy=0;
    for(let i=0;i<60;i++){
      body.step(dt,surface);
      force=Math.max(force,body.stats.bowImpactN);
      energy+=body.stats.bowImpactPower*dt;
      spray.step(dt,body,surface,hull);
      for(const p of parcelsOf(list.rows()))peak=Math.max(peak,flight(p).top);
      list.clear();
    }
    return {force,energy,peak};
  }
  const low=impact(.2),high=impact(3.8);
  assert.ok(low.force>0&&high.force>low.force*2);
  assert.ok(high.energy>low.energy&&high.peak>low.peak*1.2&&high.peak>1);
});

test('Sustained impacts keep a bounded list that feeds both sides, at any quality',()=>{
  for(const density of [.5,1,2]){
    const rig=controlledHit(1.2,8);
    rig.list.density=density;
    let most=0;
    for(let i=0;i<55;i++){
      const rows=rig.step();
      most=Math.max(most,total(rows));
      assert.ok(rows.length<=96);
      assert.ok(rows.some(r=>r.originX<0)&&rows.some(r=>r.originX>0));
    }
    assert.ok(most>900*density&&most<=5200);
  }
});

test('Quality changes the number of parcels and never the amount of water',()=>{
  const water=[.5,1,2].map(density=>{
    const rig=setup();
    rig.body.v.z=-14;rig.list.density=density;
    let area=0,n=0;
    for(let i=0;i<30;i++){const rows=rig.emit();area+=waterOf(rows);n+=total(rows)}
    return {area,n};
  });
  assert.ok(Math.abs(water[0].area/water[2].area-1)<.05);
  assert.ok(water[2].n/water[0].n>3.6&&water[2].n/water[0].n<4.4);
});

test('A loaded surface-piercing skid fin throws water from its own wet centre, independent of bow entry',()=>{
  const rig=setup(),{body}=rig;
  body.foils={spill:new Vector3(-2,.084,1.3),emergence:1};
  Object.assign(body.stats,{finSide:0,finArea:.45,surge:40,forwardContactZ:null});
  assert.equal(rig.step().length,0);
  body.stats.finSide=-51000;
  const rows=rig.step();
  assert.ok(total(rows)>50);
  assert.ok(parcelsOf(rows).every(p=>p.x<-1.8&&p.vx<0&&p.vy>0&&p.vz<0));
  assert.ok(Math.max(...parcelsOf(rows).map(p=>flight(p).top))>3.5,'the fan of a hydroplane in a turn stands metres high');
  body.foils.emergence=0;
  assert.equal(rig.step().length,0);
  body.foils.emergence=1;
  body.stats.finArea=0;
  assert.equal(rig.step().length,0);
});

test('A planing hull on its aft pads keeps throwing sheets from the wet side only',()=>{
  const contact=(side,offset)=>({ax:side*1.35,bx:side*1.48,az:.75,bz:1.55,offset,normalX:.64*side,impact:2.2,
    vx:0,vy:0,vz:-26,wx:0,wy:0,wz:0});
  const rig=setup(),{body}=rig;
  body.stats.forwardContactZ=null;body.bowCount=0;
  body.aftCount=2;body.aftContacts=[contact(-1,0),contact(1,6)];
  body.waterline=[-1.35,0,.75,-1.48,0,1.55,1.35,0,.75,1.48,0,1.55];
  const both=rig.step();
  assert.ok(both.some(r=>r.originX<0)&&both.some(r=>r.originX>0));
  body.aftCount=1;
  const port=rig.step();
  assert.ok(port.length>0&&port.every(r=>r.originX<0));
  body.aftCount=0;
  assert.equal(rig.step().length,0);
});
