// The race table of a place: gates, start pose and depth classes. Pure, for
// the race logic, the minimap, the chart plotters and Node tests.
// Written by tools/geo/lib/chart.py. Keep the limits in step with it.
export const depthLimits=[0,.5,1,1.5,2,2.5,3,4,5,6,8,10,15,25];
const middle=[-1,...depthLimits.slice(1).map((v,i)=>(v+depthLimits[i])/2),35];

function runs(text,size){
  const cells=new Uint8Array(size);
  let at=0;
  for(const [,kind,count] of text.matchAll(/([a-z])(\d*)/g)){
    const n=+count||1;
    cells.fill(kind.charCodeAt(0)-97,at,at+=n);
  }
  if(at!==size)throw Error('Damaged depth table');
  return cells;
}

export function openChart(table){
  const {x,z,cell,cols,rows}=table.grid,cells=runs(table.depth,cols*rows);
  const at=(i,j)=>middle[cells[Math.min(rows-1,Math.max(0,j))*cols+Math.min(cols-1,Math.max(0,i))]];
  return {
    ...table,cells,
    // Depth below mean water level in metres, about -1 on dry land. The
    // classes are blended, so a contour does not follow the cell edges.
    depth(px,pz){
      const u=(px-x)/cell-.5,v=(pz-z)/cell-.5,i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j;
      return (1-b)*((1-a)*at(i,j)+a*at(i+1,j))+b*((1-a)*at(i,j+1)+a*at(i+1,j+1));
    }
  };
}
