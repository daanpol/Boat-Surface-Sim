// Closed woods from a raster instead of a list. The file says per cell which
// plant grows there, how tall and how dense, and this grows the single plants.
// The same seed gives the same wood on every machine. Pure and tested.

// A small generator per cell, so a wood does not depend on its neighbours.
const generator=seed=>()=>{
  seed=seed+0x6D2B79F5|0;
  let t=Math.imul(seed^seed>>>15,1|seed);
  t=t+Math.imul(t^t>>>7,61|t)^t;
  return ((t^t>>>14)>>>0)/4294967296;
};

// facts: {x,z,cell,cols,rows,kinds:[{name,spacing,under?}]}, planes: kind+1,
// height in quarter metres and cover 0..255, one byte per cell and plane.
// height(x,z) is the ground. Returns columns like the plants kit wants them.
export function growWoods({x:x0,z:z0,cell,cols,rows,kinds},planes,height){
  const total=cols*rows,data=[],kind=[];
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
    const i=r*cols+c,k=planes[i]-1;
    if(k<0)continue;
    const {spacing}=kinds[k],tall=planes[total+i]/4,cover=planes[2*total+i]/255;
    const rand=generator(Math.imul(c+7919,73856093)^Math.imul(r+104729,19349663));
    // As many plants as the area carries, the remainder by chance.
    const want=cover*cell*cell/(spacing*spacing*.866),n=Math.floor(want+rand());
    // Shaken strata: neighbours keep their distance without a test.
    const side=Math.max(1,Math.ceil(Math.sqrt(n)));
    const slots=Array.from({length:side*side},(_,s)=>s);
    for(let j=0;j<n;j++){
      const pick=j+Math.floor(rand()*(slots.length-j)),slot=slots[pick];
      slots[pick]=slots[j];
      const u=(slot%side+.15+.7*rand())/side,v=(Math.floor(slot/side)+.15+.7*rand())/side;
      const x=x0+(c+u)*cell,z=z0+(r+v)*cell;
      data.push(x,height(x,z),z,tall*(.82+.36*rand()),rand()*2*Math.PI,rand());
      kind.push(k);
    }
  }
  return {species:kinds.map(k=>k.name),data:new Float32Array(data),kind:Uint8Array.from(kind)};
}

// Two plant lists as one, with a common table of names.
export function joinPlants(a,b){
  if(!a)return b;
  if(!b)return a;
  const species=[...new Set([...a.species,...b.species])];
  const data=new Float32Array(a.data.length+b.data.length),kind=new Uint8Array(a.kind.length+b.kind.length);
  data.set(a.data);data.set(b.data,a.data.length);
  [a,b].forEach((list,k)=>{
    const map=list.species.map(n=>species.indexOf(n)),from=k?a.kind.length:0;
    for(let i=0;i<list.kind.length;i++)kind[from+i]=map[list.kind[i]];
  });
  return {species,data,kind};
}
