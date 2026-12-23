import {assetBytes,assetJSON,hasAsset,releaseAsset} from '../assets.js';

// Short recordings of the build, decoded once per audio context.
const decoded=new WeakMap();

export function clip(ctx,name){
  let known=decoded.get(ctx);
  if(!known)decoded.set(ctx,known=new Map());
  if(!known.has(name))known.set(name,decode(ctx,'audio/'+name));
  return known.get(name);
}
async function decode(ctx,path){
  const bytes=await assetBytes(path);
  releaseAsset(path);
  // decodeAudioData detaches its input, so hand over a copy.
  return ctx.decodeAudioData(bytes.slice().buffer);
}
export const clipTable=name=>assetJSON('audio/'+name);
export const hasClip=name=>hasAsset('audio/'+name)!==false;
