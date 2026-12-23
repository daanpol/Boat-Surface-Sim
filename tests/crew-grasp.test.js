import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {bones,names,parentOf,boneFrame,eyes} from '../src/crew/bones.js';
import {Hand,freePose,palmAt,gap} from '../src/crew/grasp.js';

const Y=new Vector3(0,1,0);
// Skin of a finger bone to the surface of the tube, sampled along the bone.
function gaps(hand,name,pose,tube){
  const f=hand.fingers[name],p=f.root.clone(),out=[];
  for(let i=0;i<3;i++){
    const along=Y.clone().applyQuaternion(pose[name+(i+1)]);
    let least=Infinity;
    for(let t=0;t<=1;t+=.05)least=Math.min(least,gap(p.clone().addScaledVector(along,t*f.length[i]),f.radius[i],tube));
    out.push(least);
    p.addScaledVector(along,f.length[i]);
  }
  return out;
}

test('Every joint of the skeleton points at the next one and bends the right way',()=>{
  for(const [from,to] of [['pelvis','spine1'],['chest','neck'],['neck','head'],['upperArm_R','forearm_R'],['forearmTwist_L','hand_L'],
    ['thigh_R','shin_R'],['shin_L','foot_L'],['index1_R','index2_R'],['pinky2_L','pinky3_L'],['thumb2_R','thumb3_R']]){
    const a=bones[from],b=bones[to],d=b.at.clone().sub(a.at);
    assert.ok(d.normalize().dot(Y.clone().applyQuaternion(a.turn))>.999,from+' does not point at '+to);
  }
  const bend=n=>new Vector3(0,0,1).applyQuaternion(bones[n].turn);
  assert.ok(bend('chest').z<-.9&&bend('thigh_L').z<-.9&&bend('shin_L').z>.9&&bend('foot_R').y>.7);
  // The palms of a standing man face his thighs.
  assert.ok(bend('hand_R').x<-.6&&bend('hand_L').x>.6);
  assert.equal(names.length,55);
  assert.ok(parentOf.every((p,i)=>p<i));
  assert.ok(eyes.y>1.6&&eyes.z<-.1);
});

test('A joint rotation is rebuilt from its bone and the side it bends to',()=>{
  for(const b of Object.values(bones)){
    const q=boneFrame(Y.clone().applyQuaternion(b.turn),new Vector3(0,0,1).applyQuaternion(b.turn));
    assert.ok(Math.abs(q.dot(b.turn))>.99999,b.name);
  }
});

test('Fingers wrap a rim of any thickness with contact and without going through it',()=>{
  for(const side of ['L','R'])for(const glove of [0,.0016])for(const radius of [.0125,.016,.019,.024]){
    const hand=new Hand(side,glove),tube=hand.seat(radius),pose=hand.wrap(tube);
    for(const name of ['index','middle','ring','pinky']){
      const g=gaps(hand,name,pose,tube),label=[side,radius,name,g.map(v=>v.toFixed(1))].join(' ');
      assert.ok(Math.min(...g)>-1.5,'through the rim: '+label);
      assert.ok(g.filter(v=>v<2.5).length>=2,'no hold: '+label);
    }
  }
});

test('The thumb lies on the rim, along it and on the open side',()=>{
  for(const side of ['L','R'])for(const radius of [.0125,.016,.02]){
    const hand=new Hand(side),tube=hand.seat(radius),pose=hand.wrap(tube);
    const turns=[1,2,3].map(i=>pose['thumb'+i]),points=hand.thumbPoints(turns);
    const g=points.map(p=>gap(p.at,p.radius,tube)),label=[side,radius,g.map(v=>v.toFixed(1))].join(' ');
    assert.ok(Math.min(...g)>-2,'thumb through the rim '+label);
    assert.ok(Math.min(...g.slice(-3))<3,'thumb in the air '+label);
    const along=Y.clone().applyQuaternion(turns[2]).dot(tube.along);
    assert.ok(along>.2,'the thumb points away from the index finger: '+along);
  }
});

test('Both hands mirror each other and a free hand is open',()=>{
  const [l,r]=['L','R'].map(s=>new Hand(s));
  const tip=(hand,pose,name)=>{
    const f=hand.fingers[name],p=f.root.clone();
    for(let i=0;i<3;i++)p.addScaledVector(Y.clone().applyQuaternion(pose[name+(i+1)]),f.length[i]);
    return p;
  };
  for(const [a,b] of [[l.wrap(l.seat(.016)),r.wrap(r.seat(.016))],[freePose(l,'open'),freePose(r,'open')]])
    for(const name of ['index','pinky']){
      const p=tip(l,a,name),q=tip(r,b,name);
      assert.ok(Math.hypot(p.x+q.x,p.y-q.y,p.z-q.z)<.002,name);
    }
  const open=tip(r,freePose(r,'open'),'middle'),closed=tip(r,r.wrap(r.seat(.016)),'middle');
  assert.ok(open.y>.17&&closed.y<.11,'open '+open.y+' closed '+closed.y);
  assert.ok(palmAt(.05)>palmAt(.09)&&palmAt(.095)>.01);
});
