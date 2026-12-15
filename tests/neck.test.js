import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {PilotNeck} from '../src/neck.js';
import {Hydro} from '../src/hydro.js';
import {makeDesign} from '../src/fleet.js';

const dt=1/60,g=9.80665;
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,`Expected ${b}, got ${a}`);

// Synthetic rigid motion isolates the pilot model from pressure and wind.
// The helm position and CG are both measured from the keel datum.
function rig(helm=[0,1.8,0],cg=[0,.6,0]){
  const body={q:new Quaternion(),v:new Vector3(),omega:new Vector3(),
    cg:new Vector3(...cg),pos:new Vector3()};
  const neck=new PilotNeck({length:10,height:1.5,beam:3,helm});
  neck.reset(body);
  function step(accel=new Vector3(),env={}){
    neck.begin(body);
    body.pos.addScaledVector(body.v,dt);
    body.v.addScaledVector(accel,dt);
    neck.step(dt,body,env);
    return neck.loads;
  }
  return {body,neck,step};
}

test('A level pilot feels one g at rest and at a rolling start without a launch impulse',()=>{
  const {body,neck,step}=rig();
  for(const speed of [0,55]){
    body.v.z=-speed;
    const s=step();
    near(s.pilot_right_g,0);near(s.pilot_forward_g,0);near(s.pilot_up_g,1);
    near(s.head_g,1);near(s.head_peak_g,1);near(s.neck_force_N,5*g);
    near(neck.offset.length(),0);
  }
});

test('Gravity projects onto banked pilot axes and free fall unloads the mount',()=>{
  const {body,neck,step}=rig();
  body.q.setFromAxisAngle(new Vector3(0,0,1),Math.PI/6);
  const bank=step();
  near(bank.pilot_right_g,.5);
  near(bank.pilot_up_g,Math.sqrt(.75));
  body.q.identity();
  neck.reset(body);
  const flight=step(new Vector3(0,-g,0));
  near(flight.pilot_up_g,0);
  assert.ok(neck.offset.y>0);
});

test('A hull without an authored helm still resolves world acceleration in its own heading',()=>{
  const {body,neck,step}=rig(null);
  body.q.setFromAxisAngle(new Vector3(0,1,0),-Math.PI/2);
  neck.reset(body);
  const s=step(new Vector3(.3*g,0,.2*g));
  near(s.pilot_forward_g,.3);near(s.pilot_right_g,.2);near(s.pilot_up_g,1);
  assert.ok(neck.offset.x<0&&neck.offset.z>0);
});

test('Head lag, bending moments and support force respond to sustained longitudinal and lateral g',()=>{
  function run(axes){
    const {neck,step}=rig();
    for(let i=0;i<180;i++)step(axes);
    const s=neck.loads,p=neck.offset;
    near(s.neck_force_N,5*g*s.head_g);
    near(s.head_g,Math.hypot(1,.5),.002);
    // At equilibrium the support wrench equals r × m(a − gravity).
    near(s.neck_pitch_Nm,5*(axes.z*(.18+p.y)-g*p.z));
    near(s.neck_roll_Nm,5*(g*p.x-axes.x*(.18+p.y)));
    return {...s,offset:neck.offset};
  }
  const accel=run(new Vector3(0,0,-.5*g)),brake=run(new Vector3(0,0,.5*g));
  near(accel.pilot_forward_g,.5);near(brake.pilot_forward_g,-.5);
  assert.ok(accel.offset.z>0&&brake.offset.z<0);
  assert.ok(accel.neck_pitch_Nm*brake.neck_pitch_Nm<0);
  const port=run(new Vector3(-.5*g,0,0)),starboard=run(new Vector3(.5*g,0,0));
  near(port.pilot_right_g,-.5);near(starboard.pilot_right_g,.5);
  assert.ok(port.offset.x>0&&starboard.offset.x<0);
  assert.ok(port.neck_roll_Nm*starboard.neck_roll_Nm<0);
});

test('Yaw acceleration at an offset helm depends on both seat location and the current CG',()=>{
  const acceleration=2;
  function startYaw(z,cgZ){
    const {neck,body}=rig([0,1.8,z]);
    body.cg.z=cgZ;
    neck.reset(body);
    neck.begin(body);
    body.omega.y=acceleration*dt;
    neck.step(dt,body,{});
    return neck.loads.pilot_right_g;
  }
  // Difference isolates the tangential acceleration at two stations.
  near(startYaw(-2,0)-startYaw(1,0),-3*acceleration/g);
  near(startYaw(-2,1)-startYaw(-2,0),-acceleration/g);
});

test('A steady turn has centripetal acceleration even when the yaw rate is constant',()=>{
  const speed=.7;
  function yaw(x){
    const {neck,body}=rig([x,1.8,0]);
    body.omega.y=speed;
    neck.reset(body);
    neck.begin(body);
    body.q.setFromAxisAngle(new Vector3(0,1,0),speed*dt);
    neck.step(dt,body,{});
    return neck.loads.pilot_right_g;
  }
  near(yaw(1)-yaw(-1),-2*speed**2/g,.00001);
});

test('A landing compresses the neck, holds the peak for one second and resets cleanly',()=>{
  const {body,neck,step}=rig();
  const landing=new Vector3(0,5*g,0);
  let peak=0;
  for(let i=0;i<5;i++){
    const s=step(landing);
    near(s.pilot_up_g,6);
    peak=Math.max(peak,s.head_g);
  }
  assert.ok(neck.offset.y<0&&peak>1.5);
  for(let i=0;i<45;i++)assert.ok(step().head_peak_g>=peak);
  for(let i=0;i<120;i++)step();
  near(neck.loads.head_peak_g,1,.005);
  near(neck.offset.length(),0,.0001);
  step(landing);
  neck.reset(body);
  near(neck.offset.length(),0);near(neck.loads.head_peak_g,1);
  near(step().head_g,1);
});

test('Vertical support transfers the entire impact impulse, including travel stop loads',()=>{
  const {step,neck}=rig();
  // Compare signed impulse after the relative motion has settled.
  // Remove static support from each sample before integrating.
  const shock=new Vector3(0,20*g,0);
  let impulse=0;
  for(let i=0;i<240;i++){
    const s=step(i<6?shock:undefined);
    impulse+=5*g*(s.head_up_g-1)*dt;
    assert.ok(Math.abs(neck.offset.y)<=.055);
  }
  near(impulse,5*shock.y*6*dt);
});

test('Only physical stiffness changes the motion solution when adjusting the cockpit view',()=>{
  const load=new Vector3(.3*g,0,0);
  function run(env){
    const {neck,step}=rig();
    const history=[];
    for(let i=0;i<120;i++)history.push({...step(load,env)});
    return {offset:neck.offset.toArray(),history};
  }
  const base=run({neckStiffness:1});
  assert.deepEqual(run({neckStiffness:1,headMotion:false,headStrength:0,
    headPitch:1,headRoll:0,lookAhead:0,headMeter:false}),base);
  assert.deepEqual(run({neckStiffness:1}),base);
  assert.ok(Math.abs(run({neckStiffness:2}).offset[0])<Math.abs(run({neckStiffness:.5}).offset[0]));
});

test('A hydroplane water entry reaches the pilot without changing the rigid-body trajectory',t=>{
  const {boat}=makeDesign('unlimited');
  const flat={sample(x,z,o){o.h=o.vx=o.vy=o.vz=0;return o}};
  const neck=new PilotNeck(boat),body=new Hydro(boat.triangles,boat),reference=new Hydro(boat.triangles,boat);
  for(const b of [body,reference]){
    b.pos.y=b.cg.y+.15;
    b.v.set(0,-2,-20);
    b.prime(flat);
  }
  neck.reset(body);
  let pilotPeak=0,headPeak=0;
  for(let i=0;i<60;i++){
    neck.begin(body);
    body.step(dt,flat);reference.step(dt,flat);
    neck.step(dt,body,{});
    pilotPeak=Math.max(pilotPeak,neck.loads.pilot_up_g);
    headPeak=Math.max(headPeak,neck.loads.head_g);
    assert.ok(Object.values(neck.loads).every(Number.isFinite));
  }
  for(const key of ['v','pos','q','omega','cg'])assert.deepEqual(body[key],reference[key]);
  assert.ok(pilotPeak>1.2&&headPeak>1.2);
  t.diagnostic('Unlimited water entry, pilot vertical / head resultant maxima in g '+
    [pilotPeak,headPeak].map(v=>v.toFixed(2)).join(' / '));
});
