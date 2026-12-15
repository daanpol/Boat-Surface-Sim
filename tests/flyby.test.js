import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Quaternion,Vector3} from 'three';
import {Pilot,views} from '../src/pilot.js';

function setup(){
  const pilot=Object.assign(Object.create(Pilot.prototype),{
    keys:new Set(),input:{},focus:new Vector3(),forward:new Vector3(),here:new Vector3()
  });
  assert.equal(views[6],'Flyby');
  pilot.view(6);
  const camera=new PerspectiveCamera(38,16/9,.05,15000);
  camera.viewportWidth=1600;camera.viewportHeight=900;
  const boat={length:12,height:2,beam:3.5};
  const group={position:new Vector3(0,-.54,0)};
  const body={q:new Quaternion(),v:new Vector3()};
  const sea={time:0,wave:0,sample(x,z,out){out.h=this.wave;return out}};
  function tick(dt=0){
    sea.time+=dt;
    group.position.addScaledVector(body.v,dt);
    pilot.aim(camera,1/60,group,body,boat,0,false,sea);
    const aim=camera.getWorldDirection(new Vector3());
    assert.ok(aim.dot(pilot.focus.clone().sub(camera.position).normalize())>.9999);
    assert.ok(camera.projectionMatrix.elements.every(Number.isFinite));
    return camera.position.clone();
  }
  return {pilot,camera,group,body,sea,tick,boat};
}

test('Wide flyby holds the station through a complete approach, crossing and departure',()=>{
  const {pilot,body,group,camera,tick,sea}=setup();
  body.v.z=-10;
  const start=tick(),first=camera.fov;
  assert.ok(start.z<0&&start.x>0);
  assert.ok(first>30&&first<40);
  for(let i=0;i<60;i++)assert.deepEqual(tick(.1),start);
  assert.ok(camera.fov>52&&camera.fov<55&&group.position.z<start.z);
  for(let i=0;i<60;i++)assert.deepEqual(tick(.1),start);
  assert.ok(camera.fov>=30&&camera.fov<first);
  for(let i=0;i<30&&camera.position.x>0;i++)tick(.1);
  assert.ok(sea.time>=12.8&&sea.time<13.2);
  assert.ok(camera.position.x<0&&camera.position.z<group.position.z);
  const planted=camera.position.clone(),angle=camera.fov;
  pilot.zoom(.7);assert.deepEqual(tick(),planted);
  assert.ok(camera.fov<angle);
});

test('Flyby uses actual reverse travel and replants when steering into the shot',()=>{
  const {body,group,tick}=setup();
  body.v.z=7;
  const start=tick();
  assert.ok(start.x<0&&start.z>0);
  body.v.copy(start).sub(group.position).setY(0).normalize().multiplyScalar(10);
  const next=tick((start.clone().setY(0).length()-5)/10);
  assert.ok(next.distanceTo(group.position)>12);
  assert.ok(next.clone().sub(group.position).dot(body.v)>0);
});

test('The stationary pass follows trial time, freezes on pause and clears on restart',()=>{
  const {pilot,body,sea,tick}=setup();
  const start=tick();
  for(let i=0;i<10;i++)assert.deepEqual(tick(),start);
  const midway=tick(2);
  assert.ok(midway.z>start.z&&midway.x===start.x);
  body.v.z=-8;
  assert.deepEqual(tick(.02),midway);
  body.v.z=0;
  pilot.clear();const reset=tick();
  assert.ok(reset.z<midway.z);
  sea.wave=5;
  assert.ok(tick(.1).y>5);
  sea.wave=0;
  const lifted=tick();
  assert.ok(lifted.y>5);
  sea.time=0;
  assert.deepEqual(tick(),reset);
});

test('Slow and fast shots keep the full boat in view while the lens eases through the pass',()=>{
  const proj=new Vector3(),look=new Vector3(),prev=new Vector3();
  for(const [w,h,speed] of [[1600,900,0],[1600,900,4],[1600,900,24],[390,782,7]]){
    const {pilot,boat,body,group,sea,tick,camera}=setup();
    camera.aspect=w/h;camera.viewportWidth=w;camera.viewportHeight=h;
    body.v.z=-speed;
    tick();const station=pilot.shot;
    let angle=camera.fov,width=0;
    camera.getWorldDirection(prev);
    while(sea.time<29){
      tick(1/30);
      if(pilot.shot!==station)break;
      assert.ok(Math.abs(camera.fov-angle)<.32,'Lens should move continuously');
      camera.getWorldDirection(look);
      assert.ok(look.angleTo(prev)<.03,'Pan should keep a steady bearing through the pass');
      prev.copy(look);
      angle=camera.fov;
      let min=1,max=-1;
      for(const x of [-boat.beam/2,boat.beam/2])for(const y of [0,boat.height])for(const z of [-boat.length/2,boat.length/2]){
        proj.set(x,y,z).add(group.position).project(camera);
        assert.ok(Math.abs(proj.x)<.94&&Math.abs(proj.y)<.8&&proj.z<1);
        min=Math.min(min,proj.x);max=Math.max(max,proj.x);
      }
      width=Math.max(width,(max-min)/2);
    }
    assert.ok(width>.39&&width<.77,'Broadside should occupy a substantial part of the frame');
    assert.ok(sea.time>=(speed===0?25:speed===4?19:12)&&sea.time<=28.1,'Shot duration in simulation seconds');
    assert.equal(pilot.shot.index,1);
  }
});

test('Turning towards the camera or away from it does not cause rapid cuts',()=>{
  for(const rate of [-.23,.072,.23]){
    const {pilot,body,sea,tick,camera}=setup();
    const axis=new Vector3(0,1,0);
    body.v.z=-10;tick();
    let previous=pilot.shot,collisions=0;
    for(let i=0;i<1200;i++){
      body.q.setFromAxisAngle(axis,-rate*sea.time);
      body.v.set(0,0,-10).applyQuaternion(body.q);
      tick(1/30);
      assert.ok(camera.position.distanceTo(pilot.focus)>12);
      if(pilot.shot!==previous){
        if(sea.time-previous.start<12){
          // A true fixed station cannot sidestep a direct collision. At
          // +.072 rad/s this course intersects the initial camera mark.
          assert.ok(previous.tripod);
          assert.equal(rate,.072);
          assert.ok(previous.position.distanceTo(pilot.focus)<13);
          collisions++;
        }
        previous=pilot.shot;
      }
    }
    assert.ok(pilot.shot.index>=1&&pilot.shot.index<=3);
    assert.ok(collisions<=1);
  }
});

test('Fast flybys alternate two fixed tripods with travelling passes and never bob with the waves',()=>{
  for(const [length,speed] of [[12,24],[3.3,30],[8,60]]){
    const {pilot,boat,body,camera,sea,tick}=setup();
    Object.assign(boat,{length,beam:.3*length,height:.17*length});
    body.v.z=-speed;
    sea.conditions={wave:1.75};
    tick();
    const stations=[];
    for(const fixed of [true,false,true,false]){
      const shot=pilot.shot,at=camera.position.clone();
      assert.equal(shot.tripod,fixed);
      const aim=camera.getWorldDirection(new Vector3());
      let pan=0,travel=0;
      for(let i=0;i<30*30;i++){
        sea.wave=1.6*Math.sin(sea.time*2.7);
        const p=tick(1/30);
        if(shot!==pilot.shot)break;
        if(fixed)assert.deepEqual(p,at,'Tripod moved in world space');
        travel=Math.max(travel,at.distanceTo(p));
        pan=Math.max(pan,aim.angleTo(camera.getWorldDirection(new Vector3())));
      }
      assert.equal(pilot.shot.index,shot.index+1);
      const duration=sea.time-shot.start;
      assert.ok(duration>=12&&duration<=28.05);
      assert.ok(pan>1.8,'Lens must pan as the boat crosses the station');
      if(fixed)stations.push(at);
      else assert.ok(travel>length);
    }
    assert.ok(stations[0].x>0&&stations[1].x<0);
    assert.ok(stations[1].y>stations[0].y);
  }
});

test('A turn away from a fixed station never drags it along to keep the vessel close',()=>{
  const {pilot,tick,body,sea}=setup();
  body.v.z=-24;
  const fixed=tick(),shot=pilot.shot;
  body.v.set(-32,0,0);
  for(let i=0;i<110;i++){
    sea.wave=5*Math.sin(sea.time);
    assert.deepEqual(tick(.1),fixed);
    assert.equal(pilot.shot,shot);
  }
  assert.ok(pilot.focus.distanceTo(fixed)>shot.reach);
});

test('Helm position follows the vessel-specific eye point through a turn',()=>{
  const {pilot,body,boat,camera,group,sea}=setup();
  pilot.view(3);
  boat.helm=[-.24,1.19,-1.7];
  body.q.setFromAxisAngle(new Vector3(0,1,0),1.2);
  group.position.set(6,.2,28);
  pilot.aim(camera,1/60,group,body,boat,0,false,sea);
  const position=new Vector3(...boat.helm).applyQuaternion(body.q).add(group.position);
  assert.deepEqual(camera.position,position);
  assert.ok(camera.getWorldDirection(new Vector3()).angleTo(pilot.forward)<1e-6);
});
