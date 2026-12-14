import test from 'node:test';
import assert from 'node:assert/strict';
import {Euler,PerspectiveCamera,Quaternion,Vector3} from 'three';
import {Pilot,views} from '../src/pilot.js';

function setup(w=1440,h=860){
  const pilot=Object.assign(Object.create(Pilot.prototype),{
    keys:new Set(),input:{},focus:new Vector3(),forward:new Vector3(),here:new Vector3()
  });
  assert.equal(views[8],'Bow view');pilot.view(8);
  const camera=new PerspectiveCamera(38,w/h,.05,15000);
  camera.viewportWidth=w;camera.viewportHeight=h;
  const boat={length:12,height:1.9,beam:3.5,designDraft:.535};
  const group={position:new Vector3(0,-boat.designDraft,0)};
  const body={q:new Quaternion(),v:new Vector3(),stats:{forwardContactZ:-5.38}};
  const sea={time:0,wave:0,sample(x,z,out){out.h=this.wave;return out}};
  function tick(dt=0){
    sea.time+=dt;
    pilot.aim(camera,1/60,group,body,boat,0,false,sea);
    assert.ok(camera.matrixWorld.elements.every(Number.isFinite));
    assert.ok(camera.projectionMatrix.elements.every(Number.isFinite));
    return camera.position.clone();
  }
  return {pilot,camera,body,group,boat,sea,tick};
}

test('Bow view frames the running and static wet stations and both shoulders across aspect ratios',()=>{
  for(const [w,h] of [[1440,860],[360,800],[820,390]]){
    const {pilot,body,camera,tick}=setup(w,h);
    for(const z of [-5.38,-3.45]){
      body.stats.forwardContactZ=z;
      const p=tick(2);
      assert.ok(p.x>1.75&&p.z<-6&&p.y>0);
      assert.ok(Math.abs(pilot.focus.z-z)<.001);
      for(const point of [[0,0,z],[0,1.37,-6],[-2.15,.15,z+1.6],[2.15,.15,z+1.6]]){
        const q=new Vector3(...point).project(camera);
        assert.ok(Math.abs(q.x)<.94&&Math.abs(q.y)<.94&&Math.abs(q.z)<1);
      }
    }
    body.stats.forwardContactZ=null;
    tick();assert.ok(Math.abs(pilot.focus.z+3.45)<.001,'Paused view remains steady');
    tick(2);assert.ok(Math.abs(pilot.focus.z+4.92)<.001,'Dry hull uses a forward fallback');
  }
});

test('Zoom, orbit and water clearance keep the camera outside the heeled hull during a turn',()=>{
  const {pilot,body,group,boat,sea,tick}=setup();
  const start=tick();pilot.zoom(.01);
  assert.ok(tick().distanceTo(pilot.focus)<start.distanceTo(pilot.focus));
  sea.sample=(x,z,out)=>{out.h=1.6*Math.sin(x*.45-z*.34);return out};
  for(let i=0;i<120;i++){
    group.position.set(.13*i,-.75,-.24*i);
    body.q.setFromEuler(new Euler(.25*Math.sin(i),i*.13,.47*Math.cos(i*.32)));
    pilot.orbit(.23,Math.sin(.19*i)*.16);
    const eye=tick(1/30);
    assert.ok(eye.y>sea.sample(eye.x,eye.z,{}).h);
    const local=eye.sub(group.position).applyQuaternion(body.q.clone().invert());
    assert.ok(Math.abs(local.x)>boat.beam*.5||Math.abs(local.z)>boat.length*.5||
      local.y>boat.height||local.y<0);
  }
});
