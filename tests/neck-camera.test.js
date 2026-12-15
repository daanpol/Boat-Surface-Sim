import test from 'node:test';
import assert from 'node:assert/strict';
import {Euler,Group,PerspectiveCamera,Quaternion,Vector3} from 'three';
import {PilotNeck} from '../src/neck.js';
import {PilotLog} from '../src/pilot-log.js';
import {Pilot} from '../src/pilot.js';

const dt=1/60;
function rig(){
  const boat={helm:[.7,1.8,1.2],length:9,beam:3,height:1.55};
  const group=new Group(),camera=new PerspectiveCamera(38,16/9,.05,15000);
  camera.viewportWidth=1600;camera.viewportHeight=900;
  const pilot=Object.assign(Object.create(Pilot.prototype),{
    keys:new Set(),focus:new Vector3(),forward:new Vector3(),here:new Vector3()
  });
  const body={q:new Quaternion(),v:new Vector3(),omega:new Vector3(),pos:new Vector3(),cg:new Vector3(0,.6,.4)};
  const neck=body.neck=new PilotNeck(boat);
  neck.reset(body);
  pilot.view(3);
  const step=(accel,env={})=>{
    neck.begin(body);body.v.addScaledVector(accel,dt);neck.step(dt,body,env);
  };
  const frame=(env={})=>{
    pilot.aim(camera,dt,group,body,boat,0,false,null,env);
    return camera.matrixWorld.clone().elements;
  };
  return {boat,body,camera,neck,pilot,step,frame};
}

test('Full levelling preserves heading through simultaneous pitch and roll, with manual look applied last',()=>{
  const {body,camera,pilot,frame}=rig();
  body.q.setFromEuler(new Euler(.25,.68,-.44,'YXZ'));
  const env={headRoll:1,headPitch:1};
  frame(env);
  assert.ok(camera.quaternion.angleTo(new Quaternion().setFromEuler(new Euler(0,.68,0)))<1e-6);
  pilot.yaw=.67;pilot.pitch=-.24;
  frame(env);
  assert.ok(camera.quaternion.angleTo(new Quaternion().setFromEuler(new Euler(-.24,1.35,0,'YXZ')))<1e-6);
  pilot.pitch=pilot.yaw=0;
  frame({headRoll:0,headPitch:0});
  assert.ok(camera.quaternion.angleTo(body.q)<1e-6);
});

test('Switching views or rendering extra paused frames never steps the pilot or changes loads',()=>{
  const {frame,pilot,step,neck,boat,camera}=rig();
  for(let i=0;i<30;i++)step(new Vector3(5,2,-4));
  const loads={...neck.loads},pose=frame(),eye=new Vector3(...boat.helm);
  assert.ok(camera.position.x<eye.x&&camera.position.y<eye.y&&camera.position.z>eye.z);
  for(let i=0;i<8;i++)assert.deepEqual(frame(),pose);
  const rigid=frame({headMotion:false});
  assert.deepEqual(camera.position,eye);
  assert.deepEqual(frame({headStrength:0}),rigid);
  assert.notDeepEqual(rigid,pose);
  for(const mode of [0,1,2,4,5]){
    pilot.view(mode);const first=frame();
    pilot.view(mode);assert.deepEqual(first,frame({headMotion:false}));
  }
  pilot.view(3);assert.deepEqual(frame(),pose);
  assert.deepEqual(neck.loads,loads);
});

test('Turn anticipation follows forward motion and can be removed separately',()=>{
  const {body,camera,step,frame}=rig();
  body.v.set(3,0,-15);
  for(let i=0;i<45;i++)step(new Vector3());
  frame({lookAhead:1});
  assert.ok(camera.getWorldDirection(new Vector3()).x>.08);
  frame({lookAhead:0});assert.ok(Math.abs(camera.getWorldDirection(new Vector3()).x)<1e-8);
  body.v.set(0,0,4);
  for(let i=0;i<150;i++)step(new Vector3());
  frame({lookAhead:1});assert.ok(Math.abs(camera.getWorldDirection(new Vector3()).x)<1e-6);
});

test('Full-rate CSV wraps in order, preserving an impact missed by 10 Hz sampling and recording pilot station',()=>{
  const {neck,step}=rig();
  const log=new PilotLog(1),env={neckStiffness:1.1};
  for(let i=0;i<714;i++){
    step(new Vector3(0,i===191?42:0,0),env);
    log.add(neck,env);
  }
  const [header,...lines]=[...log.chunks()].join('').trim().split(/\r?\n/);
  const fields=header.split(',');
  const read=(k,j)=>Number(lines.at(j).split(',')[fields.indexOf(k)]);
  assert.equal(lines.length,600);
  assert.equal(read('time_s',0),1.9);
  assert.equal(read('time_s',-1),11.883333);
  assert.ok(read('pilot_up_g',191-114)>5);
  assert.equal(read('pilot_up_g',190-114),1);
  assert.equal(read('neck_stiffness_pct',-1),110);
  assert.equal(read('eye_x_m',0),.7);
  assert.ok(lines.every(row=>row.split(',').length===fields.length&&!/NaN|Infinity|undefined/.test(row)));
});
