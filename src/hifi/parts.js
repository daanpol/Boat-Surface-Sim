// Turn a loaded glTF scene into few draw calls. Everything with one material
// under one pivot becomes one mesh, and its levels of detail become ranges of
// one index list, so a pass picks a level by moving the draw range. Pivots,
// empties and named moving parts keep their own nodes.
import {BufferAttribute,BufferGeometry,Group,Matrix3,Mesh,Quaternion,Vector3} from 'three';
import {orientPane} from './glass.js';

export const nodeName=node=>String(node.userData?.name??node.name??'');
const levelOf=name=>{const m=/^(.*)_LOD([12])$/.exec(name);return m?[m[1],+m[2]]:[name,0]};
// Parts that move, glow or are looked up by name. All others melt together.
const single=/^(proxy|glass|lamp|screen|needle|card|lens|mirror|canard|rear_wing|skid_fin|flap|gate|disc|prop|wiper|knob|grip|foot|pedal|rotor)(_|$|\d)/i;

const primitives=node=>node.isMesh?[node]:node.children.filter(c=>c.isMesh&&c.userData.name===undefined);
const childNodes=node=>node.children.filter(c=>!c.isMesh||c.userData.name!==undefined);

// ---- vertex streams ---------------------------------------------------------

const streams={
  position:{size:3,Type:Float32Array},normal:{size:4,Type:Int16Array,unit:32767},
  uv:{size:2,Type:Float32Array},uv1:{size:2,Type:Uint16Array,unit:65535},color:{size:4,Type:Uint8Array,unit:255}
};
const axes=['getX','getY','getZ','getW'];

// uv0 may be stored as fractions of a box, see design/materials.md.
function readStream(name,attribute,from,out,at,uvScale){
  const {size,unit=1}=streams[name],n=Math.min(attribute.itemSize,name==='normal'?3:size);
  for(let k=0;k<n;k++){
    const get=axes[k];
    const add=name==='uv'&&uvScale?uvScale[k]:0,gain=(name==='uv'&&uvScale?uvScale[k+2]:1)*unit;
    for(let i=0,o=at*size+k;i<from;i++,o+=size)out[o]=attribute[get](i)*gain+add;
  }
  if(name==='color'&&n<4)for(let i=0,o=at*4+3;i<from;i++,o+=4)out[o]=255;
}

// items: [{geometries:[level0,level1,level2], matrix, uv0}] -> {geometry, levels, triangles}
export function mergeLevels(items){
  const has=name=>items.some(item=>item.geometries[0].attributes[name]);
  const names=Object.keys(streams).filter(n=>n==='position'||n==='normal'||has(n));
  // A level that shares the vertices of the level above costs only indices.
  const blocks=[],plan=items.map(item=>item.geometries.map(g=>{
    if(!g)return null;
    let block=blocks.find(b=>b.item===item&&b.source.attributes.position===g.attributes.position);
    if(!block)blocks.push(block={item,source:g,count:g.attributes.position.count,at:0});
    return {block,index:g.index,count:g.index?g.index.count:g.attributes.position.count};
  }));
  let total=0;
  for(const b of blocks){b.at=total;total+=b.count}
  const geometry=new BufferGeometry();
  for(const name of names){
    const {size,Type,unit}=streams[name],data=new Type(total*size);
    if(name==='color')data.fill(255);
    for(const b of blocks){
      const a=b.source.attributes[name];
      if(a)readStream(name,a,b.count,data,b.at,b.item.uv0);
      else if(name==='normal'&&!b.source.attributes.normal)throw Error('A part has no normals');
    }
    geometry.setAttribute(name,new BufferAttribute(data,size,!!unit));
  }
  const p=new Vector3(),turn=new Matrix3();
  for(const {item,at,count} of blocks){
    if(!item.matrix)continue;
    const {position,normal}=geometry.attributes;
    turn.getNormalMatrix(item.matrix);
    for(let i=at;i<at+count;i++){
      p.fromBufferAttribute(position,i).applyMatrix4(item.matrix);position.setXYZ(i,p.x,p.y,p.z);
      p.fromBufferAttribute(normal,i).applyMatrix3(turn).normalize();normal.setXYZ(i,p.x,p.y,p.z);
    }
  }
  // A part without its own coarse level is drawn as it is.
  const pick=(levels,i)=>levels[i]??levels[i-1]??levels[0];
  const lists=[0,1,2].map(i=>plan.map(levels=>pick(levels,i)));
  const same=(a,b)=>a.every((x,i)=>x===b[i]);
  const levels=[];
  let length=0;
  lists.forEach((list,i)=>{
    if(i&&same(list,lists[i-1])){levels.push(levels[i-1]);return}
    const count=list.reduce((n,l)=>n+l.count,0);
    levels.push({start:length,count,list});length+=count;
  });
  const index=new (total>65535?Uint32Array:Uint16Array)(length);
  let o=0;
  for(const {list} of new Set(levels))for(const {block,index:from,count} of list)
    for(let i=0;i<count;i++)index[o++]=block.at+(from?from.getX(i):i);
  geometry.setIndex(new BufferAttribute(index,1));
  geometry.setDrawRange(0,levels[0].count);
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  return {geometry,levels:levels.map(({start,count})=>({start,count})),triangles:levels[0].count/3};
}

// ---- the tree ---------------------------------------------------------------

const unit=new Vector3(1,1,1),noTurn=new Quaternion();
// Matrix of a part that is baked into its pivot's batch, null when it sits there already.
function placement(node){
  if(!node.position.lengthSq()&&node.quaternion.equals(noTurn)&&node.scale.equals(unit))return null;
  node.updateMatrix();
  return node.matrix.clone();
}

// Describes a scene once. instantiate() can then build any number of boats
// that share the geometry.
export function describe(root){
  const read=node=>{
    const out={name:nodeName(node),extras:{...node.userData},position:node.position.clone(),quaternion:node.quaternion.clone(),scale:node.scale.clone(),children:[],meshes:[]};
    const groups=new Map();
    const collect=(from,matrix)=>{
      // Siblings of one base name are the levels of one part.
      const parts=new Map();
      for(const child of from){
        const [base,level]=levelOf(nodeName(child));
        if(!parts.has(base))parts.set(base,[]);
        parts.get(base)[level]=child;
      }
      for(const [base,levels] of parts){
        const first=levels[0]??levels[1]??levels[2];
        if(single.test(base)||childNodes(first).length||!primitives(first).length||Object.keys(first.userData).some(k=>k!=='name'&&k!=='uv0'&&k!=='lod_distance')){
          const child=read(first);
          child.name=base;
          if(levels.filter(Boolean).length>1)child.meshes=batch(levels,null);
          out.children.push(child);
        }else for(const [key,item] of levelItems(levels,placement(first))){
          if(!groups.has(key))groups.set(key,{material:item.material,items:[]});
          groups.get(key).items.push(item);
        }
      }
    };
    collect(childNodes(node));
    for(const [key,item] of levelItems([node],null)){
      if(!groups.has(key))groups.set(key,{material:item.material,items:[]});
      groups.get(key).items.push(item);
    }
    out.meshes.push(...finish(groups));
    return out;
  };
  // One entry per material: the same primitive in up to three levels.
  function levelItems(levels,matrix){
    const found=new Map();
    levels.forEach((node,i)=>{
      if(!node)return;
      for(const mesh of primitives(node)){
        const key=mesh.material?.name||'plastic';
        if(!found.has(key))found.set(key,{material:mesh.material,geometries:[null,null,null],matrix,uv0:mesh.userData.uv0??node.userData.uv0});
        const item=found.get(key);
        if(item.geometries[i])throw Error('Two primitives with material '+key+' in '+nodeName(node));
        item.geometries[i]=mesh.geometry;
      }
    });
    for(const item of found.values())item.geometries[0]??=item.geometries[1]??item.geometries[2];
    return found;
  }
  const finish=groups=>[...groups].map(([name,{material,items}])=>{
    const part={name,material,...mergeLevels(items)};
    if(/^glass/.test(name))orientPane(part.geometry);
    return part;
  });
  const batch=levels=>{
    const groups=new Map();
    for(const [key,item] of levelItems(levels,null))groups.set(key,{material:item.material,items:[item]});
    return finish(groups);
  };
  return read(root);
}

// Shared buffers live until the last boat that uses them is released. The
// application disposes every geometry and texture of a boat exactly once.
export function share(resource){
  if(!resource)return resource;
  if(resource.keelUsers===undefined){
    resource.keelUsers=0;
    const free=resource.dispose.bind(resource);
    resource.dispose=()=>{if(--resource.keelUsers<=0){resource.keelUsers=0;free()}};
  }
  resource.keelUsers++;
  return resource;
}

// make(part, node) returns the material of this boat, or null to leave it out.
export function instantiate(tree,make,nodes=new Map()){
  const build=item=>{
    const group=new Group();
    group.name=item.name;
    group.userData={...item.extras};
    group.position.copy(item.position);group.quaternion.copy(item.quaternion);group.scale.copy(item.scale);
    if(!nodes.has(item.name))nodes.set(item.name,[]);
    nodes.get(item.name).push(group);
    for(const part of item.meshes){
      const material=make(part,item);
      if(!material)continue;
      const mesh=new Mesh(share(part.geometry),material);
      mesh.name=item.name+' · '+part.name;
      mesh.levels=part.levels;
      mesh.castShadow=!material.transparent;
      mesh.receiveShadow=true;
      group.add(mesh);
    }
    for(const child of item.children)group.add(build(child));
    return group;
  };
  return build(tree);
}

export const countTriangles=tree=>tree.meshes.reduce((n,m)=>n+m.triangles,0)+tree.children.reduce((n,c)=>n+countTriangles(c),0);
