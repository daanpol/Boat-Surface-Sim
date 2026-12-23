// Error bounded triangles from a square height grid, after the right-angled
// refinement of W. Evans, D. Kirkpatrick and G. Townsend. Pure and tested.
//
// Every triangle splits at the middle of its long side while the true height
// there differs by more than the tolerance. A split forces the neighbour to
// split as well, so a tile has no cracks inside. Skirts hide the small steps
// between neighbouring tiles of different size.
const plans=new Map();

// End points of the long side of every triangle in the hierarchy.
function plan(cells){
  if(plans.has(cells))return plans.get(cells);
  const total=cells*cells*2-2,ends=new Uint16Array(total*4);
  for(let i=0;i<total;i++){
    let id=i+2,ax=0,ay=0,bx=0,by=0,cx=0,cy=0;
    if(id&1)bx=by=cx=cells;else ax=ay=cy=cells;
    while((id>>=1)>1){
      const mx=ax+bx>>1,my=ay+by>>1;
      if(id&1){bx=ax;by=ay;ax=cx;ay=cy}else{ax=bx;ay=by;bx=cx;by=cy}
      cx=mx;cy=my;
    }
    ends.set([ax,ay,bx,by],i*4);
  }
  plans.set(cells,ends);
  return ends;
}

// The waterline must be crisp: near y = 0 an error counts four times. Under
// a metre and a half of water nobody sees half the tolerance.
const care=h=>h<-1.5?.6:1+3*Math.max(0,1-Math.abs(h)/.9);

function misfits(h,n){
  const cells=n-1,ends=plan(cells),total=ends.length/4,parents=total-cells*cells;
  const miss=new Float32Array(n*n);
  for(let i=total-1;i>=0;i--){
    const k=i*4,ax=ends[k],ay=ends[k+1],bx=ends[k+2],by=ends[k+3];
    const mx=ax+bx>>1,my=ay+by>>1,m=my*n+mx;
    let e=Math.abs((h[ay*n+ax]+h[by*n+bx])*.5-h[m])*care(h[m]);
    if(i<parents){
      const cx=mx+my-ay,cy=my+ax-mx;
      e=Math.max(e,miss[(ay+cy>>1)*n+(ax+cx>>1)],miss[(by+cy>>1)*n+(bx+cx>>1)]);
    }
    if(e>miss[m])miss[m]=e;
  }
  return miss;
}

// Returns {position, index}: metres from the north-west corner of the tile.
export function meshTile(h,{n,size,error,floor=-3,skirt=Math.max(1,error*6)}){
  const cells=n-1,miss=misfits(h,n),step=size/cells;
  const slot=new Int32Array(n*n).fill(-1),corners=[],index=[];
  const vertex=(x,y)=>{
    const k=y*n+x;
    if(slot[k]<0){slot[k]=corners.length/3;corners.push(x*step,h[k],y*step)}
    return slot[k];
  };
  const rim=[];
  const edge=(ax,ay,bx,by)=>{
    if(ax===bx&&(ax===0||ax===cells)||ay===by&&(ay===0||ay===cells))rim.push(vertex(ax,ay),vertex(bx,by));
  };
  const visit=(ax,ay,bx,by,cx,cy)=>{
    const mx=ax+bx>>1,my=ay+by>>1;
    if(Math.abs(ax-cx)+Math.abs(ay-cy)>1&&miss[my*n+mx]>error){
      visit(cx,cy,ax,ay,mx,my);
      visit(bx,by,cx,cy,mx,my);
      return;
    }
    if(Math.max(h[ay*n+ax],h[by*n+bx],h[cy*n+cx])<floor)return;
    index.push(vertex(ax,ay),vertex(bx,by),vertex(cx,cy));
    edge(ax,ay,bx,by);edge(bx,by,cx,cy);edge(cx,cy,ax,ay);
  };
  visit(0,0,cells,cells,cells,0);
  visit(cells,cells,0,0,0,cells);
  const low=new Map();
  const under=v=>{
    if(!low.has(v)){
      low.set(v,corners.length/3);
      corners.push(corners[3*v],corners[3*v+1]-skirt,corners[3*v+2]);
    }
    return low.get(v);
  };
  for(let i=0;i<rim.length;i+=2){
    const a=rim[i],b=rim[i+1],c=under(a),d=under(b);
    index.push(b,a,c,b,c,d);
  }
  return {position:new Float32Array(corners),
    index:corners.length/3<65536?new Uint16Array(index):new Uint32Array(index)};
}

// Height between the samples, on the same diagonal split as a flat cell.
export function heightIn(h,n,u,v){
  const x=Math.min(n-1.001,Math.max(0,u*(n-1))),y=Math.min(n-1.001,Math.max(0,v*(n-1)));
  const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,k=j*n+i;
  return (1-b)*((1-a)*h[k]+a*h[k+1])+b*((1-a)*h[k+n]+a*h[k+n+1]);
}
