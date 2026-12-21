import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,PerspectiveCamera} from 'three';
import {Ocean} from '../src/ocean.js';
import {Spindrift} from '../src/spindrift.js';

const storm={wave:4.5,wind:23,period:9,choppiness:.9,steepness:.72,
  windDirection:90,direction:32,crestSprayGain:1};

function setup(t){
  const scene=new Scene(),sea=new Ocean(scene),spray=new Spindrift(scene);
  const camera=new PerspectiveCamera(38,1.68,.04,9000);
  camera.position.set(0,6,16);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  sea.set(storm);sea.time=3;
  t.after(()=>{spray.dispose();sea.dispose()});
  function render(options={}){
    const env={...storm,...options};
    sea.set(env);
    spray.update(sea,camera,env,720);
    assert.ok(spray.count<=spray.particles.length);
    assert.equal(spray.mesh.geometry.instanceCount,spray.count);
    assert.equal(spray.mesh.visible,spray.count>0);
    return spray.particles.slice(0,spray.count);
  }
  return {sea,spray,render};
}

test('Crest births at different ages agree with the inverse Gerstner surface and orbital velocities',t=>{
  const {sea}=setup(t);
  const now=sea.time;
  for(const age of [0,.15,.43,.83]){
    let crests=0,rejected=0;
    for(let i=0;i<50;i++){
      const point={};
      sea.time=now;
      // Pass material coordinates to the emitter and recover them from its
      // world position at the original instant of release, without a draw.
      if(!sea.crestPoint(i*2-50,Math.sin(i)*13,age,point)){rejected++;continue}
      crests++;
      assert.ok(point.h>0&&point.curvature>0&&Number.isFinite(point.squeeze));
      sea.time=now-age;
      const actual=sea.sample(point.x,point.z,{});
      for(const key of ['h','vx','vy','vz']){
        assert.ok(Math.abs(point[key]-actual[key])<1e-5,
          key+' at age '+age+' s, '+point[key]+' vs '+actual[key]);
      }
    }
    assert.ok(crests>0&&rejected>0,'Expected both crests and noncrests');
  }
});

test('A level external grid produces no crest while a central hump preserves its position and velocity',t=>{
  const {sea}=setup(t);
  const patch={size:5,x:12,z:-5,span:8,data:new Float32Array(25).fill(.25)};
  sea.setGrid(patch);
  const point={};
  assert.equal(sea.crestPoint(12,-5,0,point),false);
  patch.data[12]=1.25;
  sea.setGrid({...patch,vx:new Float32Array(25).fill(.5),
    vy:new Float32Array(25).fill(.125),vz:new Float32Array(25).fill(-.75)});
  assert.equal(sea.crestPoint(12,-5,0,point),true);
  assert.deepEqual([point.x,point.z,point.h,point.vx,point.vy,point.vz],[12,-5,1.25,.5,.125,-.75]);
  assert.ok(point.squeeze>0&&point.curvature>0);
  assert.equal(sea.crestPoint(14,-5,0,{}),false);
});

test('Storm mist entrains downwind and outlives the short heavy spray',t=>{
  const {render}=setup(t);
  const drops=render();
  const mist=drops.filter(d=>d.mist&&d.age>1.3);
  assert.ok(mist.length>0&&mist.some(d=>d.vx>18));
  assert.ok(drops.some(d=>!d.mist&&d.life<1.1));
  assert.ok(drops.every(d=>d.age<d.life&&d.life<=2.55));
});

test('Crosswind reversal reverses mean spray velocity independently of the wave bearing',t=>{
  const {sea,render}=setup(t);
  function meanX(drops){
    assert.ok(drops.length>0);
    return drops.reduce((sum,d)=>sum+d.vx,0)/drops.length;
  }
  const east=meanX(render({windDirection:90}));
  const surface=sea.sample(12,2,{});
  const west=meanX(render({windDirection:270}));
  assert.ok(east>0&&west<0);
  assert.deepEqual(sea.sample(12,2,{}),surface);
});

test('The active particle buffer repeats exactly on pause and fits its fixed budget even in high wind',t=>{
  const {sea,spray,render}=setup(t);
  const capacity=spray.particles.length;
  const active=()=>spray.buffer.array.slice(0,spray.count*spray.buffer.stride);
  render();
  const first=active();
  assert.ok(first.length>0&&first.every(Number.isFinite));
  render();
  assert.deepEqual(active(),first);
  for(const time of [0,5,50]){
    sea.time=time;
    render({wind:40,crestSprayGain:2});
    assert.equal(spray.particles.length,capacity);
    assert.ok(spray.count>0&&spray.count<=capacity&&active().every(Number.isFinite));
  }
});

test('Wind strengthens the spray. Zero gain, X-ray, flat water or no wind each suppress it',t=>{
  const {render}=setup(t);
  // A fixed particle budget can fill at either wind speed. Compare total
  // emitted opacity instead of expecting more particles when saturated.
  const opacity=drops=>drops.reduce((sum,d)=>sum+d.alpha,0);
  const breeze=opacity(render({wind:10})),gale=opacity(render({wind:23}));
  assert.ok(gale>breeze&&breeze>0);
  for(const options of [{crestSprayGain:0},{xray:true},{wave:0},{wind:0}]){
    assert.equal(render(options).length,0);
    assert.equal(opacity(render()),gale,'Restoring storm conditions should restore the paused spray');
  }
});
