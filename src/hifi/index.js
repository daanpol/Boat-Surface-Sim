// High precision boats: glTF scenes built by tools/blender/fleet and loaded
// from the embedded assets. See design/CONTRACT.md and design/materials.md for
// the names that the runtime reads.
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {assetBytes,assetJSON,hasAsset,releaseAsset} from '../assets.js';
import {describe} from './parts.js';
import {registerDrive,stockDrives} from './drives.js';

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
const trees=new Map();
// The merged parts of one file, ready to be built any number of times.
export async function loadTree(name){
  if(!trees.has(name))trees.set(name,loadGLB(name).then(gltf=>{
    const tree=describe(gltf.scene);
    scenes.delete(name);
    return tree;
  }));
  return trees.get(name);
}

const ready=new Map();
export const hifiBoat=id=>ready.get(id);
const optional=(name,load)=>hasAsset(name)?load(name):null;
// A boat can arrive in halves. fleet-models.js fills the missing half with the
// older model.
export async function prepareBoat(id){
  if(ready.has(id))return;
  const engines=(stockDrives[id]??[]).map(async({model})=>{
    const tree=await optional('drives/'+model+'.glb',loadTree);
    if(tree)registerDrive(model,tree);
  });
  const [exterior,helm,station]=await Promise.all([optional('fleet/'+id+'.glb',loadTree),
    optional('fleet/'+id+'-helm.glb',loadTree),optional('fleet/'+id+'-station.json',assetJSON),...engines]);
  if(exterior||helm)ready.set(id,{exterior,helm,station});
}
