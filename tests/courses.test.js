import {test} from 'node:test';
import assert from 'node:assert/strict';
import {adventures,onLand,TimeTrial} from '../src/courses.js';
import {CourseScene} from '../src/course-scene.js';

test('Unlimited follows a two-mile left oval and the Keys selection only lists offshore boats',()=>{
  const [lake,keys]=adventures;
  assert.equal(lake.length,2*1609.344);
  const gates=lake.gates;
  const radius=-Math.min(...gates.map(g=>g.x))*.5;
  assert.ok(Math.abs(4*-gates[3].z+2*Math.PI*radius-lake.length)<1e-6);
  assert.ok(gates[4].x<0);
  assert.deepEqual(keys.fleet,['offshore','warpath','cat']);
  assert.ok(keys.env.wave>2&&keys.env.period>9);
});

for(const course of adventures)test(course.id+' start, scenery and complete centreline traversal',()=>{
  const scene=new CourseScene(course),run=new TimeTrial(course,4.35);
  try{
    assert.equal(scene.marks.length,course.gates.length*2);
    assert.ok(!onLand(course,0,0));
    const step=(x,z,t=1)=>run.step(.1,{pos:{x,z}},t);
    step(0,0,0);assert.equal(run.time,0);
    if(!course.laps){
      step(0,-300);assert.equal(run.time,0);assert.ok(!run.result);
      step(800,-300);assert.equal(run.result,'Aground');return;
    }
    for(let i=0;i<course.laps;i++){
      const route=[...course.gates,course.gates[0]];
      for(let j=1;j<route.length;j++){
        const a=route[j-1],b=route[j];
        const ticks=Math.ceil(a.leg/2);
        for(let t=1;t<=ticks;t++)step(a.x+(b.x-a.x)*t/ticks,a.z+(b.z-a.z)*t/ticks);
      }
      assert.equal(run.splits.length,i+1);
    }
    assert.equal(run.result,'Finished');
    const end=run.time;step(0,-10);assert.equal(run.time,end);
    run.reset();assert.equal(run.time,0);assert.equal(run.next,1);assert.equal(run.result,'');
  }finally{scene.dispose()}
});

test('Misses and wrong-way crossings do not score, valid crossings advance once',()=>{
  const run=new TimeTrial(adventures[0],4.35);
  const step=(x,z)=>run.step(1/60,{pos:{x,z}},1);
  const z=run.target.z;
  step(85,z-1);assert.equal(run.next,1);
  step(0,z-2);step(0,z+2);assert.equal(run.next,1);
  step(0,z-2);assert.equal(run.next,2);
  step(0,z+2);step(0,z-2);assert.equal(run.next,2);
});

test('A swept impact cannot skip a tree between ticks',()=>{
  const run=new TimeTrial(adventures[2],2);
  run.step(.1,{pos:{x:-138,z:-200}},1);
  assert.equal(run.result,'Tree strike');
});

test('Every ghost clears the hazards, crosses each gate and matches its predicted finish',()=>{
  for(const course of adventures.slice(0,4)){
    const trial=new TimeTrial(course,4.35,true),{pace}=trial;
    const start=pace.sample(0);
    trial.x=start.x;trial.z=start.z;
    for(let i=1;i<=Math.ceil(60*pace.finish);i++){
      trial.step(1/60,{pos:pace.sample(i/60)},1);
    }
    assert.equal(trial.result,'Finished',course.id);
    assert.ok(Math.abs(trial.delta)<.01,course.id);
    trial.reset();assert.equal(trial.delta,null);
  }
});
