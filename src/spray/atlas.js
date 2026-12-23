import {DataTexture,RGBAFormat,LinearFilter,LinearMipmapLinearFilter,RepeatWrapping} from 'three';
import {assetBytes,releaseAsset} from '../assets.js';

// The baked maps travel as separate pictures, because a compressed colour
// picture would mix sharp densities with smooth slopes. On the card they form
// one texture: R density, G and B slope across and along, A soft thickness.
async function pixels(name){
  const bitmap=await createImageBitmap(new Blob([await assetBytes(name)],{type:'image/webp'}),
    {premultiplyAlpha:'none',colorSpaceConversion:'none'});
  releaseAsset(name);
  const {width,height}=bitmap,canvas=new OffscreenCanvas(width,height),g=canvas.getContext('2d',{willReadFrequently:true});
  g.drawImage(bitmap,0,0);bitmap.close();
  return {width,height,data:g.getImageData(0,0,width,height).data};
}

function texture(data,width,height,repeat){
  const t=new DataTexture(data,width,height,RGBAFormat);
  t.minFilter=LinearMipmapLinearFilter;t.magFilter=LinearFilter;t.generateMipmaps=true;
  if(repeat)t.wrapS=t.wrapT=RepeatWrapping;
  t.needsUpdate=true;
  return t;
}

export async function loadAtlas(){
  const [density,relief,grain]=await Promise.all(['density','relief','grain'].map(n=>pixels('spray/'+n+'.webp')));
  const {width,height}=density,data=new Uint8Array(density.data.buffer),k=width/relief.width;
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=4){
    const j=4*(((y/k)|0)*relief.width+((x/k)|0));
    data[i+1]=relief.data[j];data[i+2]=relief.data[j+1];data[i+3]=relief.data[j+2];
  }
  return [texture(data,width,height,false),texture(new Uint8Array(grain.data.buffer),grain.width,grain.height,true)];
}
