import test from 'node:test';
import assert from 'node:assert/strict';
import {RunWatch,gains,runFacts} from '../src/ui/run-watch.js';
import {RecordedRun,saveRun,bestRun} from '../src/ui/ghost.js';
import {StartSequence,approach,governor} from '../src/ui/start.js';
import {adventures,TimeTrial,PaceLine} from '../src/courses.js';
import {eventOf} from '../src/ui/events.js';

const wet={x:0,z:0,heading:0,speed:60,wetted:4,up:1,clearance:null};
const run=(w,seconds,s,trial)=>{const out=[];for(let i=0;i<Math.round(seconds*60);i++)out.push(...w.step(1/60,typeof s==='function'?s(i/60):s,trial));return out};

test('a jump is called once, after the blow, with its length and load',()=>{
  const w=new RunWatch();
  run(w,1,wet);
  const calls=[...run(w,.6,t=>({...wet,wetted:0,z:-30*t})),...run(w,1,t=>({...wet,z:-18-30*t,up:t<.1?7.5:1}))];
  assert.equal(calls.length,1);
  assert.match(calls[0].text,/^0\.6 s in the air, 18 m$/);assert.equal(calls[0].note,'7.5 g');
  assert.ok(Math.abs(w.facts.jump-18)<1);assert.equal(w.facts.landing,7.5);
});
test('small hops are not called',()=>{
  const w=new RunWatch();
  assert.deepEqual([...run(w,.2,{...wet,wetted:0}),...run(w,1,wet)],[]);
});
test('shallow water warns, but not all the time',()=>{
  const w=new RunWatch({draft:.5});
  const calls=run(w,5,{...wet,clearance:.3});
  assert.deepEqual(calls.map(c=>c.kind),['warn']);
  assert.deepEqual(run(new RunWatch(),5,{...wet,clearance:.3,speed:3}),[],'a slow boat may go there');
});
test('laps, records and misses come from the trial',()=>{
  const w=new RunWatch({bestLap:100});
  const trial={started:true,time:95,passes:[{lap:0,gate:1,time:20,delta:-.2},{lap:0,gate:2,time:40,delta:1,missed:true},{lap:0,gate:0,time:95,delta:-.4}],
    splits:[95],missPenalty:30,penalty:30,missed:1,total:125};
  const calls=w.step(1/60,wet,trial);
  assert.deepEqual(calls.map(c=>[c.kind,c.text,c.note]).slice(1),[['missed','Missed mark 2','+30 s'],['record','Lap 1  01:35.00','record']]);
  assert.deepEqual(w.step(1/60,wet,trial),[],'each once');
  assert.equal(runFacts(trial,w,v=>v+' kn').at(-1)[1],'2 of 3, +30 s');
});
test('the trace knows where the boat gained',()=>{
  const pace={finish:60,sample:t=>({x:0,z:-10*t})};
  // Faster than the ghost for 20 s, then slower.
  const own=[];let z=0;
  for(let t=0;t<50;t+=.2){own.push([t,0,z]);z-=(t<20?12:8)*.2}
  const g=gains(own,pace);
  assert.ok(g.slice(10,80).every(Boolean));assert.ok(g.slice(120,230).every(v=>!v));
});
test('the best run comes back as a ghost that crosses the marks on time',()=>{
  const course=adventures.find(c=>c.id==='hydro'),trial=new TimeTrial(course,4,false,{start:'clock'}),w=new RunWatch();
  const line=new PaceLine(course,{flying:true});
  trial.launch(line.sample(-5));trial.countdown(-5);
  for(let t=-5;t<line.finish+1&&!trial.result;t+=1/30){
    const p=line.sample(t+1/30);
    trial.step(1/30,{pos:{x:p.x,z:p.z}},1);
    w.step(1/30,{...wet,x:p.x,z:p.z},trial);
  }
  assert.equal(trial.result,'Finished');
  const shelf=new Map(),store={setItem:(k,v)=>shelf.set(k,v),getItem:k=>shelf.get(k)??null};
  assert.ok(saveRun('hydro','unlimited',trial,w,store));
  assert.ok([...shelf.values()][0].length<40000,'fits in browser storage');
  const saved=bestRun('hydro','unlimited',store),ghost=new RecordedRun(saved);
  assert.ok(Math.abs(ghost.finish-trial.total)<1e-6);
  assert.ok(Math.abs(ghost.timeAt(1,0)-trial.splits[0])<1e-6);
  const g=course.gates[3],p=ghost.sample(ghost.timeAt(0,3));
  assert.ok(Math.hypot(p.x-g.x,p.z-g.z)<g.half);
  assert.ok(ghost.speed>20&&ghost.direction.length()>.99);
  assert.equal(bestRun('hydro','cat',store),null);
  shelf.set('keel.best.v1.hydro.cat','{"v":1');assert.equal(bestRun('hydro','cat',store),null);
});
const openTrial=start=>new TimeTrial(adventures.find(c=>c.id==='hydro'),4,false,{start});
test('lamps come on one by one and the race starts when they go out',()=>{
  const trial=openTrial('lights'),s=new StartSequence({start:'lights',lamps:5},trial,{random:()=>.5}),cues=[];
  let most=0;
  for(let i=0;i<60*10&&!s.done;i++){cues.push(...s.step(1/60,0));most=Math.max(most,s.lamps);assert.equal(s.free,s.done)}
  assert.equal(most,5);assert.equal(trial.started,true);
  assert.deepEqual(cues,['light','light','light','light','light','go']);
});
test('a rolling start holds the boat until the green',()=>{
  const trial=openTrial('line'),s=new StartSequence({start:'line',run:400,speed:20},trial),cues=[];
  assert.ok(trial.time<-19);
  for(let d=400;d>5;d-=2){cues.push(...s.step(.1,d));assert.equal(s.free,d<120)}
  assert.deepEqual(cues,['go']);assert.equal(s.done,false);
  trial.started=true;s.step(.1,0);assert.equal(s.done,true);
});
test('the governor settles at its speed',()=>{
  let v=0;for(let i=0;i<600;i++)v+=(governor(v,18)*8-.16*v)/60;
  assert.ok(Math.abs(v-18)<2.5,String(v));
});
test('a rolling start begins in water deep enough',()=>{
  const keys=eventOf('keys'),p=approach(keys.course,keys.run,keys.course.chart.depth);
  assert.ok(p.back>=150,'room behind the line: '+p.back);
  for(let d=0;d<=p.back;d+=10)assert.ok(keys.course.chart.depth(keys.course.gates[0].x-keys.course.gates[0].dx*d,keys.course.gates[0].z-keys.course.gates[0].dz*d)>1.5);
  assert.equal(approach(keys.course,400,()=>1).back,0);
});
import {guardedFlap,AutoTrim} from '../src/ui/assist.js';
test('the nose guard leaves the flap alone until the nose rises',()=>{
  assert.equal(guardedFlap(5,1,0),5);
  assert.ok(guardedFlap(5,6,20)< -10);
  assert.ok(guardedFlap(15,12,60)>=-15);
});
test('automatic trim goes out with speed and stops when the player trims',()=>{
  const a=new AutoTrim(),input={trim:0};
  for(let i=0;i<600;i++)a.step(input,60,68,1/60);
  assert.ok(input.trim< -6.5);
  input.trim=2;a.step(input,60,68,1/60);
  assert.equal(input.trim,2);a.step(input,60,68,1/60);assert.equal(input.trim,2);
});
import {Tour,hasTour} from '../src/ui/tour.js';
test('a cruise tells each place once and always knows the next one',()=>{
  const line=Array.from({length:41},(_,i)=>[0,-100*i]);
  const tour=new Tour({line,names:[[300,-3000,'Varenna','town','Fishing village'],[-200,-1000,'Villa Carlotta','villa']]});
  assert.equal(tour.step(0,0),null);assert.equal(tour.next.name,'Villa Carlotta');
  const told=[];
  for(let z=0;z>-3900;z-=50){const p=tour.step(0,z);if(p)told.push([p.name,p.note])}
  assert.deepEqual(told,[['Villa Carlotta',''],['Varenna','Fishing village']]);
  assert.equal(tour.next,null,'nothing lies ahead at the end');
  assert.equal(hasTour({laps:2,chart:{line,names:[1,2,3]}}),false);
});
