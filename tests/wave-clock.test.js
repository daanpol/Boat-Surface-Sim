import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Scene} from 'three';
import {WaveClock,waveRates} from '../src/wave-clock.js';
import {waveDefaults} from '../src/wave-settings.js';
import {Ocean} from '../src/ocean.js';

function run(rate,display){
  const clock=new WaveClock(),times=new Set();
  for(let i=0;i<=display;i++){
    const t=i/display,base=Math.floor(t*60)/60;
    const phase=clock.sample(base,t-base,rate,false,1000*t);
    assert.ok(phase<=t+1e-10&&t-phase<1/rate+1e-10);
    times.add(phase);
  }
  assert.equal(clock.measured,times.size-1);
  return clock.measured;
}

test('Wave FPS samples simulation time including the fractional physics step',()=>{
  assert.equal(waveDefaults.waveFPS,30);
  for(const n of [24,30,50,60,120,240])assert.ok(waveRates.includes(n));
  for(const rate of waveRates){
    assert.equal(run(rate,240),rate);
    assert.equal(run(rate,60),Math.min(rate,60));
  }
});

test('Missed frames skip stale maps and pausing holds a substep until a step or reset',()=>{
  const clock=new WaveClock();
  assert.equal(clock.sample(2,1/120,240,false,0),2+1/120);
  assert.equal(clock.sample(2,0,240,true,10),2+1/120);
  assert.equal(clock.measured,0);
  assert.equal(clock.sample(2,1/240,240,false,15),2+1/120);
  assert.equal(clock.sample(2+1/60,0,240,true,20),2+1/60);
  assert.equal(clock.sample(3,0,24,false,30),3);
  assert.equal(clock.sample(0,0,24,false,40),0);
  clock.reset();
  assert.equal(clock.sample(0,0,60,false,50),0);
  assert.equal(clock.measured,undefined);
});

test('Quantised display phases leave the three-layer hull sampling field intact',t=>{
  const sea=new Ocean(new Scene()),camera=new PerspectiveCamera();
  t.after(()=>sea.dispose());
  sea.set({...waveDefaults,waveEnabled2:true,waveEnabled3:true});
  sea.time=11/60;
  const snapshot=()=>({...sea.sample(2,1,{})});
  const reference=snapshot(),physics=sea.harmonics.slice();
  let last;
  for(const rate of [24,240]){
    const time=sea.waveClock.sample(sea.time,.009,rate,false,100);
    sea.draw(camera,camera.position,null,null,time);
    assert.equal(sea.uniforms.time.value,time);
    const lines=sea.uniforms.harmonics.value;
    if(last)assert.notDeepEqual(lines,last);
    last=lines.slice();
    assert.deepEqual(sea.harmonics,physics);
    assert.deepEqual(snapshot(),reference);
  }
});
