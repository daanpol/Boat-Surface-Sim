import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Box3,Raycaster,Vector3} from 'three';
import {makeClassic} from '../src/fleet-classic.js';

test('Classic outfits leave a closed displacement shell and fit the reflection budget',()=>{
  for(const id of ['warpath','aquarama','sport','offshore']){
    const {boat}=makeClassic(id);
    const shell=new Box3().setFromArray(boat.triangles);
    assert.ok(Math.abs(shell.max.x-shell.min.x-boat.beam)<.001,id+' beam');
    assert.ok(Math.abs(shell.max.z-shell.min.z-boat.length)<.001,id+' length');
    assert.equal(shell.min.y,0);
    // Opposite edges must cancel. Upholstery, lettering and hardware
    // are intentionally excluded from the hydrodynamic surface.
    const border=new Set();
    for(let i=0;i<boat.triangles.length;i+=9){
      const p=[0,3,6].map(k=>boat.triangles.slice(i+k,i+k+3).join(','));
      for(let j=0;j<3;j++){
        const a=p[j],b=p[(j+1)%3];
        if(!border.delete(b+' '+a))border.add(a+' '+b);
      }
    }
    assert.equal(border.size,0,id+' displacement surface must be watertight');

    let opaque=0;
    const finishes=new Set(),materials=new Set();
    for(const o of boat.group.children){
      const {geometry:g,material:m}=o;
      const {position,normal}=g.attributes;
      assert.equal(normal.count,position.count);
      assert.ok(position.array.every(Number.isFinite)&&normal.array.every(Number.isFinite),id);
      assert.notEqual(position.array.buffer,boat.triangles.buffer);
      if(!m.transparent)opaque+=(g.index?.count??position.count)/3;
      materials.add(m);
      finishes.add(m.userData.surface);
    }
    for(const surface of ['leather','glass','chrome','alloy','paint',id==='aquarama'?'mahogany':'carbon']){
      assert.ok(finishes.has(surface),id+' missing '+surface);
    }
    assert.ok(opaque<150000,id+' triangle count');
    assert.ok(boat.group.children.length<=30,id+' draw calls');
    if(id==='aquarama'){
      // The lacquered stern extends across the centreline. A fan
      // triangulated from the deck used to draw an antifouling wedge.
      for(const x of [-.17,.17]){
        const ray=new Raycaster(new Vector3(x,.779,boat.length/2+.1),new Vector3(0,0,-1),.099,.101);
        const first=ray.intersectObject(boat.group)[0];
        assert.equal(first?.object.material.userData.surface,'mahogany');
      }
    }
    for(const mesh of boat.group.children)mesh.geometry.dispose();
    for(const material of materials)material.dispose();
  }
});
