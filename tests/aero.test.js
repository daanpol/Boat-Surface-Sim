import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Group,InstancedMesh,Matrix4,Mesh,Vector3} from 'three';
import {Hydro} from '../src/hydro.js';
import {WindLoad} from '../src/aero.js';
import {makeVessel} from '../src/vessel.js';

function setup(custom={}){
  const boat={length:8,beam:4,height:2,mass:24000,cg:[0,.9,0],rho:1000,
    triangles:new BoxGeometry(4,2,8).translate(0,1,0).toNonIndexed().attributes.position.array,
    ...custom};
  const body=new Hydro(boat.triangles,boat),air=new WindLoad(boat);
  const out={force:new Vector3(),torque:new Vector3()};
  return {air,body,out,s:body.stats};
}
const near=(v,t,tol=1e-7)=>assert.ok(Math.abs(v-t)<tol,`${v} expected ${t} ± ${tol}`);
const q=.5*1.225;
const yAxis=new Vector3(0,1,0);

test('Still air resists forward and reverse motion. A matching wind leaves no air load',()=>{
  const {air,body,s}=setup();
  body.v.z=-10;
  air.apply(null,body,{wind:0});
  near(s.airFrontArea,5);near(s.airSideArea,10);
  near(s.apparentWind,10);
  near(s.airForward,-q*.55*5*100);near(s.airSide,0);near(s.airYaw,0);
  near(air.torque.x,-s.airForward*(1.375-.9));
  body.v.z=10;
  air.apply(null,body,{wind:0});
  near(s.airForward,q*.60*5*100);
  body.v.z=-10;
  air.apply(null,body,{wind:10,direction:0});
  near(s.apparentWind,0);near(air.force.length(),0);near(air.torque.length(),0);
  air.apply(null,body,{wind:10,direction:180});
  near(s.airForward,-q*.55*5*400);
});

test('Beam wind at the exposed centroid gives analytic force, heel and yaw about the offset CG',()=>{
  const {air,body,s,out}=setup({cg:[0,.9,1.3]});
  out.force.set(1,2,3);out.torque.set(4,5,6);
  air.apply(out,body,{wind:10,direction:0,windDirection:90});
  near(s.airForward,0);near(s.airSide,551.25);near(s.airHeel,261.84375);near(s.airYaw,551.25*1.3);
  near(out.force.x,552.25);near(out.force.y,2);near(out.force.z,3);
  near(out.torque.x,4);near(out.torque.y,5-s.airYaw);near(out.torque.z,6-s.airHeel);
  air.apply(null,body,{wind:10,direction:270});
  near(s.airSide,-551.25);near(s.airHeel,-261.84375);near(s.airYaw,-551.25*1.3);
});

test('Oblique wind resolves both drag coefficients, follows compass heading and can be disabled',()=>{
  const {air,body,s,out}=setup();
  const env={wind:10,direction:45,airCdFront:.65,airCdAft:1.2,airCdSide:.9};
  // Wind travels northeast, hence incidence over the stern. At 45 degrees
  // sin²(2 gamma)=1 and the denominator is 1-.3*(1-1.2*5/(.9*10))=.9.
  const projected=q*100*Math.SQRT1_2/.9;
  air.apply(null,body,env);
  near(s.airForward,projected*1.2*5);near(s.airSide,projected*.9*10);
  body.q.setFromAxisAngle(yAxis,-Math.PI/2);
  env.direction=135;
  air.apply(null,body,env);
  near(s.airForward,projected*1.2*5);near(s.airSide,projected*.9*10);
  near(air.force.x,s.airForward);near(air.force.z,s.airSide);
  env.windage=false;
  air.apply(out,body,env);
  near(s.apparentWind,10);near(s.airForward,0);near(s.airSide,0);
  near(s.airYaw,0);near(s.airHeel,0);near(s.airFrontArea,5);
  near(out.force.length(),0);near(out.torque.length(),0);
});

test('Blendermann force polar follows the projected area ratio throughout a full turn',()=>{
  const {air,body,s}=setup();
  for(let heading=0;heading<360;heading+=5){
    const gamma=heading*Math.PI/180;
    // Bearing is the angle air travels toward, so 0 is a following wind.
    const cd=Math.cos(gamma)>0?.60:.55;
    const den=1-.60/2*(1-cd*5/(.90*10))*Math.sin(2*gamma)**2;
    air.apply(null,body,{wind:12,direction:heading});
    near(s.airForward,q*144*5*cd*Math.cos(gamma)/den);
    near(s.airSide,q*144*10*.90*Math.sin(gamma)/den);
  }
  // Heading 180° and moving northeast in still air is equivalent to
  // a southwest apparent wind at rest when facing the same way.
  body.q.setFromAxisAngle(yAxis,Math.PI);
  body.v.set(6,0,-8);
  air.apply(null,body,{wind:0});
  const force=air.force.clone(),torque=air.torque.clone();
  body.v.setScalar(0);
  air.apply(null,body,{wind:10,direction:180+Math.atan2(6,8)*180/Math.PI});
  near(force.distanceTo(air.force),0);near(torque.distanceTo(air.torque),0);
});

test('Zero lateral coefficient bypasses the undefined area correction and leaves axial drag finite',()=>{
  const {air,body,s}=setup();
  air.apply(null,body,{wind:10,direction:135,airCdSide:0});
  near(s.airSide,0);near(s.airForward,-q*.55*5*100*Math.SQRT1_2);
  air.apply(null,body,{wind:10,direction:135,airCdSide:0,airCdFront:0});
  near(air.force.length(),0);near(air.torque.length(),0);
});

test('Water clipping follows local waves. An immersed hull receives no wind force',()=>{
  const {air,body,s}=setup(),env={wind:10,direction:90};
  const sloped={sample(x,z,p){p.h=z*.1;return p}};
  air.apply(null,body,env,sloped);
  near(s.airSideArea,10);near(s.airSide,q*.90*10*100);
  // Integrate z*(1.25 - .1*z) along the eight-metre hull.
  near(s.airYaw,q*.90*100*.1*2*4**3/3,.02);
  body.pos.y-=.5;
  air.apply(null,body,env);
  near(s.airSideArea,6);near(s.airFrontArea,3);
  near(s.airHeel,s.airSide*(1.625-.9));
  body.pos.y-=2;
  air.apply(null,body,env);
  near(s.airSideArea,0);near(s.airFrontArea,0);near(air.force.length(),0);near(air.torque.length(),0);
});

test('Angular flow damps a spin. Calm air cannot do positive work at arbitrary attitudes',()=>{
  const {air,body}=setup();
  body.omega.y=1;
  air.apply(null,body,{wind:0,airCdAft:.55});
  near(air.force.length(),0);
  assert.ok(air.torque.y< -100);
  for(let i=0;i<36;i++){
    body.q.setFromAxisAngle(new Vector3(1,3,2).normalize(),i*.4);
    body.v.set(Math.sin(i)*10,1,Math.cos(i)*8);
    body.omega.set(1,-2,3).multiplyScalar(Math.sin(i*.65));
    air.apply(null,body,{wind:0});
    assert.ok(air.force.dot(body.v)+air.torque.dot(body.omega)<=0);
  }
});

test('Visible projections include superstructure, instance transforms and openings without double-counting',()=>{
  const group=new Group(),hull=new Mesh(new BoxGeometry(4,2,8));
  hull.position.y=1;
  group.add(hull,hull.clone());
  const hidden=new Mesh(new BoxGeometry(50,90,90));
  hidden.visible=false;group.add(hidden);
  const cabins=new InstancedMesh(new BoxGeometry(1,1,2),undefined,2);
  for(let i=0;i<2;i++)cabins.setMatrixAt(i,new Matrix4().makeTranslation(i?1:-1,2.5,-2));
  group.add(cabins);
  const parent=new Group();parent.add(group);
  parent.position.set(1e6,-3e5,1e8);parent.rotation.y=1;
  parent.updateMatrixWorld(true);
  const {air,body,s}=setup({group});
  air.apply(null,body,{wind:10,direction:90});
  near(s.airFrontArea,7,.025);near(s.airSideArea,12,.06);
  near(s.airYaw,q*.90*100*2*2,3);
});

test('The Aster silhouette extends above the pressure shell, changes under trim, and follows a replacement body',()=>{
  const boat=makeVessel(),air=new WindLoad(boat);
  const body=new Hydro(boat.triangles,boat);
  const first=air.apply(null,body,{wind:15,direction:90});
  const front=first.airFrontArea,side=first.airSideArea;
  assert.ok(front>(boat.height-body.designDraft)*boat.beam);
  assert.ok(side>0&&first.airYaw>0&&first.airHeel>0);
  body.q.setFromAxisAngle(new Vector3(1,0,0),.15);
  air.apply(null,body,{wind:15,direction:90});
  assert.ok(Math.abs(first.airSideArea-side)>.1);
  const second=air.apply(null,new Hydro(boat.triangles,{...boat,mass:boat.mass*1.5}),{wind:15,direction:90});
  assert.ok(second.airFrontArea<front&&second.airSideArea<side);
});
