import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Quaternion,Vector3,Raycaster,MathUtils} from 'three';
import {Pilot} from '../src/pilot.js';
import {seatOf} from '../src/camera/helm.js';
import {designs,makeDesign} from '../src/fleet.js';

test('Each fleet helm has a clear forward view through the actual cockpit geometry',()=>{
  const pilot=Object.assign(Object.create(Pilot.prototype),{
    keys:new Set(),focus:new Vector3(),forward:new Vector3(),here:new Vector3()
  });
  const camera=new PerspectiveCamera(38,16/9,.05,15000);
  camera.viewportWidth=1600;camera.viewportHeight=900;
  const body={q:new Quaternion(),v:new Vector3()};
  for(const [id] of designs){
    const {boat}=makeDesign(id);
    assert.ok(boat.helm?.length===3&&boat.helm.every(Number.isFinite),id);
    pilot.view(3);
    // Raise the eyes from the resting line of sight to the horizon.
    pilot.pitch=-MathUtils.degToRad(seatOf(boat).pitch);
    boat.group.updateMatrixWorld(true);
    pilot.aim(camera,1/60,boat.group,body,boat,0,false);
    assert.deepEqual(camera.position.toArray(),boat.helm);
    // Look straight ahead and down five degrees, as in a bow-up run.
    // The bow itself can rise above this line. Check cockpit clearance
    // on the lowered rays and the whole length on level rays.
    for(const yaw of [-30,-20,-10,0,10,20,30])for(const pitch of [0,-5]){
      const ray=new Vector3(Math.tan(MathUtils.degToRad(yaw)),Math.tan(MathUtils.degToRad(pitch)),-1)
        .normalize().applyQuaternion(camera.quaternion);
      const caster=new Raycaster(camera.position,ray,camera.near,boat.length*(pitch===0?1:.27));
      const hit=caster.intersectObject(boat.group,true).find(({object})=>
        object.visible&&object.material.visible&&(!object.material.transparent||object.material.opacity>.65));
      assert.ok(!hit,`${id} helm blocked at yaw ${yaw}°, pitch ${pitch}°, ${hit?.distance.toFixed(2)} m`);
    }
  }
});

test('Head travel extremes keep the forward sightline clear of the race canopy rails',async()=>{
  const {PilotNeck}=await import('../src/neck.js');
  const body={q:new Quaternion(),v:new Vector3(),omega:new Vector3()};
  for(const id of ['unlimited','f1']){
    const {boat}=makeDesign(id),neck=new PilotNeck(boat),eye=new Vector3();
    neck.reset(body);
    boat.group.updateMatrixWorld(true);
    for(const x of [-1,0,1])for(const y of [-1,0,1])for(const z of [-1,0,1]){
      // Saturate all three visual stops, even for combinations beyond
      // the physical travel the springs permit.
      neck.offset.set(x,y,z);
      neck.pose(body,{headStrength:2},eye,new Quaternion());
      const ray=new Raycaster(eye,new Vector3(0,0,-1),.01,.4);
      const obstruction=ray.intersectObject(boat.group,true).find(({object:o})=>
        o.visible&&o.material.visible&&(!o.material.transparent||o.material.opacity>.65));
      assert.ok(!obstruction,id+' from '+eye.toArray().join(', '));
    }
  }
});
