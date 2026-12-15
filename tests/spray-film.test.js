import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Quaternion,Vector3,ZeroFactor,OneFactor} from 'three';
import {BowSpray} from '../src/spray.js';
import {DriveSpray} from '../src/drive-spray.js';
import {Drives,makeDrive} from '../src/drives.js';

const dt=1/60;
const boat={length:10,beam:3.5,mass:5600,designDraft:.54};
const sea={sample(x,z,w){w.vx=w.vy=w.vz=w.h=0;return w},uniforms:{day:{value:1},dusk:{value:0}}};
function bow(load=0){
  const spray=new BowSpray(new Group()),body={q:new Quaternion(),waterline:[],bowCount:2,
    stats:{forwardContactZ:-5,bowImpulse:load*dt,bowImpactN:load,bowImpactPower:load*3},bowContacts:[]};
  for(const side of [-1,1]){
    body.bowContacts.push({offset:body.waterline.length,ax:side*.25,bx:side*1.35,
      az:-5,bz:-3,vx:0,vy:-.3,vz:-8,normalX:.7*side,normalY:-.7,impact:1.75,
      wx:0,wy:0,wz:0,deadrise:.8,slamImpulse:load*dt*.5});
    body.waterline.push(side*.25,0,-5,side*1.35,0,-3);
  }
  function step(wind=0){
    spray.step(dt,body,sea,boat,{wind,windDirection:90});
    spray.draw(sea,720,false);
  }
  step();
  return {body,spray,step};
}
test('Bow film connects consecutive wetted edges only, with gravity, wind and load dependent breakup',()=>{
  const a=bow(),b=bow(),hard=bow(56000);
  const old=s=>s.spray.film.lanes[1].history[0];
  const tip=s=>old(s).points[4];
  assert.ok(tip(hard).vy>tip(a).vy&&old(hard).life>old(a).life);
  const y=tip(a).y,vy=tip(a).vy;
  const mesh=a.spray.film.mesh,geo=mesh.geometry;
  assert.equal(geo.drawRange.count,0);
  a.step(15);b.step();
  assert.ok(tip(a).y>y&&tip(a).vy<vy&&tip(a).x>tip(b).x);
  assert.ok(geo.drawRange.count>0);
  assert.equal(mesh.parent,a.spray.mesh);
  assert.equal(mesh.material.blendSrcAlpha,ZeroFactor);
  assert.equal(mesh.material.blendDstAlpha,OneFactor);
  const index=geo.index.array.slice(0,geo.drawRange.count),pos=geo.attributes.position;
  for(let i=0;i<index.length;i+=3){
    const triangle=index.slice(i,i+3);
    const side=Math.sign(pos.getX(triangle[0]));
    assert.ok(triangle.every(j=>Math.sign(pos.getX(j))===side&&pos.getY(j)>0));
  }
  a.body.bowCount=0;a.step();a.body.bowCount=2;a.step();
  assert.equal(geo.drawRange.count,index.length,'The dry step must disconnect subsequent sheets');
  a.spray.draw(sea,720,true);assert.equal(geo.drawRange.count,0);
  a.spray.draw(sea,720,false,0);assert.equal(geo.drawRange.count,0);
  a.spray.draw(sea,720,false);assert.equal(geo.drawRange.count,index.length);
  a.spray.reset();assert.equal(geo.drawRange.count,0);
  a.step();a.step();
  assert.deepEqual(geo.index.array.slice(0,geo.drawRange.count),index);
  for(const x of [a,b,hard])x.spray.dispose();
});
test('Jet films bend with rolled outlets and disconnect under bucket deflection, with free spray intact',()=>{
  const scene=new Group(),drives=new Drives(scene),spray=new DriveSpray(scene);
  const body={pos:new Vector3(0,.325,0),v:new Vector3(),omega:new Vector3(),
    cg:new Vector3(0,.86,1.425),q:new Quaternion(),rho:1025};
  drives.rebuild([-1,1].map(s=>({...makeDrive('jet',boat),x:.65*s,roll:30*s})),boat);
  function step(bucket){
    drives.update(dt,body,sea,{throttle:1,bucket});
    spray.step(dt,body,sea,drives,{});
    spray.draw(sea,900,false);
  }
  step(0);step(0);
  const lanes=spray.film.lanes,geo=spray.film.mesh.geometry;
  assert.equal(lanes.length,2);
  assert.ok(lanes[0].history[0].points[4].vx>.5&&lanes[1].history[0].points[4].vx<-.5);
  assert.ok(geo.drawRange.count>0);
  for(let i=0;i<40;i++)step(1);
  assert.equal(geo.drawRange.count,0);
  assert.ok(spray.count>0&&spray.mesh.visible);
  spray.dispose();
});
