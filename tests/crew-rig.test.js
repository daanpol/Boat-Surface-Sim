import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {BodyMotion} from '../src/crew/body.js';
import {Helmsman} from '../src/crew/hands.js';
import {Rig,trunkLength} from '../src/crew/rig.js';
import {fallbackStation,fallbackStations,parseStation,outfitFor,shrinkStation} from '../src/crew/station.js';
import {bones,names,eyes} from '../src/crew/bones.js';
import {gap} from '../src/crew/grasp.js';

const degree=Math.PI/180,dt=1/60,ids=Object.keys(fallbackStations);
const still={x:0,y:0,z:0,pitch:0,roll:0,twist:0,brace:0,breath:0,gazeYaw:0,gazePitch:0,sway:0};
const people=id=>{
  const station=fallbackStation(id);
  return station.crew.map(person=>({id,station,person,rig:new Rig(station,person),
    man:person.role==='driver'?new Helmsman(station):null}));
};
const driver=id=>people(id)[0];
const Y=new Vector3(0,1,0);
const finite=rig=>rig.frames.every(f=>Number.isFinite(f.at.lengthSq()+f.turn.lengthSq())&&Math.abs(f.turn.length()-1)<1e-6);
const settle=(man,input,seconds=2)=>{for(let i=0;i<seconds/dt;i++)man.step(dt,input)};
const local=(rig,joint,v)=>v.clone().applyQuaternion(rig.frame[joint].turn).add(rig.frame[joint].at);

// Distance of the wrist from where the closed hand wants it, over every lock
// and lever position.
test('Hands reach wheel, bar and lever on every boat, at every steering and throttle position',t=>{
  const notes=[];
  for(const id of ids){
    const {rig,man}=driver(id);
    let worst=0,bend=0,twist=0;
    for(const steer of [-1,-.6,-.25,0,.25,.6,1])for(const throttle of [-1,0,.5,1]){
      man.reset();settle(man,{steer,throttle});
      rig.pose(still,man,{throttle});
      assert.ok(finite(rig),id);
      for(const side of ['L','R']){
        worst=Math.max(worst,rig.report.reach[side]);
        bend=Math.max(bend,rig.report.wrist[side].bend/degree);
        twist=Math.max(twist,Math.abs(rig.report.wrist[side].twist/degree));
      }
    }
    notes.push(`${id} reach ${(worst*1000).toFixed(1)} mm, wrist bent ${bend.toFixed(0)}°, forearm turned ${twist.toFixed(0)}°`);
    assert.ok(worst<.005,id+' misses its grip by '+(worst*1000).toFixed(1)+' mm');
    assert.ok(bend<48,id+' breaks a wrist: '+bend.toFixed(0));
    assert.ok(twist<100,id+' wrings a forearm: '+twist.toFixed(0));
  }
  t.diagnostic(notes.join('\n'));
});

test('The palm really lies on the rim it holds',()=>{
  for(const id of ids){
    const {rig,man,station}=driver(id),w=station.wheel;
    if(w.type!=='round')continue;
    for(const steer of [-.4,-.15,0,.15,.4]){
      man.reset();settle(man,{steer},.6);
      rig.pose(still,man,{});
      for(const side of ['L','R'])if(man.holds(side,'wheel')){
        const a=man.angle(side),rim=new Vector3(Math.cos(a),Math.sin(a),0),along=new Vector3(-Math.sin(a),Math.cos(a),0);
        const tube={at:rim.multiplyScalar(w.radius).applyQuaternion(w.turn).add(w.hub),along:along.applyQuaternion(w.turn),radius:w.tube};
        // The first bones of three fingers touch the tube, none is inside it.
        for(const f of ['middle','ring']){
          const p=rig.frame[f+'1_'+side].at.clone().lerp(rig.frame[f+'2_'+side].at,.5);
          const g=gap(p,rig.hand[side].fingers[f].radius[0],tube);
          assert.ok(g>-2.5&&g<11,`${id} ${side} ${f} ${g.toFixed(1)} mm`);
        }
      }
    }
  }
});

test('Shoulders stay down, elbows hang and nobody sits in a knot',()=>{
  for(const id of ids)for(const {rig,man,person} of people(id)){
    rig.pose(still,man,{});
    const up=Y.clone().applyQuaternion(rig.turnOf.chest),neck=rig.frame.neck.at;
    for(const side of ['L','R']){
      const drop=neck.clone().sub(rig.frame['upperArm_'+side].at).dot(up);
      assert.ok(drop>.045&&drop<.14,`${id} ${person.role} ${side} shoulder ${drop.toFixed(3)}`);
      assert.ok(rig.frame['forearm_'+side].at.y<rig.frame['upperArm_'+side].at.y-.03,`${id} ${person.role} ${side} elbow over the shoulder`);
      const knee=rig.frame['shin_'+side].at,hip=rig.frame['thigh_'+side].at,foot=rig.frame['foot_'+side].at;
      assert.ok(knee.z<Math.max(hip.z,foot.z)+.02,`${id} ${person.role} ${side} knee bends backwards`);
      assert.ok(foot.distanceTo(person.feet[side==='L'?0:1])<.012,`${id} ${person.role} ${side} foot leaves its place`);
    }
  }
});

test('Eyes, seat and bones agree with the station',()=>{
  for(const id of ids){
    const {rig,man,station,person}=driver(id);
    rig.pose(still,man,{});
    const eye=local(rig,'head',eyes.clone().sub(bones.head.at).applyQuaternion(bones.head.turn.clone().invert()));
    assert.ok(eye.distanceTo(station.eye)<.012,id+' eye is off by '+(1000*eye.distanceTo(station.eye)).toFixed(0)+' mm');
    const length=rig.neckRest.distanceTo(person.hip);
    assert.ok(length<trunkLength+.004&&length>.44,`${id} trunk ${length.toFixed(3)}`);
    // Bones keep their length: every joint sits at the end of its parent.
    for(const [a,b] of [['spine1','spine2'],['spine2','chest'],['chest','neck'],['upperArm_L','forearm_L'],['shin_R','foot_R'],['middle1_R','middle2_R']]){
      const d=rig.frame[a].at.distanceTo(rig.frame[b].at),want=bones[a].at.distanceTo(bones[b].at);
      assert.ok(Math.abs(d-want)<.004,`${id} ${a} is ${(1000*(d-want)).toFixed(1)} mm longer`);
    }
  }
});

test('The camera is the head: the helm view pose puts the eyes exactly there',()=>{
  const {rig,man,station}=driver('cat');
  const position=station.eye.clone().add(new Vector3(.03,-.02,.04)),rotation=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),.12);
  rig.pose({...still,pitch:.3,roll:.2},man,{head:{position,rotation}});
  const eye=local(rig,'head',eyes.clone().sub(bones.head.at).applyQuaternion(bones.head.turn.clone().invert()));
  assert.ok(eye.distanceTo(position)<1e-6);
  const outside=driver('cat');
  outside.rig.pose({...still,pitch:.3},outside.man,{});
  assert.ok(outside.rig.frame.head.at.z<outside.rig.neckRest.z-.1,'outside the head follows the chest');
});

test('Body motion reaches the limbs while hands and feet hold on',()=>{
  const {rig,man,station}=driver('offshore');
  // The hand may roll around the knob, but the knob stays in the palm.
  const knob=station.levers[0].knob,inHand=()=>{
    const p=knob.clone().sub(rig.frame.hand_L.at).applyQuaternion(rig.frame.hand_L.turn.clone().invert());
    return new Vector3(p.y,p.z,0); // Across the palm it may slide.
  };
  const places=()=>[inHand(),...['foot_R','shin_R','chest'].map(n=>rig.frame[n].at.clone())];
  rig.pose(still,man,{});
  const before=places();
  rig.pose({...still,y:-.10,pitch:.2,brace:1},man,{});
  const moved=places().map((p,i)=>p.distanceTo(before[i]));
  assert.ok(moved[0]<.004&&moved[1]<1e-6,'holds slip '+moved);
  assert.ok(moved[2]>.03&&moved[3]>.08,'knees and chest do not give '+moved);
});

test('Slams, a blowover and wild steering keep every joint finite on every boat',()=>{
  const g=9.80665;
  for(const id of ids)for(const {rig,man,person} of people(id)){
    const motion=new BodyMotion({hip:person.hip.toArray(),posture:person.posture,outfit:person.outfit,lean:rig.leanRest,index:person.index});
    const body={v:new Vector3(0,0,-40),cg:new Vector3(0,.6,.5)};
    const neck={look:.3,offset:new Vector3(.02,-.03,.01),point:(r,out)=>out.copy(load)},load=new Vector3();
    for(let i=0;i<240;i++){
      load.set(4*g*Math.sin(i),i%50<4?12*g:i%50<30?-g:g,3*g*Math.cos(.7*i));
      motion.step(dt,{neck,body,steer:Math.sin(.2*i)});
      man?.step(dt,{steer:Math.sign(Math.sin(.05*i)),throttle:Math.cos(.03*i)});
      rig.pose(motion.at(.5),man,{throttle:Math.cos(.03*i),neck,strength:i%2?1:2});
      assert.ok(finite(rig),`${id} ${person.role} step ${i}`);
    }
  }
});

test('The skeleton at rest is reproduced for a man who stands upright',()=>{
  const eye=eyes.clone();
  const station=parseStation({eye:eye.toArray(),sole:0,crew:[{posture:'standing',outfit:'casual',hip:[0,.938,0],
    feet:[bones.foot_L.at.toArray(),bones.foot_R.at.toArray()]}]});
  const rig=new Rig(station,station.crew[0]);
  rig.pose(still,null,{});
  for(const n of ['pelvis','spine2','chest','neck','head','thigh_R','foot_L'])
    assert.ok(rig.frame[n].at.distanceTo(bones[n].at)<.022,n+' '+(1000*rig.frame[n].at.distanceTo(bones[n].at)).toFixed(0)+' mm');
  assert.equal(rig.frames.length,names.length);
});

test('A station is checked where it enters',()=>{
  assert.throws(()=>parseStation({}),/required/);
  assert.throws(()=>parseStation({eye:[0,1],crew:[{}]}),/eye/);
  assert.throws(()=>parseStation({eye:[0,1,0],crew:[{hip:[0,1,0]}]}),/feet/);
  assert.equal(outfitFor('unlimited','race'),'race-h1');
  assert.equal(outfitFor('b24','race'),'offshore');
  assert.equal(outfitFor('aquarama','casual'),'casual-riva');
  assert.equal(outfitFor('cat','casual'),'casual-sport');
});

test('A taller second man still reaches the throttles, the rail and the sole',()=>{
  for(const id of ['warpath','b24','offshore'])for(const build of [.965,1.025]){
    const station=fallbackStation(id);
    for(const person of station.crew.slice(1)){
      const [own,mine]=shrinkStation(station,person,1/build),rig=new Rig(own,mine);
      rig.pose(still,null,{throttle:.6});
      assert.ok(finite(rig));
      assert.ok(Math.max(rig.report.reach.L,rig.report.reach.R)<.005,`${id} ${person.role} ${build}`);
      // Back at full size the feet stand where the boat has them.
      const foot=rig.frame.foot_L.at.clone().sub(person.hip).multiplyScalar(build).add(person.hip);
      assert.ok(foot.distanceTo(person.feet[0])<.012,`${id} ${person.role} stands beside his place`);
    }
  }
});
