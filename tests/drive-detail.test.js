import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Group,Quaternion,Vector3} from 'three';
import {Drives,makeDrive} from '../src/drives.js';

const boat={length:10,beam:3.5,mass:7500,designDraft:.54};
const sea={bedHeight:()=>-10,sample(x,z,p){p.h=p.vx=p.vy=p.vz=0;return p}};
function rig(t,...types){
  const drives=new Drives(new Group());
  const body={pos:new Vector3(),v:new Vector3(),cg:new Vector3(),
    omega:new Vector3(),q:new Quaternion(),rho:1025};
  drives.rebuild(types.map(type=>makeDrive(type,boat)),boat);
  t.after(()=>drives.dispose());
  return {drives,pose(input={}){drives.update(0,body,sea,input)}};
}

test('Finished hardware has finite geometry, bounded draw cost and true rotor radii',t=>{
  const radii={mercury:.194,stern:.194,shaft:.194,arneson:.225,electric:.168};
  const {drives,pose}=rig(t,...Object.keys(radii),'jet','ducktail');
  pose({trim:18,steer:.6,bucket:.4});
  for(const {root,rotor} of drives.units){
    let triangles=0,batches=0;
    root.traverse(n=>{
      if(!n.isMesh)return;
      const {normal,position}=n.geometry.attributes;
      assert.ok(position.array.every(Number.isFinite));
      assert.ok(normal.array.every(Number.isFinite));
      for(let i=0;i<normal.count;i++){
        assert.ok(Math.abs(normal.getX(i)**2+normal.getY(i)**2+normal.getZ(i)**2-1)<.001);
      }
      triangles+=position.count/3;batches++;
    });
    assert.ok(triangles>0&&triangles<=12000,root.name+' exceeds triangle budget');
    assert.ok(batches<=28,root.name+' exceeds draw budget');
    if(!rotor)continue;
    let r=0;
    rotor.traverse(n=>{
      if(!n.isMesh)return;
      const p=n.geometry.attributes.position;
      for(let i=0;i<p.count;i++)r=Math.max(r,Math.hypot(p.getX(i),p.getY(i)));
    });
    assert.ok(Math.abs(r-radii[root.name])<1e-6);
  }
});

test('Mirrored outboards share static buffers but can display different shaft ratings',t=>{
  const {drives,pose}=rig(t,'mercury','mercury');
  const [a,b]=drives.units;
  const shared=a.rotor.children[0].geometry;
  assert.equal(shared,b.rotor.children[0].geometry);
  assert.notEqual(a.rotor,b.rotor);
  const rating=g=>g.hood.getObjectByName('Shaft rating');
  const face=rating(a).geometry,other=rating(b).geometry;
  assert.notEqual(face,other);
  const text=face.attributes.position.array.slice();
  drives.items[0].hp=450;
  pose();
  assert.ok(a.hood.scale.y>b.hood.scale.y);
  assert.notDeepEqual(text,face.attributes.position.array);
  assert.deepEqual(text,other.attributes.position.array);
  const version=face.attributes.position.version;
  pose();
  assert.equal(version,face.attributes.position.version);
  drives.items[0].hp=0;
  pose();
  assert.equal(rating(a).visible,false);
  assert.equal(rating(b).visible,true);
  let releases=0;
  shared.addEventListener('dispose',()=>releases++);
  drives.rebuild([],boat);
  assert.equal(releases,1);
});

test('Telescopic pistons stay pinned between the transom and the moving casting',t=>{
  const {drives,pose}=rig(t,'stern','arneson','ducktail','mercury','stern');
  for(const d of drives.items)d.steer=65;
  for(const trim of [-20,0,45])for(const steer of [-1,0,1]){
    for(const d of drives.items)d.trim=trim;
    pose({steer});
    for(const {joint,cylinders} of drives.units){
      assert.ok(cylinders.length>=2);
      for(const {rod,sleeve,end,mount} of cylinders){
        const point=y=>new Vector3(0,y*rod.scale.y,0).applyQuaternion(rod.quaternion).add(rod.position);
        assert.ok(point(-.5).distanceTo(mount)<1e-8);
        const eye=end.clone().applyQuaternion(joint.quaternion).add(joint.position);
        assert.ok(point(.5).distanceTo(eye)<1e-8);
        assert.ok(sleeve.quaternion.equals(rod.quaternion));
        assert.ok(sleeve.position.equals(mount));
        for(const mesh of sleeve.children){
          mesh.geometry.computeBoundingBox();
          assert.ok(mesh.geometry.boundingBox.max.y<rod.scale.y);
        }
      }
    }
  }
});
