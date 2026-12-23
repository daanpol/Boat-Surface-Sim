// Offline, cosine-weighted contact occlusion from the actual exported
// triangles. The viewer only interpolates a normalized byte per vertex.
// Run from the repository root after changing any fleet mesh.
import * as T from 'three';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {fleetGeometry} from '../src/fleet-geometry.js';
import {buildShadowTree} from '../src/ray-shadows.js';

const radius=.19, bias=.0025;
const hemisphere=Array.from({length:64},(_,i)=>{
  const angle=i*2.399963229728653,r=Math.sqrt((i+.5)/64);
  return [r*Math.cos(angle),r*Math.sin(angle),Math.sqrt(1-r*r)];
});

function distance(tree,o,d){
  const a=tree.map.image.data,limit=tree.texels*4;
  const ix=1/(d.x||1e-12),iy=1/(d.y||1e-12),iz=1/(d.z||1e-12);
  let nearest=radius;
  for(let i=0;i<limit;){
    const end=4*a[i+7];
    const x=(a[i]-o.x)*ix,X=(a[i+4]-o.x)*ix,y=(a[i+1]-o.y)*iy,Y=(a[i+5]-o.y)*iy,
      z=(a[i+2]-o.z)*iz,Z=(a[i+6]-o.z)*iz;
    if(Math.max(0,Math.min(x,X),Math.min(y,Y),Math.min(z,Z))>
       Math.min(nearest,Math.max(x,X),Math.max(y,Y),Math.max(z,Z))){i=end;continue}
    const leaf=a[i+3];i+=8;
    if(!leaf)continue;
    for(;i<end;i+=12){
      const bx=a[i+4],by=a[i+5],bz=a[i+6],cx=a[i+8],cy=a[i+9],cz=a[i+10];
      const hx=d.y*cz-d.z*cy,hy=d.z*cx-d.x*cz,hz=d.x*cy-d.y*cx;
      const det=bx*hx+by*hy+bz*hz;
      if(Math.abs(det)<1e-11)continue;
      const px=o.x-a[i],py=o.y-a[i+1],pz=o.z-a[i+2];
      const u=(px*hx+py*hy+pz*hz)/det;
      if(u<0||u>1)continue;
      const qx=py*bz-pz*by,qy=pz*bx-px*bz,qz=px*by-py*bx;
      const v=(d.x*qx+d.y*qy+d.z*qz)/det;
      if(v<0||v+u>1)continue;
      const t=(cx*qx+cy*qy+cz*qz)/det;
      if(t>bias*.4&&t<nearest)nearest=t;
    }
  }
  return nearest;
}

function bake(data){
  const {parts,vertices,info}=fleetGeometry(data);
  const bytes=Buffer.alloc(vertices),groups=new Map();
  // Moving controls cast on themselves only. Avoid a stationary shadow of
  // a wheel spoke or throttle lever after the corresponding pivot rotates.
  for(const part of parts){
    const {pivot,key,geometry}=part;
    if(key==='glass'||key==='dialGlass'||key.startsWith('face_'))continue;
    const id=pivot==='Scuttle'?'Hull':pivot;
    if(!groups.has(id))groups.set(id,new T.Group());
    const mesh=part.mesh=new T.Mesh(geometry,new T.MeshBasicMaterial());
    const [pos,tilt,yaw=0]=info.pivots[pivot];
    mesh.position.fromArray(pos);mesh.rotation.set(tilt,yaw,0,'YXZ');
    mesh.castShadow=true;
    groups.get(id).add(mesh);
  }
  const pos=new T.Vector3(),normal=new T.Vector3(),u=new T.Vector3(),v=new T.Vector3(),d=new T.Vector3();
  const trees=new Map();
  for(const {geometry,start,n,mesh} of parts){
    if(!mesh)continue;
    if(!trees.has(mesh.parent))trees.set(mesh.parent,buildShadowTree(mesh.parent));
    const tree=trees.get(mesh.parent);
    if(!tree)throw Error('Missing AO tree');
    const {position,normal:ns}=geometry.attributes;
    // Keep an isolated contact at one end of a metre-long triangle from
    // bleeding onto a whole deck or accent stripe through interpolation.
    const span=new Float32Array(n),idx=geometry.index.array;
    for(let i=0;i<idx.length;i++){
      const a=idx[i],b=idx[i%3===2?i-2:i+1];
      const len=pos.fromBufferAttribute(position,a).distanceTo(d.fromBufferAttribute(position,b));
      span[a]=Math.max(span[a],len);span[b]=Math.max(span[b],len);
    }
    for(let i=0;i<n;i++){
      const weight=1-T.MathUtils.smoothstep(span[i],.08,.46);
      if(!weight)continue;
      normal.fromBufferAttribute(ns,i).transformDirection(mesh.matrixWorld);
      pos.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld).addScaledVector(normal,bias);
      u.set(0,1,0);if(Math.abs(normal.y)>.94)u.set(1,0,0);
      u.cross(normal).normalize();v.crossVectors(normal,u);
      let blocked=0;
      for(const [x,y,z] of hemisphere){
        d.copy(normal).multiplyScalar(z).addScaledVector(u,x).addScaledVector(v,y);
        const t=distance(tree,pos,d)/radius;
        blocked+=1-t*t*(3-2*t);
      }
      bytes[start+i]=Math.round(255*weight*blocked/hemisphere.length);
    }
  }
  return bytes;
}

const manifest={},chunks=[];
let offset=0;
for(const id of Object.keys(JSON.parse(readFileSync('models/triangles.json'))).sort()){
  const data=readFileSync('models/'+id+'.gz'),bytes=bake(data);
  manifest[id]={offset,count:bytes.length,sha256:createHash('sha256').update(data).digest('hex')};
  offset+=bytes.length;chunks.push(bytes);
  console.log(id,bytes.length,bytes.filter(x=>x>20).length);
}
const header=Buffer.from(JSON.stringify(manifest)),size=Buffer.alloc(4);
size.writeUInt32LE(header.length);
writeFileSync('models/contact-ao.gz',gzipSync(Buffer.concat([size,header,...chunks]),{level:9}));
