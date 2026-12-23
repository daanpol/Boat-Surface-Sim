// File format of the structure packages in assets/structures/*.bin, written by
// tools/pack-structures.mjs. gzip( 'KST1', u32 length, JSON table, vertices, indices ).
//
// One vertex, 20 bytes: position 3 x i16 (steps of the part around its origin),
// material u8, spare u8, normal 2 x i16 octahedral, uv 2 x i16, colour 3 x u8
// square root of linear, occlusion u8. Both blocks are meshopt compressed.
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';

export const STRIDE=20;
// A millimetre is finer than any part of the kit can show at its distance.
export const POSITION_STEP=.001;
export const UV_STEP=.001;
const OCT=2047;

const sign=v=>v<0?-1:1;
export function encodeNormal(x,y,z,out){
  const n=Math.abs(x)+Math.abs(y)+Math.abs(z)||1;
  let u=x/n,v=y/n;
  if(z<0){const a=(1-Math.abs(v))*sign(u);v=(1-Math.abs(u))*sign(v);u=a}
  out[0]=Math.round(u*OCT);out[1]=Math.round(v*OCT);
}
export function decodeNormal(a,b,out){
  let x=a/OCT,y=b/OCT;
  const z=1-Math.abs(x)-Math.abs(y);
  if(z<0){const u=(1-Math.abs(y))*sign(x);y=(1-Math.abs(x))*sign(y);x=u}
  const n=Math.hypot(x,y,z)||1;
  out[0]=x/n;out[1]=y/n;out[2]=z/n;
}

async function inflate(bytes){
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Returns plain arrays: position Float32 x 3, normal Int16 x 2 (octahedral,
// full range), uv Float32 x 2, colour Uint8 x 4, material Uint8, index Uint32.
// Indices count from the start of the package.
export async function decodeKit(file){
  const raw=await inflate(file),view=new DataView(raw.buffer);
  if(String.fromCharCode(...raw.subarray(0,4))!=='KST1')throw Error('Not a structures package');
  const length=view.getUint32(4,true),table=JSON.parse(new TextDecoder().decode(raw.subarray(8,8+length)));
  await MeshoptDecoder.ready;
  const n=table.vertices,packed=new Uint8Array(n*STRIDE),index=new Uint32Array(table.indices);
  let at=8+length;
  MeshoptDecoder.decodeVertexBuffer(packed,n,STRIDE,raw.subarray(at,at+=table.bytes[0]));
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(index.buffer),table.indices,4,raw.subarray(at,at+table.bytes[1]));
  const words=new Int16Array(packed.buffer);
  const position=new Float32Array(n*3),normal=new Int16Array(n*2),uv=new Float32Array(n*2),colour=new Uint8Array(n*4),material=new Uint8Array(n);
  const parts=table.parts.map(({name,levels,step,origin,radius,extras={}})=>({name,step,origin,radius,extras,
    levels:levels.map(([first,vertices,start,count,uvStep])=>({first,vertices,start,count,uvStep}))}));
  for(const {levels,step,origin} of parts){
    let done=-1;
    for(const {first,vertices,start,count,uvStep} of levels){
      // The packer numbers the vertices of each block from zero.
      for(let i=start;i<start+count;i++)index[i]+=first;
      if(first===done)continue;
      done=first;
      for(let i=first;i<first+vertices;i++){
        const w=i*STRIDE/2;
        for(let k=0;k<3;k++)position[i*3+k]=words[w+k]*step+origin[k];
        normal[i*2]=words[w+4]*32767/OCT;normal[i*2+1]=words[w+5]*32767/OCT;
        uv[i*2]=words[w+6]*uvStep;uv[i*2+1]=words[w+7]*uvStep;
        colour.set(packed.subarray(i*STRIDE+16,i*STRIDE+20),i*4);
        material[i]=packed[i*STRIDE+6];
      }
    }
  }
  return {vertexCount:n,position,normal,uv,colour,material,index,parts,
    materials:table.materials.map(([name,r,g,b,roughness,metalness])=>({name,color:[r,g,b],roughness,metalness}))};
}
