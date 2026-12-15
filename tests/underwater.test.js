import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Quaternion,Vector3} from 'three';
import {Pilot,views} from '../src/pilot.js';

function setup(){
  const pilot=Object.assign(Object.create(Pilot.prototype),{
    keys:new Set(),input:{},focus:new Vector3(),forward:new Vector3(),here:new Vector3()
  });
  assert.equal(views[7],'Underwater');
  pilot.view(7);
  const camera=new PerspectiveCamera(38,16/9,.05,15000);
  camera.viewportWidth=1600;camera.viewportHeight=900;
  const boat={length:12,height:2,beam:3.5};
  const group={position:new Vector3(0,-.54,0)};
  const body={q:new Quaternion(),v:new Vector3()};
  const sea={time:0,wave:0,sample(x,z,out){out.h=this.wave+.05*Math.sin(x)*Math.cos(z);return out}};
  function tick(){
    pilot.aim(camera,1/60,group,body,boat,0,false,sea);
    assert.ok(camera.matrixWorld.elements.every(Number.isFinite));
    assert.ok(camera.projectionMatrix.elements.every(Number.isFinite));
    return camera.position.clone();
  }
  return {pilot,camera,tick,sea,body,group,boat};
}
test('Underwater applies local clearance even in a wave trough, Orbit can cross either way',()=>{
  const {pilot,sea,tick,boat}=setup();
  const start=tick();
  assert.ok(start.y<-.4*boat.length);
  pilot.orbit(.64,4);
  for(const height of [-3,.6,-1.7,-.5,.4]){
    sea.wave=height;
    const p=tick();
    assert.ok(p.y<=sea.sample(p.x,p.z,{}).h-.015*boat.length);
  }
  pilot.view(0);
  assert.ok(tick().y>0);
  pilot.orbit(.4,-1.8);
  assert.ok(tick().y<-1);
  pilot.orbit(-.4,1.8);
  assert.ok(tick().y>0);
});
test('Submerged panning follows the same local point during turns and reset recentres the view',()=>{
  const {pilot,tick,group,body}=setup(),initial=tick();
  pilot.pan(220,-30,900);
  const p=tick(),aim=pilot.focus.clone(),offset=aim.sub(group.position);
  assert.ok(initial.distanceTo(p)>1);
  body.q.setFromAxisAngle(new Vector3(0,1,0),1.2);
  group.position.add(new Vector3(15,1,-21));
  tick();
  assert.ok(offset.applyQuaternion(body.q).add(group.position).distanceTo(pilot.focus)<1e-6);
  pilot.view(7);
  assert.equal(Math.hypot(pilot.panX,pilot.panY,pilot.panZ),0);
});

test('Orbit and Underwater lenses stay clear of sloping banks without moving the boat',()=>{
  const {pilot,sea,tick,group}=setup();
  const position=group.position.clone();
  sea.bedHeight=(x,z)=>-2.1-.6*Math.sin(x*.2)*Math.cos(z*.13);
  for(const mode of [0,7]){
    pilot.view(mode);pilot.orbit(.1,-1.45);
    for(let i=0;i<32;i++){
      pilot.orbit(.21,0);
      const p=tick();
      assert.ok(p.y<0&&p.y>sea.bedHeight(p.x,p.z)+.2);
      assert.deepEqual(group.position,position);
    }
  }
});
