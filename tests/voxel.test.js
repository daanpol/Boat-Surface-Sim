import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Group, Mesh, MeshStandardMaterial, InstancedMesh, Matrix4, Color, Vector3,
  PlaneGeometry, BoxGeometry, Float32BufferAttribute, LinearFilter,
  LinearMipmapLinearFilter
} from 'three';
import {voxelHull} from '../src/voxel.js';
import {makeVessel} from '../src/vessel.js';

function occupied({texture}, read) {
  const {width:w,height:h,data}=texture.image;
  let count=0;
  for(let i=0;i<data.length;i+=4)if(data[i+3]){
    const cell=i/4;
    read?.(cell%w, Math.floor(cell/w)%h, Math.floor(cell/(w*h)), data.subarray(i,i+4));
    count++;
  }
  return count;
}
function bake(t,group){
  const v=voxelHull(group);
  t.after(()=>v.texture.dispose());
  return v;
}

test('Aster lighting volume is bounded, isotropic, mipmapped and surrounded by empty texels',t=>{
  const {group}=makeVessel();
  const v=bake(t,group);
  const {texture,cell,size}=v;
  const {width:w,height:h,depth:d,data}=texture.image;
  assert.ok(texture.isData3DTexture && texture.generateMipmaps);
  assert.equal(texture.magFilter,LinearFilter);
  assert.equal(texture.minFilter,LinearMipmapLinearFilter);
  assert.ok(data instanceof Uint8Array);
  assert.ok(d>=160 && d<=192 && data.byteLength<4e6);
  assert.deepEqual(size.toArray(),[w*cell,h*cell,d*cell]);
  assert.ok(occupied(v,(x,y,z,rgba)=>{
    assert.ok(x>=4 && x<w-4 && y>=4 && y<h-4 && z>=4 && z<d-4);
    assert.equal(rgba[3],255);
  })>30000);
  for(let i=0;i<data.length;i+=4)if(!data[i+3])assert.equal(data[i]+data[i+1]+data[i+2],0);
});

test('Static indexed faces use nested transforms in hull space and leave the cabin interior open',t=>{
  const scene=new Group(),hull=new Group(),part=new Group();
  scene.add(hull);hull.add(part);
  hull.position.set(45,76,-200);scene.rotation.x=.9;hull.rotation.z=1.16;
  const mesh=new Mesh(new BoxGeometry(10,2,4),new MeshStandardMaterial({color:new Color(.8,.4,.2)}));
  mesh.position.x=2;
  part.add(mesh);
  part.rotation.y=Math.PI/2;
  part.scale.set(-1,1,1);
  part.position.set(3,2,-1);
  const volume=bake(t,hull);
  const mid=volume.origin.clone().addScaledVector(volume.size,.5);
  assert.ok(mid.distanceTo(new Vector3(3,2,1))<1e-8);
  const faces=new Set();
  const count=occupied(volume,(x,y,z,rgba)=>{
    const surface=[x,y,z].map((c,i)=>(c+.5)*volume.cell-volume.size.getComponent(i)/2);
    const axis=surface.findIndex((a,i)=>Math.abs(Math.abs(a)-[2,1,5][i])<=volume.cell*.53);
    assert.ok(axis>=0);
    faces.add(axis+':'+Math.sign(surface[axis]));
    assert.deepEqual([...rgba],[204,102,51,255]);
  });
  assert.equal(faces.size,6);
  assert.ok(count>0.95*136/volume.cell**2);
});

test('Group selection, transparency, draw ranges and vertex paint control participating surfaces',t=>{
  const hull=new Group(),g=new PlaneGeometry(4,2);
  g.setAttribute('color',new Float32BufferAttribute([1,1,1,0,1,1,0,1,1,0,1,1],3));
  g.addGroup(0,3,0);
  g.addGroup(3,3,1);
  const clear=new MeshStandardMaterial({opacity:.5,transparent:true});
  const green=new MeshStandardMaterial({vertexColors:true,color:new Color(1,.5,0)});
  const mesh=new Mesh(g,[clear,green]);
  const hidden=new Mesh(new BoxGeometry(50,50,50),green);
  hidden.visible=false;
  hull.add(mesh,hidden);
  const a=bake(t,hull);
  assert.ok(occupied(a,(_x,_y,_z,rgba)=>{
    assert.deepEqual([...rgba],[0,128,0,255]);
  })>5000);
  assert.ok(a.size.x<5 && a.size.z<.5);
  g.setDrawRange(0,3);
  const blank=bake(t,hull);
  assert.equal(occupied(blank),0);
  assert.ok(Number.isFinite(blank.origin.length()) && blank.cell>0);
});

test('Instance transforms and base colour combine linearly across overlapping panels',t=>{
  const hull=new Group();
  const mesh=new InstancedMesh(new PlaneGeometry(2,1),new MeshStandardMaterial({color:0xffffff}),3);
  hull.add(mesh);
  for(let i=0;i<3;i++){
    mesh.setMatrixAt(i,new Matrix4().makeTranslation(i===2?3:-3,0,0));
    mesh.setColorAt(i,new Color([0xff0000,0x0000ff,0x00ff00][i]));
  }
  const v=bake(t,hull);
  const samples=[0,0];
  occupied(v,(x,y,z,rgba)=>{
    const right=x>=v.texture.image.width/2;
    samples[Number(right)]++;
    if(right)assert.deepEqual([...rgba],[0,255,0,255]);
    else assert.ok(rgba[0]>=127&&rgba[0]<=128&&rgba[2]>=127&&rgba[2]<=128&&rgba[1]===0);
  });
  assert.ok(Math.min(...samples)>500);
});
