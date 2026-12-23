// The last step of every model: a raw GLB in, a small GLB for the simulator out.
//
//   node tools/pack-glb.mjs raw.glb assets/fleet/cat.glb [options]
//   node tools/pack-glb.mjs --report assets/fleet/cat.glb
//
//   --error 0.05        largest position error in millimetres
//   --colour 86         WebP quality of base colour and emission
//   --data 92           WebP quality of occlusion, roughness and metalness
//   --normal 94         WebP quality of normal maps
//   --max-texture 4096  larger images are scaled down
//   --max-kb 1600       fail above this size
//   --max-tris 60000    fail above this number of triangles in the nearest level
//
// What it does: remove duplicates, weld equal vertices, build levels of detail,
// order triangles and vertices for the graphics card, compress with meshopt and
// write textures as WebP. What it never touches: node transforms, the hierarchy,
// empties, node names and extras, apart from the two requests below.
//
// Positions and metric UVs stay floating point (meshopt's exponential filter),
// so no quantisation transform moves into the nodes and pivots stay exact.
//
// Two extras are requests to this tool and are removed again:
//   lods: [0.35,0.08]     the node gets the siblings <name>_LOD1 and <name>_LOD2
//                         with that share of the triangles. They use the vertices
//                         of the full mesh, so they cost little more than an index list.
//   node_name: "needle"   the final name, for names that Blender cannot use twice.
import {NodeIO,PropertyType} from '@gltf-transform/core';
import {ALL_EXTENSIONS,EXTTextureWebP} from '@gltf-transform/extensions';
import {dedup,listTextureSlots,prune,weld} from '@gltf-transform/functions';
import {MeshoptDecoder,MeshoptEncoder,MeshoptSimplifier} from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const PACK_DEFAULTS={error:.05,colour:86,data:92,normal:94,maxTexture:4096};
const MESHOPT='EXT_meshopt_compression';
const ARRAYS={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array};
const READERS={5120:'getInt8',5121:'getUint8',5122:'getInt16',5123:'getUint16',5125:'getUint32',5126:'getFloat32'};
const TOP={5120:127,5121:255,5122:32767,5123:65535};
const WIDTH={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16};
// Reflections on a fair hull show steps of a quarter of a degree in a normal.
const GLOSSY=/^(paint|gelcoat|glass|mahogany|carbon)(_|$)/;

export async function makeIO(){
  await Promise.all([MeshoptDecoder.ready,MeshoptEncoder.ready,MeshoptSimplifier.ready]);
  return new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({'meshopt.decoder':MeshoptDecoder,'meshopt.encoder':MeshoptEncoder});
}

// ---- textures ---------------------------------------------------------------

function textureQuality(slots,options){
  if(slots.some(s=>/normal/i.test(s)))return options.normal;
  return slots.some(s=>/baseColor|emissive|sheenColor|specularColor|diffuse/i.test(s))?options.colour:options.data;
}

async function packTextures(doc,options){
  for(const texture of doc.getRoot().listTextures()){
    const image=texture.getImage();
    if(!image)continue;
    const {width,height,format}=await sharp(image).metadata();
    const large=Math.max(width,height)>options.maxTexture;
    if(format==='webp'&&!large)continue; // already lossy, a second pass only hurts
    let job=sharp(image);
    if(large)job=job.resize({width:options.maxTexture,height:options.maxTexture,fit:'inside',kernel:'lanczos3'});
    const quality=textureQuality(listTextureSlots(texture),options);
    texture.setImage(await job.webp({quality,effort:6,smartSubsample:true}).toBuffer()).setMimeType('image/webp');
  }
  if(doc.getRoot().listTextures().some(t=>t.getMimeType()==='image/webp'))
    doc.createExtension(EXTTextureWebP).setRequired(true);
}

// ---- names and levels of detail ---------------------------------------------

// Take a request out of the extras of a node.
function request(node,key){
  const {[key]:value,...extras}=node.getExtras();
  if(value!==undefined)node.setExtras(extras);
  return value;
}

function simplifyPrimitive(doc,prim,share){
  const indices=new Uint32Array(prim.getIndices().getArray());
  const positions=new Float32Array(prim.getAttribute('POSITION').getArray());
  const count=positions.length/3,normals=prim.getAttribute('NORMAL'),n=[];
  const attributes=new Float32Array(count*3);
  if(normals)for(let i=0;i<count;i++){normals.getElement(i,n);attributes.set(n,i*3)}
  const target=Math.max(3,Math.round(indices.length*share/3)*3);
  // A turn of the normal by one radian weighs like 40 mm of distance.
  const turn=.04/(MeshoptSimplifier.getScale(positions,3)||1);
  let [out]=MeshoptSimplifier.simplifyWithAttributes(indices,positions,3,attributes,3,
    [turn,turn,turn],null,target,1,share<.2?['Permissive']:[]);
  // Many small separate parts cannot shrink edge by edge. Drop the tiny ones.
  if(out.length>target*1.6)[out]=MeshoptSimplifier.simplifySloppy(indices,positions,3,null,target,1);
  if(!out.length)return null;
  return prim.clone().setIndices(doc.createAccessor().setType('SCALAR').setArray(out).setBuffer(prim.getIndices().getBuffer()));
}

function simplifyMesh(doc,mesh,share,name){
  const out=doc.createMesh(name);
  for(const prim of mesh.listPrimitives()){
    const simple=simplifyPrimitive(doc,prim,share);
    if(simple)out.addPrimitive(simple);
  }
  return out;
}

function addLevels(doc){
  const root=doc.getRoot(),parents=new Map(),made=new Map();
  for(const p of [...root.listScenes(),...root.listNodes()])for(const child of p.listChildren())parents.set(child,p);
  for(const node of root.listNodes()){
    const lods=request(node,'lods'),mesh=node.getMesh();
    if(!lods)continue;
    if(!mesh)throw Error('Levels of detail asked for '+node.getName()+', which has no mesh');
    lods.forEach((share,i)=>{
      const name=node.getName()+'_LOD'+(i+1);
      if(!made.has(mesh))made.set(mesh,[]);
      made.get(mesh)[i]??=simplifyMesh(doc,mesh,share,name);
      parents.get(node).addChild(doc.createNode(name).setMesh(made.get(mesh)[i]).setMatrix(node.getMatrix()));
    });
  }
}

// ---- vertex streams ---------------------------------------------------------

// Mantissa bits that keep every value of a stream within the error.
export function floatBits(values,error){
  let largest=0;
  for(const v of values)largest=Math.max(largest,Math.abs(v));
  const step=2**Math.floor(Math.log2(2*error));
  return Math.min(24,Math.max(8,Math.ceil(Math.log2(largest/step+1))+1));
}

const bytesOf=array=>new Uint8Array(array.buffer,array.byteOffset,array.byteLength);

function widen(values,from,to,fill){
  if(from===to)return values;
  const out=new values.constructor(values.length/from*to).fill(fill);
  for(let i=0,o=0;i<values.length;i+=from,o+=to)for(let k=0;k<from;k++)out[o+k]=values[i+k];
  return out;
}

const float=(values,width,error)=>({componentType:5126,stride:width*4,filter:'EXPONENTIAL',
  bytes:MeshoptEncoder.encodeFilterExp(values,values.length/width,width*4,floatBits(values,error),'SharedComponent')});

// Eight bit streams are widened to four values: the codec works in words, and
// a colour without alpha becomes opaque.
function unorm(values,width,Type){
  const top=Type===Uint8Array?255:65535,slots=Type===Uint8Array?4:2;
  const out=Type.from(widen(values,width,slots,1),v=>Math.round(Math.min(1,Math.max(0,v))*top));
  return {componentType:Type===Uint8Array?5121:5123,normalized:true,stride:slots*Type.BYTES_PER_ELEMENT,
    bytes:bytesOf(out),...slots===4&&{type:'VEC4'}};
}

const octahedral=(values,width,bits)=>({componentType:5122,normalized:true,stride:8,filter:'OCTAHEDRAL',
  bytes:MeshoptEncoder.encodeFilterOct(widen(values,width,4,1),values.length/width,8,bits)});

function joints(values){
  const Type=values.every(v=>v<256)?Uint8Array:Uint16Array;
  return {componentType:Type===Uint8Array?5121:5123,stride:4*Type.BYTES_PER_ELEMENT,bytes:bytesOf(Type.from(values))};
}

const inUnit=values=>values.every(v=>v>-1e-4&&v<1.0001);

// One decision per vertex attribute: how exact, and which filter.
function encodeAttribute(semantic,values,width,material,options){
  if(semantic==='POSITION')return float(values,width,options.error/1000);
  if(semantic==='NORMAL'||semantic==='TANGENT')return octahedral(values,width,GLOSSY.test(material)?12:10);
  if(semantic.startsWith('TEXCOORD_'))return inUnit(values)?unorm(values,2,Uint16Array):float(values,2,5e-5);
  if(/^(COLOR|WEIGHTS)_/.test(semantic))return unorm(values,width,Uint8Array);
  if(semantic.startsWith('JOINTS_'))return joints(values);
  return float(values,width,1e-5);
}

// Triangles in the order the vertex cache likes, with the old vertex numbers.
function cacheOrder(indices){
  const sorted=Uint32Array.from(indices),[remap,unique]=MeshoptEncoder.reorderMesh(sorted,true,false),old=new Uint32Array(unique);
  remap.forEach((to,from)=>{if(to!==0xffffffff)old[to]=from});
  return sorted.map(i=>old[i]);
}

// Rewrites the binary part of a plain GLB with compressed, shared buffer views.
class Packer{
  constructor(json,bin,options){
    Object.assign(this,{json,bin,options,data:new DataView(bin.buffer,bin.byteOffset,bin.byteLength)});
    this.source={accessors:json.accessors??[],views:json.bufferViews??[]};
    this.accessors=[];this.groups=new Map();this.kept=new Map();this.done=new Map();
  }
  layout(index){
    const a=this.source.accessors[index],width=WIDTH[a.type],size=ARRAYS[a.componentType].BYTES_PER_ELEMENT;
    if(a.sparse||a.bufferView===undefined)throw Error('Sparse and empty accessors are not supported');
    const view=this.source.views[a.bufferView];
    return {a,width,size,stride:view.byteStride||width*size,at:(view.byteOffset||0)+(a.byteOffset||0)};
  }
  // Tightly packed numbers. Normalised integers become floats.
  read(index){
    const {a,width,size,stride,at}=this.layout(index);
    const real=a.normalized||a.componentType===5126,get=READERS[a.componentType],top=a.normalized?TOP[a.componentType]:1;
    const values=new (real?Float32Array:Uint32Array)(a.count*width);
    for(let i=0;i<a.count;i++)for(let k=0;k<width;k++)values[i*width+k]=this.data[get](at+i*stride+k*size,true)/top;
    return {values,width,type:a.type};
  }
  // Streams of one kind share a buffer view. That saves JSON and a decoder call each.
  add(mode,{type,bytes,...part},count,accessor,target){
    const key=[mode,part.filter,part.stride,part.componentType,target].join();
    if(!this.groups.has(key))this.groups.set(key,{mode,filter:part.filter,stride:part.stride,target,parts:[],count:0});
    const group=this.groups.get(key);
    this.accessors.push({...accessor,...type&&{type},bufferView:[...this.groups.keys()].indexOf(key),
      byteOffset:group.count*part.stride,componentType:part.componentType,...part.normalized&&{normalized:true},count});
    group.parts.push(bytes);group.count+=count;
    return this.accessors.length-1;
  }
  // Data of skins, animations and instances is kept bit for bit.
  keep(index){
    if(index===undefined||this.kept.has(index))return this.kept.get(index);
    const {a,width,size,stride:from,at}=this.layout(index),bytes=width*size,stride=Math.ceil(bytes/4)*4;
    const out=new Uint8Array(a.count*stride);
    for(let i=0;i<a.count;i++)out.set(this.bin.subarray(at+i*from,at+i*from+bytes),i*stride);
    const {bufferView,byteOffset,...rest}=a;
    this.kept.set(index,this.add('ATTRIBUTES',{componentType:a.componentType,normalized:a.normalized,stride,bytes:out},a.count,rest));
    return this.kept.get(index);
  }
  // Primitives that use the same vertices (levels of detail) are ordered together.
  vertexSet(prims){
    const [first]=prims,material=this.json.materials?.[first.material]?.name??'';
    // Triangles are sorted within their own level. Sorting all levels as one
    // list would mix them. The vertices are numbered once, for all levels.
    const lists=prims.map(p=>cacheOrder(this.read(p.indices).values)),all=Uint32Array.from(lists.flatMap(l=>[...l]));
    const [remap,unique]=MeshoptEncoder.reorderMesh(all,false,false);
    const reorder=(values,width)=>{
      const out=new values.constructor(unique*width);
      remap.forEach((to,i)=>{if(to!==0xffffffff)for(let k=0;k<width;k++)out[to*width+k]=values[i*width+k]});
      return out;
    };
    const cost=(mode,part,count)=>MeshoptEncoder.encodeGltfBuffer(part.bytes,count,part.stride,mode).length;
    let bytes=0;
    const streams=(attributes,encode)=>Object.fromEntries(Object.entries(attributes).map(([semantic,index])=>{
      const {values,width,type}=this.read(index),moved=reorder(values,width),part=encode(semantic,moved,width);
      bytes+=cost('ATTRIBUTES',part,unique);
      return [semantic,this.add('ATTRIBUTES',part,unique,{type,...semantic==='POSITION'&&bounds(moved)},34962)];
    }));
    const attributes=streams(first.attributes,(s,v,w)=>encodeAttribute(s,v,w,material,this.options));
    const targets=first.targets?.map(t=>streams(t,(s,v,w)=>float(v,w,s==='POSITION'?this.options.error/1000:1e-3)));
    let at=0;
    prims.forEach((p,i)=>{
      const Type=unique<65536?Uint16Array:Uint32Array,list=Type.from(all.subarray(at,at+=lists[i].length));
      const part={componentType:Type===Uint16Array?5123:5125,stride:Type.BYTES_PER_ELEMENT,bytes:bytesOf(list)};
      const size=cost('TRIANGLES',part,list.length)+(i?0:bytes);
      this.done.set(p,{size,packed:{...p,attributes,...targets&&{targets},
        indices:this.add('TRIANGLES',part,list.length,{type:'SCALAR'},34963)}});
    });
  }
  // Returns the compressed size of every mesh.
  run(){
    const {meshes=[],skins=[],animations=[],nodes=[]}=this.json,sets=new Map();
    for(const mesh of meshes)for(const p of mesh.primitives){
      if((p.mode??4)!==4||p.indices===undefined)throw Error('Only indexed triangles are supported ('+mesh.name+')');
      const key=JSON.stringify([p.attributes,p.targets??0]);
      if(!sets.has(key))sets.set(key,[]);
      sets.get(key).push(p);
    }
    for(const prims of sets.values())this.vertexSet(prims);
    const sizes=meshes.map(mesh=>mesh.primitives.reduce((n,p)=>n+this.done.get(p).size,0));
    for(const mesh of meshes)mesh.primitives=mesh.primitives.map(p=>this.done.get(p).packed);
    for(const skin of skins)skin.inverseBindMatrices=this.keep(skin.inverseBindMatrices);
    for(const clip of animations)for(const s of clip.samplers){s.input=this.keep(s.input);s.output=this.keep(s.output)}
    for(const {extensions} of nodes){
      const many=extensions?.EXT_mesh_gpu_instancing?.attributes??{};
      for(const k of Object.keys(many))many[k]=this.keep(many[k]);
    }
    return sizes;
  }
  finish(){
    const {json}=this,chunks=[];
    let at=0,plain=0;
    const push=bytes=>{
      const start=at,pad=(4-bytes.length%4)%4;
      chunks.push(bytes,new Uint8Array(pad));at+=bytes.length+pad;
      return start;
    };
    const views=[...this.groups.values()].map(({mode,filter,stride,target,parts,count})=>{
      const bytes=MeshoptEncoder.encodeGltfBuffer(Buffer.concat(parts),count,stride,mode);
      const view={buffer:1,byteOffset:plain,byteLength:count*stride,...mode==='ATTRIBUTES'&&target&&{byteStride:stride},...target&&{target},
        extensions:{[MESHOPT]:{buffer:0,byteOffset:push(bytes),byteLength:bytes.length,byteStride:stride,count,mode,...filter&&{filter}}}};
      plain+=Math.ceil(count*stride/4)*4;
      return view;
    });
    for(const image of json.images??[]){
      const {byteOffset=0,byteLength}=this.source.views[image.bufferView];
      image.bufferView=views.push({buffer:0,byteOffset:push(this.bin.subarray(byteOffset,byteOffset+byteLength)),byteLength})-1;
    }
    json.accessors=this.accessors;json.bufferViews=views;
    json.buffers=[{byteLength:at}];
    if(plain){
      json.buffers.push({byteLength:plain,extensions:{[MESHOPT]:{fallback:true}}});
      for(const list of ['extensionsUsed','extensionsRequired'])
        json[list]=[...new Set([...json[list]??[],MESHOPT,'KHR_mesh_quantization'])];
    }
    return joinGlb(json,Buffer.concat(chunks));
  }
}

function bounds(positions){
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  positions.forEach((v,i)=>{min[i%3]=Math.min(min[i%3],v);max[i%3]=Math.max(max[i%3],v)});
  return {min,max};
}

// ---- the GLB container ------------------------------------------------------

export function joinGlb(json,bin){
  const text=Buffer.from(JSON.stringify(json)),pad=(4-text.length%4)%4;
  const out=Buffer.alloc(28+text.length+pad,32);
  out.write('glTF',0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length+bin.length,8);
  out.writeUInt32LE(text.length+pad,12);out.write('JSON',16);text.copy(out,20);
  out.writeUInt32LE(bin.length,out.length-8);out.write('BIN\0',out.length-4,'latin1');
  return Buffer.concat([out,bin]);
}

export function splitGlb(bytes){
  if(bytes.toString('latin1',0,4)!=='glTF')throw Error('Not a GLB file');
  const end=20+bytes.readUInt32LE(12),json=JSON.parse(bytes.toString('utf8',20,end));
  return {json,bin:end<bytes.length?Uint8Array.from(bytes.subarray(end+8,end+8+bytes.readUInt32LE(end))):new Uint8Array(0)};
}

// ---- report -----------------------------------------------------------------

const triangles=(json,mesh)=>mesh.primitives.reduce((n,p)=>
  n+json.accessors[p.indices??p.attributes.POSITION].count/3,0);

function nodeRows(json,sizes){
  const rows=[];
  const walk=(index,parent)=>{
    const node=json.nodes[index],where=(parent?parent+'/':'')+node.name,mesh=json.meshes?.[node.mesh];
    rows.push({path:where,name:node.name,...mesh&&{triangles:triangles(json,mesh),draws:mesh.primitives.length,
      bytes:sizes?.[node.mesh],materials:mesh.primitives.map(p=>json.materials?.[p.material]?.name)},
      ...node.extras&&{extras:node.extras}});
    for(const child of node.children??[])walk(child,where);
  };
  for(const index of json.scenes?.[json.scene??0]?.nodes??[])walk(index,'');
  return rows;
}

export async function report(bytes,sizes){
  const {json,bin}=splitGlb(bytes),nodes=nodeRows(json,sizes),images=[];
  for(const {name,bufferView} of json.images??[]){
    const {byteOffset=0,byteLength}=json.bufferViews[bufferView];
    const {width,height,format}=await sharp(bin.subarray(byteOffset,byteOffset+byteLength)).metadata();
    images.push({name,width,height,format,bytes:byteLength});
  }
  const level=row=>+(/_LOD(\d)$/.exec(row.name)?.[1]??0);
  const total=(n,key)=>nodes.filter(r=>level(r)===n).reduce((t,r)=>t+(r[key]??0),0);
  return {bytes:bytes.length,json:JSON.stringify(json).length,nodes,images,
    triangles:[0,1,2].map(n=>total(n,'triangles')),draws:total(0,'draws')};
}

const kb=n=>(n/1024).toFixed(0)+' kB';

export function printReport(r,title=''){
  console.log(`${title} ${kb(r.bytes)}, triangles ${r.triangles.filter((n,i)=>!i||n).join(' / ')}, draw calls ${r.draws}`);
  for(const n of r.nodes){
    const mesh=n.triangles===undefined?'':n.triangles+' tri'+(n.bytes===undefined?'':kb(n.bytes).padStart(9));
    console.log(`  ${n.path.padEnd(34)} ${mesh.padStart(22)}  ${[...new Set(n.materials??[])].join(' ')}${n.extras?'  '+JSON.stringify(n.extras):''}`);
  }
  for(const i of r.images)console.log(`  image ${(i.name??'').padEnd(28)} ${i.width}x${i.height} ${i.format} ${kb(i.bytes)}`);
}

export function overBudget(r,{maxKb=Infinity,maxTris=Infinity}){
  const problems=[];
  if(r.bytes>maxKb*1024)problems.push(`${kb(r.bytes)} is more than ${maxKb} kB`);
  if(r.triangles[0]>maxTris)problems.push(`${r.triangles[0]} triangles are more than ${maxTris}`);
  return problems;
}

// ---- the whole job ----------------------------------------------------------

export async function packGlb(input,options={}){
  options={...PACK_DEFAULTS,...options};
  const io=await makeIO(),doc=await io.readBinary(input),root=doc.getRoot();
  root.listExtensionsUsed().find(e=>e.extensionName===MESHOPT)?.dispose(); // packing a packed file again
  for(const node of root.listNodes())node.setName(request(node,'node_name')??node.getName());
  await doc.transform(
    dedup({keepUniqueNames:true,propertyTypes:[PropertyType.ACCESSOR,PropertyType.MESH,PropertyType.TEXTURE,PropertyType.MATERIAL]}),
    weld());
  addLevels(doc);
  // Empties are pivots and anchors. UV0 is for detail maps this file does not know.
  await doc.transform(prune({keepLeaves:true,keepAttributes:true,keepIndices:true,keepSolidTextures:true}));
  await packTextures(doc,options);
  const {json,bin}=splitGlb(Buffer.from(await io.writeBinary(doc)));
  const packer=new Packer(json,bin,options),sizes=packer.run(),bytes=packer.finish();
  return {bytes,report:await report(bytes,sizes)};
}

function parse(argv){
  const files=[],options={};
  for(let i=0;i<argv.length;i++){
    if(!argv[i].startsWith('--')){files.push(argv[i]);continue}
    const key=argv[i].slice(2).replace(/-(\w)/g,(_,c)=>c.toUpperCase());
    options[key]=key==='report'||+argv[++i];
    if(Number.isNaN(options[key]))throw Error('Expected a number after --'+key);
  }
  return {files,options};
}

async function main(){
  const {files:[input,output],options}=parse(process.argv.slice(2));
  if(!input||(!output&&!options.report))throw Error('Usage: node tools/pack-glb.mjs in.glb out.glb [options]');
  const source=await fs.readFile(input);
  let r=await report(source);
  if(output){
    const packed=await packGlb(source,options);
    r=packed.report;
    await fs.mkdir(path.dirname(path.resolve(output)),{recursive:true});
    await fs.writeFile(output,packed.bytes);
  }
  printReport(r,output??input);
  console.log('PACK_RESULT '+JSON.stringify({bytes:r.bytes,triangles:r.triangles,draws:r.draws}));
  for(const p of overBudget(r,options)){console.error('Over budget: '+p);process.exitCode=1}
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href)await main();
