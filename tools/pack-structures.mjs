// Parts of the structures kit: a raw GLB in, one compact file for the engine out.
//
//   node tools/pack-structures.mjs raw.glb assets/structures/boats.bin [--max-kb 520]
//   node tools/pack-structures.mjs --report assets/structures/boats.bin
//
// The engine draws all parts from one buffer with one material, so the file is
// one vertex stream, one index list and a table of parts. The table of a GLB
// (accessors, primitives, materials) would weigh more than the triangles.
//
// A node <name> is a part. Siblings <name>_LOD1 and _LOD2 are its hand made
// levels. The extra lods: [.3,.06] asks for levels made here from the full mesh.
// All other extras go into the table. Layout and decoder: src/world/structures/kit-file.js.
import {NodeIO} from '@gltf-transform/core';
import {MeshoptEncoder,MeshoptSimplifier} from 'meshoptimizer';
import fs from 'node:fs/promises';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {STRIDE,POSITION_STEP,UV_STEP,encodeNormal,decodeKit} from '../src/world/structures/kit-file.js';

const LEVEL=/^(.*)_LOD(\d)$/;

// ---- reading ------------------------------------------------------------------

// All primitives of a node as one mesh with a material number per vertex.
function meshOf(node,materials){
  const out={position:[],normal:[],uv:[],colour:[],material:[],index:[]},v=[];
  for(const prim of node.getMesh()?.listPrimitives()??[]){
    const m=prim.getMaterial(),name=m?.getName()??'plain',base=out.position.length/3;
    if(!materials.has(name))materials.set(name,{id:materials.size,
      row:[name,...(m?.getBaseColorFactor().slice(0,3)??[1,1,1]).map(x=>+x.toFixed(4)),+(m?.getRoughnessFactor()??.6).toFixed(3),+(m?.getMetallicFactor()??0).toFixed(3)]});
    const {id}=materials.get(name);
    const [P,N,T,C]=['POSITION','NORMAL','TEXCOORD_0','COLOR_0'].map(s=>prim.getAttribute(s));
    if(!N||!T)throw Error(`${node.getName()}: ${name} needs normals and UV0`);
    for(let i=0;i<P.getCount();i++){
      out.position.push(...P.getElement(i,v).slice(0,3));
      out.normal.push(...N.getElement(i,v).slice(0,3));
      out.uv.push(...T.getElement(i,v).slice(0,2));
      const c=C?.getElement(i,v)??[1,1,1,1];
      out.colour.push(c[0],c[1],c[2],c[3]??1);
      out.material.push(id);
    }
    const list=prim.getIndices().getArray();
    for(const i of list)out.index.push(base+i);
  }
  return out;
}

// ---- levels of detail -----------------------------------------------------------

// Position decides, a turned normal or another colour counts as a small distance.
function simplify(mesh,share){
  const n=mesh.position.length/3,positions=new Float32Array(mesh.position),indices=new Uint32Array(mesh.index);
  const attributes=new Float32Array(n*7);
  for(let i=0;i<n;i++){
    attributes.set(mesh.normal.slice(i*3,i*3+3),i*7);
    attributes.set(mesh.colour.slice(i*4,i*4+3),i*7+3);
    attributes[i*7+6]=mesh.material[i];
  }
  const size=MeshoptSimplifier.getScale(positions,3)||1,turn=.05/size,paint=.12/size;
  const target=Math.max(4,Math.round(indices.length/3*share))*3;
  const attempt=flags=>MeshoptSimplifier.simplifyWithAttributes(indices,positions,3,attributes,7,
    [turn,turn,turn,paint,paint,paint,paint*4],null,target,1,flags)[0];
  let out=attempt(share<.2?['Permissive','Prune']:['Prune']);
  // Many loose boxes, a house or a railing: let seams open before anything is thrown away.
  if(out.length>target*1.4)out=attempt(['Permissive','Prune']);
  if(out.length>target*(share<.2?1.8:3))[out]=MeshoptSimplifier.simplifySloppy(indices,positions,3,null,target,1);
  return [...out];
}

// ---- packing --------------------------------------------------------------------

function bounds(positions){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  positions.forEach((v,i)=>{lo[i%3]=Math.min(lo[i%3],v);hi[i%3]=Math.max(hi[i%3],v)});
  return {lo,hi};
}

// Vertices of one mesh in drawing order, quantised. Several index lists may share them.
function vertices(mesh,lists,step,origin){
  const all=Uint32Array.from(lists.flat());
  const [remap,count]=MeshoptEncoder.reorderMesh(all,true,false);
  let far=0;
  for(const v of mesh.uv)far=Math.max(far,Math.abs(v));
  const uvStep=Math.max(UV_STEP,far/32000);
  const bytes=new Uint8Array(count*STRIDE),view=new DataView(bytes.buffer),oct=[0,0];
  remap.forEach((to,i)=>{
    if(to===0xffffffff)return;
    const at=to*STRIDE;
    for(let k=0;k<3;k++)view.setInt16(at+k*2,Math.round((mesh.position[i*3+k]-origin[k])/step),true);
    bytes[at+6]=mesh.material[i];
    encodeNormal(mesh.normal[i*3],mesh.normal[i*3+1],mesh.normal[i*3+2],oct);
    view.setInt16(at+8,oct[0],true);view.setInt16(at+10,oct[1],true);
    view.setInt16(at+12,Math.round(mesh.uv[i*2]/uvStep),true);
    view.setInt16(at+14,Math.round(mesh.uv[i*2+1]/uvStep),true);
    for(let k=0;k<3;k++)bytes[at+16+k]=Math.round(255*Math.sqrt(Math.min(1,Math.max(0,mesh.colour[i*4+k]))));
    bytes[at+19]=Math.round(255*Math.min(1,Math.max(0,mesh.colour[i*4+3])));
  });
  let from=0;
  const indices=lists.map(l=>[...all.subarray(from,from+=l.length)]);
  return {bytes,count,indices,uvStep};
}

const nice=v=>+v.toPrecision(6);
function parsed(extras){
  const out={};
  for(const [k,v] of Object.entries(extras)){
    if(typeof v==='string'&&/^[[{]/.test(v))try{out[k]=JSON.parse(v);continue}catch{}
    out[k]=v;
  }
  return out;
}

export async function packStructures(glb){
  await Promise.all([MeshoptEncoder.ready,MeshoptSimplifier.ready]);
  const doc=await new NodeIO().readBinary(glb),materials=new Map(),parts=new Map();
  for(const node of doc.getRoot().listNodes()){
    if(!node.getMesh())continue;
    const [,base,level]=LEVEL.exec(node.getName())??[,node.getName(),0];
    if(!parts.has(base))parts.set(base,{levels:[]});
    const part=parts.get(base);
    part.levels[+level]=meshOf(node,materials);
    if(!+level)part.extras=parsed(node.getExtras());
  }
  const blobs=[],index=[],table=[];
  let vertexCount=0;
  for(const [name,{levels,extras={}}] of parts){
    if(!levels[0])throw Error('Level without its part: '+name);
    const {lods,...rest}=extras,{lo,hi}=bounds(levels[0].position);
    const origin=lo.map((v,i)=>(v+hi[i])/2),extent=Math.max(...hi.map((v,i)=>v-lo[i]));
    const step=Math.max(POSITION_STEP,extent/64000);
    const rows=[];
    const put=(mesh,lists)=>{
      const v=vertices(mesh,lists,step,origin);
      for(const list of v.indices){
        rows.push([vertexCount,v.count,index.length,list.length,nice(v.uvStep)]);
        index.push(...list);
      }
      blobs.push(v.bytes);vertexCount+=v.count;
    };
    if(lods)put(levels[0],[levels[0].index,...lods.map(s=>simplify(levels[0],s))]);
    else for(const mesh of levels)if(mesh)put(mesh,[mesh.index]);
    const c=origin,r=Math.max(...Array.from({length:levels[0].position.length/3},(_,i)=>
      Math.hypot(...c.map((v,k)=>levels[0].position[i*3+k]-v))));
    table.push({name,levels:rows,step:nice(step),origin:origin.map(v=>+v.toFixed(4)),radius:+r.toFixed(3),
      ...(Object.keys(rest).length?{extras:rest}:{})});
  }
  if(materials.size>255)throw Error('More than 255 materials in one package');
  const stream=Buffer.concat(blobs),triangles=Uint32Array.from(index);
  const packed=[MeshoptEncoder.encodeVertexBufferLevel(new Uint8Array(stream),vertexCount,STRIDE,3,0),
    MeshoptEncoder.encodeIndexBuffer(new Uint8Array(triangles.buffer),triangles.length,4)];
  const head=Buffer.from(JSON.stringify({version:1,vertices:vertexCount,indices:triangles.length,
    bytes:packed.map(p=>p.length),materials:[...materials.values()].map(m=>m.row),parts:table}));
  const size=Buffer.alloc(8);
  size.write('KST1',0,'latin1');size.writeUInt32LE(head.length,4);
  return gzipSync(Buffer.concat([size,head,...packed]),{level:9});
}

// ---- report ----------------------------------------------------------------------

export async function printReport(bytes,title=''){
  const kit=await decodeKit(bytes),kb=n=>(n/1024).toFixed(0)+' kB';
  const count=i=>kit.parts.reduce((n,p)=>n+(p.levels[i]?.count??0)/3,0);
  console.log(`${title} ${kb(bytes.length)}, ${kit.parts.length} parts, triangles ${[0,1,2].map(count).join(' / ')}, ${kit.vertexCount} vertices, ${kit.materials.length} materials`);
  for(const p of kit.parts)console.log(`  ${p.name.padEnd(30)} ${p.levels.map(l=>l.count/3).join(' / ').padEnd(22)} r ${p.radius}  ${Object.keys(p.extras??{}).join(' ')}`);
  return {bytes:bytes.length,parts:kit.parts.length,triangles:[0,1,2].map(count)};
}

async function main(){
  const files=[],options={};
  for(let i=2;i<process.argv.length;i++){
    const a=process.argv[i];
    if(!a.startsWith('--'))files.push(a);
    else if(a==='--report')options.report=true;
    else if(a==='--max-kb')options.maxKb=+process.argv[++i];
    else throw Error('Unknown option '+a);
  }
  const [input,output]=files;
  if(!input||!output&&!options.report)throw Error('Usage: node tools/pack-structures.mjs raw.glb out.bin [--max-kb n]');
  let bytes=await fs.readFile(input);
  if(output){
    bytes=await packStructures(bytes);
    await fs.mkdir(path.dirname(path.resolve(output)),{recursive:true});
    await fs.writeFile(output,bytes);
  }
  const r=await printReport(bytes,output??input);
  console.log('PACK_RESULT '+JSON.stringify(r));
  if(options.maxKb&&bytes.length>options.maxKb*1024){
    console.error(`Over budget: ${(bytes.length/1024).toFixed(0)} kB is more than ${options.maxKb} kB`);process.exitCode=1;
  }
}
if(import.meta.url===pathToFileURL(process.argv[1]??'').href)await main();
