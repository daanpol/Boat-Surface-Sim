import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3} from 'three';
import {Ocean} from '../src/ocean.js';

test('Directional spread steers both wave trains without changing deep-water variance or peak period',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({period:6.25,wave:1.75,wind:7,direction:61,swell:1});
  sea.time=4;
  const bearing=61*Math.PI/180;
  const state=()=>sea.components.map(({kx,kz,a,omega})=>[kx,kz,a,omega]);
  const start=state(),before=sea.sample(2,-3,{});
  assert.equal(start.length,20);
  assert.ok(start.slice(16).some(([x,z])=>Math.abs(x*Math.cos(bearing)+z*Math.sin(bearing))>1.e-5));
  for(const spread of [0,.5,1.5,2]){
    sea.set({spread});
    let variance=0;
    for(const [i,w] of sea.components.entries()){
      if(!spread)assert.ok(Math.abs(w.kx*Math.cos(bearing)+w.kz*Math.sin(bearing))<1.e-12);
      variance+=.5*w.a*w.a;
      assert.equal(w.omega,start[i][3]);
    }
    assert.ok(Math.abs(4*Math.sqrt(variance)-1.75)<1.e-10);
    assert.notEqual(sea.sample(2,-3,{}).h,before.h);
  }
  sea.set({spread:1});
  assert.deepEqual(state(),start);
  assert.deepEqual(sea.sample(2,-3,{}),before);
});

test('Changing surface detail leaves finite-depth water elevation and velocity unchanged',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({swell:1,waterColor:'lagoon',seabed:'sand',islands:true});
  sea.time=4.5;
  sea.prepareStep({pos:new Vector3(3,0,-15),length:12});
  const probes=()=>[-40,-10,0,17,150,600].map(x=>sea.sample(x,7,{}));
  const baseline=probes(),dispersion=sea.waveDepth;
  for(const key of ['shoreFoam','causticGain','crossRipples']){
    for(const value of [0,2,1]){
      sea.set({[key]:value});
      assert.equal(sea.uniforms[key].value,value);
      assert.equal(dispersion,sea.waveDepth);
      assert.deepEqual(probes(),baseline);
    }
  }
});
