// Loads a real place and builds its scene: ground, sea bed, plants, buildings
// and the gear of the race. File formats: tools/geo/README.md.
import * as T from 'three';
import {assetBytes,assetJSON,hasAsset,releaseAsset} from '../assets.js';
import {openPack,decodeHeights,sampleGrid} from './pack.js';
import {Ground,Terrain,readTiles} from './terrain.js';
import {WorldScene} from './scene.js';
import {readTrees} from './trees.js';
import {loadPlants} from './plants.js';

// The shelter map is coarse and smooth. The sea wants one value per bed cell.
function enlarge(small,m,n){
  const out=new Uint8Array(n*n),k=m/n;
  for(let j=0;j<n;j++){
    const v=Math.min(m-1,Math.max(0,(j+.5)*k-.5)),r=Math.min(m-2,Math.floor(v)),b=v-r;
    for(let i=0;i<n;i++){
      const u=Math.min(m-1,Math.max(0,(i+.5)*k-.5)),c=Math.min(m-2,Math.floor(u)),a=u-c,q=r*m+c;
      out[j*n+i]=(1-b)*((1-a)*small[q]+a*small[q+1])+b*((1-a)*small[q+m]+a*small[q+m+1])+.5;
    }
  }
  return out;
}

// Red, green and blue hold sand, weed and rock. What is left is mud.
async function kindTexture(name){
  const picture=await createImageBitmap(new Blob([await assetBytes(name)],{type:'image/webp'}),
    {premultiplyAlpha:'none',colorSpaceConversion:'none'});
  releaseAsset(name);
  const {width,height}=picture,canvas=new OffscreenCanvas(width,height),pen=canvas.getContext('2d',{willReadFrequently:true});
  pen.drawImage(picture,0,0);picture.close();
  const {data}=pen.getImageData(0,0,width,height);
  for(let i=0;i<data.length;i+=4)data[i+3]=Math.max(0,255-data[i]-data[i+1]-data[i+2]);
  const map=new T.DataTexture(new Uint8Array(data.buffer),width,height);
  map.name=name;
  map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;map.generateMipmaps=true;
  map.anisotropy=8;map.needsUpdate=true;
  map.onUpdate=()=>{map.image.data=null;map.source.dataReady=false};
  return map;
}

export async function loadWorld(course,renderer,progress=()=>{}){
  const at=name=>'world/'+course.id+'/'+name;
  const facts=await assetJSON(at('world.json')),pack=openPack(await assetBytes(at('height.bin')));
  let bed=null;
  if(facts.bed){
    const {n,x,z,span,shelter:m}=facts.bed;
    const heights=decodeHeights(await pack.read('bed'),facts.bed);
    bed={size:n,n,x,z,span,heights,shelter:enlarge(await pack.read('shelter'),m,n),
      kind:await kindTexture(at('bed.webp')),inshore:facts.water?.inshore,
      mud:facts.bed.mud,weed:pack.has('weed')?await pack.read('weed'):undefined};
  }
  progress(.15);
  const tiles=await readTiles(facts.tiles,pack,f=>progress(.15+.25*f));
  releaseAsset(at('height.bin'));
  const ground=new Ground(tiles,facts.tiles.n,bed&&((x,z)=>sampleGrid(bed,bed.heights,x,z)));
  const terrain=await Terrain.load(renderer,facts,tiles,at,f=>progress(.4+.4*f));
  const lists=hasAsset(at('lists.bin'))?await openPack(await assetBytes(at('lists.bin'))).json('lists'):{};
  const trees=hasAsset(at('trees.bin'))?await readTrees(await assetBytes(at('trees.bin')),(x,z)=>ground.height(x,z)):null;
  const flora=trees?.kind.length?await loadPlants(renderer,trees.species,{tints:facts.tints}):null;
  progress(1);
  const world={course,facts,renderer,bed,ground,terrain,lists,trees,flora,
    height:(x,z)=>ground.height(x,z),
    scene:(c,ghost,context)=>new WorldScene(world,c,ghost,context),
    dispose(){terrain.dispose();flora?.dispose();bed?.kind.dispose()}};
  return world;
}
