import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Scene} from 'three';
import {Hydro} from '../src/hydro.js';
import {Ocean} from '../src/ocean.js';
import {Drives} from '../src/drives.js';
import {makeDesign} from '../src/fleet.js';
import {adventures} from '../src/courses.js';
import {HullWaves} from '../src/interaction.js';
import {startWakeWorker,prepareWakeStep,startWakeStep} from '../src/wake-worker.js';
import {bankElevation} from '../src/sandbanks.js';

// Run the real message handlers in-process, detaching and transferring every
// buffer in both directions as a browser worker would. Answers wait in the
// mail until they are delivered.
function fakeWorker(t){
  const mail=[],counts={jobs:0,states:0};
  globalThis.__KEEL_WAKE_WORKER__='';
  globalThis.Worker=class {
    constructor(){
      const answer=data=>mail.push(()=>this.onmessage({data}));
      const scope={postMessage:(data,transfer)=>answer(structuredClone(data,{transfer}))};
      globalThis.self=scope;startWakeWorker();this.scope=scope;
    }
    postMessage(data,transfer){
      counts.jobs++;if(data.state)counts.states++;
      globalThis.self=this.scope;
      this.scope.onmessage({data:structuredClone(data,{transfer})});
    }
    terminate(){}
  };
  t.after(()=>{delete globalThis.Worker;delete globalThis.self;delete globalThis.__KEEL_WAKE_WORKER__});
  return {counts,deliver(){for(const letter of mail.splice(0))letter()}};
}
const channels=['height','potential','rise','pressure','east','south','vertical'];
function sameFields(a,b,when){
  assert.deepEqual(b.rect,a.rect);
  assert.deepEqual(b.stats,a.stats);
  assert.equal(b.map.image.data,b.height);
  for(const key of channels)assert.ok(Buffer.from(b[key].buffer).equals(Buffer.from(a[key].buffer)),key+' '+when);
}

test('1024² wake worker matches the synchronous solver as the hull and depth change',t=>{
  const {deliver}=fakeWorker(t);
  const sync=new HullWaves(1024,.04),worker=new HullWaves(1024,.04);
  t.after(()=>{sync.dispose();worker.dispose()});
  const body={length:12,beam:3.5,designDraft:.54,pos:{x:1.13,z:-3.24},v:{x:1.2,z:-1.3}};
  const sea={conditions:{bankDepth:2.2,islands:true},waveDepth:3,
    bedHeight:(x,z)=>bankElevation(x,z,2.2,true),nextDepth(){return this.waveDepth},
    uniforms:{bankDepth:{value:2.2},islandsOn:{value:true}}};
  const dt=1/60;
  for(const field of [sync,worker])field.advance(dt,body,sea);
  for(let i=0;i<2;i++){
    for(const field of [sync,worker])field._splat(566.13-i,512,.07,.003);
    body.pos.z+=.12;sea.waveDepth+=.2;
    // A large grid never computes a step on the page. It waits.
    assert.equal(prepareWakeStep(worker,body,sea,dt),false);
    assert.equal(prepareWakeStep(worker,body,sea,dt),false);
    deliver();
    assert.equal(prepareWakeStep(worker,body,sea,dt),true);
    sync.advance(dt,body,sea);worker.advance(dt,body,sea);
    assert.ok(sync.active);
    sameFields(sync,worker,'at step '+(i+1));
  }
});

function boatAtSea(t,course){
  const {boat,items}=makeDesign(course.fleet[0]),sea=new Ocean(new Scene());
  const body=new Hydro(boat.triangles,boat),drives=new Drives(new Group());
  sea.set({swell:1,crestShape:1,seabed:'deep',islands:false,...course.env});
  drives.rebuild(items,boat);
  t.after(()=>{drives.dispose();sea.dispose()});
  const input={throttle:1,steer:0},dt=1/60;
  // Set the boat down at the local water level of the swell.
  const start=()=>{
    sea.time=0;body.reset();sea.interaction.reset();
    body.pos.y+=sea.sample(0,0,{}).h;body.v.z=-15;body.prime(sea);
  };
  start();
  return {body,sea,start,field:sea.interaction,
    prepare:()=>prepareWakeStep(sea.interaction,body,sea,dt),
    ahead:()=>startWakeStep(sea.interaction,body,sea,dt),
    step(i){sea.time+=dt;input.steer=.3*Math.sin(i*.05);body.step(dt,sea,()=>drives.update(dt,body,sea,input))}};
}

test('A trial has the same bits whether the worker answers in time, late or never',t=>{
  const {counts,deliver}=fakeWorker(t),keys=adventures.find(c=>c.id==='keys');
  const alone=boatAtSea(t,keys),helped=boatAtSea(t,keys);
  let adopted=0,own=0;
  const both=f=>{f(alone);f(helped)};
  const pose=({body})=>[...body.pos,...body.q,...body.v,...body.omega,...body.force,body.stats.slamming];
  function run(steps,intime){
    for(let i=0;i<steps;i++){
      // Two steps in one frame leave no time for the second answer.
      if(intime(i))deliver();
      assert.equal(helped.prepare(),true,'a normal grid never waits');
      if(helped.field.completed)adopted++;else own++;
      both(b=>b.step(i));
      helped.ahead();
      assert.deepEqual(pose(helped),pose(alone),'pose at step '+i);
    }
    sameFields(alone.field,helped.field,'after '+steps+' steps');
  }
  run(40,()=>true);
  assert.ok(adopted>=38,'the worker does the work');
  assert.ok(counts.states<=1,'and keeps the fields itself');
  run(30,i=>i%2===0);
  run(30,i=>i%7===0);
  assert.ok(own>20);
  // A reset and a live resize void what the worker has in hand.
  both(b=>b.start());
  run(20,()=>true);
  both(b=>b.field.setSize(512,.1));
  run(6,()=>true);
  both(b=>b.field.setSize(256,0));
  run(12,i=>i%3>0);
  assert.ok(alone.field.stats.crest>.05);
});
