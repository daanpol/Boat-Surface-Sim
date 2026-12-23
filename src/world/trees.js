// Plants of a place as the plants kit wants them: absolute metres, one row of
// x y z height yaw tint per plant. Pure, the obstacle tool reads the same list.
export async function readTrees(pack){
  const raw=await pack.read('trees'),n=pack.sections.trees.count,{cell,cells,species,yStep=1}=pack;
  const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),data=new Float32Array(n*6),kind=raw.slice(10*n,11*n);
  const list={species,cell,kind,data,cells:cells.map(([x,z,first,size])=>({x,z,first,count:size,minY:0,maxY:0}))};
  for(const c of list.cells){
    let low=Infinity,high=-Infinity;
    for(let i=c.first;i<c.first+c.count;i++){
      const y=view.getInt16(4*n+2*i,true)*yStep/100,h=view.getUint16(6*n+2*i,true)/100;
      data.set([c.x+view.getUint16(2*i,true)/65535*cell,y,c.z+view.getUint16(2*n+2*i,true)/65535*cell,h,
        raw[8*n+i]/256*2*Math.PI,raw[9*n+i]/255],6*i);
      low=Math.min(low,y);high=Math.max(high,y+h);
    }
    c.minY=low;c.maxY=high;
  }
  return list;
}
