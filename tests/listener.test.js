import test from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {Scene} from '../src/audio/scene.js';
import {Listener} from '../src/audio/listener.js';
import {slots} from '../src/audio/slots.js';

function setup(mode,fleetId='b24'){
  return {pilot:{mode,shot:{},input:{}},camera:{position:new Vector3(0,1.6,-60),quaternion:new Quaternion()},
    body:{pos:new Vector3(),v:new Vector3(0,0,-40),q:new Quaternion(),cg:new Vector3(),mass:3000,stats:{surge:40,wetted:6}},
    boat:{fleetId,length:9,beam:2.5,height:1.2,designDraft:.4},drives:{items:[],telemetry:[]},
    env:{wind:3,windDirection:90,wave:.2,period:4},sea:{time:0,uniforms:{eyeDepth:{value:0}}},real:.1,rate:1};
}
const bow=slots.bow*slots.width;

test('A tripod hears the boat come and go, without a jump on a cut or an orbit drag',()=>{
  for(const mode of [6,10,14]){
    const scene=new Scene(),s=setup(mode);
    const step=()=>{s.sea.time+=.1;return scene.frame(s,0)};
    assert.equal(step().cut,1);
    s.body.pos.z-=4;
    let f=step();
    assert.equal(f.cut,0);
    // Closing at 40 m/s: the pitch rises by c/(c-v), 13 percent.
    assert.ok(Math.abs(1-f.emitters[bow+2]/343-343/303)<.02,'closing '+f.emitters[bow+2]);
    s.body.pos.z=-110;f=step();s.body.pos.z-=4;f=step();
    assert.ok(Math.abs(1-f.emitters[bow+2]/343-343/383)<.02,'leaving '+f.emitters[bow+2]);
    s.pilot.shot={};s.camera.position.z=-300;
    f=step();
    assert.equal(f.cut,1);assert.equal(f.emitters[bow+2],0);
  }
  const scene=new Scene(),s=setup(0);
  s.camera.position.set(0,3,15);
  s.sea.time+=.1;scene.frame(s,0);
  s.sea.time+=.1;s.camera.position.set(15,3,0);
  const f=scene.frame(s,0);
  assert.equal(f.cut,0);
  assert.ok(Math.abs(f.emitters[bow+2])<=5,'dragging the orbit does not bend the pitch');
});

test('Wind follows the air at the ear, and each helm has its own shelter',()=>{
  const ear=new Listener(),s=setup(11);
  ear.sample(s);
  s.sea.time+=.1;s.camera.position.z-=4;s.pilot.shot.bank=-.08;
  const follow=ear.sample(s);
  assert.ok(follow.airspeed>39&&follow.tracked);
  assert.equal(follow.bank,-.8);
  s.pilot.mode=6;s.sea.time+=.1;
  const shore=ear.sample(s);
  assert.ok(Math.abs(shore.airspeed-3)<1e-9);
  assert.equal(shore.cross,-1);
  s.pilot.mode=3;
  const air={},solid={};
  for(const id of ['b24','aquarama','pwc']){s.boat.fleetId=id;s.sea.time+=.1;const l=ear.sample(s);air[id]=l.exposure;solid[id]=l.solid}
  assert.ok(air.b24<air.aquarama&&air.aquarama<air.pwc);
  assert.ok(solid.b24>solid.aquarama&&solid.aquarama>solid.pwc);
});

test('A closed canopy dulls the water and lets the hull through, the shore hears no hull',()=>{
  const frame=(mode,id)=>{const scene=new Scene(),s=setup(mode,id);s.camera.position.set(0,1.3,.5);scene.frame(s,0);s.sea.time+=.1;return scene.frame(s,0)};
  const closed=frame(3,'b24'),open=frame(3,'pwc'),shore=frame(6,'pwc');
  assert.ok(closed.emitters[bow]<.3*open.emitters[bow]);
  assert.ok(closed.emitters[bow+6]<1000&&open.emitters[bow+6]>3000);
  assert.ok(closed.hull.inside>open.hull.inside&&open.hull.inside>0);
  assert.equal(shore.hull.inside,0);
  assert.ok(closed.helmet===1&&shore.helmet===0);
  assert.ok(closed.wind.hz<open.wind.hz&&closed.wind.gain<open.wind.gain);
});

test('Still air at the seat of the Riva up to 25 knots, a gale above',()=>{
  const at=v=>{const scene=new Scene(),s=setup(3,'aquarama');s.env.wind=0;s.body.v.z=-v;s.body.stats.surge=v;scene.frame(s,0);s.sea.time+=.1;return scene.frame(s,0).wind.gain};
  assert.ok(at(9)<.02*at(24));
});

test('A helicopter is heard at its own distance, from on board only from inside',()=>{
  const scene=new Scene(),s=setup(1);
  s.helicopter={pos:new Vector3(100,40,0),forward:new Vector3(0,0,-1),up:new Vector3(0,1,0),aboard:false,main:{blades:3,rpm:394},thrust:1.3,bank:.4,airspeed:30,climb:-3};
  s.camera.position.set(0,3,0);
  scene.frame(s,0);s.sea.time+=.1;
  const far=scene.frame(s,0),o=slots.rotor*slots.width;
  assert.ok(Math.abs(far.emitters[o+1]-Math.hypot(100,37))<6);
  assert.equal(far.heli.inside,0);
  assert.ok(Math.abs(far.heli.bladeHz-19.7)<.01);
  const calm=new Scene();Object.assign(s.helicopter,{thrust:1,bank:0,climb:0});
  assert.ok(calm.frame(s,0).heli.slap<.4*far.heli.slap);
  s.pilot.mode=11;s.helicopter.aboard=true;s.sea.time+=.1;
  const near=scene.frame(s,0);
  assert.equal(near.heli.inside,1);assert.equal(near.emitters[o],0);
});
