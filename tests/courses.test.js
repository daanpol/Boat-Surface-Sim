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

test('The Keys course is a counter-clockwise loop around Pigeon Key in water a race boat can use',()=>{
  const {chart,gates,start,length}=adventures[1],{line}=chart;
  assert.ok(length>9000&&length<13000);
  let turn=0;
  line.forEach(([x,z],i)=>{
    const [px,pz]=line.at(i-1),[nx,nz]=line[(i+1)%line.length];
    turn+=Math.atan2((x-px)*(nz-z)-(z-pz)*(nx-x),(x-px)*(nx-x)+(z-pz)*(nz-z));
    assert.ok(chart.depth(x,z)>2.2,'depth at '+x+', '+z);
  });
  assert.ok(Math.abs(turn+2*Math.PI)<.01,'one full turn to port');
  const pigeon=[-1470,1280];
  assert.ok(chart.depth(...pigeon)<0);
  assert.equal(Math.hypot(gates[0].x-start.x,gates[0].z-start.z),0);
  assert.ok(gates.every(g=>Math.abs(Math.hypot(g.dx,g.dz)-1)<1e-9));
});

test('Piers end a race for every part of the hull, decks and open spans do not',()=>{
  const course={...adventures[1],solids:[{x:0,z:-30,w:2,l:7,heading:0},{x:30,z:-30,r:1.2},{x:15,z:-30,w:40,l:9,heading:0,y0:6}]};
  const sail=(x,yaw=0)=>{
    const run=new TimeTrial({...course,start:{x,z:0,heading:0}},3);
    const q={x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)};
    for(let z=0;z>-60&&!run.result;z-=.9)run.step(1/60,{pos:{x,z},q,length:12},1);
    return run.result;
  };
  assert.equal(sail(0),'Hit a pier');
  assert.equal(sail(2.2),'Hit a pier');
  assert.equal(sail(15),'');
  assert.equal(sail(30.5),'Hit a pier');
  // The same track, but the boat slides sideways and its bow sticks out.
  assert.equal(sail(6),'');
  assert.equal(sail(6,Math.PI/2),'Hit a pier');
});

for(const course of adventures)test(course.id+' start, scenery and complete centreline traversal',()=>{
  const scene=new CourseScene(course),run=new TimeTrial(course,4.35),{x:x0=0,z:z0=0}=course.start??{};
  try{
    assert.equal(scene.marks.length,course.gates.length*2);
    assert.ok(!onLand(course,x0,z0));
    const step=(x,z,t=1)=>run.step(.1,{pos:{x,z}},t);
    step(x0,z0,0);assert.equal(run.time,0);
    if(!course.laps){
      step(0,-300);assert.equal(run.time,0);assert.ok(!run.result);
      step(800,-300);assert.equal(run.result,'Aground');return;
    }
    // Along the surveyed line where there is one, else from gate to gate.
    const path=course.chart?.line??course.gates.map(g=>[g.x,g.z]);
    const at=[x0,z0];
    const go=(x,z)=>{
      const n=Math.ceil(Math.hypot(x-at[0],z-at[1])/2),[a,b]=at;
      for(let t=1;t<=n;t++)step(a+(x-a)*t/n,b+(z-b)*t/n);
      at[0]=x;at[1]=z;
    };
    for(let i=0;i<course.laps;i++){
      for(const [x,z] of [...path.slice(1),path[0],path[1]])go(x,z);
      assert.equal(run.splits.length,i+1,run.result);
      go(...path[0]);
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
