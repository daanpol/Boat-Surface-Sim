import test from 'node:test';
import assert from 'node:assert/strict';
import {FrameLimiter} from '../src/frame-limiter.js';

test('Frame limit preserves decimal targets and clamps to 24–240 Hz',()=>{
  const limiter=new FrameLimiter();
  assert.equal(limiter.hz,240);
  for(const [input,expected] of [[0,24],[24,24],[59.94,59.94],[NaN,59.94],[144.5,144.5],[241,240]]){
    limiter.set(input);
    assert.equal(limiter.hz,expected);
  }
});

test('Frame pacing carries fractional refresh intervals and stays display bounded',()=>{
  for(const hz of [24,29.97,30,47,50,59.94,60,72.5,119.88,144,165,240]){
    for(const display of [60,120,144,165,240,360]){
      const limiter=new FrameLimiter(hz);
      let rendered=0;
      const duration=30;
      for(let i=0;i<display*duration;i++){
        const timestamp=Math.round(i*10000/display)/10;
        if(limiter.due(timestamp))rendered++;
      }
      const expected=duration*Math.min(display,hz);
      assert.ok(Math.abs(rendered-expected)<=1.01,JSON.stringify({hz,display,rendered}));
      assert.ok(Math.abs(limiter.measured-Math.min(hz,display))<1.1);
    }
  }
});

test('Skipped refreshes keep elapsed simulation time, with no catch-up renders',()=>{
  const limiter=new FrameLimiter(24);
  let previous=0,steps=0,acc=0;
  for(let i=0;i<=600;i++){
    const now=i*1000/60;
    if(!limiter.due(now))continue;
    acc+=(now-previous)/1000;
    previous=now;
    while(acc+1e-9>=1/60){steps++;acc-=1/60}
  }
  assert.equal(steps,600);
  assert.equal(limiter.due(50000),true);
  assert.equal(limiter.due(50000.1),false);
  limiter.set(120);
  assert.equal(limiter.due(50001),true);
  assert.equal(limiter.due(50005),false);
  limiter.reset();
  assert.equal(limiter.measured,undefined);
  assert.equal(limiter.due(50006),true);
});
