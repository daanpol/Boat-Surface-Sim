import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Quaternion,Vector3} from 'three';
import {sheetNoise} from '../src/spray-motion.js';
import {BowSpray} from '../src/spray.js';
import {MistField} from '../src/mist-field.js';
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

test('A wet planing pad alone feeds the volume at all qualities, then clears after losing contact',t=>{
  const bow=new BowSpray(new Group()),field=new MistField(),body=planingBody();
  t.after(()=>{bow.dispose();field.dispose()});
  const step=()=>{
    for(let i=2;i<body.waterline.length;i+=3)body.waterline[i]-=26*dt;
    bow.step(dt,body,sea,boat,{wind:4,windDirection:90});
  };
  for(let i=0;i<35;i++)step();
  bow.draw(sea,720,false);
  assert.equal(bow.count,0);
  assert.ok(bow.fans.count>500);
  for(const q of [0,1,2]){
    assert.ok(field.update(bow,q));
    const {width:nx,height:ny,depth:nz,data}=field.texture.image;
    const heights=new Set(),sides=new Set();
    for(let z=0,i=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++,i++){
      if(data[i]<3)continue;
      heights.add(y);
      sides.add(Math.sign(field.min.x+(x+.5)*field.span.x/nx));
    }
    assert.ok(heights.size>3&&sides.has(-1)&&sides.has(1));
    assert.ok(field.density.every(Number.isFinite));
    const snapshot=data.slice();
    bow.draw(sea,720,false,0);
    assert.equal(field.update(bow,q),false);
    bow.draw(sea,720,false);
    field.update(bow,q);
    assert.deepEqual(field.texture.image.data,snapshot);
  }
  body.aftCount=0;
  for(let i=0;i<120;i++)step();
  bow.draw(sea,720,false);
  assert.equal(bow.fans.count,0);
  assert.equal(field.update(bow,2),false);
});

test('Airborne chine spray separates by inertia and retains its release course as the hull turns',t=>{
  function burst(wind,windDirection){
    const s=new BowSpray(new Group()),body=planingBody();
    t.after(()=>s.dispose());
    s.step(dt,body,sea,boat,{});
    const d=live(s.fans).find(p=>p.vz< -22&&p.vy>1.45);
    assert.ok(d);
    body.aftCount=0;
    body.q.setFromAxisAngle(new Vector3(0,1,0),Math.PI);
    for(let i=0;i<11;i++)s.step(dt,body,sea,boat,{wind,windDirection});
    assert.ok(live(s.fans).includes(d));
    assert.ok(d.vz<0);
    return d;
  }
  const calm=burst(0,0),head=burst(16,180),tail=burst(16,0),cross=burst(16,90);
  assert.ok(head.z>calm.z&&calm.z>tail.z);
  assert.ok(calm.fine.z>calm.z+.45);
  assert.ok(cross.fine.x-calm.fine.x>cross.x-calm.x);
  assert.ok(cross.x>calm.x);
});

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

test('Bow and drive droplets share buffers, stay fixed on pause and repeat on reset',t=>{
  const scene=new Group(),bow=new BowSpray(scene),drive=new DriveSpray(scene);
  t.after(()=>{bow.dispose();drive.dispose()});
  const body=planingBody(),fan=bow.fans;
  for(const spray of [bow,drive]){
    const fines=spray.fines.geometry,fanMesh=spray.fans.mesh.geometry;
    assert.equal(fines.getAttribute('originSize').data,spray.buffer);
    assert.equal(fines.getAttribute('breakup').data,spray.flight);
    assert.equal(fines.index.count,16*6);
    assert.equal(fanMesh.getAttribute('parcel').data,spray.fans.buffer);
    assert.equal(fanMesh.index.count,25*6);
    // The local bead number is independent of the order of the live pool.
    for(const [geometry,n] of [[fines,16],[fanMesh,25]]){
      for(let i=0;i<4*n;i++)assert.equal(geometry.getAttribute('position').getZ(i),i>>2);
    }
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
