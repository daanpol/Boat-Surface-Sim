import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3,Quaternion} from 'three';
import {rig} from './camera-rig.js';
import {views} from '../src/pilot.js';
import {Director} from '../src/camera/director.js';
import {Tape,Replay} from '../src/camera/replay.js';
import {routeOf,forecast} from '../src/camera/route.js';
import {helmsman} from '../src/camera/helmsman.js';
import {adventures} from '../src/courses.js';
import {randoms} from '../src/camera/motion.js';

const view=name=>views.indexOf(name);

test('Trackside: the tripod stands still, the boat passes close and stays in the picture',()=>{
  for(const id of ['unlimited','cat','pwc'])for(const speed of [15,40]){
    const r=rig(id,view('Trackside'));
    r.run(1,{speed});
    r.pilot.view(view('Trackside'));r.aim();
    const shot=r.pilot.shot,at=r.camera.position.clone();
    let near=Infinity,far=0,out=0,frames=0;
    for(let i=0;i<60*14&&r.pilot.shot===shot;i++){
      r.run(1/60,{speed});if(r.pilot.shot!==shot)break;
      assert.ok(Math.hypot(r.camera.position.x-at.x,r.camera.position.z-at.z)<1e-6,'moved');
      const d=r.behind();near=Math.min(near,d);far=Math.max(far,d);
      frames++;if(!r.project(0,.7,0).inside)out++;
    }
    assert.ok(near>.6*r.boat.length&&near<8*r.boat.length+speed,id+' passes at '+near);
    assert.ok(far>1.5*near,'comes and goes');
    assert.ok(out/frames<.12,id+' at '+speed+' out of frame '+out+' of '+frames);
    assert.notEqual(r.pilot.shot,shot,'moves on after the pass');
  }
});

test('Trackside takes the surveyed place that the boat is about to pass',()=>{
  const r=rig('cat',view('Trackside')),course={gates:[],cameras:[
    {name:'behind',x:20,z:60,y:3,kind:'shore'},{name:'ahead',x:26,z:-95,y:8,kind:'bridge'},{name:'far',x:900,z:-95,y:8,kind:'bridge'}]};
  r.pilot.trial={course};r.run(1,{speed:25});
  assert.equal(r.pilot.shot.place.name,'ahead');
  assert.ok(Math.abs(r.camera.position.y-8)<.01);
});

test('Onboard: bolted to the hull, three places, the next one on a second press',()=>{
  const r=rig('offshore',view('Onboard'));r.run(1,{speed:20});
  const local=()=>r.camera.position.clone().sub(r.group.position).applyQuaternion(r.body.q.clone().invert());
  const a=local();r.run(1.3,{speed:20,turn:.4});
  assert.ok(local().distanceTo(a)<.05);
  const looks=[];
  for(let i=0;i<3;i++){r.pilot.view(view('Onboard'));r.run(.1,{speed:20});looks.push(local())}
  assert.ok(looks[0].distanceTo(a)>1&&looks[1].distanceTo(looks[0])>1);
  assert.ok(looks[2].distanceTo(a)<.05,'comes round');
});

test('The drone stays near, over the water and has the boat in view',()=>{
  const r=rig('cat',view('Drone'));
  r.sea.wave=(x,z,t)=>1.2*Math.sin(.2*z+t);
  r.run(40,{speed:24,turn:.05,each:()=>{
    const p=r.camera.position;
    assert.ok(p.y-r.sea.wave(p.x,p.z,r.sea.time)>.5);
    assert.ok(r.behind()<4*r.boat.length&&r.behind()>.7*r.boat.length);
    assert.ok(r.project(0,.7,0).inside);
  }});
});

const quiet={speed:25,air:0,landed:0,place:.5,heli:.8};
test('The director varies cameras, holds shots and never cuts away from a flying boat',()=>{
  const d=new Director(randoms(7)),seen={},lengths=[];
  let last=null,since=0;
  for(let i=0;i<60*600;i++){
    const time=i/60,air=time%17<1?time%17:0,shot=d.step({...quiet,time,air,landed:time%17>1&&time%17<1.4?1:0});
    if(!shot)continue;
    assert.ok(!(air>.12)||!last,'cut in the air at '+time);
    if(last){lengths.push(time-since);if(shot.kind!=='trackside')assert.notEqual(shot.kind,last.kind)}
    seen[shot.kind]=(seen[shot.kind]??0)+1;last=shot;since=time;
  }
  assert.ok(Object.keys(seen).length>=6,JSON.stringify(seen));
  assert.ok(Math.min(...lengths)>=1.6&&Math.max(...lengths)<20);
  const mean=lengths.reduce((a,b)=>a+b)/lengths.length;
  assert.ok(mean>4.5&&mean<9.5,'mean '+mean);
});
test('The director leaves a finished shot, skips a blind helicopter and useless places',()=>{
  const d=new Director(randoms(3));
  for(let i=0;i<400;i++){
    const shot=d.step({...quiet,time:i*2,place:0,heli:.1,over:true});
    assert.ok(shot&&shot.kind!=='helicopter'&&shot.kind!=='trackside');
  }
});

test('Television sets the view on air and hands back to a chosen view',()=>{
  const r=rig('cat',view('Television'));
  const seen=new Set();
  r.run(60,{speed:24,fps:30,each:()=>{seen.add(r.pilot.mode);assert.ok(r.camera.projectionMatrix.elements.every(Number.isFinite))}});
  assert.ok(seen.size>=4&&!seen.has(16),[...seen].join());
  assert.equal(r.pilot.program,'television');assert.match(r.pilot.title,/^Television · /);
  r.pilot.view(1);assert.equal(r.pilot.program,'');assert.equal(r.pilot.title,'Chase camera');
});

test('A camera source takes over its view and flies on while off air',()=>{
  const r=rig('cat',11),source={position:new Vector3(3,30,9),quaternion:new Quaternion(),fov:22,shot:{bank:0},calls:[],update(dt,s){this.calls.push([dt,s.onAir])}};
  r.pilot.sources={11:source};
  r.run(.5,{speed:10});
  assert.deepEqual(r.camera.position,source.position);assert.equal(r.camera.fov,22);assert.equal(r.pilot.shot,source.shot);
  r.pilot.view(1);const n=source.calls.length;r.run(.5,{speed:10});
  assert.equal(source.calls.length,n+30);assert.equal(source.calls.at(-1)[1],false);
});

test('The way round a course knows where the boat will be, and the helmsman finds it',()=>{
  for(const course of adventures.filter(c=>c.gates.length)){
    const route=routeOf(course),g=course.gates[1],s=route.locate(g.x,g.z);
    assert.ok(route.off<6,course.id+' gate off the line by '+route.off);
    const p=route.point(s+40),q=route.point(s+41);
    assert.ok(Math.abs(Math.hypot(p.x-q.x,p.z-q.z)-1)<.2);
    const h=route.point(s).heading,track={x:g.x,z:g.z,path:h,turn:0,speed:20,time:0};
    const later=forecast(track,course)(2,{});
    assert.ok(Math.hypot(later.x-g.x,later.z-g.z)>25&&Math.hypot(later.x-g.x,later.z-g.z)<41);
    // A boat that points 40 degrees to port of the line steers to starboard.
    const body={pos:new Vector3(g.x,0,g.z),q:new Quaternion().setFromAxisAngle(new Vector3(0,1,0),-(h-.7)),v:new Vector3(),omega:new Vector3()};
    assert.ok(helmsman(body,{length:9,beam:3,height:1.2},{course}).steer>.3,course.id);
  }
});

function drive(tape,seconds,start=0){
  const body={pos:new Vector3(),q:new Quaternion(),v:new Vector3(0,0,-20),omega:new Vector3(),stats:{wetted:9},length:9,beam:3};
  for(let i=1;i<=seconds*60;i++){
    const t=start+i/60;
    body.pos.z=-20*t;body.q.setFromAxisAngle(new Vector3(0,1,0),.01*t);
    body.stats.wetted=t%10>5&&t%10<5.6?0:9;
    tape.add(t,body,{throttle:.5,steer:Math.sin(t),lateral:0,bucket:0,trim:3,flap:1});
  }
  return body;
}
test('The tape keeps the last minutes, gives back poses and controls and marks the leaps',()=>{
  const tape=new Tape(30);drive(tape,75);
  assert.ok(Math.abs(tape.duration-30)<.05);assert.ok(Math.abs(tape.start-45)<.05);
  const body={pos:new Vector3(),q:new Quaternion(),v:new Vector3(),omega:new Vector3()};
  tape.pose(60,body);
  assert.ok(Math.abs(body.pos.z+1200)<.4);assert.ok(Math.abs(body.q.y-Math.sin(.3))<1e-4);
  assert.ok(Math.abs(tape.controls(60,{}).steer-Math.sin(60))<.02);
  const jumps=tape.marks.filter(m=>m.kind==='jump').map(m=>m.t);
  assert.ok(jumps.some(t=>Math.abs(t-55)<.05)&&Math.abs(jumps.at(-1)-65)<.05&&jumps.every(t=>t>=45),jumps.join());
  assert.ok(Math.abs(tape.next('jump',56)-65)<.05);
});

test('A replay runs the recorded controls, puts the hull on the tape, ends and brings the live trial back',()=>{
  const tape=new Tape();drive(tape,12);
  const live={pos:new Vector3(1,2,3),q:new Quaternion(),v:new Vector3(),omega:new Vector3()};
  const log=[],input={};
  const host={paused:true,pause(on){this.paused=on},freeze:()=>({pos:live.pos.clone()}),thaw:s=>{live.pos.copy(s.pos);log.push('thaw')},
    settle(t,n){tape.pose(t,live);for(let i=0;i<n;i++)tick()}};
  const replay=new Replay(tape,host),tick=()=>{replay.before(input);live.pos.x+=5;replay.after(live)};
  assert.ok(replay.available);let ended=0;replay.onEnd=()=>ended++;
  replay.start({from:4});
  assert.ok(replay.active&&!replay.paused&&Math.abs(replay.time-4)<.03,'at '+replay.time);
  for(let i=0;i<60;i++)tick();
  assert.ok(Math.abs(live.pos.z+20*(5+1/60))<.5&&live.pos.x===0,'on the tape at '+live.pos.toArray());
  assert.ok(Math.abs(input.steer-Math.sin(5))<.05);
  replay.seek(11);for(let i=0;i<61&&!replay.paused;i++)tick();
  assert.equal(ended,1);assert.ok(replay.paused);
  assert.ok(replay.marks.every(m=>m.t>=0&&m.t<=replay.duration));
  replay.stop();assert.deepEqual(live.pos.toArray(),[1,2,3]);assert.equal(replay.active,false);
});

test('Stage: horizon on the line of the title, the whole boat in the free part, bow to the right',()=>{
  for(const id of ['offshore','pwc','unlimited','aquarama'])for(const aspect of [16/9,21/9]){
    const r=rig(id,0,aspect);
    r.pilot.stage='title';r.pilot.frame={left:r.camera.viewportWidth*.3,top:0,right:0,bottom:0};
    for(let i=0;i<60;i++)r.pilot.aimStage(r.camera,1/60,r.group,r.body,r.boat,r.sea,r.env);
    assert.ok(Math.abs(r.horizon()-.3725)<.006,id+' horizon '+r.horizon());
    const L=r.boat.length,bow=r.project(0,.8,-.5*L),stern=r.project(0,.8,.5*L);
    assert.ok(bow.x>stern.x,'bow to the right');
    assert.ok(stern.x>.28&&bow.x<1,id+' from '+stern.x+' to '+bow.x);
    assert.ok(bow.x-stern.x>.3,id+' large enough '+(bow.x-stern.x));
  }
});
test('Stage: the turntable frames every boat, details come close and glide',()=>{
  for(const id of ['offshore','pwc','unlimited']){
    const r=rig(id,0);r.pilot.stage='boats';r.pilot.frame={left:0,top:60,right:r.camera.viewportWidth*.35,bottom:160};
    const step=n=>{for(let i=0;i<n;i++)r.pilot.aimStage(r.camera,1/60,r.group,r.body,r.boat,r.sea,r.env)};
    let widest=0;
    for(let i=0;i<120;i++){
      step(60);
      const {length:L,beam:B}=r.boat;let a=9,b=-9;
      for(const x of [-.5,.5])for(const z of [-.5,.5]){const p=r.project(x*B,.6,z*L);a=Math.min(a,p.x);b=Math.max(b,p.x)}
      assert.ok(a>-.02&&b<.68,id+' '+a+' to '+b);widest=Math.max(widest,b-a);
    }
    assert.ok(widest>(id==='pwc'?.22:.38),id+' fills '+widest);
    const before=r.camera.position.clone();r.pilot.detail='engine';step(1);
    assert.ok(r.camera.position.distanceTo(before)<.3,'glides');
    const wide=r.behind();step(240);assert.ok(r.behind()<.8*wide);
  }
});
