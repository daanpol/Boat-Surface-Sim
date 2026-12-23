import test from 'node:test';
import assert from 'node:assert/strict';
import {adventures,TimeTrial,PaceLine} from '../src/courses.js';

// A square of open water, 400 m a side, clockwise from the line in the south west.
const corners=[[0,0,0],[0,-400,0],[400,-400,Math.PI/2],[400,0,Math.PI]];
const square=(extra={})=>{
  const gates=corners.map(([x,z,h],i)=>({x,z,dx:Math.sin(h),dz:-Math.cos(h),half:40,clear:40,leg:400}));
  return {id:'square',laps:2,length:1600,pace:20,trees:[],shore:[0,0,9000,9000],gates,...extra};
};
// Sail through way points in ten metre steps at 20 m/s.
function sail(run,points,{throttle=1}={}){
  let [x,z]=[run.x,run.z];
  for(const [tx,tz] of points){
    const n=Math.max(1,Math.round(Math.hypot(tx-x,tz-z)/10)),x0=x,z0=z;
    for(let i=1;i<=n&&!run.result;i++){x=x0+(tx-x0)*i/n;z=z0+(tz-z0)*i/n;run.step(.5,{pos:{x,z}},throttle)}
  }
}
const lap=[[0,-420],[420,-400],[400,20],[20,20],[0,-20]];

test('a clean run logs every mark and has no penalty',()=>{
  const run=new TimeTrial(square(),3);
  sail(run,[...lap,...lap]);
  assert.equal(run.result,'Finished');
  assert.equal(run.penalty,0);assert.equal(run.missed,0);
  assert.equal(run.passes.length,8);
  assert.deepEqual(run.passes.slice(0,5).map(p=>[p.lap,p.gate]),[[0,1],[0,2],[0,3],[0,0],[1,1]]);
  assert.equal(run.total,run.time);
});
test('a mark passed on the wrong side costs time once and the race goes on',()=>{
  const run=new TimeTrial(square(),3,false,{missPenalty:30});
  sail(run,[[90,-420]]);
  assert.equal(run.next,1,'there is room to turn back');
  sail(run,[[90,-600]]);
  assert.equal(run.next,2);
  assert.deepEqual([run.missed,run.penalty],[1,30]);
  assert.equal(run.passes[0].missed,true);
  sail(run,[[420,-400],[400,20],[20,20],[0,-20],...lap]);
  assert.equal(run.result,'Finished');
  assert.ok(Math.abs(run.total-run.time-30)<1e-9);
});
test('turning back in time saves the mark',()=>{
  const run=new TimeTrial(square(),3);
  sail(run,[[60,-430],[60,-300],[0,-300],[0,-420]]);
  assert.equal(run.missed,0);assert.equal(run.next,2);
});
test('cutting to the next mark counts the one left out',()=>{
  const run=new TimeTrial(square(),3);
  sail(run,[[150,-200],[380,-400],[420,-400]]);
  assert.equal(run.next,3);assert.equal(run.missed,1);
});
test('crossing a mark line far away is no mistake',()=>{
  const run=new TimeTrial(square(),3);
  sail(run,[[900,0],[900,-700],[900,-100],[0,-100],[0,-420]]);
  assert.equal(run.missed,0);assert.equal(run.next,2);
});
test('a rolling start: the clock runs from the line, whatever the throttle does',()=>{
  const run=new TimeTrial(square(),3,true,{start:'line'});
  run.launch({x:0,z:300});
  run.countdown(-15);
  sail(run,[[0,5]]);
  assert.equal(run.started,false);assert.ok(run.time<=0);
  sail(run,[[0,-5]]);
  assert.equal(run.started,true);
  assert.ok(Math.abs(run.time-.25)<1e-6,'half of the tick lies behind the line');
});
test('a clock start: early over the line costs a minute, late costs only time',()=>{
  const early=new TimeTrial(square(),3,false,{start:'clock'});
  early.launch({x:0,z:100});early.countdown(-10);
  sail(early,[[0,-20]]);
  assert.equal(early.started,false);
  assert.deepEqual([early.early,early.penalty],[true,60]);
  const late=new TimeTrial(square(),3,false,{start:'clock'});
  late.launch({x:0,z:200});late.countdown(-5);
  sail(late,[[0,-20]]);
  assert.equal(late.early,false);assert.equal(late.started,true);
  assert.ok(late.time>5&&late.time<7);
});
test('a lamp start waits for the signal',()=>{
  const run=new TimeTrial(square(),3,false,{start:'lights'});
  sail(run,[[0,-10]]);
  assert.equal(run.started,false);assert.equal(run.time,0);
  run.go();sail(run,[[0,-30]]);
  assert.ok(run.time>0);
});
test('restart brings the start back as it was',()=>{
  const run=new TimeTrial(square(),3,false,{start:'line'});
  run.launch({x:0,z:300});sail(run,[[0,-420],[420,-400]]);
  run.reset();
  assert.deepEqual([run.started,run.time,run.penalty,run.missed,run.passes.length,run.next],[false,0,0,0,0,1]);
});
test('the pace boat of a rolling start crosses the line at zero, at speed',()=>{
  for(const course of adventures.filter(c=>c.laps)){
    const pace=new PaceLine(course,{flying:true}),g=course.gates[0];
    const p=pace.sample(0).clone();
    assert.ok(Math.abs((p.x-g.x)*g.dx+(p.z-g.z)*g.dz)<2,course.id);
    assert.ok(pace.speed>5);
    const before=pace.sample(-3);
    assert.ok((before.x-g.x)*g.dx+(before.z-g.z)*g.dz< -10,'it comes from behind the line');
    assert.ok(Math.abs(pace.timeAt(1,0)-pace.period)<1e-9);
  }
});
