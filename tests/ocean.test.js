import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Vector3 } from 'three';
import { Ocean } from '../src/ocean.js';

function setup(t,conditions) {
  const sea=new Ocean(new Scene());
  sea.set(conditions);
  t.after(()=>sea.dispose());
  return sea;
}

function near(value,expected,tolerance) {
  assert.ok(Math.abs(value-expected)<tolerance,`${value} vs ${expected} (tolerance ${tolerance})`);
}

// Evaluate the forward map using only the vertex shader inputs, independently
// of the JS inverse solver. Advance time by dt via deep-water dispersion.
function forward(sea,qx,qz,dt=0) {
  const u=sea.water.material.uniforms;
  const p=new Vector3(qx,0,qz), terms=u.harmonics.value;
  for(let i=0;i<terms.length;i+=4) {
    const kx=terms[i], kz=terms[i+1], a=terms[i+2];
    const k=Math.hypot(kx,kz);
    const phase=qx*kx+qz*kz+terms[i+3]-dt*Math.sqrt(9.80665*k);
    const horizontal=-a*u.chop.value*Math.sin(phase)/k;
    p.x+=kx*horizontal;
    p.z+=kz*horizontal;
    p.y+=a*Math.cos(phase);
  }
  return p;
}

test('Gerstner height inversion and orbital velocity agree with the forward surface',t=>{
  const sea=setup(t,{direction:201,wind:10});
  for(const [wave,period,steepness] of [[.42,4.7,.6],[2.5,4,1],[4,2,1],[.12,2,.8],[5,11,0]]) {
    sea.set({wave,period,steepness});
    for(let i=0;i<100;i++) {
      sea.time=i*1.632;
      sea.draw(null,new Vector3());
      const x=20*Math.cos(i*.32), z=12*Math.sin(i*.65), dt=1.e-5;
      const p=forward(sea,x,z);
      const v=forward(sea,x,z,dt).sub(forward(sea,x,z,-dt)).divideScalar(2*dt);
      const sample=sea.sample(p.x,p.z,{});
      near(sample.h,p.y,.0001);
      near(sample.vx,v.x,.0005);
      near(sample.vy,v.y,.0005);
      near(sample.vz,v.z,.0005);
    }
  }
});

test('Significant wave height and the non-folding displacement bound hold for steep requests',t=>{
  const sea=setup(t,{wave:3.3,period:1.55,steepness:1,wind:22});
  const terms=sea.water.material.uniforms.harmonics.value;
  let variance=0,maxSlope=0;
  for(let i=0;i<terms.length;i+=4) {
    variance+=.5*terms[i+2]**2;
    maxSlope+=terms[i+2]*Math.hypot(terms[i],terms[i+1]);
  }
  near(4*Math.sqrt(variance),3.3,1e-6);
  assert.ok(maxSlope*sea.water.material.uniforms.chop.value<1);
});

test('Wind direction rotates height and velocity fields clockwise from north',t=>{
  const sea=setup(t,{direction:0,wind:8,wave:.75});
  sea.time=4.5;
  const north=sea.sample(13.5,-4,{});
  sea.set({direction:90});
  const east=sea.sample(4,13.5,{});
  near(north.h,east.h,1e-8);
  near(north.vy,east.vy,1e-8);
  near(north.vx,east.vz,1e-8);
  near(north.vz,-east.vx,1e-8);
});

test('Changing sky, camera pass and lighting does not change water physics',t=>{
  const sea=setup(t,{hour:12,wave:.47});
  const sample=sea.sample(1,-2,{});
  sea.set({hour:0,xray:true,clear:true});
  assert.deepEqual(sea.sample(1,-2,{}),sample);
  sea.set({wave:0});
  assert.deepEqual(sea.sample(1,-2,{}),{h:0,vx:0,vy:0,vz:0});
});

test('A host height patch interpolates on both axes, estimates velocity and falls back outside',t=>{
  const sea=setup(t,{wave:0});
  const g={size:3,x:12,z:50,span:4,data:new Float32Array([1,2,3,4,5,6,7,8,9])};
  sea.setGrid(g);
  assert.equal(sea.sample(12,50,{}).h,5);
  assert.equal(sea.sample(13,51,{}).h,7);
  assert.equal(sea.sample(16,50,{}).h,0);
  sea.time=.5;
  sea.setGrid({...g,data:g.data.map(v=>v+.25)});
  assert.equal(sea.sample(12,50,{}).vy,.5);
  sea.setGrid(null);
  assert.equal(sea.sample(12,50,{}).h,0);
});

test('Choppiness increases short-wave energy at fixed significant height and peak period',t=>{
  const sea=setup(t,{wave:1,period:6,steepness:.75});
  assert.equal(sea.conditions.choppiness,.5);
  for(const wind of [0,4,23]){
    sea.set({wind});
    let lastEnergy=0, lastSlope=0;
    for(const choppiness of [0,.25,.5,.75,1]){
      sea.set({choppiness});
      const {components}=sea;
      const variance=components.reduce((s,c)=>s+.5*c.a**2,0);
      const shortEnergy=components.reduce((s,c)=>s+(c.omega>1.5*2*Math.PI/6?.5*c.a**2:0),0);
      const meanSquareSlope=components.reduce((s,c)=>s+.5*(c.k*c.a)**2,0);
      near(4*Math.sqrt(variance),1,1e-8);
      assert.equal(sea.conditions.steepness,.75);
      assert.ok(shortEnergy>lastEnergy);
      assert.ok(meanSquareSlope>lastSlope);
      assert.equal(Math.max(...components.map(c=>c.a)),components[3].a);
      near(components[3].omega,.982*2*Math.PI/6,1e-10);
      assert.equal(sea.water.material.uniforms.choppiness.value,choppiness);
      if(choppiness===.5){
        // Original v1 weights, including the wind multiplier on short waves.
        const factor=Math.min(1.8,.6+wind*.08);
        near(components[15].a/components[3].a,.06*factor,1e-10);
        near(components[6].a/components[3].a,.54,1e-10);
      }
      lastEnergy=shortEnergy;lastSlope=meanSquareSlope;
    }
  }
});

test('Choppiness extremes preserve invertibility, CPU/GPU agreement and a flat-water sea',t=>{
  const sea=setup(t,{direction:87,wind:25,wave:4.5,period:4,steepness:1});
  for(const choppiness of [0,1]){
    sea.set({wave:4.5,choppiness});
    const bound=sea.components.reduce((s,c)=>s+sea.chop*c.k*c.a,0);
    assert.ok(bound<=.8500001);
    for(let i=0;i<80;i++){
      sea.time=i*.37;
      sea.draw(null,new Vector3());
      const p=forward(sea,i*.27,Math.sin(i)*7);
      near(sea.sample(p.x,p.z,{}).h,p.y,.00015);
    }
    sea.set({wave:0});
    assert.deepEqual(sea.sample(0,0,{}),{h:0,vx:0,vy:0,vz:0});
  }
});
