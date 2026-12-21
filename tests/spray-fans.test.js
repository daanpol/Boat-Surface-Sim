import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Quaternion,Vector3} from 'three';
import {sheetNoise} from '../src/spray-motion.js';
import {BowSpray} from '../src/spray.js';
import {Drives,makeDrive} from '../src/drives.js';
import {DriveSpray} from '../src/drive-spray.js';

const dt=1/60,boat={length:12,beam:3.5,mass:8500,designDraft:.535};
const sea={sample(x,z,w){w.vx=w.vy=w.vz=w.h=0;return w},uniforms:{day:{value:1},dusk:{value:0}}};
const live=fan=>fan.drops.slice(0,fan.count);
function contact(side,offset){
  return {ax:side*1.35,bx:side*1.48,az:.75,bz:1.55,offset,normalX:.64*side,impact:2.2,
    vx:0,vy:0,vz:-26,wx:0,wy:0,wz:0};
}

function planingBody(){
  return {q:new Quaternion(),bowCount:0,stats:{forwardContactZ:null},length:12,
    aftCount:2,aftContacts:[contact(-1,0),contact(1,6)],waterline:[-1.35,0,.75,-1.48,0,1.55,1.35,0,.75,1.48,0,1.55]};
}

test('Spray breakup varies smoothly along the hull and independently across sides',()=>{
  const port=[],starboard=[];
  for(let i=0;i<60;i++){
    const t=i*.13;
    port.push(sheetNoise(-47,t));
    starboard.push(sheetNoise(47,t));
    assert.ok(Math.abs(sheetNoise(-47.001,t)-sheetNoise(-46.999,t))<.001);
    assert.ok(Math.abs(sheetNoise(47,t+.001)-sheetNoise(47,t))<.002);
  }
  assert.ok([...port,...starboard].every(x=>x>=0&&x<1));
  assert.ok(Math.max(...port)-Math.min(...port)>.3);
  assert.notDeepEqual(port,starboard);
});

test('Bow breakup uses shared buffers, stays fixed on pause and repeats on reset',t=>{
  const scene=new Group(),bow=new BowSpray(scene),drive=new DriveSpray(scene);
  t.after(()=>{bow.dispose();drive.dispose()});
  const body=planingBody(),fan=bow.fans;
  for(const [spray,grains,quads] of [[bow,8,7],[drive,4,1]]){
    const fines=spray.fines.geometry,fanMesh=spray.fans.mesh.geometry;
    assert.equal(fines.getAttribute('originSize').data,spray.buffer);
    assert.equal(fines.getAttribute('breakup').data,spray.flight);
    assert.equal(fines.index.count,grains*6);
    assert.equal(fanMesh.getAttribute('parcel').data,spray.fans.buffer);
    assert.equal(fanMesh.index.count,quads*6);
  }
  function burst(){
    for(let i=0;i<12;i++)bow.step(dt,body,sea,boat,{wind:0});
    bow.draw(sea,720,false);
    assert.ok(fan.count>0);
    assert.equal(fan.mesh.material.uniforms.activeSheets.value,fan.count);
    return fan.buffer.array.slice(0,fan.count*fan.buffer.stride);
  }
  const first=burst(),version=fan.buffer.version;
  bow.step(0,body,sea,boat,{wind:0});
  bow.draw(sea,1080,false);
  assert.equal(fan.buffer.version,version);
  assert.deepEqual(fan.buffer.array.slice(0,first.length),first);
  assert.notDeepEqual(burst().slice(0,first.length),first);
  bow.reset();
  assert.deepEqual(burst(),first);
});

test('Planing fans follow the remaining wet pad when the forward waterline leaves the water',t=>{
  const spray=new BowSpray(new Group()),fan=spray.fans;
  t.after(()=>spray.dispose());
  const body=planingBody();
  const run=()=>spray.step(dt,body,sea,boat,{wind:0});
  run();
  assert.equal(spray.count,0);
  assert.ok(live(fan).some(d=>d.x<0&&d.vx<0));
  assert.ok(live(fan).some(d=>d.x>0&&d.vx>0));
  assert.ok(live(fan).every(d=>d.vy>0));
  for(const side of [-1,1]){
    const curtain=live(fan).filter(d=>d.x*side>0&&d.span>.05);
    assert.ok(curtain.length>0);
    for(const d of curtain)assert.equal(d.drag,.22+.29*d.seed);
  }
  body.aftCount=1;
  run();
  assert.ok(live(fan).filter(d=>d.age<dt).every(d=>d.x<0));
  body.aftCount=0;
  const count=fan.count;
  for(let i=0;i<8;i++)run();
  assert.equal(fan.count,count);
  assert.ok(live(fan).some(d=>Math.abs(d.x)>3));
  spray.draw(sea,720,false);
  assert.equal(fan.mesh.geometry.instanceCount,count);
  const buffer=fan.buffer.array.slice(0,count*fan.buffer.stride);
  assert.ok(buffer.every(Number.isFinite));
  spray.draw(sea,720,true);
  assert.equal(fan.mesh.geometry.instanceCount,0);
  spray.draw(sea,720,false,0);
  assert.equal(fan.mesh.geometry.instanceCount,0);
  spray.draw(sea,720,false);
  assert.deepEqual(fan.buffer.array.slice(0,count*fan.buffer.stride),buffer);
  for(let i=0;i<70;i++)run();
  assert.equal(fan.count,0);
  body.aftCount=2;
  for(const c of body.aftContacts)c.vz=4;
  run();
  assert.equal(fan.count,0);
});

test('Exposed blade curtains rise above the low wash, remain bounded and decay after cutoff',t=>{
  const scene=new Group(),drives=new Drives(scene),spray=new DriveSpray(scene),fan=spray.fans;
  t.after(()=>{drives.dispose();spray.dispose()});
  const body={pos:new Vector3(0,.325,0),v:new Vector3(0,0,-26),omega:new Vector3(),
    cg:new Vector3(0,.86,1.425),q:new Quaternion(),rho:1025};
  const items=[-1,1].map(side=>({...makeDrive('arneson',boat),x:side*.8,hp:700,y:.535}));
  drives.rebuild(items,boat);
  const step=throttle=>{
    drives.update(dt,body,sea,{throttle});
    spray.step(dt,body,sea,drives,{});
  };
  step(0);
  assert.equal(fan.count,0);
  for(let i=0;i<122;i++)step(1);
  assert.ok(fan.count>600&&fan.count<=4096);
  assert.ok(live(fan).some(d=>d.y>2));
  assert.ok(live(fan).some(d=>d.y<.3));
  assert.ok(live(fan).filter(d=>d.age<dt).some(d=>d.x<0));
  assert.ok(live(fan).filter(d=>d.age<dt).some(d=>d.x>0));
  for(const d of items)d.enabled=false;
  step(0);
  assert.ok(fan.count>0);
  for(let i=0;i<140;i++)step(0);
  assert.equal(fan.count,0);
  spray.reset();assert.equal(fan.mesh.geometry.instanceCount,0);
});
