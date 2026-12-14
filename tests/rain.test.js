import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,PerspectiveCamera,Vector2} from 'three';
import {Rain} from '../src/rain.js';

function setup(t){
  const scene=new Scene(),rain=new Rain(scene),camera=new PerspectiveCamera(38,1.66,.04,15000);
  const sea={time:2.5,weather:{flash:0},uniforms:{
    day:{value:1},dusk:{value:0},eyeDepth:{value:0},windDir:{value:new Vector2(1,0)}
  }};
  t.after(()=>{rain.dispose();assert.equal(scene.children.length,0)});
  const render=(amount,options={})=>{
    rain.update(sea,camera,{rain:amount,wind:12,...options},720);
    const count=rain.mesh.geometry.instanceCount;
    assert.equal(rain.mesh.visible,count>0);
    return count;
  };
  return {sea,camera,rain,render};
}

test('Rain uses one bounded, depth-tested draw and is hidden when dry, inspecting or submerged',t=>{
  const {sea,rain,render}=setup(t);
  const mesh=rain.mesh;
  assert.equal(mesh.parent.children.length,1);
  assert.ok(mesh.material.depthTest&&!mesh.material.depthWrite);
  assert.equal(render(0),0);
  const drizzle=render(2),rainfall=render(18),storm=render(48),limit=render(100);
  assert.ok(drizzle>0&&drizzle<rainfall&&rainfall<storm&&storm<limit);
  assert.equal(limit,mesh.geometry.attributes.dropSeed.count);
  assert.equal(render(101),limit);
  assert.equal(render(48,{xray:true}),0);
  sea.uniforms.eyeDepth.value=.01;
  assert.equal(render(48),0);
  sea.uniforms.eyeDepth.value=0;
  assert.equal(render(48),storm);
});

test('World rain keeps its static seeds across cuts, follows wind and time, and responds to lightning',t=>{
  const {sea,rain,camera,render}=setup(t);
  const u=rain.uniforms,seeds=rain.mesh.geometry.attributes.dropSeed;
  const snapshot=seeds.array.slice();
  render(18);
  assert.deepEqual(u.windVelocity.value.toArray(),[12,0]);
  const daylight=u.tint.value.length();
  camera.position.set(71,6,40);camera.lookAt(12,2,-10);
  render(18);
  assert.equal(u.time.value,2.5);
  sea.time+=1;
  sea.uniforms.windDir.value.set(0,-1);
  sea.uniforms.day.value=0;
  render(18);
  assert.equal(u.time.value,3.5);
  assert.deepEqual(u.windVelocity.value.toArray(),[0,-12]);
  assert.ok(u.tint.value.length()<daylight);
  sea.weather.flash=1;
  render(18);
  assert.ok(u.tint.value.length()>daylight);
  assert.deepEqual(seeds.array,snapshot);
  assert.equal(seeds.version,0);
});
