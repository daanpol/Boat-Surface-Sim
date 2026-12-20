import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Quaternion,Vector3} from 'three';
import {BowSpray} from '../src/spray.js';
import {DriveSpray} from '../src/drive-spray.js';
import {Wake} from '../src/wake.js';

const dt=1/60,boat={length:11,beam:3.2,mass:7500};
function setup(t){
  const scene=new Group(),bow=new BowSpray(scene),drive=new DriveSpray(scene);
  const wake=new Wake(),body={cg:new Vector3(),q:new Quaternion(),pos:new Vector3(),v:new Vector3()};
  const sea={state:{wave:2},conditions:{foamLife:5},level:0,
    sample(x,z,w){w.h=this.level;w.vx=w.vy=w.vz=0;return w}};
  const env={wind:0,sprayGain:1,driveSprayGain:1};
  const frame=(duration=dt)=>wake.update(duration,body,sea,boat,drive,bow,env);
  const advance=n=>{
    for(let i=0;i<n;i++){
      bow._advance(dt,sea,env);
      drive._advance(dt,sea,env);
    }
    frame(n*dt);
  };
  t.after(()=>{bow.dispose();drive.dispose();wake.dispose()});
  return {sea,body,bow,drive,env,wake,advance,frame};
}

const packet={x:4,y:1,z:0,vx:4,vy:1,vz:0,drag:.4,life:.12,age:0,seed:.3,size:.62,
  alpha:.7,mean:0,sx:0,sz:-27};
const peak=a=>a.reduce((m,x)=>Math.max(m,x),0);

test('After the visible fan expires, a rising crest intercepts the falling water above sea level',t=>{
  const {bow,advance,sea,wake}=setup(t);
  const d=bow.fans.allocate();
  Object.assign(d,packet);
  bow.settling.release(d,true);
  advance(12);
  assert.equal(bow.fans.count,0);
  assert.equal(bow.settling.used,0);
  assert.equal(bow.settling.count,1);
  assert.equal(wake.sprayRect.z,0);
  sea.level=1.1;advance(1);
  assert.equal(bow.settling.count,0);
  assert.equal(bow.settling.used,1);
  assert.ok(bow.settling.recent(0).x>4.7);
  assert.ok(peak(wake.fallout)>80);
  assert.ok(wake.sprayRect.z>0);
  assert.equal(wake.rect.z,0);
});

test('Deposits persist at the landing site after a turn, spread out and fade on the simulation clock',t=>{
  const {bow,wake,advance,body,frame,sea}=setup(t);
  bow.settling.release(packet,true);
  advance(40);
  const p=bow.settling.recent(0),x=p.x,z=p.z;
  const initial=peak(wake.fallout),area=wake.fallout.filter(v=>v>4).length;
  assert.ok(initial>145);
  const version=wake.mask.version;
  for(let i=0;i<30;i++)frame(0);
  assert.equal(wake.mask.version,version);
  advance(155);
  assert.ok(peak(wake.fallout)<initial&&peak(wake.fallout)>20);
  assert.ok(wake.fallout.filter(v=>v>4).length>area);
  body.pos.set(115,0,85);
  body.q.setFromAxisAngle(new Vector3(0,1,0),1.25);
  advance(1);
  assert.equal(p.x,x);assert.equal(p.z,z);
  const rect=wake.sprayRect;
  assert.ok(Math.abs((x-rect.x)*rect.z)<.47&&Math.abs((z-rect.y)*rect.w)<.47);
  assert.ok(peak(wake.fallout)>15);
  sea.conditions.foamLife=2;frame(0);
  assert.equal(rect.z,0);
  sea.conditions.foamLife=5;frame(0);
  assert.ok(rect.z>0);
  advance(150);assert.equal(rect.z,0);
  advance(250);assert.equal(bow.settling.used,0);
});

test('Bow and drive spray can be hidden separately, including when paused and after resizing the water grid',t=>{
  const {drive,bow,env,frame,advance,wake,sea}=setup(t);
  bow.settling.release(packet,true);
  drive.settling.release({...packet,x:-8,diameter:.6,sheet:1,sourceX:0,sourceZ:-22,waterY:0},false);
  advance(45);
  assert.equal(drive.settling.used,1);
  assert.equal(bow.settling.used,1);
  env.sprayGain=0;frame(0);
  assert.ok(wake.sprayRect.z>0);
  env.driveSprayGain=0;frame(0);
  assert.equal(wake.sprayRect.z,0);
  env.sprayGain=1;frame(0);
  assert.ok(wake.sprayRect.z>0);
  wake.visible=false;frame(0);assert.equal(wake.sprayRect.z,0);
  wake.visible=true;frame(0);assert.ok(wake.sprayRect.z>0);
  sea.profile={trail:528};frame(0);
  assert.equal(wake.mask.image.width,528);
  assert.ok(peak(wake.fallout)>0);
  assert.equal(peak(wake.field),0);
  bow.reset();drive.reset();wake.reset();
  assert.equal(bow.settling.used+drive.settling.used,0);
  assert.equal(wake.sprayRect.z,0);
});
