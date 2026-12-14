import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group,
  InstancedMesh, Matrix4, Mesh, SphereGeometry
} from 'three';
import {meshOptions,prepareModel,readModel,solidProperties} from '../src/import.js';

function close(value, expected, tolerance=1e-5) {
  assert.ok(Math.abs(value-expected)<tolerance, value+' differs from '+expected);
}

function box(size=[3,2,12]) {
  return new Mesh(new BoxGeometry(...size));
}

test('nested transforms, named pressure shell and visible appendages remain aligned',()=>{
  const cad=new Group(), assembly=new Group();
  const hull=box([12000,3000,2000]), cabin=box([4000,2300,1600]);
  hull.name='Exterior'; cabin.name='Cabin';
  cabin.position.z=1800;
  assembly.add(hull,cabin);
  assembly.position.set(2000,1100,800);
  cad.add(assembly);
  assert.deepEqual(meshOptions(cad),[{id:'0',name:'Exterior',triangles:12},{id:'1',name:'Cabin',triangles:12}]);
  const m=prepareModel(cad,{up:'+Z',forward:'X',scale:.001,mesh:'0'});
  close(m.volume,72);
  close(m.centroid[1],1);
  close(m.length,12); close(m.beam,3); close(m.height,2);
  assert.equal(m.closed,true); assert.equal(m.approximate,false);
  const bounds=new Box3().setFromObject(m.group);
  close(bounds.min.y,0); close(bounds.max.y,3.6);
  assert.equal(assembly.parent,cad);
});

test('each disconnected volume has outward winding, including mirrored instances',()=>{
  const inst=new InstancedMesh(new BoxGeometry(1,2,12),undefined,2);
  inst.setMatrixAt(0,new Matrix4().makeTranslation(-1,0,0));
  inst.setMatrixAt(1,new Matrix4().makeScale(-1,1,1).setPosition(1,0,0));
  const m=prepareModel(inst);
  close(m.volume,48); close(m.centroid[0],0); close(m.beam,3);
  assert.ok(m.warnings.some(w=>w.includes('Multiple')));
  for(let i=0;i<2;i++) close(solidProperties(m.triangles.subarray(108*i,108*(i+1))).volume,24);
});

test('inconsistently wound OBJ tetrahedron is repaired and integrated',async ()=>{
  const file=new File(['o Hull\nv 0 0 0\nv 4 0 0\nv 0 3 0\nv 0 0 8\nf 1 2 3\nf 2 4 3\nf 4 1 3\nf 1 2 4\n'],'Hull.OBJ');
  const raw=await readModel([file]);
  const m=prepareModel(raw.group,{mode:'exact'});
  assert.equal(m.closed,true);
  close(m.volume,16); close(m.centroid[0],-1); close(m.centroid[1],.75); close(m.centroid[2],-2);
});

test('auto mode caps an open barge, exact mode reports the gap',()=>{
  const geometry=new BoxGeometry(3,2,12).toNonIndexed(), p=geometry.getAttribute('position');
  const arr=[];
  for(let i=0;i<p.count;i++) if (i<12 || i>=18) arr.push(p.getX(i),p.getY(i),p.getZ(i));
  const raw=new Mesh(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(arr,3)));
  const m=prepareModel(raw);
  assert.equal(m.closed,false); assert.equal(m.approximate,true);
  close(m.volume,72); close(m.centroid[1],1);
  assert.throws(()=>prepareModel(raw,{mode:'exact'}),/watertight/);
  const sealed=new Mesh(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(m.triangles,3)));
  assert.equal(prepareModel(sealed,{mode:'exact'}).closed,true);
});

test('dense model retains full render geometry and uses a bounded pressure shell',()=>{
  const raw=new Mesh(new SphereGeometry(2,80,40));
  const m=prepareModel(raw);
  assert.equal(m.approximate,true);
  assert.ok(m.sourceCount>4000 && m.triangles.length/9<4000);
  assert.equal(meshOptions(m.group)[0].triangles,m.sourceCount);
  close(m.volume,4*Math.PI*8/3,.5);
  close(m.centroid[1],2,.005);
});

test('invalid inputs are rejected before reaching the solver',async ()=>{
  assert.throws(()=>prepareModel(box(),{forward:'-Y'}),/axes/);
  assert.throws(()=>prepareModel(box(),{scale:-1}),/positive/);
  assert.throws(()=>prepareModel(box([1,1,0])),/dimensions/);
  await assert.rejects(readModel([new File([], 'test.pdf')]),/supported/);
  await assert.rejects(readModel([new File([], 'one.stl'),new File([], 'two.stl')]),/one vessel/);
});

test('Open CASCADE reads and scales STEP from its packaged test corpus',async ()=>{
  const f=new URL('../node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp',import.meta.url);
  const raw=await readModel([new File([await readFile(f)],'cube.step')]);
  const m=prepareModel(raw.group,raw);
  close(m.beam,.3); close(m.height,.3); close(m.length,.3);
  close(m.volume,.027); assert.equal(m.closed,true);
});

test('local glTF binary sidecars work and missing paths never trigger remote fetches',async ()=>{
  globalThis.ProgressEvent ??= class extends Event { constructor(type,init) { super(type); Object.assign(this,init); } };
  const points=new Float32Array(box().geometry.toNonIndexed().attributes.position.array);
  const data={
    asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],
    buffers:[{uri:'parts/hull%20data.bin',byteLength:points.byteLength}],
    bufferViews:[{buffer:0,byteLength:points.byteLength}],
    accessors:[{bufferView:0,componentType:5126,count:36,type:'VEC3',min:[-1.5,-1,-6],max:[1.5,1,6]}]
  };
  const manifest=()=>new File([JSON.stringify(data)],'boat.gltf');
  const gltf=await readModel([manifest(),new File([points],'hull data.bin')]);
  close(prepareModel(gltf.group).volume,72);
  data.buffers[0].uri='https://invalid.invalid/sidecar.bin';
  await assert.rejects(readModel([manifest()]),/companion file/);
});
