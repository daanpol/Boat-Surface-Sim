import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Euler,Quaternion,Vector3} from 'three';
import {DryInterior} from '../src/dry-interior.js';
import {fleetGeometry} from '../src/fleet-geometry.js';
import {designs} from '../src/fleet.js';

test('Stock cabin sections follow the Blender helms through roll, pitch and reloading',()=>{
  const dry=new DryInterior(),origin=new Vector3(110,-4,-327);
  const q=new Quaternion().setFromEuler(new Euler(.34,-1.23,.73));
  for(const id of ['aster',...designs.map(([id])=>id)]){
    const boat=id==='aster'?{isAster:true}:{fleetId:id};
    const payload=readFileSync(new URL('../models/'+id+'.gz',import.meta.url));
    const {info}=fleetGeometry(payload);
    const eye=new Vector3().fromArray(info.eye);
    const exposed=id==='pwc';
    dry.update(boat,new Vector3(),new Quaternion());
    assert.equal(dry.contains(eye),!exposed,id);
    dry.update(boat,origin,q);
    assert.equal(dry.contains(eye),false,id+' old pose');
    for(const dy of [-.06,0,.06]){
      const head=eye.clone().add(new Vector3(0,dy,0)).applyQuaternion(q).add(origin);
      assert.equal(dry.contains(head),!exposed,id+' moving helm');
    }
    for(const offset of [[3,0,0],[0,2,0],[0,0,-12],[0,0,12]]){
      const outside=eye.clone().add(new Vector3(...offset)).applyQuaternion(q).add(origin);
      assert.equal(dry.contains(outside),false,id+' outside');
    }
  }
  dry.update({source:'custom'},origin,q);
  assert.equal(dry.uniforms.dryCount.value,0);
  assert.equal(dry.contains(new Vector3(0,1,-.5).applyQuaternion(q).add(origin)),false);
});

test('Leave tunnel water, open decks and the outside of a tapered bow visible',()=>{
  const dry=new DryInterior(),here=new Vector3(),q=new Quaternion();
  const inside=(x,y,z)=>dry.contains(new Vector3(x,y,z));
  for(const [fleetId,z] of [['cat',1],['unlimited',-2],['f1',-.5]]){
    dry.update({fleetId},here,q);
    assert.equal(inside(0,.3,z),false,fleetId);
    assert.equal(inside(0,1,z),true,fleetId);
  }
  dry.update({isAster:true},here,q);
  assert.ok(inside(.4,1.52,-4));
  assert.ok(!inside(1.2,1.52,-4));
  assert.ok(!inside(.4,2.4,-4));
  assert.ok(inside(.4,2.4,1));
  assert.ok(dry.uniforms.dryRoof.value<0);
  dry.update({fleetId:'b24'},here,q);
  assert.ok(inside(.4,1.1,1.24));
  assert.ok(!inside(.8,1.1,1.24));
  assert.ok(dry.uniforms.dryRoof.value>=dry.uniforms.dryBounds.value.w);
});
