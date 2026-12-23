import test from 'node:test';
import assert from 'node:assert/strict';
import {Liner,evening} from '../src/world/como/traffic.js';

const line=[[0,0],[0,-1000],[600,-1600]];

test('sails to the other pier, waits and comes back',()=>{
  const boat=new Liner({line,speed:8,stop:30,length:40});
  let top=0,far=0,waited=0,home=false;
  for(let t=0;t<900;t+=.25){
    boat.step(.25);
    top=Math.max(top,boat.speed);
    if(!boat.back)far=Math.max(far,boat.s);
    if(boat.wait>0&&boat.s>1000)waited+=.25;
    if(boat.back&&boat.s===0)home=true;
  }
  assert.ok(top>7.5&&top<=8.001);
  assert.ok(Math.abs(far-boat.way.length)<1);
  assert.ok(waited>28&&waited<32);
  assert.ok(home,'back at the first pier');
});

test('points where it goes and turns smoothly',()=>{
  const boat=new Liner({line,speed:8,length:40});
  assert.ok(Math.abs(boat.heading)<1e-6,'north');
  let last=boat.heading;
  for(let t=0;t<200;t+=.1){boat.step(.1);assert.ok(Math.abs(boat.heading-last)<.03);last=boat.heading}
  assert.ok(Math.abs(boat.heading-Math.PI/4)<.1,'north-east after the bend');
});

test('slows down for a boat right ahead and not for one beside it',()=>{
  const run=near=>{const boat=new Liner({line,speed:8,length:40,start:.1});for(let t=0;t<14;t+=.1)boat.step(.1,near);return boat.speed};
  const z=new Liner({line,speed:8,length:40,start:.1}).z;
  assert.ok(run({x:0,z:z-150})<5);
  assert.ok(run({x:200,z:z-150})>7);
});

test('takes its lines from the map',()=>{
  const out=evening([{name:'Traghetto Bellagio - Varenna',p:[0,0,100,-50]},{name:'Other',p:[0,0,1,1]}]);
  assert.equal(out.length,1);
  assert.deepEqual(out[0].line,[[0,0],[100,-50]]);
});
