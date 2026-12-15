import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Box3,Vector2} from 'three';
import {makeRace} from '../src/fleet-race.js';
import {paintWord} from '../src/race-graphics.js';

test('Racing meshes retain the designed shell and fit the water reflection budget',()=>{
  for(const id of ['unlimited','f1','pwc','cat']){
    const {boat}=makeRace(id);
    const shell=new Box3().setFromArray(boat.triangles);
    assert.ok(Math.abs(shell.max.x-shell.min.x-boat.beam)<1e-5,id+' beam');
    assert.ok(Math.abs(shell.max.z-shell.min.z-boat.length)<1e-5,id+' length');
    assert.ok(Math.abs(shell.min.y)<1e-5,id+' keel datum');
    const finishes=new Set(),materials=new Set();
    let opaque=0,batches=0;
    boat.group.traverse(o=>{
      if(!o.isMesh)return;
      const g=o.geometry,{position,normal}=g.attributes;
      assert.ok(position.array.every(Number.isFinite)&&normal.array.every(Number.isFinite),id);
      assert.equal(normal.count,position.count);
      assert.notEqual(position.array.buffer,boat.triangles.buffer);
      if(o.castShadow&&!o.material.transparent)opaque+=(g.index?.count??position.count)/3;
      finishes.add(o.material.userData.surface);materials.add(o.material);batches++;
      g.dispose();
    });
    for(const material of materials)material.dispose();
    for(const trim of ['carbon','paint','alloy','chrome','leather','rubber']){
      assert.ok(finishes.has(trim),id+' missing '+trim);
    }
    assert.ok(opaque>0&&opaque<=160000,id+' must support triangle reflections');
    assert.ok(batches<40,id+' must batch repeated hardware');
  }
});

test('Curved racing graphics preserve the open centres of the letters',()=>{
  const geometry=[];
  paintWord({quad(m,a,b,c){geometry.push([a,b,c])}},null,'O',
    (x,y)=>new Vector2(7*(x+.5),9*(y+.5)),0);
  let area=0;
  for(const [a,b,c] of geometry){
    const signed=b.clone().sub(a).cross(c.clone().sub(a));
    assert.ok(signed>0);
    area+=.5*signed;
  }
  // 7 x 9, four chamfered corners and a 3 x 5 aperture.
  assert.ok(Math.abs(area-(63-2-15))<1e-6);
});
