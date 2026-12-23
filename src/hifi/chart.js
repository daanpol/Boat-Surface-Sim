// The nautical chart behind every plotter on board. chartData samples depth
// and land once and turns them into coast lines, contours and soundings. Chart
// paints them once per look and range into an off-screen canvas; a frame is
// one drawImage plus vectors and upright text.
import {canvasOf,keyOf} from './screens/screen.js';
import {distance} from './screens/format.js';
import {chartStyles} from './screens/chart-styles.js';
const {PI,abs,ceil,cos,floor,hypot,log2,max,min,round,sin}=Math;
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

// Ways through a cell with corners a b c d (bits 0 to 3, clockwise from the
// upper left). A walk keeps the region at its right hand: it enters by one edge
// and leaves by another. Edges: 0 top, 1 right, 2 bottom, 3 left. Two opposite
// corners give two ways, which depend on whether the corners are connected.
const ways={1:[[0,3]],2:[[1,0]],3:[[1,3]],4:[[2,1]],6:[[2,0]],7:[[2,3]],8:[[3,2]],9:[[0,2]],11:[[1,2]],12:[[3,1]],13:[[0,1]],14:[[3,0]]};
const saddle={5:{joined:[[0,1],[2,3]],apart:[[0,3],[2,1]]},10:{joined:[[1,2],[3,0]],apart:[[1,0],[3,2]]}};

// Closed rings [x,z,x,z,...] in grid units around the region above level.
// Whatever lies outside the grid counts as below, so every ring closes.
// refine(ia,ja,ib,jb) may return the exact place of a crossing, 0..1.
export function traceRings(field,nx,nz,level,refine){
  const w=nx+2,h=nz+2,inside=new Uint8Array(w*h),next=new Int32Array(2*w*h).fill(-1);
  const at=(i,j)=>i<0||j<0||i>=nx||j>=nz?-Infinity:field[j*nx+i];
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++)if(field[j*nx+i]>level)inside[(j+1)*w+i+1]=1;
  // Edge 2k runs from node k to the right, edge 2k+1 from node k down.
  for(let j=0;j<h-1;j++)for(let i=0;i<w-1;i++){
    const k=j*w+i,code=inside[k]|inside[k+1]<<1|inside[k+w+1]<<2|inside[k+w]<<3;
    if(!code||code===15)continue;
    const edge=[2*k,2*(k+1)+1,2*(k+w),2*k+1];
    const joined=()=>at(i-1,j-1)+at(i,j-1)+at(i-1,j)+at(i,j)>4*level;
    for(const [from,to] of ways[code]??saddle[code][joined()?'joined':'apart'])next[edge[from]]=edge[to];
  }
  const cross=e=>{
    const k=e>>1,ia=k%w-1,ja=floor(k/w)-1,ib=ia+(e&1?0:1),jb=ja+(e&1),p=at(ia,ja),q=at(ib,jb);
    const t=p===-Infinity?0:q===-Infinity?1:refine?refine(ia,ja,ib,jb):clamp((level-p)/(q-p),0,1);
    return [ia+t*(ib-ia),ja+t*(jb-ja)];
  };
  const rings=[];
  for(let start=0;start<next.length;start++){
    if(next[start]<0)continue;
    const ring=[];
    for(let e=start;next[e]>=0;){ring.push(...cross(e));const after=next[e];next[e]=-1;e=after}
    rings.push(Float32Array.from(ring));
  }
  return rings;
}

const ranges=[60,90,130,200,300,450,650,900,1300,1900,2800];
// A range that shows the next two or three marks of the course.
export function chartRange({gates}){
  if(gates.length<2)return 900;
  const lap=gates.reduce((sum,g,i)=>{const to=gates[(i+1)%gates.length];return sum+hypot(to.x-g.x,to.z-g.z)},0),want=2.1*lap/gates.length;
  return ranges.reduce((best,r)=>abs(r-want)<abs(best-want)?r:best);
}
// The sampled area: every mark, island and shore with room around it.
function areaOf(course){
  const gates=course?.gates??[];
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
  const take=(x,z,rx=0,rz=rx)=>{x0=min(x0,x-rx);x1=max(x1,x+rx);z0=min(z0,z-rz);z1=max(z1,z+rz)};
  for(const g of gates)take(g.x,g.z,g.half??0);
  if(!gates.length&&course?.shore)take(...course.shore);
  if(!(x1>x0))take(0,0,1500);
  // Room for the corner of the widest window on the outermost leg.
  const reach=max(120,1.55*chartRange({gates}));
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

// Depth and land at every node. Depth is positive down, land lies above water.
function survey({x0,z0},cell,nx,nz,depthAt,isLand){
  const depth=new Float32Array(nx*nz),land=new Uint8Array(nx*nz);
  for(let j=0,k=0;j<nz;j++)for(let i=0;i<nx;i++,k++){
    const x=x0+i*cell,z=z0+j*cell,bed=depthAt?depthAt(x,z):-Infinity;
    land[k]=isLand(x,z)?1:0;
    depth[k]=land[k]?min(-.3,-bed):clamp(-bed,.02,abyss);
  }
  return {depth,land};
}
// Bisects the boolean coast between two nodes: a clean line, no staircase.
const coastFinder=(land,nx,dry)=>(ia,ja,ib,jb)=>{
  const first=!!land[ja*nx+ia];
  let lo=0,hi=1;
  for(let n=0;n<6;n++){const t=(lo+hi)/2;if(!!dry(ia+t*(ib-ia),ja+t*(jb-ja))===first)lo=t;else hi=t}
  return (lo+hi)/2;
};
// Surveyed places as [x,z,text,kind], or the name of the venue where it fits.
function namesOf(course,room){
  const names=course?.names??course?.chart?.names;
  if(names)return names.map(n=>Array.isArray(n)?{x:n[0],z:n[1],text:n[2],kind:n[3]}:n);
  return course?.location?[{text:course.location,kind:'water',...room()}]:[];
}
// Everything a chart shows, sampled once. depthAt(x,z) is the height of the
// bed in metres (negative under water, -Infinity without a bottom), onLand(x,z)
// a boolean. A surveyed course may bring its own depths, names, bridges and line.
export function chartData({course=null,depthAt=null,onLand=null,cells=0}={}){
  const bounds=areaOf(course),{x0,z0}=bounds,own=course?.chart;
  if(!depthAt&&own?.depth)depthAt=(x,z)=>-own.depth(x,z);
  // About 512 nodes along the longer side, more where that would blur a survey.
  cells||=clamp(ceil(max(bounds.x1-x0,bounds.z1-z0)/14),512,768);
  const cell=max(bounds.x1-x0,bounds.z1-z0)/(cells-1);
  const nx=ceil((bounds.x1-x0)/cell)+1,nz=ceil((bounds.z1-z0)/cell)+1;
  const isLand=onLand?(x,z)=>!!onLand(x,z):depthAt?(x,z)=>depthAt(x,z)>0:()=>false;
  const {depth,land}=survey(bounds,cell,nx,nz,depthAt,isLand);
  const hasLand=land.includes(1),off=hasLand?shoreDistance(land,nx,nz):null;
  // Without a survey the chart only hints at a shelf along the coast.
  if(!depthAt&&off)for(let k=0;k<depth.length;k++)if(!land[k])depth[k]=min(abyss,.045*cell*off[k]);
  const world=ring=>{for(let i=0;i<ring.length;i+=2){ring[i]=x0+ring[i]*cell;ring[i+1]=z0+ring[i+1]*cell}return ring};
  const shoal=depth.map(d=>-d),shallower=d=>traceRings(shoal,nx,nz,-d).map(world);
  const gates=(course?.gates??[]).map((g,n)=>({...g,n}));
  const data={bounds,size:[nx,nz],cell,depth,land,gates,laps:course?.laps??0,
    coast:hasLand?traceRings(land,nx,nz,.5,coastFinder(land,nx,(i,j)=>isLand(x0+i*cell,z0+j*cell))).map(world):[],
    contours:contourDepths.map(d=>({depth:d,rings:shallower(d)})),flats:depthAt?shallower(flat):[],
    outside:landAtEdge(land,nx,nz)?'land':'water',fence:fenceOf(gates)};
  data.soundings=depthAt?soundingsOf(data,depthAt,isLand):[];
  data.dangers=depthAt?dangersOf(data):[];
  data.lines=(course?.lines??own?.lines??[]).map(({kind,points})=>({kind,points:Float32Array.from(points.flat())}));
  // The way around the course: the surveyed line, or straight from mark to mark.
  data.route=Float32Array.from((own?.line??gates.map(g=>[g.x,g.z])).flat());
  data.names=namesOf(course,()=>roomiest(data,off));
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
  const crowded=(x,z,d)=>list.some(s=>(s.x-x)**2+(s.z-z)**2<d*d);
  for(let rank=0;rank<4;rank++){
    const gap=coarse/2**rank;
    for(let j=1;j*gap<z1-z0;j++)for(let i=1;i*gap<x1-x0;i++){
      if(rank&&!(i&1)&&!(j&1))continue;
      const seed=rank*7919,x=x0+(i+.6*(hash(i+seed,j)-.5))*gap,z=z0+(j+.6*(hash(i,j+seed)-.5))*gap;
      const depth=-depthAt(x,z);
      if(!(depth>flat&&depth<abyss)||isLand(x,z)||crowded(x,z,.55*gap))continue;
      // Some carry the kind of bottom, as on every chart: sand, grass, coral, shell.
      const kind=hash(i*3+seed,j*5+1);
      list.push({x,z,depth,rank,bottom:kind<.16?depth<3?'Grs':depth<8?'S':'S Co':kind<.2?'Sh':''});
    }
  }
  return list;
}

// Small shoals that stand alone in deeper water: coral heads and rocks. A chart
// puts a dotted circle around them, because their contour is easy to miss.
function dangersOf({contours,land,cell,size:[nx,nz],bounds:{x0,z0}}){
  const list=[];
  for(const {rings} of contours.slice(0,2))for(const ring of rings){
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity,turn=0;
    for(let i=0;i<ring.length;i+=2){
      const j=(i+2)%ring.length;
      l=min(l,ring[i]);r=max(r,ring[i]);t=min(t,ring[i+1]);b=max(b,ring[i+1]);turn+=ring[i]*ring[j+1]-ring[j]*ring[i+1];
    }
    // A ring of the other sense is a hole, a large one speaks for itself.
    if(turn<=0||max(r-l,b-t)>14*cell)continue;
    const x=(l+r)/2,z=(t+b)/2;
    let dry=false;
    for(let j=max(0,floor((t-z0)/cell));j<=min(nz-1,ceil((b-z0)/cell));j++)for(let i=max(0,floor((l-x0)/cell));i<=min(nx-1,ceil((r-x0)/cell));i++)dry||=!!land[j*nx+i];
    if(!dry&&!list.some(d=>hypot(d.x-x,d.z-z)<16*cell))list.push({x,z});
  }
  return list;
}

// Room for the name of the place: inside the race area, away from land and marks.
function roomiest({bounds:{x0,z0},size:[nx,nz],cell,gates,fence},off){
  const middle={x:x0+nx*cell/2,z:z0+nz*cell/2};
  if(!fence)return middle;
  let best=-1,at=middle;
  for(let j=0;j<nz;j+=8)for(let i=0;i<nx;i+=8){
    const x=x0+i*cell,z=z0+j*cell;
    let room=off?off[j*nx+i]*cell:1e6;
    for(const g of gates)room=min(room,.7*hypot(g.x-x,g.z-z));
    for(let a=0;a<fence.length&&room>best;a+=2){
      const b=(a+2)%fence.length,dx=fence[b]-fence[a],dz=fence[b+1]-fence[a+1];
      room=min(room,(dx*(z-fence[a+1])-dz*(x-fence[a]))/hypot(dx,dz));
    }
    if(room>best){best=room;at={x,z}}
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

// Signals know range and bearing of the next mark. Find its number.
export function nextGate(data,s){
  if(!(s.gateRange>0))return -1;
  const x=s.x+s.gateRange*sin(s.gateBearing*rad),z=s.z-s.gateRange*cos(s.gateBearing*rad);
  let best=-1,near=25;
  for(const g of data.gates){const d=hypot(g.x-x,g.z-z);if(d<near){near=d;best=g.n}}
  return best;
}

// What a chart window shares with every other one: the chart of the trial, or
// open water, and a key that moves with every pixel the boat makes good.
let openWater;
export const chartIn=view=>view.chart??(openWater??=new Chart());
export function chartKey(s,view,detail=1.5){
  const c=view.chart;c?.follow(s);
  return keyOf(s.x*detail,s.z*detail,s.heading*4,s.cog*4,s.knots*2,c?nextGate(c.data,s):0,c?.track.length??0);
}
const pathOf=rings=>{
  const p=new Path2D();
  for(const r of rings){p.moveTo(r[0],r[1]);for(let i=2;i<r.length;i+=2)p.lineTo(r[i],r[i+1]);p.closePath()}
  return p;
};
// Boat seen from above, bow up, one unit from the middle to the bow.
const hull=()=>new Path2D('M0,-1C.3,-.62 .4,-.25 .39,.82Q.38,.94 .27,.95L-.27,.95Q-.38,.94 -.39,.82C-.4,-.25 -.3,-.62 0,-1Z');
const deck=()=>new Path2D('M0,-.7C.17,-.42 .23,-.2 .22,.05L-.22,.05C-.23,-.2 -.17,-.42 0,-.7ZM-.24,.2H.24V.72H-.24Z');
let shapes;
const p=[0,0],q=[0,0];

// One chart serves every display on board: the painted maps are shared, and so
// is the track. ctx may be scaled, coordinates are those of the page.
export class Chart{
  constructor(data=chartData()){
    this.data=data;this.maps=new Map();
    this.track=new Track(900,max(2,chartRange(data)/110));
    this.since=0;
  }
  // The runtime or any page calls this. The line starts again after a reset.
  follow(s){
    if(s.since<this.since)this.track.clear();
    this.since=s.since;this.track.add(s.x,s.z);
  }
  // Land, depth bands and contours at the resolution of the window that asks.
  map(style,scale){
    const {bounds:b}=this.data,fit=min(scale,2800/max(b.x1-b.x0,b.z1-b.z0)),key=style.key+fit.toFixed(4);
    let map=this.maps.get(key);
    if(map)return map;
    const {contours,coast,flats,lines}=this.data,[canvas,g]=canvasOf((b.x1-b.x0)*fit,(b.z1-b.z0)*fit,{alpha:false});
    g.fillStyle=style.water.at(-1);g.fillRect(0,0,canvas.width,canvas.height);
    g.setTransform(fit,0,0,fit,-b.x0*fit,-b.z0*fit);
    g.lineJoin='round';
    const bands=contours.map(c=>pathOf(c.rings));
    for(let i=bands.length-1;i>=0;i--){g.fillStyle=style.water[i];g.fill(bands[i],'evenodd')}
    g.strokeStyle=style.contour;g.lineWidth=1.3/fit;
    for(const band of bands)g.stroke(band);
    g.fillStyle=style.flat;g.fill(pathOf(flats),'evenodd');
    const land=pathOf(coast);
    g.fillStyle=style.land;g.fill(land,'evenodd');
    g.strokeStyle=style.coast;g.lineWidth=1.8/fit;g.stroke(land);
    for(const {kind,points} of lines){
      const way=new Path2D();
      for(let i=0;i<points.length;i+=2)i?way.lineTo(points[i],points[i+1]):way.moveTo(points[i],points[i+1]);
      // A bridge is a dark band with a light road, a cable a broken line.
      const bridge=kind==='bridge';
      g.setLineDash(bridge?[]:[7/fit,5/fit]);
      g.strokeStyle=bridge?style.coast:style.contour;g.lineWidth=(bridge?6:1.6)/fit;g.stroke(way);
      if(bridge){g.strokeStyle=style.road??style.land;g.lineWidth=2.6/fit;g.stroke(way)}
    }
    g.setLineDash([]);
    this.maps.set(key,map={canvas,scale:fit});
    return map;
  }
  // box: window in page pixels. em: height of the small chart text. range: see
  // chartView. next: number of the active mark. unit: ft or m for soundings.
  draw(g,{x,z,heading=0,cog=heading,knots=0,range=chartRange(this.data),rotate=true,box,anchor,style=chartStyles.day.garmin,
    track=this.track,next=-1,em=15,unit='ft',rings=0,ringUnit='mi',soundings=true,plain=false,dpr=1}){
    const {data}=this,view=chartView({x,z,heading,range,rotate,box,anchor}),[bx,by,bw,bh]=box,{scale}=view;
    if(typeof style==='string')style=chartStyles.day[style];
    g.save();g.beginPath();g.rect(bx,by,bw,bh);g.clip();
    g.fillStyle=data.outside==='land'?style.land:style.water.at(-1);g.fillRect(bx,by,bw,bh);
    if(data.coast.length||data.lines.length||data.soundings.length){
      const map=this.map(style,scale*dpr),k=scale/map.scale;
      g.save();g.translate(view.cx,view.cy);g.rotate(view.angle);g.scale(k,k);
      g.drawImage(map.canvas,(data.bounds.x0-x)*map.scale,(data.bounds.z0-z)*map.scale);
      g.restore();
    }else this.grid(g,view,box,style);
    if(soundings)this.soundings(g,view,box,style,em,unit);
    if(!plain)this.dangers(g,view,box,style,em);
    this.course(g,view,style,em,plain?-1:next,plain);
    // An overview shows the lines only: its middle is not the boat.
    if(plain){this.wake(g,view,style,em*1.6,track);g.restore();return view}
    this.wake(g,view,style,em,track,x,z);
    this.names(g,view,box,style,em);
    this.own(g,view,box,style,em,{heading:rotate?0:heading,cog:rotate?cog-heading:cog,knots,range,rings,ringUnit});
    g.restore();
    return view;
  }
  // Open water has nothing to show but the graticule.
  grid(g,view,[bx,by,bw,bh],style){
    const gap=1852/(view.scale*1852>260?10:2),reach=hypot(bw,bh)/view.scale;
    g.beginPath();
    for(let i=ceil((view.x-reach)/gap);i*gap<view.x+reach;i++){project(view,i*gap,view.z-reach,p);project(view,i*gap,view.z+reach,q);g.moveTo(...p);g.lineTo(...q)}
    for(let i=ceil((view.z-reach)/gap);i*gap<view.z+reach;i++){project(view,view.x-reach,i*gap,p);project(view,view.x+reach,i*gap,q);g.moveTo(...p);g.lineTo(...q)}
    g.strokeStyle=style.grid;g.lineWidth=1.5;g.stroke();
  }
  soundings(g,view,[bx,by,bw,bh],style,em,unit){
    const {bounds:b,soundings}=this.data,rank=floor(log2(max(b.x1-b.x0,b.z1-b.z0)/8*view.scale/(em*5)));
    g.font='600 '+em+'px Arial,sans-serif';g.fillStyle=style.text;g.textAlign='center';g.textBaseline='middle';
    const small='600 '+round(em*.72)+'px Arial,sans-serif',tail=[],kinds=[];
    for(const s of soundings){
      if(s.rank>rank)break;
      project(view,s.x,s.z,p);
      if(p[0]<bx-em||p[1]<by-em||p[0]>bx+bw+em||p[1]>by+bh+em)continue;
      // Metres carry a small decimal at the foot, feet are whole.
      const n=unit==='ft'?round(s.depth/.3048):s.depth,main=floor(n+1e-6);
      g.fillText(main,round(p[0]),round(p[1]));
      if(unit!=='ft'&&n<20)tail.push(floor((n-main)*10),round(p[0]+em*(main>9?.62:.38)),round(p[1]+em*.32));
      if(s.bottom)kinds.push(s.bottom,round(p[0]+em*.2),round(p[1]+em*1.05));
    }
    if(tail.length){g.font=small;g.textAlign='left';for(let i=0;i<tail.length;i+=3)g.fillText(tail[i],tail[i+1],tail[i+2])}
    if(kinds.length){g.font='italic 400 '+round(em*.8)+'px Arial,sans-serif';g.textAlign='center';for(let i=0;i<kinds.length;i+=3)g.fillText(kinds[i],kinds[i+1],kinds[i+2])}
  }
  dangers(g,view,[bx,by,bw,bh],style,em){
    g.strokeStyle=g.fillStyle=style.text;g.font='italic 400 '+round(em*.8)+'px Arial,sans-serif';g.textAlign='left';g.textBaseline='middle';
    for(const d of this.data.dangers){
      project(view,d.x,d.z,p);
      const [x,y]=p.map(round),r=em*.3;
      if(x<bx-em||y<by-em||x>bx+bw+em||y>by+bh+em)continue;
      g.lineWidth=em*.13;g.beginPath();g.moveTo(x-r,y);g.lineTo(x+r,y);g.moveTo(x,y-r);g.lineTo(x,y+r);g.stroke();
      g.lineCap='round';g.setLineDash([.1,em*.3]);g.beginPath();g.arc(x,y,em*.62,0,7);g.stroke();g.setLineDash([]);g.lineCap='butt';
      g.fillText('Rk',x+em*.85,y);
    }
  }
  course(g,view,style,em,next,plain){
    const {gates,laps,fence,route}=this.data;
    if(fence){
      g.beginPath();
      for(let i=0;i<fence.length;i+=2){project(view,fence[i],fence[i+1],p);i?g.lineTo(...p):g.moveTo(...p)}
      g.closePath();g.strokeStyle=style.fence;g.lineWidth=em*.11;g.setLineDash([em*.75,em*.45]);g.stroke();g.setLineDash([]);
    }
    if(!gates.length)return;
    g.lineJoin='round';g.beginPath();
    for(let i=0;i<route.length;i+=2){project(view,route[i],route[i+1],p);i?g.lineTo(...p):g.moveTo(...p)}
    if(laps)g.closePath();
    g.strokeStyle=style.route;g.lineWidth=em*.2;g.globalAlpha=.8;g.stroke();g.globalAlpha=1;
    if(next>=0){
      // The active leg runs from the boat, as on a plotter that steers "to".
      project(view,gates[next].x,gates[next].z,p);
      g.beginPath();g.moveTo(view.cx,view.cy);g.lineTo(...p);g.strokeStyle=style.leg;g.lineWidth=em*.34;g.stroke();
    }
    if(plain)return;
    for(const m of gates)this.gate(g,view,style,em,m,m.n===next,m.n?String(m.n):laps?'S/F':'');
  }
  // Two buoys, the line between them and the number.
  gate(g,view,style,em,m,active,name){
    project(view,m.x-m.dz*m.half,m.z+m.dx*m.half,p);project(view,m.x+m.dz*m.half,m.z-m.dx*m.half,q);
    g.beginPath();g.moveTo(...p);g.lineTo(...q);g.strokeStyle=style.gate;g.lineWidth=em*.1;g.stroke();
    const r=em*(active?.42:.32);
    g.fillStyle=style.mark;g.strokeStyle=style.edge;g.lineWidth=em*.12;
    for(const [a,b] of [p,q]){g.beginPath();g.moveTo(a,b-r*1.35);g.lineTo(a+r,b);g.lineTo(a,b+r*1.35);g.lineTo(a-r,b);g.closePath();g.fill();g.stroke()}
    project(view,m.x,m.z,p);
    if(active){g.beginPath();g.arc(p[0],p[1],em*.62,0,7);g.strokeStyle=style.leg;g.lineWidth=em*.2;g.stroke()}
    this.tag(g,name,p[0],p[1]-em*1.15,em*1.02,style.name,style.halo,700);
  }
  tag(g,str,x,y,size,color,halo,weight=600,slope=''){
    if(!str)return;
    g.font=slope+weight+' '+size+'px Arial,sans-serif';g.textAlign='center';g.textBaseline='middle';
    g.strokeStyle=halo;g.lineWidth=size*.26;g.lineJoin='round';g.strokeText(str,x,y);
    g.fillStyle=color;g.fillText(str,x,y);
  }
  wake(g,view,style,em,track,x,z){
    if(track.length<2)return;
    g.beginPath();
    for(let i=0;i<track.length;i++){project(view,track.x(i),track.z(i),p);i?g.lineTo(...p):g.moveTo(...p)}
    if(x!==undefined){project(view,x,z,p);g.lineTo(...p)}
    g.strokeStyle=style.track;g.lineWidth=em*.17;g.lineJoin='round';g.stroke();
  }
  names(g,view,[bx,by,bw,bh],style,em){
    for(const n of this.data.names){
      project(view,n.x,n.z,p);
      const half=n.text.length*em*.32;
      if(p[0]>bx+half&&p[1]>by+em&&p[0]<bx+bw-half&&p[1]<by+bh-em){
        // Water has slanted names in the colour of the depths, land upright ones.
        const wet=n.kind==='water'||n.kind==='channel';
        this.tag(g,n.text,round(p[0]),round(p[1]),em*1.12,wet?style.text:style.name,style.halo,wet?600:700,wet?'italic ':'');
      }
    }
  }
  own(g,view,[bx,by],style,em,{heading,cog,knots,range,rings,ringUnit}){
    const {cx,cy,scale}=view,turn=heading*rad;
    if(rings){
      for(let i=1;i<=rings;i++){
        const r=i/rings*range*scale*.96;
        g.strokeStyle=style.ring;g.lineWidth=1.5;g.beginPath();g.arc(cx,cy,r,0,7);g.stroke();
        const d=distance(i/rings*range*.96,ringUnit);
        this.tag(g,d[0]+d[1],cx+r*.707,cy-r*.707,em*.86,style.text,style.halo);
      }
    }
    // Heading line to the edge. Course over ground reaches as far as 12 seconds
    // carry. Its dashes only show when the boat slides.
    g.strokeStyle=style.line;g.lineWidth=em*.1;g.beginPath();g.moveTo(cx,cy);
    const far=hypot(cx-bx,cy-by)*1.5;g.lineTo(cx+far*sin(turn),cy-far*cos(turn));g.stroke();
    const run=knots*.5144*12*scale,slide=abs((cog-heading+540)%360-180);
    if(run>em*1.6){
      const a=cog*rad,ex=cx+run*sin(a),ey=cy-run*cos(a);
      g.strokeStyle=style.cog;g.lineWidth=em*.14;
      if(slide>1.5){g.setLineDash([em*.5,em*.35]);g.beginPath();g.moveTo(cx,cy);g.lineTo(ex,ey);g.stroke();g.setLineDash([])}
      g.fillStyle=style.halo;g.beginPath();g.arc(ex,ey,em*.26,0,7);g.fill();g.stroke();
    }
    shapes??=[hull(),deck()];
    g.save();g.translate(cx,cy);g.rotate(turn);g.scale(em*1.25,em*1.25);
    if(style.disc){
      // A white button with an arrow instead of the outline of a boat.
      g.fillStyle='rgba(10,30,50,.3)';g.beginPath();g.ellipse(0,.12,1.55,1.3,0,0,7);g.fill();
      g.fillStyle=style.disc;g.beginPath();g.ellipse(0,0,1.5,1.24,0,0,7);g.fill();
      g.fillStyle=style.ship;g.beginPath();g.moveTo(0,-.72);g.lineTo(.68,.56);g.lineTo(0,.3);g.lineTo(-.68,.56);g.closePath();g.fill();
      g.restore();return;
    }
    g.fillStyle=style.ship;g.strokeStyle=style.halo;g.lineWidth=.16;g.stroke(shapes[0]);g.fill(shapes[0]);
    g.fillStyle=style.deck;g.fill(shapes[1]);
    g.restore();
  }
  dispose(){for(const {canvas} of this.maps.values())canvas.width=canvas.height=0;this.maps.clear()}
}
