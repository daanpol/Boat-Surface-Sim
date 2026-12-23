import * as T from 'three';
import {gunzipSync} from 'three/addons/libs/fflate.module.js';

// Shared by the simulator and the offline contact occlusion baker. Preserve
// the exact order of the split normals, including seams at hard edges.
export function fleetGeometry(payload){
  const bytes=gunzipSync(payload);
  const len=new DataView(bytes.buffer,bytes.byteOffset).getUint32(0,true);
  const info=JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+len)));
  let at=4+len;
  const read=(Type,count)=>{
    const start=at;
    at+=Type.BYTES_PER_ELEMENT*count;
    return new Type(bytes.slice(start,at).buffer);
  };
  const parts=[];
  let vertices=0;
  for(const [pivot,key,n,k] of info.parts){
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.BufferAttribute(read(Float32Array,n*3),3));
    geometry.setAttribute('normal',new T.BufferAttribute(read(Int16Array,n*3),3,true));
    geometry.setIndex(new T.BufferAttribute(read(n>65535?Uint32Array:Uint16Array,k),1));
    parts.push({pivot,key,geometry,start:vertices,n});
    vertices+=n;
  }
  if(at!==bytes.length)throw Error('Invalid hull payload for '+info.name);
  return {info,parts,vertices};
}
