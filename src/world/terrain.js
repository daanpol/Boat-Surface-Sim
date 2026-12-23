// The ground of a place: one mesh per tile, one material for all. Colour,
// land cover and relief lie in array textures, layer i belongs to tile i.
import * as T from 'three';
import {assetBytes,releaseAsset} from '../assets.js';
import {tags,tagSurface} from '../surface-tag.js';
import {decodeHeights} from './pack.js';
import {meshTile,heightIn} from './mesher.js';
import {groundShader,materialTable,layers} from './ground-shader.js';

export const flag={canopy:1,noMirror:2,noShadow:4};
const pause=()=>new Promise(r=>setTimeout(r,0));

// Heights of all tiles, with the finest answer for every point.
export class Ground{
  constructor(tiles,n,bed){
    this.n=n;this.bed=bed;
    this.tiles=tiles.slice().sort((a,b)=>a.size-b.size);
    this.last=this.tiles[0];
  }
  tileAt(x,z){
    const inside=t=>x>=t.x&&z>=t.z&&x<=t.x+t.size&&z<=t.z+t.size;
    if(this.last&&inside(this.last))return this.last;
    return this.last=this.tiles.find(inside)??this.last;
  }
  // Ground or bed height in metres above mean water level.
  height(x,z){
    const t=this.tileAt(x,z);
    if(t&&x>=t.x&&z>=t.z&&x<=t.x+t.size&&z<=t.z+t.size)return heightIn(t.h,this.n,(x-t.x)/t.size,(z-t.z)/t.size);
    return this.bed?this.bed(x,z):-20;
  }
}

export async function readTiles({n,list},pack,progress=()=>{}){
  const tiles=[];
  for(const [i,[x,z,size,error,step,flags]] of list.entries()){
    const h=decodeHeights(await pack.read('t'+i),{n,step});
    tiles.push({i,x,z,size,error,flags,h});
    progress((i+1)/list.length);
    if(i%6===5)await pause();
  }
  return tiles;
}

// Cut an atlas into the layers of an array texture without a detour through
// a canvas: the browser hands each page to the graphics card.
async function pageTexture(renderer,name,{page,count,across,srgb,repeat}){
  const atlas=await createImageBitmap(new Blob([await assetBytes(name)],{type:'image/webp'}),
    {premultiplyAlpha:'none',colorSpaceConversion:'none'});
  releaseAsset(name);
  const map=new T.DataArrayTexture(null,page,page,count);
  map.name=name;
  map.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;
  map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;
  if(repeat)map.wrapS=map.wrapT=T.RepeatWrapping;
  map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  map.generateMipmaps=true;
  map.source.dataReady=false;                 // allocate only, the pages follow
  map.needsUpdate=true;
  renderer.initTexture(map);
  const gl=renderer.getContext(),handle=renderer.properties.get(map).__webglTexture;
  for(let i=0;i<count;i++){
    const part=await createImageBitmap(atlas,(i%across)*page,Math.floor(i/across)*page,page,page,
      {premultiplyAlpha:'none',colorSpaceConversion:'none'});
    renderer.state.activeTexture(gl.TEXTURE0);
    renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY,handle);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,i,page,page,1,gl.RGBA,gl.UNSIGNED_BYTE,part);
    part.close();
  }
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  renderer.state.unbindTexture();
  atlas.close();
  return map;
}

// Slopes of every tile. The triangles follow the large forms, the picture of
// light and shade comes from here.
function reliefTexture(tiles,n){
  const data=new Uint16Array(tiles.length*n*n*2),half=T.DataUtils.toHalfFloat;
  for(const {i,h,size} of tiles){
    const step=size/(n-1);
    let at=i*n*n*2;
    for(let r=0;r<n;r++)for(let c=0;c<n;c++){
      const k=r*n+c,l=c?k-1:k,e=c<n-1?k+1:k,u=r?k-n:k,d=r<n-1?k+n:k;
      data[at++]=half((h[e]-h[l])/((e-l)*step));
      data[at++]=half((h[d]-h[u])/((d-u)/n*step));
    }
  }
  const map=new T.DataArrayTexture(data,n,n,tiles.length);
  map.name='relief';
  map.format=T.RGFormat;map.type=T.HalfFloatType;
  map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;map.generateMipmaps=true;
  map.anisotropy=4;
  map.needsUpdate=true;
  map.onUpdate=()=>{map.image.data=null;map.source.dataReady=false};
  return map;
}

function tileGeometry(tile,n){
  const {position,index}=meshTile(tile.h,{n,size:tile.size,error:tile.error});
  if(!index.length)return null;
  const geometry=new T.BufferGeometry(),count=position.length/3,facts=new Uint8Array(count*4);
  const level=Math.log2(tile.size/64);
  for(let i=0;i<count;i++){facts[4*i]=tile.i;facts[4*i+1]=level;facts[4*i+2]=tile.flags}
  geometry.setAttribute('position',new T.BufferAttribute(position,3));
  geometry.setAttribute('tile',new T.BufferAttribute(facts,4));
  geometry.setIndex(new T.BufferAttribute(index,1));
  geometry.computeBoundingBox();geometry.computeBoundingSphere();
  return geometry;
}

export class Terrain{
  static async load(renderer,facts,tiles,at,progress=()=>{}){
    const {n,page,margin,cover,across}=facts.tiles,count=tiles.length;
    const terrain=new Terrain();
    terrain.root.name='Ground';
    terrain.maps={
      groundColour:await pageTexture(renderer,at('ortho.webp'),{page,count,across,srgb:true}),
      groundCover:await pageTexture(renderer,at('cover.webp'),{page:cover,count,across}),
      groundRelief:reliefTexture(tiles,n),
      groundDetail:await pageTexture(renderer,'world/ground/detail.webp',{page:512,count:Object.keys(layers).length,across:8,repeat:true})
    };
    progress(.4);
    terrain.uniforms={pageFit:{value:new T.Vector2(margin/page,1-2*margin/page)},
      reliefFit:{value:new T.Vector2(.5/n,(n-1)/n)},
      groundMaterials:{value:materialTable(facts.ground).map(m=>new T.Vector3(...m))}};
    for(const [k,value] of Object.entries(terrain.maps))terrain.uniforms[k]={value};
    terrain.parts=[];
    for(const [k,tile] of tiles.entries()){
      const geometry=tileGeometry(tile,n);
      if(geometry)terrain.parts.push({tile,geometry});
      progress(.4+.6*(k+1)/count);
      if(k%5===4)await pause();
    }
    return terrain;
  }
  constructor(){this.root=new T.Group()}
  // The scene decides about sea and light. Called once per scene.
  attach({sea,canopy}){
    const material=this.material=new T.MeshStandardMaterial({roughness:1,metalness:0});
    material.name='ground';
    groundShader(material,this.uniforms,sea,canopy);
    tagSurface(material,tags.land);
    this.root.clear();
    for(const {tile,geometry} of this.parts){
      const mesh=new T.Mesh(geometry,material);
      mesh.name='Ground '+tile.i;
      mesh.position.set(tile.x,0,tile.z);
      mesh.matrixAutoUpdate=false;mesh.updateMatrix();
      mesh.receiveShadow=true;
      mesh.castShadow=!(tile.flags&flag.noShadow);
      mesh.userData.coast=true;
      mesh.userData.mirror=!(tile.flags&flag.noMirror);
      this.root.add(mesh);
    }
    return this.root;
  }
  get triangles(){return this.parts.reduce((sum,p)=>sum+p.geometry.index.count/3,0)}
  dispose(){
    this.material?.dispose();
    for(const {geometry} of this.parts)geometry.dispose();
    for(const map of Object.values(this.maps))map.dispose();
  }
}
