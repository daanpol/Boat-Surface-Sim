import test from 'node:test';
import assert from 'node:assert/strict';
import {Document} from '@gltf-transform/core';
import sharp from 'sharp';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {makeIO,overBudget,packGlb} from '../tools/pack-glb.mjs';

// A gently curved panel, 10 m long, like the side of a hull.
const shape=(u,v)=>[1.2+.08*Math.sin(3*u)+.1*v*v,v*.9,(u-.5)*10];
function panel(doc,buffer,nu=60,nv=12){
  const list=(type,array)=>doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const P=[],N=[],A=[],B=[],C=[],I=[];
  for(let j=0;j<=nv;j++)for(let i=0;i<=nu;i++){
    const u=i/nu,v=j/nv,h=1e-4,p=shape(u,v),a=shape(u+h,v),b=shape(u,v+h);
    const du=a.map((x,k)=>x-p[k]),dv=b.map((x,k)=>x-p[k]);
    const n=[du[1]*dv[2]-du[2]*dv[1],du[2]*dv[0]-du[0]*dv[2],du[0]*dv[1]-du[1]*dv[0]],l=Math.hypot(...n);
    P.push(...p);N.push(...n.map(x=>x/l));A.push(p[2],p[1]);B.push(u,v);C.push(1,.5,.25,.75);
    if(i<nu&&j<nv){const at=j*(nu+1)+i;I.push(at,at+1,at+nu+2,at,at+nu+2,at+nu+1)}
  }
  return doc.createPrimitive().setIndices(list('SCALAR',Uint32Array.from(I)))
    .setAttribute('POSITION',list('VEC3',Float32Array.from(P))).setAttribute('NORMAL',list('VEC3',Float32Array.from(N)))
    .setAttribute('TEXCOORD_0',list('VEC2',Float32Array.from(A))).setAttribute('TEXCOORD_1',list('VEC2',Float32Array.from(B)))
    .setAttribute('COLOR_0',list('VEC4',Float32Array.from(C)));
}

async function boat(paint=()=>{}){
  const doc=new Document(),buffer=doc.createBuffer(),io=await makeIO();
  const material=doc.createMaterial('paint_livery').setRoughnessFactor(.2);
  await paint(doc,material);
  const root=doc.createNode('cat').setExtras({id:'cat',length:10.3632,beam:3.048});
  const hull=doc.createNode('hull').setExtras({lods:[.35,.08],role:'skin'})
    .setMesh(doc.createMesh('hull').addPrimitive(panel(doc,buffer).setMaterial(material)));
  const wheel=doc.createNode('Steering').setTranslation([-.38,1.28,.78]).setRotation([-.17364818,0,0,.98480775])
    .setMesh(doc.createMesh('rim').addPrimitive(panel(doc,buffer,8,4).setMaterial(material)));
  const knob=doc.createNode('knob').setTranslation([0,.22,.001]);
  const needle=doc.createNode('needle.003').setExtras({node_name:'needle',unit:'rpm'});
  root.addChild(hull).addChild(wheel).addChild(needle);
  wheel.addChild(knob);
  doc.createScene('Scene').addChild(root);
  return Buffer.from(await io.writeBinary(doc));
}

const load=async bytes=>(await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')).scene;

test('a packed boat loads in the simulator with its pivots, names and extras untouched',async()=>{
  const raw=await boat(),{bytes}=await packGlb(raw),scene=await load(bytes);
  assert.ok(bytes.length<raw.length*.45,`${bytes.length} of ${raw.length} bytes`);
  const wheel=scene.getObjectByName('Steering'),knob=scene.getObjectByName('knob');
  assert.deepEqual(wheel.position.toArray(),[-.38,1.28,.78]);
  assert.deepEqual(wheel.scale.toArray(),[1,1,1]);
  assert.ok(Math.abs(wheel.quaternion.x+.17364818)<1e-7);
  assert.equal(knob.parent,wheel);
  assert.deepEqual(knob.position.toArray(),[0,.22,.001]);
  assert.deepEqual([...Object.entries(scene.getObjectByName('cat').userData)].filter(([k])=>k!=='name'),
    [['id','cat'],['length',10.3632],['beam',3.048]]);
  const needle=scene.getObjectByName('needle');
  assert.equal(needle.userData.unit,'rpm');
  assert.equal(needle.userData.node_name,undefined);
  assert.equal(scene.getObjectByName('hull').userData.role,'skin');
});

test('positions stay within a tenth of a millimetre and normals within a tenth of a degree',async()=>{
  const {bytes}=await packGlb(await boat()),{geometry}=(await load(bytes)).getObjectByName('hull');
  const {position,normal,uv,uv1,color}=geometry.attributes;
  assert.ok(position.count>=700);
  for(let i=0;i<position.count;i++){
    // The panel is a function of the two metric UVs, so each vertex can be checked on its own.
    const u=uv.getX(i)/10+.5,v=uv.getY(i)/.9,p=shape(u,v);
    assert.ok(Math.hypot(position.getX(i)-p[0],position.getY(i)-p[1],position.getZ(i)-p[2])<1e-4);
    assert.ok(Math.abs(uv1.getX(i)-u)<3e-5&&Math.abs(uv1.getY(i)-v)<9e-5);
    const h=1e-4,a=shape(u+h,v),b=shape(u,v+h),du=a.map((x,k)=>x-p[k]),dv=b.map((x,k)=>x-p[k]);
    const n=[du[1]*dv[2]-du[2]*dv[1],du[2]*dv[0]-du[0]*dv[2],du[0]*dv[1]-du[1]*dv[0]],l=Math.hypot(...n);
    const m=[normal.getX(i),normal.getY(i),normal.getZ(i)],s=Math.hypot(...m);
    const turn=Math.acos(Math.min(1,(n[0]*m[0]+n[1]*m[1]+n[2]*m[2])/l/s))*180/Math.PI;
    assert.ok(turn<.1,`normal ${i} is ${turn} degrees off`);
  }
  assert.equal(color.itemSize,4);
  assert.ok(Math.abs(color.getW(0)-.75)<.003);
});

test('levels of detail are siblings that share the vertices of the full mesh',async()=>{
  const {bytes,report}=await packGlb(await boat()),scene=await load(bytes);
  const [near,far,farther]=['hull','hull_LOD1','hull_LOD2'].map(n=>scene.getObjectByName(n));
  assert.equal(far.parent,near.parent);
  assert.equal(far.material,near.material);
  assert.equal(far.geometry.attributes.position,near.geometry.attributes.position);
  const count=o=>o.geometry.index.count/near.geometry.index.count;
  assert.ok(count(far)>.2&&count(far)<.42,'35 % level has '+count(far));
  assert.ok(count(farther)>.03&&count(farther)<.12,'8 % level has '+count(farther));
  assert.equal(report.triangles[0],1440+64);
  assert.deepEqual(overBudget(report,{maxTris:2000,maxKb:100}),[]);
  assert.equal(overBudget(report,{maxTris:1000,maxKb:1}).length,2);
});

test('textures become WebP and keep their texture coordinates',async()=>{
  const png=await sharp({create:{width:256,height:128,channels:3,background:'#b9c0c8'}}).png().toBuffer();
  const raw=await boat((doc,material)=>{
    material.setBaseColorTexture(doc.createTexture('livery').setImage(png).setMimeType('image/png'));
    material.getBaseColorTextureInfo().setTexCoord(1);
  });
  const {bytes,report}=await packGlb(raw,{maxTexture:128});
  assert.deepEqual(report.images.map(({name,width,height,format})=>[name,width,height,format]),[['livery',128,64,'webp']]);
  const material=(await (await makeIO()).readBinary(bytes)).getRoot().listMaterials()[0];
  assert.equal(material.getBaseColorTextureInfo().getTexCoord(),1);
  const {data}=await sharp(material.getBaseColorTexture().getImage()).raw().toBuffer({resolveWithObject:true});
  assert.ok(Math.abs(data[0]-0xb9)<4&&Math.abs(data[2]-0xc8)<4);
});

test('packing a packed file again changes nothing that can be seen',async()=>{
  const once=await packGlb(await boat()),twice=await packGlb(once.bytes);
  assert.deepEqual(twice.report.triangles,once.report.triangles);
  assert.deepEqual(twice.report.nodes.map(n=>n.path),once.report.nodes.map(n=>n.path));
});

test('every level of detail keeps its own triangles',async()=>{
  // Sum of the triangle areas: the full mesh must not lose or borrow any.
  const area=mesh=>{
    const p=mesh.geometry.attributes.position,index=mesh.geometry.index,at=i=>[p.getX(i),p.getY(i),p.getZ(i)];
    let sum=0;
    for(let i=0;i<index.count;i+=3){
      const [a,b,c]=[0,1,2].map(k=>at(index.getX(i+k))),u=b.map((v,k)=>v-a[k]),v=c.map((w,k)=>w-a[k]);
      sum+=.5*Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]);
    }
    return sum;
  };
  const raw=await load(await boat()),packed=await load((await packGlb(await boat())).bytes);
  const full=area(raw.getObjectByName('hull'));
  for(const name of ['hull','hull_LOD1','hull_LOD2']){
    const got=area(packed.getObjectByName(name));
    assert.ok(Math.abs(got/full-1)<.02,`${name} covers ${(100*got/full).toFixed(1)} % of the hull`);
  }
});
