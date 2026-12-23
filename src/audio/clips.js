import {assetBytes,assetJSON,hasAsset,releaseAsset} from '../assets.js';

// Short recordings of the build, decoded once per audio context. keep:false
// is for callers that copy the samples and need the buffer only once.
const decoded=new WeakMap();

export function clip(ctx,name,{keep=true}={}){
  let known=decoded.get(ctx);
  if(!known)decoded.set(ctx,known=new Map());
  if(known.has(name))return known.get(name);
  const work=decode(ctx,'audio/'+name);
  if(keep)known.set(name,work);
  return work;
}
async function decode(ctx,path){
  const bytes=await assetBytes(path);
  releaseAsset(path);
  // decodeAudioData detaches its input, so hand over a copy.
  return ctx.decodeAudioData(bytes.slice().buffer);
}
export const clipTable=name=>assetJSON('audio/'+name);
export const hasClip=name=>hasAsset('audio/'+name)!==false;
