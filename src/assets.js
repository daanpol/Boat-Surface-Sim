// Binary assets of the standalone build. The build embeds every file under
// assets/ as inert text beside the program. Nothing is decoded before its
// first use, so the size of the library does not slow down the start.
import {SRGBColorSpace,NoColorSpace,Texture,LinearFilter,LinearMipmapLinearFilter,RepeatWrapping,ClampToEdgeWrapping} from 'three';

const page=typeof document!=='undefined';
const decoded=new Map();
const holder=name=>page?document.getElementById('asset:'+name):null;

export const hasAsset=name=>page?!!holder(name):undefined;

function decode(text){
  if(Uint8Array.fromBase64)return Uint8Array.fromBase64(text);
  const raw=atob(text),out=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);
  return out;
}

// Node reads the same files from the checkout, for tests of the payloads.
async function fromDisk(name){
  const {readFile}=await import('node:fs/promises');
  return new Uint8Array(await readFile('assets/'+name));
}

export function assetBytes(name){
  if(!decoded.has(name)){
    const el=holder(name);
    if(page&&!el)return Promise.reject(Error('Missing asset '+name));
    decoded.set(name,page?Promise.resolve().then(()=>decode(el.textContent.trim())):fromDisk(name));
  }
  return decoded.get(name);
}
// Drop the decoded copy once its contents are on the GPU or in a worker.
export const releaseAsset=name=>decoded.delete(name);

export async function assetText(name){return new TextDecoder().decode(await assetBytes(name))}
export async function assetJSON(name){return JSON.parse(await assetText(name))}

const kinds={webp:'image/webp',avif:'image/avif',png:'image/png',jpg:'image/jpeg'};
// Colour maps are sRGB, every other map is linear data. The bitmap keeps the
// file's own values: no premultiplication and no colour conversion.
export async function assetTexture(name,{srgb=false,repeat=true,flipY=false,anisotropy=8,mipmaps=true}={}){
  const type=kinds[name.split('.').pop()];
  const image=await createImageBitmap(new Blob([await assetBytes(name)],{type}),
    {premultiplyAlpha:'none',colorSpaceConversion:'none',imageOrientation:flipY?'flipY':'from-image'});
  releaseAsset(name);
  const t=new Texture(image);
  t.name=name;
  t.colorSpace=srgb?SRGBColorSpace:NoColorSpace;
  t.flipY=false;
  t.wrapS=t.wrapT=repeat?RepeatWrapping:ClampToEdgeWrapping;
  t.generateMipmaps=mipmaps;
  t.minFilter=mipmaps?LinearMipmapLinearFilter:LinearFilter;
  t.anisotropy=anisotropy;
  t.needsUpdate=true;
  return t;
}
