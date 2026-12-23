import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene} from 'three';
import {Ocean} from '../src/ocean.js';
import {Weather} from '../src/weather.js';

test('Lightning is opt-in. The channel, fading light and delayed thunder follow simulation time',t=>{
  const sky=new Weather();
  t.after(()=>sky.dispose());
  sky.set({seed:18},0);
  sky.update(1.25);
  assert.equal(sky.flash,0);assert.equal(sky.thunder,0);
  sky.set({rain:48,lightning:.8,seed:18},23);
  sky.update(24.24);
  assert.equal(sky.flash,0);
  sky.update(24.25);
  const flash=sky.flash,bolt=sky.bolt.image.data.slice();
  assert.ok(flash>.25&&flash<=1);
  assert.ok(bolt.some(v=>v>230));
  assert.equal(sky.thunder,0);
  const travel=620/(343*sky.direction.y);
  sky.update(24.45);assert.ok(sky.flash>0&&sky.flash<flash);
  sky.update(24.25+travel-.01);assert.equal(sky.thunder,0);
  sky.update(24.25+travel+.01);assert.ok(sky.thunder>.1);
  sky.update(24.25,true);
  assert.equal(sky.uniforms.flash.value,0);
  sky.update(24.25);assert.equal(sky.flash,flash);
  assert.deepEqual(sky.bolt.image.data,bolt);
  sky.set({rain:35,lightning:0,seed:18},24.25);
  sky.update(24.25+travel+.015);
  assert.equal(sky.flash,0);assert.equal(sky.thunder,0);
  assert.equal(sky.uniforms.rainRate.value,.35);
});

test('A shelf can shade a dry sea, while inspection and zero cover remove it',t=>{
  const sky=new Weather();
  t.after(()=>sky.dispose());
  const u=sky.uniforms,env={cloud:'shelf',cloudCover:1,rain:0};
  sky.set(env,0);
  assert.ok(u.overcast.value>.8);
  assert.equal(u.rainRate.value,0);
  sky.set({...env,cloudCover:0},0);
  assert.equal(u.overcast.value,0);
  sky.set({...env,xray:true,rain:100,lightning:1},0);
  assert.equal(u.overcast.value,0);
  assert.equal(u.rainRate.value,0);
});

test('Successive discharges vary in direction and shape, reset repeats the first storm',t=>{
  const sky=new Weather();
  t.after(()=>sky.dispose());
  sky.set({lightning:1,seed:4},0);
  sky.update(1.25);
  const shape=sky.bolt.image.data.slice(),first=sky.direction.clone();
  for(let i=14;i<125;i++){
    sky.update(i/10);
    if(i>75&&sky.flash>0)break;
  }
  assert.ok(sky.flash>0);
  assert.notDeepEqual(sky.bolt.image.data,shape);
  assert.ok(sky.direction.distanceTo(first)>.01);
  sky.reset();sky.update(1.25);
  assert.deepEqual(sky.direction,first);
  assert.deepEqual(sky.bolt.image.data,shape);
});

test('Rain, lightning, haze and cloud shadows preserve incident waves and their velocities',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({wave:2,wind:12,period:6.5,choppiness:.8});
  sea.time=4;
  const before=sea.sample(7,-13,{});
  sea.set({rain:100,lightning:1,haze:2,fog:.9,fogHeight:30,rays:2,cloudCover:1.4});
  assert.deepEqual(sea.sample(7,-13,{}),before);
  assert.equal(sea.uniforms.rainRate.value,1);
  assert.ok(sea.uniforms.overcast.value>.9);
});
