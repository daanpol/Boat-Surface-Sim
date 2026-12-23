import test from 'node:test';
import assert from 'node:assert/strict';
import {place} from '../src/ui/mark.js';
const view={w:1920,h:1080,u:10,skyline:430};
const at=(x,y,z,side=0)=>({x,y,z,side});
test('a mark in view stands on its buoys, whatever the height of the horizon',()=>{
  for(const y of [85,326,700]){
    const p=place({left:at(334,y,300),right:at(1126,y,300),middle:at(730,y,300),side:-1},view);
    assert.equal(p.off,false);
    assert.deepEqual([p.x0,p.x1,p.x],[334,1126,730]);
    assert.ok(p.top>=100&&p.y>60,'never above the picture, at '+y);
  }
});
test('a far mark carries its plate above the beam',()=>{
  const p=place({left:at(940,330,2000),right:at(980,330,2000),middle:at(960,330,2000),side:0},view);
  assert.ok(p.y<p.top);
});
test('out of view the plate goes to the nearer edge and points there',()=>{
  const right=place({left:at(2500,400,200),right:at(2900,400,200),middle:at(2700,400,200),side:40},view);
  assert.deepEqual([right.off,right.turn],[true,0]);assert.ok(right.x>1700&&right.x<1920);
  const behind=place({left:at(0,0,-50),right:at(0,0,-50),middle:at(800,2000,-50),side:-3},view);
  assert.deepEqual([behind.off,behind.turn],[true,180]);assert.ok(behind.x<200&&behind.y>250&&behind.y<830);
});
test('between the buoys the beam spans the picture and the plate stays inside',()=>{
  const p=place({left:at(-900,900,12),right:at(2600,900,12),middle:at(700,880,14),side:-1},view);
  assert.equal(p.off,false);assert.ok(p.x>120&&p.x<1800&&p.top<=648);
});
