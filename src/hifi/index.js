// High precision boats: glTF scenes built by tools/blender/fleet and loaded
// from the embedded assets. See design/CONTRACT.md for the node names.
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {assetBytes,hasAsset,releaseAsset} from '../assets.js';

let loader;
const scenes=new Map();
export function loadGLB(name){
  if(!scenes.has(name))scenes.set(name,(async()=>{
    loader??=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const bytes=await assetBytes(name);
    const gltf=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
    releaseAsset(name);
    return gltf;
  })());
  return scenes.get(name);
}

const ready=new Map();
export const hifiBoat=id=>ready.get(id);
export async function prepareBoat(id){
  const name='fleet/'+id+'.glb';
  if(!hasAsset(name)||ready.has(id))return;
  ready.set(id,await loadGLB(name));
}
