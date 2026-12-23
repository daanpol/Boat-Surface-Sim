// Plants of a place as the plants kit wants them: absolute metres, one row of
// x y z height yaw tint per plant. Surveyed ones come as columns, closed woods
// grow from a raster. Pure, the obstacle tool reads the same list.
import {openPack} from './pack.js';
import {growWoods,joinPlants} from './woods.js';

export async function readTrees(bytes,height){
  const pack=openPack(bytes);
  let list=null;
  if(pack.has('trees')){
    const raw=await pack.read('trees'),n=pack.sections.trees.count,{cell,cells,species,yStep=1}=pack;
    const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),data=new Float32Array(n*6);
    for(const [x,z,first,size] of cells)for(let i=first;i<first+size;i++)
      data.set([x+view.getUint16(2*i,true)/65535*cell,view.getInt16(4*n+2*i,true)*yStep/100,z+view.getUint16(2*n+2*i,true)/65535*cell,
        view.getUint16(6*n+2*i,true)/100,raw[8*n+i]/256*2*Math.PI,raw[9*n+i]/255],6*i);
    list={species,data,kind:raw.slice(10*n,11*n)};
  }
  return pack.has('woods')?joinPlants(list,growWoods(pack.woods,await pack.read('woods'),height)):list;
}
