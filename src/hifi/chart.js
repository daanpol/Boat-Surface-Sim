// The nautical chart behind every plotter on board. chartData samples depth
// and land once and turns them into coast lines, contours and soundings. Chart
// paints them once per look and range into an off-screen canvas; a frame is
// one drawImage plus vectors and upright text.
import {scaleBar} from './screens/format.js';
const {PI,abs,atan2,ceil,cos,floor,hypot,max,min,round,sin}=Math;
const clamp=(x,lo,hi)=>max(lo,min(hi,x));
const rad=PI/180;

// 3, 6, 12, 18, 30 and 60 feet. The bands of the water colour end here.
export const contourDepths=[.9,1.8,3.7,5.5,9.1,18.3];
// The strip that dries, painted green on most charts.
const flat=.25;
// Stands for "no bottom found". Larger than any depth of the venues.
const abyss=1000;

// Repeatable noise for places of soundings.
const hash=(i,j)=>{let h=Math.imul(i,374761393)+Math.imul(j,668265263);h=Math.imul(h^h>>>13,1274126177);return ((h^h>>>16)>>>0)/4294967296};

// Closed rings [x,z,x,z,...] in grid units around the region above level.
// Whatever lies outside the grid counts as below, so every ring closes.
// refine(ia,ja,ib,jb) may return the exact place of a crossing, 0..1.
export function traceRings(field,nx,nz,level,refine){
  const w=nx+2,h=nz+2,inside=new Uint8Array(w*h),next=new Int32Array(2*w*h).fill(-1);
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++)if(field[j*nx+i]>level)inside[(j+1)*w+i+1]=1;
  // Edge 2k runs from node k to the right, edge 2k+1 from node k down. Walk
  // with the region at the right hand: each edge ends one step, starts one.
  for(let j=0;j<h-1;j++)for(let i=0;i<w-1;i++){
    const k=j*w+i,a=inside[k],b=inside[k+1],c=inside[k+w+1],d=inside[k+w];
    const code=a|b<<1|c<<2|d<<3;
    if(!code||code===15)continue;
    const top=2*k,left=2*k+1,right=2*(k+1)+1,low=2*(k+w);
    if(code===5||code===10){
      // Two opposite corners. The mean decides whether they are connected.
      const at=(i,j)=>i<1||j<1||i>nx||j>nz?-Infinity:field[(j-1)*nx+i-1];
      const joined=at(i,j)+at(i+1,j)+at(i,j+1)+at(i+1,j+1)>4*level;
      if(code===5){next[top]=joined?right:left;next[low]=joined?left:right}
      else{next[right]=joined?low:top;next[left]=joined?top:low}
      continue;
    }
    const from=a&&!b?top:c&&!d?low:d&&!a?left:right;
    next[from]=b&&!a?top:d&&!c?low:a&&!d?left:right;
  }
  const rings=[];
  for(let start=0;start<next.length;start++){
    if(next[start]<0)continue;
    const ring=[];
    for(let e=start;next[e]>=0;){
      const k=e>>1,ia=k%w-1,ja=floor(k/w)-1,ib=ia+(e&1?0:1),jb=ja+(e&1);
      const out=(i,j)=>i<0||j<0||i>=nx||j>=nz;
      let t;
      if(out(ia,ja))t=0;
      else if(out(ib,jb))t=1;
      else if(refine)t=refine(ia,ja,ib,jb);
      else{const p=field[ja*nx+ia],q=field[jb*nx+ib];t=clamp((level-p)/(q-p),0,1)}
      ring.push(ia+t*(ib-ia),ja+t*(jb-ja));
      const after=next[e];next[e]=-1;e=after;
    }
    rings.push(Float32Array.from(ring));
  }
  return rings;
}

// The sampled area: every mark, island and shore with room around it.
function areaOf(course){
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
  const take=(x,z,rx=0,rz=rx)=>{x0=min(x0,x-rx);x1=max(x1,x+rx);z0=min(z0,z-rz);z1=max(z1,z+rz)};
  for(const g of course?.gates??[])take(g.x,g.z,g.half??0);
  if(!course?.gates?.length&&course?.shore)take(...course.shore);
  if(!(x1>x0))take(0,0,1500);
  // Islands beside the course belong on the chart, a far away shore does not.
  const reach=max(140,.32*max(x1-x0,z1-z0));
  x0-=reach;z0-=reach;x1+=reach;z1+=reach;
  return {x0,z0,x1,z1};
}

// Distance to the nearest land in grid cells, two sweeps.
function shoreDistance(land,nx,nz){
  const d=Float32Array.from(land,v=>v?0:1e6),a=1,b=Math.SQRT2;
  const relax=(k,i,j,di,dj,cost)=>{if(i+di>=0&&i+di<nx&&j+dj>=0&&j+dj<nz)d[k]=min(d[k],d[k+dj*nx+di]+cost)};
  for(let j=0,k=0;j<nz;j++)for(let i=0;i<nx;i++,k++){relax(k,i,j,-1,0,a);relax(k,i,j,0,-1,a);relax(k,i,j,-1,-1,b);relax(k,i,j,1,-1,b)}
  for(let j=nz-1,k=nx*nz-1;j>=0;j--)for(let i=nx-1;i>=0;i--,k--){relax(k,i,j,1,0,a);relax(k,i,j,0,1,a);relax(k,i,j,1,1,b);relax(k,i,j,-1,1,b)}
  return d;
}

// Everything a chart shows, sampled once. depthAt(x,z) is the height of the
// bed in metres (negative under water, -Infinity without a bottom), onLand(x,z)
// a boolean. Depth is stored positive down.
export function chartData({course=null,depthAt=null,onLand=null,cells=512}={}){
  const bounds=areaOf(course),{x0,z0}=bounds;
  const cell=max(bounds.x1-x0,bounds.z1-z0)/(cells-1);
  const nx=ceil((bounds.x1-x0)/cell)+1,nz=ceil((bounds.z1-z0)/cell)+1;
  const depth=new Float32Array(nx*nz),land=new Uint8Array(nx*nz);
  const isLand=onLand?(x,z)=>!!onLand(x,z):depthAt?(x,z)=>depthAt(x,z)>0:()=>false;
  for(let j=0,k=0;j<nz;j++)for(let i=0;i<nx;i++,k++){
    const x=x0+i*cell,z=z0+j*cell,bed=depthAt?depthAt(x,z):-Infinity;
    land[k]=isLand(x,z)?1:0;
    depth[k]=land[k]?min(-.3,-bed):clamp(-bed,.02,abyss);
  }
  const hasLand=land.includes(1),off=hasLand?shoreDistance(land,nx,nz):null;
  // Without a survey the chart only hints at a shelf along the coast.
  if(!depthAt&&off)for(let k=0;k<depth.length;k++)if(!land[k])depth[k]=min(abyss,.045*cell*off[k]);
  const world=ring=>{for(let i=0;i<ring.length;i+=2){ring[i]=x0+ring[i]*cell;ring[i+1]=z0+ring[i+1]*cell}return ring};
  // Bisect the boolean coast between two nodes: a clean line, no staircase.
  const shore=(ia,ja,ib,jb)=>{
    let lo=0,hi=1;
    const first=land[ja*nx+ia];
    for(let n=0;n<6;n++){
      const t=(lo+hi)/2;
      if((isLand(x0+(ia+t*(ib-ia))*cell,z0+(ja+t*(jb-ja))*cell)?1:0)===first)lo=t;else hi=t;
    }
    return (lo+hi)/2;
  };
  const coast=hasLand?traceRings(land,nx,nz,.5,shore).map(world):[];
  const shoal=depth.map(d=>-d);
  const contours=contourDepths.map(d=>({depth:d,rings:traceRings(shoal,nx,nz,-d).map(world)}));
  const flats=depthAt?traceRings(shoal,nx,nz,-flat).map(world):[];
  const gates=(course?.gates??[]).map((g,n)=>({...g,n}));
  const data={bounds,size:[nx,nz],cell,depth,land,coast,contours,flats,gates,laps:course?.laps??0,
    outside:landAtEdge(land,nx,nz)?'land':'water',fence:fenceOf(gates)};
  data.soundings=depthAt?soundingsOf(data,depthAt,isLand):[];
  data.names=course?.names??(course?.location?[{text:course.location,...roomiest(data,off)}]:[]);
  return data;
}

function landAtEdge(land,nx,nz){
  let n=0,all=0;
  for(let i=0;i<nx;i++){n+=land[i]+land[(nz-1)*nx+i];all+=2}
  for(let j=0;j<nz;j++){n+=land[j*nx]+land[j*nx+nx-1];all+=2}
  return n>all*.6;
}

// Four generations of soundings, each twice as dense as the last. A chart shows
// only the generations that have room at its scale.
function soundingsOf({bounds:{x0,z0,x1,z1}},depthAt,isLand){
  const list=[],coarse=max(x1-x0,z1-z0)/8;
  for(let rank=0;rank<4;rank++){
    const gap=coarse/2**rank;
    for(let j=1;j*gap<z1-z0;j++)for(let i=1;i*gap<x1-x0;i++){
      if(rank&&!(i&1)&&!(j&1))continue;
      const seed=rank*7919,x=x0+(i+.62*(hash(i+seed,j)-.5))*gap,z=z0+(j+.62*(hash(i,j+seed)-.5))*gap;
      const depth=-depthAt(x,z);
      if(depth>flat&&depth<abyss&&!isLand(x,z))list.push({x,z,depth,rank});
    }
  }
  return list;
}

// The place inside the course that is farthest from any land.
function roomiest({bounds:{x0,z0},size:[nx,nz],cell,gates},off){
  const xs=gates.map(g=>g.x),zs=gates.map(g=>g.z);
  if(!gates.length)return {x:x0+nx*cell/2,z:z0+nz*cell/2};
  const box=[min(...xs),max(...xs),min(...zs),max(...zs)];
  if(!off)return {x:(box[0]+box[1])/2,z:(box[2]+box[3])/2};
  let best=-1,at={x:gates[0].x,z:gates[0].z};
  for(let j=0,k=0;j<nz;j++)for(let i=0;i<nx;i++,k++){
    const x=x0+i*cell,z=z0+j*cell;
    if(off[k]>best&&x>box[0]&&x<box[1]&&z>box[2]&&z<box[3]){best=off[k];at={x,z}}
  }
  return at;
}

// Convex hull of the marks with room for the run-off: the race area that is
// closed to other traffic, a dashed magenta line on real charts.
function fenceOf(gates){
  if(gates.length<3)return null;
  const p=gates.flatMap(g=>[-1,1].map(s=>[g.x-s*g.dz*g.half*1.5,g.z+s*g.dx*g.half*1.5])).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const half=list=>{
    const hull=[];
    for(const q of list){
      while(hull.length>1&&(hull.at(-1)[0]-hull.at(-2)[0])*(q[1]-hull.at(-2)[1])<=(hull.at(-1)[1]-hull.at(-2)[1])*(q[0]-hull.at(-2)[0]))hull.pop();
      hull.push(q);
    }
    return hull.slice(0,-1);
  };
  return Float32Array.from([...half(p),...half(p.reverse())].flat());
}

// The wake on the chart: a ring buffer with a fixed number of points.
export class Track{
  constructor(size=900,spacing=6){
    this.points=new Float32Array(size*2);this.size=size;this.spacing=spacing;this.clear();
  }
  clear(){this.length=0;this.head=0;this.version=(this.version??0)+1}
  // Adds a point per spacing. A jump of the boat is a reset: a new line begins.
  add(x,z){
    if(this.length){
      const last=(this.head+this.size-1)%this.size,d=hypot(x-this.points[2*last],z-this.points[2*last+1]);
      if(d<this.spacing)return false;
      if(d>max(60,this.spacing*12))this.clear();
    }
    this.points[2*this.head]=x;this.points[2*this.head+1]=z;
    this.head=(this.head+1)%this.size;this.length=min(this.size,this.length+1);this.version++;
    return true;
  }
  index(i){return (this.head-this.length+i+this.size)%this.size}
  x(i){return this.points[2*this.index(i)]}
  z(i){return this.points[2*this.index(i)+1]}
}

// How the world maps to the window. range is the distance from the own ship to
// the upper edge, anchor its place in the window.
export function chartView({x,z,heading=0,range,rotate=true,box,anchor=[.5,.66]}){
  const [bx,by,w,h]=box,a=rotate?-heading*rad:0;
  return {x,z,cx:bx+anchor[0]*w,cy:by+anchor[1]*h,scale:anchor[1]*h/range,angle:a,cos:cos(a),sin:sin(a)};
}
export function project(view,x,z,out){
  const dx=(x-view.x)*view.scale,dz=(z-view.z)*view.scale;
  out[0]=view.cx+dx*view.cos-dz*view.sin;out[1]=view.cy+dx*view.sin+dz*view.cos;
  return out;
}

const ranges=[60,90,130,200,300,450,650,900,1300,1900,2800];
// A range that shows the next two or three marks of the course.
export function chartRange(data){
  const {gates,bounds:b}=data;
  if(!gates.length)return 900;
  const want=.27*max(b.x1-b.x0,b.z1-b.z0);
  return ranges.reduce((best,r)=>abs(r-want)<abs(best-want)?r:best);
}

// Signals know range and bearing of the next mark. Find its number.
export function nextGate(data,s){
  if(!(s.gateRange>0))return -1;
  const x=s.x+s.gateRange*sin(s.gateBearing*rad),z=s.z-s.gateRange*cos(s.gateBearing*rad);
  let best=-1,near=25;
  for(const g of data.gates){const d=hypot(g.x-x,g.z-z);if(d<near){near=d;best=g.n}}
  return best;
}
