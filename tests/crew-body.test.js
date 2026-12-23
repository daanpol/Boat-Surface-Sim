import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {PilotNeck} from '../src/neck.js';
import {Hydro} from '../src/hydro.js';
import {makeDesign} from '../src/fleet.js';
import {BodyMotion,holds,holdOf,riseAhead} from '../src/crew/body.js';

const dt=1/60,g=9.80665,degree=Math.PI/180;
const ways=[
  {posture:'seated',outfit:'casual'},{posture:'reclined',outfit:'casual'},{posture:'reclined',outfit:'race'},
  {posture:'standing',outfit:'casual'},{posture:'bolster',outfit:'offshore'},{posture:'astride',outfit:'rider'}
];

// A rigid motion prescribed from outside, as in the neck tests.
function rig(way,start=()=>{}){
  const body={q:new Quaternion(),v:new Vector3(),omega:new Vector3(),cg:new Vector3(0,.6,0),pos:new Vector3()};
  start(body);
  const neck=new PilotNeck({length:10,height:1.5,beam:3,helm:[0,1.8,0]});
  neck.reset(body);
  const man=new BodyMotion({hip:[0,1.1,.15],lean:.1,...way});
  function step(accel,extra={}){
    neck.begin(body);
    body.pos.addScaledVector(body.v,dt);
    if(accel)body.v.addScaledVector(accel,dt);
    if(extra.spin)body.q.multiply(new Quaternion().setFromAxisAngle(extra.spin.axis,extra.spin.rate*dt));
    neck.step(dt,body,{});
    man.step(dt,{neck,body,...extra});
    return man.now;
  }
  return {body,neck,man,step};
}
const every=(fn)=>ways.forEach(way=>fn(way,way.posture+' '+way.outfit));
const run=(count,fn)=>{for(let i=0;i<count;i++)fn(i)};
const finite=s=>Object.values(s).every(Number.isFinite);

test('A person at rest stays put and only breathes',()=>every((way,name)=>{
  const {step,man}=rig(way);
  run(600,()=>step());
  for(const k of ['x','y','z'])assert.ok(Math.abs(man.now[k])<1e-4,name+' drifts along '+k);
  for(const k of ['pitch','roll'])assert.ok(Math.abs(man.now[k])<1e-3,name+' leans in '+k);
  assert.ok(Math.abs(man.now.breath)<=1);
}));

test('A drop unloads the seat, the slam compresses it and he settles again',()=>every((way,name)=>{
  const {step,man}=rig(way),[low,high]=man.hold.travel,floor=low-(man.hold.crouch??0);
  let top=0,bottom=0;
  run(24,()=>{const s=step(new Vector3(0,-g,0));top=Math.max(top,s.y)});
  assert.ok(top>.004,name+' never leaves the seat');
  run(8,()=>{const s=step(new Vector3(0,4*g,0));bottom=Math.min(bottom,s.y)});
  assert.ok(bottom<-.006,name+' is not compressed by five g');
  assert.ok(top<=high+1e-9&&bottom>=floor-1e-9,name+' leaves his travel');
  // Settled means near the rest height once the brace has been let go.
  run(36,()=>step());
  assert.ok(Math.abs(man.now.y-man.stoop)<.012,name+' still bounces after 0.6 s: '+man.now.y);
  run(240,()=>step());
  assert.ok(Math.abs(man.now.y)<.002&&Math.abs(man.now.pitch)<.01,name+' does not come to rest');
}));

test('Braking folds the chest forwards, power presses it back',()=>every((way,name)=>{
  const brake=rig(way),power=rig(way);
  run(20,()=>{brake.step(new Vector3(0,0,.5*g));power.step(new Vector3(0,0,-.5*g))});
  assert.ok(brake.man.now.pitch>.004,name);
  assert.ok(power.man.now.pitch<-.004,name);
}));

test('In a turn a seated chest falls outwards and the rider hangs into the bend',()=>{
  const side=(way,extra)=>{
    const {step,man,body}=rig(way,b=>b.v.set(0,0,-20));
    run(90,()=>step(new Vector3(.5*g,0,0),extra));
    return man.now;
  };
  for(const way of ways.slice(0,5))assert.ok(side(way).roll<-.01,way.posture+' does not feel the turn');
  const rider=side(ways[5],{steer:1});
  assert.ok(rider.roll>.1,'the rider leans '+rider.roll);
  assert.ok(rider.x>.03,'the rider keeps his hips on the saddle');
});

test('Belts hold a driver far closer than a bench does',()=>{
  const swing=way=>{
    const {step}=rig(way);let most=0;
    run(60,i=>{const s=step(new Vector3(.8*g*Math.sin(i*.2),0,0));most=Math.max(most,Math.abs(s.roll))});
    return most;
  };
  const belted=swing(ways[2]),bench=swing(ways[0]);
  assert.ok(belted<4.01*degree&&bench>2*belted,[belted,bench].join(' / '));
});

test('He braces before a hit that he can see and later for one that he cannot',()=>{
  const way=ways[4];
  const seen=rig(way),blind=rig(way);
  run(12,()=>{seen.step(null,{ahead:.4});blind.step()});
  assert.ok(seen.man.now.brace>.7&&blind.man.now.brace<.01);
  assert.ok(seen.man.now.y<-.015,'braced knees bend');
  run(6,()=>blind.step(new Vector3(0,4*g,0)));
  assert.ok(blind.man.now.brace<.05,'nobody reacts in a tenth of a second');
  run(12,()=>blind.step());
  assert.ok(blind.man.now.brace>.3);
});

test('A twelve g slam and a full blowover leave finite, bounded poses',()=>every((way,name)=>{
  const {step,man}=rig(way,b=>b.v.set(0,0,-60));
  const inside=()=>{
    const s=man.now,{pitch,roll}=man.hold;
    assert.ok(finite(s),name+' '+JSON.stringify(s));
    assert.ok(s.pitch>=pitch[0]-1e-9&&s.pitch<=pitch[1]+1e-9&&Math.abs(s.roll)<=roll+1e-9,name);
  };
  run(6,()=>{step(new Vector3(0,11*g,3*g));inside()});
  const over={axis:new Vector3(1,0,0),rate:7};
  run(120,()=>{step(new Vector3(0,-g,4),{spin:over});inside()});
  run(4,()=>{step(new Vector3(5*g,10*g,8*g),{spin:{axis:new Vector3(0,0,1),rate:12}});inside()});
  run(300,()=>{step();inside()});
}));

test('The same trial gives the same body twice and the pose between steps is a plain blend',()=>{
  const play=()=>{
    const {step,man}=rig(ways[1],b=>b.v.set(0,0,-15));
    run(900,i=>step(new Vector3(2*Math.sin(i*.05),3*Math.sin(i*.31),Math.cos(i*.11)),{steer:Math.sin(i*.02)}));
    return man;
  };
  const a=play(),b=play();
  assert.deepEqual(a.now,b.now);
  const half=a.at(.5);
  for(const k in half)assert.ok(Math.abs(half[k]-.5*(a.last[k]+a.now[k]))<1e-12);
  a.reset();
  assert.deepEqual(a.at(1),new BodyMotion({...ways[1]}).at(1));
});

test('A real hull drives the body and the trial does not notice',t=>{
  const {boat}=makeDesign('unlimited');
  const flat={sample(x,z,o){o.h=o.vx=o.vy=o.vz=0;return o}};
  const alone=new Hydro(boat.triangles,boat),crewed=new Hydro(boat.triangles,boat);
  const necks=[alone,crewed].map(b=>{
    b.pos.y=b.cg.y+.15;b.v.set(0,-2,-20);b.prime(flat);
    const neck=new PilotNeck(boat);neck.reset(b);return neck;
  });
  const man=new BodyMotion({hip:[0,.62,-1.8],posture:'reclined',outfit:'race',lean:-.4});
  let most=0;
  run(90,()=>{
    [alone,crewed].forEach((b,i)=>{necks[i].begin(b);b.step(dt,flat);necks[i].step(dt,b,{})});
    man.step(dt,{neck:necks[1],body:crewed,ahead:riseAhead(flat,crewed,boat.length)});
    most=Math.max(most,-man.now.y);
    assert.ok(finite(man.now));
  });
  for(const k of ['v','pos','q','omega'])assert.deepEqual(crewed[k],alone[k]);
  assert.deepEqual(necks[1].loads,necks[0].loads);
  assert.ok(most>.002,'the water entry does not reach the seat');
  t.diagnostic('Seat compression at the water entry '+(1000*most).toFixed(1)+' mm');
});

test('The look ahead reads the wave in front of a fast boat only',()=>{
  const slope={sample(x,z,o={}){o.h=-.05*z;return o}};
  const body={v:new Vector3(0,0,-20),pos:new Vector3()};
  assert.ok(Math.abs(riseAhead(slope,body,10)-.05*20*.35)<1e-9);
  body.v.z=-2;
  assert.equal(riseAhead(slope,body,10),0);
  assert.equal(riseAhead(null,body,10),0);
});

test('Posture and clothes choose the hold',()=>{
  assert.equal(holdOf({posture:'reclined',outfit:'race-h1'}),holds.belted);
  assert.equal(holdOf({posture:'reclined',outfit:'casual'}),holds.bucket);
  assert.equal(holdOf({posture:'bolster',outfit:'race'}),holds.bolster);
  assert.equal(holdOf({}),holds.seated);
});

test('Each role looks where his work is, and everybody looks into a bend',()=>{
  const watch=role=>{
    const {step,man,neck}=rig({posture:'bolster',outfit:'offshore',role,index:1});
    let away=0,most=0;
    run(3600,()=>{const s=step();if(Math.abs(s.gazePitch)>.2||Math.abs(s.gazeYaw)>.2)away++;most=Math.max(most,Math.abs(s.gazeYaw))});
    return {share:away/3600,most};
  };
  const driver=watch('driver'),throttle=watch('throttleman'),navigator=watch('navigator');
  assert.ok(driver.share<.12&&driver.most<.05,'the driver keeps his eyes on the course '+driver.share);
  assert.ok(throttle.share>.15&&navigator.share>.15&&navigator.most>.6);
});
