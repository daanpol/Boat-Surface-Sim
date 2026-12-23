// Houses from footprints. A row of the buildings list becomes walls with
// windows, a roof with overhang and the small things that make it a house.
// Three levels: 0 real depth around every window, 1 windows as flat panes,
// 2 walls with a dark band per storey. Pure geometry, runs in Node.
//
// A wall is drawn in its own frame: u to the right as seen from outside,
// v up from the floor, w out of the wall, metres.
import {layerOf} from './surfaces.js';
import {special} from './codes.js';

const {hypot,cos,sin,abs,min,max,round,floor}=Math;
const clamp=(x,a,b)=>min(b,max(a,x));

// ---- chance -------------------------------------------------------------------------

function dice(seed){
  let s=(seed*4294967296)>>>0||1;
  const next=()=>{s=Math.imul(s^s>>>15,0x2c1b3c6d);s=Math.imul(s^s>>>12,0x297a2d39);s^=s>>>15;s=s>>>0||1;return s/4294967296};
  next();next();
  return {next,chance:p=>next()<p,range:(a,b)=>a+(b-a)*next(),pick:a=>a[floor(next()*a.length)]};
}

// ---- colours and surfaces ---------------------------------------------------------------

const part=v=>{const c=v/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4};
// '#rrggbb' to square root coded linear bytes, the coding of the vertex stream.
export function tone(hex,k=1){
  const n=parseInt(hex.slice(1),16);
  return [n>>16&255,n>>8&255,n&255].map(v=>min(255,round(255*Math.sqrt(part(v)*k))));
}
const paint=(surface,hex,rough,{metal=0,bits=0,k=1}={})=>({layer:special[surface]??layerOf[surface],tone:tone(hex,k),rough:round(rough*255),metal:round(metal*255),bits});

// ---- footprints ---------------------------------------------------------------------------

const area=p=>p.reduce((s,[x,z],i)=>{const [a,b]=p[(i+1)%p.length];return s+x*b-a*z},0)/2;

// Outward side of an edge is to the left when z points down the page. Drops points that lie on a line.
export function cleanRing(ring){
  let p=ring.filter(([x,z],i)=>{const [a,b]=ring[(i+ring.length-1)%ring.length];return hypot(x-a,z-b)>.15});
  p=p.filter(([x,z],i)=>{
    const [ax,az]=p[(i+p.length-1)%p.length],[bx,bz]=p[(i+1)%p.length];
    return abs((x-ax)*(bz-az)-(z-az)*(bx-ax))/(hypot(bx-ax,bz-az)||1)>.12;
  });
  return area(p)<0?p.reverse():p;
}

// The direction in which the box around the footprint is smallest.
export function boxAround(ring){
  let best=null;
  for(let i=0;i<ring.length;i++){
    const [ax,az]=ring[i],[bx,bz]=ring[(i+1)%ring.length],l=hypot(bx-ax,bz-az);
    if(l<1)continue;
    const c=(bx-ax)/l,s=(bz-az)/l;
    let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity;
    for(const [x,z] of ring){const u=x*c+z*s,v=z*c-x*s;u0=min(u0,u);u1=max(u1,u);v0=min(v0,v);v1=max(v1,v)}
    const a=(u1-u0)*(v1-v0);
    if(!best||a<best.a-.01)best={a,c,s,u0,u1,v0,v1};
  }
  return best;
}

// Cover the footprint with a few rectangles. Every one carries its own roof,
// and where two meet the roofs grow into each other as real ones do.
export function wings(ring,box){
  const {c,s}=box,pts=ring.map(([x,z])=>[x*c+z*s,z*c-x*s]);
  const cuts=k=>{const v=[...new Set(pts.map(p=>round(p[k]*4)/4))].sort((a,b)=>a-b),out=[v[0]];for(const x of v)if(x-out[out.length-1]>.9)out.push(x);out[out.length-1]=max(out[out.length-1],v[v.length-1]);return out};
  const us=cuts(0),vs=cuts(1),nu=us.length-1,nv=vs.length-1;
  if(nu<1||nv<1)return [[box.u0,box.v0,box.u1,box.v1]];
  const inside=(u,v)=>{let hit=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const [a,b]=pts[i],[d,e]=pts[j];if(b>v!==e>v&&u<(d-a)*(v-b)/(e-b)+a)hit=!hit}return hit};
  const cell=[];
  for(let j=0;j<nv;j++)for(let i=0;i<nu;i++)cell.push(inside((us[i]+us[i+1])/2,(vs[j]+vs[j+1])/2)?1:0);
  const size=(i,j)=>(us[i+1]-us[i])*(vs[j+1]-vs[j]);
  const all=cell.reduce((t,v,k)=>t+v*size(k%nu,floor(k/nu)),0),out=[];
  let covered=0;
  while(out.length<4&&covered<.96*all){
    let best=null;
    for(let j0=0;j0<nv;j0++)for(let i0=0;i0<nu;i0++)for(let j1=j0;j1<nv;j1++)for(let i1=i0;i1<nu;i1++){
      let fresh=0,ok=true;
      for(let j=j0;j<=j1&&ok;j++)for(let i=i0;i<=i1;i++){const v=cell[j*nu+i];if(!v){ok=false;break}if(v===1)fresh+=size(i,j)}
      if(ok&&(!best||fresh>best.fresh+.01))best={fresh,i0,j0,i1,j1};
    }
    if(!best||best.fresh<2)break;
    for(let j=best.j0;j<=best.j1;j++)for(let i=best.i0;i<=best.i1;i++)cell[j*nu+i]=2;
    covered+=best.fresh;out.push([us[best.i0],vs[best.j0],us[best.i1+1],vs[best.j1+1]]);
  }
  return out.length?out:[[box.u0,box.v0,box.u1,box.v1]];
}

// ---- pen ------------------------------------------------------------------------------------

const OCT=32767;
// Writes flat faces into the store. Occlusion per corner.
export class Pen{
  constructor(store){this.store=store}
  face(points,uv,m,open=1){
    const s=this.store,n=points.length,a=points[0],b=points[1],last=points[n-1];
    const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=last[0]-a[0],vy=last[1]-a[1],vz=last[2]-a[2];
    const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,l=abs(nx)+abs(ny)+abs(nz)||1;
    let p=nx/l,q=ny/l;
    if(nz<0){const t=(1-abs(q))*(p<0?-1:1);q=(1-abs(p))*(q<0?-1:1);p=t}
    s.room(n,3*(n-2));
    const base=s.vertices,each=open.length>0,{position,normal,uv:map,tone:t,kind:k}=s,[r,g,h]=m.tone;
    for(let i=0;i<n;i++){
      const j=base+i,at=points[i],o=4*j;
      position[3*j]=at[0];position[3*j+1]=at[1];position[3*j+2]=at[2];
      normal[2*j]=p*OCT;normal[2*j+1]=q*OCT;map[2*j]=uv[i][0];map[2*j+1]=uv[i][1];
      t[o]=r;t[o+1]=g;t[o+2]=h;t[o+3]=255*(each?open[i]:open);
      k[o]=m.layer;k[o+1]=m.rough;k[o+2]=m.bits;k[o+3]=m.metal;
    }
    for(let i=2;i<n;i++){s.index[s.indices++]=base;s.index[s.indices++]=base+i-1;s.index[s.indices++]=base+i}
    s.vertices+=n;
  }
}

// Frame of a wall or of any upright plane.
class Wall{
  constructor(pen,ox,oy,oz,rx,rz){Object.assign(this,{pen,ox,oy,oz,rx,rz,nx:-rz,nz:rx})}
  at(u,v,w=0){return [this.ox+this.rx*u+this.nx*w,this.oy+v,this.oz+this.rz*u+this.nz*w]}
  // Upright panel. dark: occlusion at the lower and the upper edge.
  panel(u0,v0,u1,v1,m,{w=0,low=1,high=1,pane=false}={}){
    if(u1-u0<.01||v1-v0<.01)return;
    const uv=pane?[[0,0],[u1-u0,0],[u1-u0,v1-v0],[0,v1-v0]]:[[u0,v0],[u1,v0],[u1,v1],[u0,v1]];
    this.pen.face([this.at(u0,v0,w),this.at(u1,v0,w),this.at(u1,v1,w),this.at(u0,v1,w)],uv,m,[low,low,high,high]);
  }
  // Box that stands out of the wall from w0 to w1. Only the faces that can be seen.
  box(u0,v0,w0,u1,v1,w1,m,{open=1,under=true,top=true,ends=true}={}){
    const a=this,P=(u,v,w)=>a.at(u,v,w),d=w1-w0,L=u1-u0,H=v1-v0,f=(p,uv,o)=>a.pen.face(p,uv,m,o*open);
    f([P(u0,v0,w1),P(u1,v0,w1),P(u1,v1,w1),P(u0,v1,w1)],[[u0,v0],[u1,v0],[u1,v1],[u0,v1]],1);
    if(top)f([P(u0,v1,w1),P(u1,v1,w1),P(u1,v1,w0),P(u0,v1,w0)],[[0,0],[L,0],[L,d],[0,d]],1);
    if(under)f([P(u0,v0,w0),P(u1,v0,w0),P(u1,v0,w1),P(u0,v0,w1)],[[0,0],[L,0],[L,d],[0,d]],.55);
    if(ends){
      f([P(u1,v0,w1),P(u1,v0,w0),P(u1,v1,w0),P(u1,v1,w1)],[[0,0],[d,0],[d,H],[0,H]],.85);
      f([P(u0,v0,w0),P(u0,v0,w1),P(u0,v1,w1),P(u0,v1,w0)],[[0,0],[d,0],[d,H],[0,H]],.85);
    }
  }
}

// ---- looks of the regions -----------------------------------------------------------------------

const looks={
  keys:{
    walls:[['siding',.45],['stucco',.35],['batten',.2]],
    colours:['#f3f0e6','#f6e9c9','#dfe9e6','#cfe0e4','#f2d9c4','#e6e3da','#f7f4ee','#cfdcc9','#f0dfa8','#e9cfc4','#b9d3d6','#d9d4c8'],
    trim:['#ffffff','#f7f5ef','#fbfaf6'],shutter:['#2f6f78','#3f7d6a','#e4e2da','#7aa7b0','#355a78','#a4573f'],
    roofs:[['seam',.62],['shingle',.26],['tile',.12]],bay:2.7,window:[.95,1.25],sill:.85,shutters:.45,overhang:.7,pitch:.42,stilts:.45
  },
  seattle:{
    walls:[['siding',.62],['batten',.12],['stucco',.14],['brick',.12]],
    colours:['#b7b8b2','#8d9690','#5f6b6e','#d8d4c8','#efece3','#7a6a58','#4a5358','#a99b84','#6d7a6a','#c9cfd0','#3f4648','#9c8468'],
    trim:['#f4f3ee','#ffffff','#e8e4d8','#2f3335'],shutter:['#2f3b40'],
    roofs:[['shingle',.86],['seam',.14]],bay:2.6,window:[1.5,1.45],sill:.75,shutters:.05,overhang:.65,pitch:.55,stilts:0
  },
  como:{
    walls:[['stucco',.88],['stone',.12]],
    colours:['#e8cf9a','#e9d8b2','#d9a76a','#f0e2c0','#dcb48c','#e6c3a0','#c98f68','#efe6d2','#d8c39a','#e2a98a','#f3ead6','#cdb588'],
    trim:['#e9e2d2','#d8cfbc','#f4efe2'],shutter:['#3d5a43','#4d4032','#5b6b5a','#6a4a34','#7b7466','#31493f'],
    roofs:[['tile',1]],bay:2.7,window:[.95,1.65],sill:.75,shutters:.9,overhang:.75,pitch:.42,stilts:0
  },
  florida:{
    walls:[['stucco',.62],['siding',.38]],
    colours:['#efe8d8','#e6d8bd','#f4f0e6','#d9dfd6','#e9cdb0','#dcd6c6','#c9d6da'],
    trim:['#ffffff','#f4f1e8'],shutter:['#3a5a60','#e8e4da','#6b4a38'],
    roofs:[['shingle',.72],['tile',.12],['seam',.16]],bay:2.9,window:[1.1,1.25],sill:.85,shutters:.2,overhang:.6,pitch:.42,stilts:0
  }
};
const regionOf={keys:'keys',hydro:'seattle',washington:'seattle',como:'como',f1:'florida',jam:'florida'};
const weighted=(list,x)=>{let t=0;for(const [name,p] of list){t+=p;if(x<t)return name}return list[0][0]};
const roofColours={seam:['#dfe3e4','#c9d0d3','#eef0f0','#9fb3b8','#8f3f35','#5f7d78'],shingle:['#6b6763','#565452','#7b7064','#8a8176','#4c4f54'],
  tile:['#b5694a','#a85b3e','#c07f5c','#9c5a42'],gravel:['#c9c7c0','#e6e6e2','#a9a69e']};

const pairs=p=>typeof p[0]==='number'?Array.from({length:p.length/2},(_,i)=>[p[2*i],p[2*i+1]]):p;
const hex=c=>'#'+c.map(v=>round(255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055)).toString(16).padStart(2,'0')).join('');
// Two spellings of a row are in use: long names, and p y h r with a palette.
export function readRow(row,palette=[]){
  if(row.ring)return {...row,ring:pairs(row.ring)};
  const {p,y=0,h=6,r,wall,top,...rest}=row,colour=v=>v===undefined?undefined:typeof v==='string'?v:hex(typeof v==='number'?palette[v]:v);
  return {...rest,ring:pairs(p),base:y,eave:y+h,ridge:r===undefined?undefined:y+r,wallColour:colour(wall),roofColour:colour(top)};
}

// Everything that is decided once per house, before any level is drawn.
export function plan(row,region){
  const ring=cleanRing(row.ring);
  if(ring.length<3)return null;
  const box=boxAround(ring);
  if(!box)return null;
  const [sx,sz]=ring[0],seed=row.seed??abs(sin(sx*12.9898+sz*78.233)*43758.5453)%1,d=dice(seed);
  const look=looks[region],long=max(box.u1-box.u0,box.v1-box.v0),short=min(box.u1-box.u0,box.v1-box.v0),a=area(ring);
  const base=row.base??0,eave=max(base+2.3,row.eave??base+3),ridge=max(eave,row.ridge??(row.roof&&row.roof!=='flat'?eave+.5*short*look.pitch:eave));
  let use=row.use??(a>900?'commercial':eave-base>10?'apartments':a<32?'shed':long/short>3.2&&eave-base<4.2?'trailer':'house');
  const roof=row.roof??(use==='commercial'||use==='hotel'||use==='apartments'||ridge-eave<.5&&a>260?'flat':a>420?'hip':d.chance(.5)?'gable':'hip');
  const big=['commercial','hotel','apartments','industrial'].includes(use);
  const wall=use==='trailer'?'siding':use==='industrial'?'seam':big?'stucco':weighted(look.walls,d.next());
  const kind=roof==='flat'?'gravel':use==='trailer'||use==='industrial'?'seam':weighted(look.roofs,d.next());
  const height=eave-base,storeys=row.levels??max(1,round(height/3.05));
  return {row,ring,box,seed,look,region,use,roof,base,eave,ridge,storeys,long,short,big,
    stilts:!big&&look.stilts>0&&storeys>=2&&d.next()<look.stilts*1.6,
    wall:paint(wall,row.wallColour??d.pick(look.colours),wall==='brick'?.88:.75),
    trim:paint('plain',d.pick(look.trim),.5),shutter:paint('plain',d.pick(look.shutter),.55),
    top:paint(kind,row.roofColour??d.pick(roofColours[kind]),kind==='seam'?.42:.9,{metal:kind==='seam'?.55:0}),
    shutters:!big&&d.next()<look.shutters,louvre:region==='keys'&&d.chance(.4),porch:!big&&use!=='shed'&&d.chance(.55),dice:seed};
}

const glass=paint('glass','#141c20',.05),dark=paint('plain','#1b1d1f',.7),concrete=paint('concrete','#b9b5aa',.88),plinth=paint('stone','#9b9488',.9),
  rail=paint('metal','#8d9396',.5,{metal:1}),iron=paint('plain','#22262a',.6),wood=paint('timber','#8a7660',.9),aircon=paint('plain','#c9cbc9',.6),
  door=['#6b4a34','#2f4a55','#7a2f2a','#e9e6de','#3d5a43'].map(h=>paint('plain',h,.5)),awning=['#2f5f73','#a43b32','#e8e4d6','#3f6b4f'].map(h=>paint('fabric',h,.85)),
  roller=paint('siding','#e4e4e0',.55);

// ---- one wall ----------------------------------------------------------------------------------------

function windowHole(w,u0,v0,u1,v1,p,level,{sill=true,shutters=p.shutters,frame=.07,deep=.16}={}){
  if(level===1){w.panel(u0,v0,u1,v1,glass,{w:.02,pane:true});return}
  const m=p.wall,t=p.trim;
  // Reveal, frame, a bar in the middle, the pane.
  w.pen.face([w.at(u0,v0,0),w.at(u0,v0,-deep),w.at(u0,v1,-deep),w.at(u0,v1,0)],[[0,v0],[deep,v0],[deep,v1],[0,v1]],m,[.8,.5,.4,.6]);
  w.pen.face([w.at(u1,v0,-deep),w.at(u1,v0,0),w.at(u1,v1,0),w.at(u1,v1,-deep)],[[0,v0],[deep,v0],[deep,v1],[0,v1]],m,[.5,.8,.6,.4]);
  w.pen.face([w.at(u0,v1,-deep),w.at(u1,v1,-deep),w.at(u1,v1,0),w.at(u0,v1,0)],[[u0,0],[u1,0],[u1,deep],[u0,deep]],m,.45);
  w.pen.face([w.at(u0,v0,0),w.at(u1,v0,0),w.at(u1,v0,-deep),w.at(u0,v0,-deep)],[[u0,0],[u1,0],[u1,deep],[u0,deep]],t,.8);
  const f=frame,b=-deep+.03;
  w.panel(u0,v0,u1,v0+f,t,{w:b,low:.7,high:.7});w.panel(u0,v1-f,u1,v1,t,{w:b,low:.5,high:.5});
  w.panel(u0,v0+f,u0+f,v1-f,t,{w:b,low:.7,high:.55});w.panel(u1-f,v0+f,u1,v1-f,t,{w:b,low:.7,high:.55});
  const W=u1-u0,H=v1-v0;
  if(W>1.25)w.panel((u0+u1)/2-.03,v0+f,(u0+u1)/2+.03,v1-f,t,{w:b+.005,low:.7,high:.6});
  else if(H>1)w.panel(u0+f,v0+H*.52,u1-f,v0+H*.52+.05,t,{w:b+.005,low:.65,high:.65});
  w.panel(u0+f,v0+f,u1-f,v1-f,glass,{w:b-.02,pane:true,low:.8,high:.7});
  if(sill)w.box(u0-.08,v0-.09,0,u1+.08,v0,.07,t);
  if(shutters&&W<1.5){
    const s=W*.5,k=p.shutter;
    if(p.louvre){
      // Bahama shutter: hinged at the top, pushed out at the foot.
      const o=.42;
      w.pen.face([w.at(u0-.05,v0,o),w.at(u1+.05,v0,o),w.at(u1+.05,v1+.05,.05),w.at(u0-.05,v1+.05,.05)],[[0,0],[W,0],[W,H],[0,H]],{...k,layer:layerOf.siding},1);
      w.pen.face([w.at(u1+.05,v0,o-.03),w.at(u0-.05,v0,o-.03),w.at(u0-.05,v1+.05,.02),w.at(u1+.05,v1+.05,.02)],[[0,0],[W,0],[W,H],[0,H]],k,.4);
    }else for(const [a,c] of [[u0-s-.04,u0-.04],[u1+.04,u1+s+.04]])w.box(a,v0-.02,0,c,v1+.02,.045,{...k,layer:layerOf.siding},{top:false,under:false});
  }
}

// One storey of one wall: strips above and below, piers between the holes.
function storey(w,L,v0,v1,holes,p,level,foot,head){
  const m=p.wall,shade=v=>foot?clamp(.62+v*.32,.62,1):1;
  if(level===2||!holes.length){
    w.panel(0,v0,L,v1,m,{low:shade(v0),high:head?.8:shade(v1)});
    if(level===2&&holes.length){
      // A band with the share of glass keeps the far wall as dark as the near one.
      const h=holes[0],cover=holes.reduce((s,x)=>s+x.u1-x.u0,0)/L,t=p.wall.tone.map((c,i)=>round(c+(glass.tone[i]-c)*min(.8,1.15*cover)));
      w.panel(L*.04,h.v0,L*.96,h.v1,{...p.wall,tone:t,layer:0,rough:90},{w:.03});
    }
    return;
  }
  if(level===1){
    w.panel(0,v0,L,v1,m,{low:shade(v0),high:head?.75:shade(v1)});
    for(const h of holes)if(h.leaf)w.panel(h.u0,h.v0,h.u1,h.v1,h.leaf,{w:.02});else windowHole(w,h.u0,h.v0,h.u1,h.v1,p,1);
    return;
  }
  let u=0;
  for(const h of holes){
    w.panel(u,v0,h.u0,v1,m,{low:shade(v0),high:head?.7:shade(v1)});
    w.panel(h.u0,v0,h.u1,h.v0,m,{low:shade(v0),high:shade(h.v0)});
    w.panel(h.u0,h.v1,h.u1,v1,m,{low:shade(h.v1),high:head?.7:shade(v1)});
    if(h.leaf){
      const d=.09;
      w.panel(h.u0,h.v0,h.u1,h.v1,h.leaf,{w:-d,low:.7,high:.55});
      w.pen.face([w.at(h.u0,h.v0,0),w.at(h.u0,h.v0,-d),w.at(h.u0,h.v1,-d),w.at(h.u0,h.v1,0)],[[0,0],[d,0],[d,2],[0,2]],p.trim,.6);
      w.pen.face([w.at(h.u1,h.v0,-d),w.at(h.u1,h.v0,0),w.at(h.u1,h.v1,0),w.at(h.u1,h.v1,-d)],[[0,0],[d,0],[d,2],[0,2]],p.trim,.6);
      w.pen.face([w.at(h.u0,h.v1,-d),w.at(h.u1,h.v1,-d),w.at(h.u1,h.v1,0),w.at(h.u0,h.v1,0)],[[0,0],[1,0],[1,d],[0,d]],p.trim,.5);
    }else windowHole(w,h.u0,h.v0,h.u1,h.v1,p,0,h);
    u=h.u1;
  }
  w.panel(u,v0,L,v1,m,{low:shade(v0),high:head?.7:shade(v1)});
}

function holesOf(L,v0,h,p,d,{ground,front}){
  const {look,use}=p,out=[];
  if(L<1.7||use==='shed'&&L<3)return out;
  if(use==='industrial')return ground&&front&&L>6?[{u0:L/2-2,u1:L/2+2,v0,v1:v0+3.6,leaf:roller}]:out;
  if(use==='commercial'&&ground&&front){
    // Shop front: wide panes between slim piers.
    const n=max(1,round(L/3.6)),b=L/n;
    for(let i=0;i<n;i++)out.push({u0:i*b+.25,u1:(i+1)*b-.25,v0:v0+.35,v1:v0+min(h-.5,2.75),sill:false,shutters:false});
    return out;
  }
  const n=max(1,round(L/look.bay)),b=L/n,[ww,wh]=look.window,hotel=use==='hotel'||use==='apartments';
  const doorAt=ground&&front?floor(d.next()*n):-1;
  for(let i=0;i<n;i++){
    const c=(i+.5)*b;
    if(i===doorAt&&!hotel){
      if(b>2.6&&p.region!=='como'&&d.chance(.4)&&L>7){out.push({u0:c-1.25,u1:c+1.25,v0:v0+.02,v1:v0+2.15,leaf:roller});continue}
      out.push({u0:c-.48,u1:c+.48,v0:v0+.02,v1:v0+2.1,leaf:d.pick(door)});continue;
    }
    if(!hotel&&d.chance(front?.08:.22))continue;
    const tall=hotel&&front||p.region==='seattle'&&front&&d.chance(.3),w=min(b-.5,(tall?1.9:ww)*(d.chance(.12)?.62:1)),low=tall?v0+.08:v0+look.sill,high=min(v0+h-.28,tall?v0+2.25:low+wh);
    if(high-low>.4&&w>.35)out.push({u0:c-w/2,u1:c+w/2,v0:low,v1:high,sill:!tall,shutters:p.shutters&&!tall,balcony:tall});
  }
  return out;
}

function railing(w,u0,u1,v,d,p,level){
  const m=p.region==='como'?iron:p.big?rail:p.trim,h=1.0;
  if(level===0){
    w.box(u0,v+h-.05,d-.05,u1,v+h,d,m);
    const n=max(2,round((u1-u0)/.14));
    for(let i=0;i<=n;i++){const u=u0+(u1-u0-.02)*i/n;w.panel(u,v+.06,u+.022,v+h-.05,m,{w:d-.02})}
    for(const u of [u0,u1-.04])w.box(u,v,.02,u+.04,v+h,d,m,{ends:true});
  }else w.panel(u0,v+.05,u1,v+h,{...m,tone:m.tone.map((c,i)=>round((c+p.wall.tone[i])/2))},{w:d});
}

// ---- roofs ----------------------------------------------------------------------------------------------

// A roof over one rectangle in the turned frame of the house.
function roofOver(pen,p,rect,level,first){
  const {box,eave,ridge,top,trim,look}=p,{c,s}=box,world=(u,v,y)=>[u*c-v*s,y,u*s+v*c];
  const o=level===2?look.overhang*.8:look.overhang;
  let [u0,v0,u1,v1]=rect;
  const wide=u1-u0,deep=v1-v0,along=p.row.ridgeDir!==undefined?abs(cos(p.row.ridgeDir)*s+sin(p.row.ridgeDir)*c)>.7:wide>=deep;
  const half=(along?deep:wide)/2,rise=first&&ridge>eave+.4?ridge-eave:max(.25,half*look.pitch),pitch=rise/half;
  const drop=o*pitch,y0=eave-drop,yr=eave+rise,L=hypot(half+o,rise+drop),thick=.16;
  const P=along?world:(a,b,y)=>world(b,a,y),[a0,a1,b0,b1]=along?[u0,u1,v0,v1]:[v0,v1,u0,u1],mid=(b0+b1)/2;
  const face=(pts,uv,m,k)=>pen.face(along?pts:[...pts].reverse(),along?uv:[...uv].reverse(),m,k);
  const under={...trim,tone:trim.tone.map(v=>round(v*.8))};
  const len=a1-a0+2*o;
  if(p.roof==='hip'&&a1-a0>=2*half*.98){
    const e=a0+half,f=a1-half,run=hypot(half+o,rise+drop);
    // Outside is up: walk so that the normal points to the sky.
    face([P(a0-o,b1+o,y0),P(a1+o,b1+o,y0),P(f,mid,yr),P(e,mid,yr)],[[0,0],[len,0],[len-half-o,L],[half+o,L]],top,1);
    face([P(a1+o,b0-o,y0),P(a0-o,b0-o,y0),P(e,mid,yr),P(f,mid,yr)],[[0,0],[len,0],[len-half-o,L],[half+o,L]],top,1);
    face([P(a1+o,b1+o,y0),P(a1+o,b0-o,y0),P(f,mid,yr)],[[0,0],[2*(half+o),0],[half+o,run]],top,1);
    face([P(a0-o,b0-o,y0),P(a0-o,b1+o,y0),P(e,mid,yr)],[[0,0],[2*(half+o),0],[half+o,run]],top,1);
    if(level<2){
      const ring=[[a0-o,b1+o],[a1+o,b1+o],[a1+o,b0-o],[a0-o,b0-o]];
      ring.forEach(([a,b],i)=>{const [q,r]=ring[(i+1)%4],l=hypot(q-a,r-b);
        face([P(a,b,y0-thick),P(q,r,y0-thick),P(q,r,y0),P(a,b,y0)],[[0,0],[l,0],[l,thick],[0,thick]],trim,.9)});
      face([P(a0-o,b0-o,y0-thick),P(a1+o,b0-o,y0-thick),P(a1+o,b1+o,y0-thick),P(a0-o,b1+o,y0-thick)],[[0,0],[len,0],[len,deep],[0,deep]],under,.45);
      if(level===0&&p.region!=='keys')for(const [q,r] of [[[a0-o,b0-o],e],[[a0-o,b1+o],e],[[a1+o,b0-o],f],[[a1+o,b1+o],f]]){
        // Hip caps.
        const g=P(q[0],q[1],y0+.05),h=P(r,mid,yr+.06),side=(q[1]<mid?1:-1)*(r===e?1:-1);
        const w=.12,i=P(q[0]+w*side,q[1],y0+.03),j=P(r+w*side,mid,yr+.02);
        pen.face([g,i,j,h],[[0,0],[w,0],[w,L],[0,L]],{...top,tone:top.tone.map(v=>round(v*.85)),layer:1},1);
      }
    }
    return;
  }
  // Gable, and hip on a square plan as a pyramid of two low gables is never built: treat as gable.
  const sides=p.roof==='shed'?1:2;
  if(sides===1){
    const yh=eave+max(rise,.6),l=hypot(deep+2*o,yh-y0);
    face([P(a0-o,b1+o,y0),P(a1+o,b1+o,y0),P(a1+o,b0-o,yh),P(a0-o,b0-o,yh)],[[0,0],[len,0],[len,l],[0,l]],top,1);
    if(level<2)face([P(a0-o,b0-o,yh-thick),P(a1+o,b0-o,yh-thick),P(a1+o,b1+o,y0-thick),P(a0-o,b1+o,y0-thick)],[[0,0],[len,0],[len,l],[0,l]],under,.5);
  }else{
    face([P(a0-o,b1+o,y0),P(a1+o,b1+o,y0),P(a1+o,mid,yr),P(a0-o,mid,yr)],[[0,0],[len,0],[len,L],[0,L]],top,1);
    face([P(a1+o,b0-o,y0),P(a0-o,b0-o,y0),P(a0-o,mid,yr),P(a1+o,mid,yr)],[[0,0],[len,0],[len,L],[0,L]],top,1);
    // Gable walls stand in the plane of the house.
    face([P(a1,b1,eave-.02),P(a1,b0,eave-.02),P(a1,mid,yr-.02)],[[0,3],[2*half,3],[half,3+rise]],p.wall,[.8,.8,.75]);
    face([P(a0,b0,eave-.02),P(a0,b1,eave-.02),P(a0,mid,yr-.02)],[[0,3],[2*half,3],[half,3+rise]],p.wall,[.8,.8,.75]);
    if(level<2){
      for(const [b,sgn] of [[b1+o,1],[b0-o,-1]]){
        const e0=sgn>0?a0-o:a1+o,e1=sgn>0?a1+o:a0-o;
        face([P(e0,b,y0-thick),P(e1,b,y0-thick),P(e1,b,y0),P(e0,b,y0)],[[0,0],[len,0],[len,thick],[0,thick]],trim,.9);
        // Soffit follows the slope.
        face([P(e1,b,y0-thick),P(e0,b,y0-thick),P(e0,mid,yr-thick),P(e1,mid,yr-thick)],[[0,0],[len,0],[len,L],[0,L]],under,.42);
      }
      for(const [a,sgn] of [[a0-o,-1],[a1+o,1]])for(const [b,q] of [[b0-o,1],[b1+o,-1]]){
        const pts=[P(a,b,y0-thick-.04),P(a,mid,yr-thick-.04),P(a,mid,yr+.01),P(a,b,y0+.01)];
        face(sgn*q>0?pts.reverse():pts,[[0,0],[L,0],[L,.2],[0,.2]],trim,.95);
      }
      if(level===0)face([P(a0-o,mid+.13,yr-.02),P(a1+o,mid+.13,yr-.02),P(a1+o,mid,yr+.05),P(a0-o,mid,yr+.05)],[[0,0],[len,0],[len,.13],[0,.13]],trim,1),
        face([P(a1+o,mid-.13,yr-.02),P(a0-o,mid-.13,yr-.02),P(a0-o,mid,yr+.05),P(a1+o,mid,yr+.05)],[[0,0],[len,0],[len,.13],[0,.13]],trim,1);
    }
  }
}

// Ear clipping for flat roofs of any plan.
export function triangulate(ring){
  const p=ring.map((q,i)=>i),out=[],cross=(a,b,c)=>(ring[b][0]-ring[a][0])*(ring[c][1]-ring[a][1])-(ring[b][1]-ring[a][1])*(ring[c][0]-ring[a][0]);
  let guard=4*p.length;
  while(p.length>3&&guard--){
    for(let i=0;i<p.length;i++){
      const a=p[(i+p.length-1)%p.length],b=p[i],c=p[(i+1)%p.length];
      if(cross(a,b,c)<=1e-9)continue;
      if(p.some(q=>q!==a&&q!==b&&q!==c&&cross(a,b,q)>=0&&cross(b,c,q)>=0&&cross(c,a,q)>=0))continue;
      out.push([a,b,c]);p.splice(i,1);break;
    }
  }
  if(p.length===3)out.push(p);
  return out;
}

function flatRoof(pen,p,level){
  const {ring,eave,top,trim}=p,h=p.big?.7:.25,y=eave;
  for(const [a,b,c] of triangulate(ring)){
    const q=[c,b,a].map(i=>[ring[i][0],y,ring[i][1]]);
    pen.face(q,q.map(([x,,z])=>[x,z]),top,.92);
  }
  ring.forEach(([ax,az],i)=>{
    const [bx,bz]=ring[(i+1)%ring.length],L=hypot(bx-ax,bz-az),w=new Wall(pen,bx,y,bz,(ax-bx)/L,(az-bz)/L);
    w.panel(-.02,-.05,L+.02,h,p.wall,{w:.02});
    pen.face([w.at(L,0,-.22),w.at(0,0,-.22),w.at(0,h,-.22),w.at(L,h,-.22)],[[0,0],[L,0],[L,h],[0,h]],p.wall,[.6,.6,.9,.9]);
    if(level<2)w.box(-.06,h,-.26,L+.06,h+.08,.06,trim);else pen.face([w.at(0,h,.02),w.at(L,h,.02),w.at(L,h,-.22),w.at(0,h,-.22)],[[0,0],[L,0],[L,.2],[0,.2]],trim,1);
  });
}

// ---- the whole house ------------------------------------------------------------------------------------------

export function house(pen,p,level){
  const {ring,base,eave,storeys,look,use}=p,d=dice(p.seed*.731+.1),n=ring.length;
  const foot=base-1.2,first=p.stilts?1:0,h=(eave-base)/storeys;
  // The front looks along the longest edge, away from the back garden.
  let front=0,longest=0;
  ring.forEach(([ax,az],i)=>{const [bx,bz]=ring[(i+1)%n],l=hypot(bx-ax,bz-az);if(l>longest){longest=l;front=i}});
  if(use==='canopy'){
    const w=[0,0,0,0].map((_,i)=>[i&1?p.box.u1-.4:p.box.u0+.4,i&2?p.box.v1-.4:p.box.v0+.4]);
    for(const [u,v] of w){const x=u*p.box.c-v*p.box.s,z=u*p.box.s+v*p.box.c,q=new Wall(pen,x-.1,foot,z+.1,1,0);q.box(0,0,-.2,.2,eave-foot,0,p.trim,{under:false,top:false});q.panel(0,0,.2,eave-foot,p.trim,{w:0});
      new Wall(pen,x+.1,foot,z-.1,-1,0).panel(0,0,.2,eave-foot,p.trim)}
  }else ring.forEach(([ax,az],i)=>{
    const [bx,bz]=ring[(i+1)%n],L=hypot(bx-ax,bz-az);
    if(L<.2)return;
    const w=new Wall(pen,bx,base,bz,(ax-bx)/L,(az-bz)/L),isFront=i===front||L>.8*longest&&d.chance(.7);
    if(p.stilts){
      // Open ground floor on piles, half of it closed with lattice or a garage.
      const k=max(1,round(L/3.2));
      for(let j=0;j<=k;j++){const u=clamp(L*j/k,.18,L-.18);w.box(u-.15,-1.2,-.3,u+.15,h,0,concrete,{under:false,top:false,open:.8})}
      if(d.chance(.4))w.panel(.2,0,L-.2,h-.1,p.wall,{w:-.12,low:.5,high:.5});
      w.panel(0,h-.35,L,h,p.trim,{low:.7,high:.8});
    }else{
      const stone=p.region==='como',t=stone?.7:.35;
      if(level<2){w.box(-.03,-1.2,0,L+.03,t,.04,stone?plinth:concrete,{under:false,ends:false,open:.75});}
      else w.panel(0,-1.2,L,0,concrete,{low:.6,high:.7});
    }
    for(let f=first;f<storeys;f++){
      // Where the neighbour stands against this wall there is nothing to look out at.
      const v0=f*h,v1=(f+1)*h,blind=(p.shared?.[i]??-Infinity)>base+v0+.6,all=holesOf(L,v0,h,p,d,{ground:f===0,front:isFront}),holes=blind?[]:all;
      storey(w,L,v0,v1,holes,p,level,f===0,f===storeys-1&&p.roof!=='flat');
      if(level<2)for(const q of holes)if(q.balcony&&f>0){
        const o=1.15,u0=max(0,q.u0-.5),u1=min(L,q.u1+.5);
        w.box(u0,v0-.12,0,u1,v0+.03,o,p.region==='como'?paint('ashlar','#c9c0ae',.85):concrete,{under:true});
        railing(w,u0,u1,v0+.03,o,p,level);
      }
      if(level===0&&p.region==='como'&&f>0)w.box(-.02,v0-.07,0,L+.02,v0+.07,.05,p.trim,{ends:false});
      if(use==='commercial'&&f===0&&isFront&&level<2&&d.chance(.7)){
        // Canvas above the shop windows and a board for the name.
        const a=d.pick(awning),v=v0+min(h-.3,3.0);
        pen.face([w.at(.3,v-.75,1.3),w.at(L-.3,v-.75,1.3),w.at(L-.3,v,.03),w.at(.3,v,.03)],[[0,0],[L,0],[L,1.5],[0,1.5]],a,1);
        pen.face([w.at(L-.3,v-.78,1.28),w.at(.3,v-.78,1.28),w.at(.3,v-.03,.01),w.at(L-.3,v-.03,.01)],[[0,0],[L,0],[L,1.5],[0,1.5]],a,.4);
      }
    }
    // Veranda along the front of a wooden house.
    if(p.porch&&!p.shared?.[i]&&i===front&&L>5&&level<2&&!p.big){
      const o=2.1,f=first,v=f*h,y=v+min(h-.15,2.75);
      w.box(0,v-.18,0,L,v,o,p.stilts?wood:concrete,{under:p.stilts});
      pen.face([w.at(-.2,y-.25,o+.25),w.at(L+.2,y-.25,o+.25),w.at(L+.2,y+.45,0),w.at(-.2,y+.45,0)],[[0,0],[L,0],[L,2.4],[0,2.4]],p.top,1);
      pen.face([w.at(L+.2,y-.3,o+.25),w.at(-.2,y-.3,o+.25),w.at(-.2,y+.38,0),w.at(L+.2,y+.38,0)],[[0,0],[L,0],[L,2.4],[0,2.4]],p.trim,.4);
      w.panel(-.2,y-.42,L+.2,y-.24,p.trim,{w:o+.26});
      const k=max(2,round(L/2.6));
      for(let j=0;j<=k;j++){const u=clamp(L*j/k,.1,L-.1);w.box(u-.07,v,o-.2,u+.07,y-.3,o-.06,p.trim,{under:false,top:false})}
      if(p.stilts){railing(w,0,L,v,o-.05,p,level);for(let j=0;j<=k;j++){const u=clamp(L*j/k,.2,L-.2);w.box(u-.14,-1.2,o-.3,u+.14,v-.18,o-.02,concrete,{under:false,top:false,open:.8})}}
    }
  });
  if(p.roof==='flat'){
    flatRoof(pen,p,level);
    if(level===0&&p.big){
      const {box}=p,k=clamp(round(p.long/14),1,5);
      for(let i=0;i<k;i++){
        const u=box.u0+(box.u1-box.u0)*(i+.5+d.range(-.2,.2))/k,v=box.v0+(box.v1-box.v0)*d.range(.35,.65),x=u*box.c-v*box.s,z=u*box.s+v*box.c;
        const W=d.range(1.2,2.6),H=d.range(.9,1.5),q=[new Wall(pen,x,eave,z,1,0),new Wall(pen,x,eave,z,-1,0)];
        for(const w of q)w.box(-W/2,0,0,W/2,H,W*.4,aircon,{under:false});
      }
    }
    return;
  }
  const list=wings(ring,p.box);
  list.forEach((r,i)=>roofOver(pen,p,r,level,i===0));
  // Chimney and vents.
  if(level<2&&(p.region==='como'||p.region==='seattle'&&d.chance(.6))&&use!=='shed'){
    const [u0,v0,u1,v1]=list[0],m=p.region==='como'?p.wall:paint('brick','#8c4f3c',.88);
    for(let i=0;i<(p.region==='como'?2:1);i++){
      const u=u0+(u1-u0)*d.range(.2,.8),v=v0+(v1-v0)*d.range(.35,.65),x=u*p.box.c-v*p.box.s,z=u*p.box.s+v*p.box.c,top=max(p.ridge,eave+min(u1-u0,v1-v0)*.5*look.pitch)+.7;
      for(const s of [1,-1]){const w=new Wall(pen,x,eave,z,s,0);w.box(-.35,0,0,.35,top-eave,.3,m,{under:false});if(level===0)w.box(-.43,top-eave,0,.43,top-eave+.12,.38,p.trim)}
    }
  }
}

// ---- rows of a place to tiles ---------------------------------------------------------------------------------------

const within=(ring,x,z)=>{
  let hit=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [a,b]=ring[i],[d,e]=ring[j];if(b>z!==e>z&&x<(d-a)*(z-b)/(e-b)+a)hit=!hit}
  return hit;
};
// Height of the neighbour that touches each wall, for row houses.
export function findNeighbours(plans){
  const cell=24,grid=new Map(),key=(x,z)=>floor(x/cell)*100003+floor(z/cell);
  for(const p of plans){
    let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
    for(const [x,z] of p.ring){x0=min(x0,x);x1=max(x1,x);z0=min(z0,z);z1=max(z1,z)}
    for(let i=floor(x0/cell);i<=floor(x1/cell);i++)for(let j=floor(z0/cell);j<=floor(z1/cell);j++){
      const k=i*100003+j;if(!grid.has(k))grid.set(k,[]);grid.get(k).push(p);
    }
  }
  for(const p of plans)p.ring.forEach(([ax,az],i)=>{
    const [bx,bz]=p.ring[(i+1)%p.ring.length],l=hypot(bx-ax,bz-az)||1,x=(ax+bx)/2+(bz-az)/l*.6,z=(az+bz)/2-(bx-ax)/l*.6;
    for(const q of grid.get(key(x,z))??[])if(q!==p&&within(q.ring,x,z)){p.shared??={};p.shared[i]=max(p.shared[i]??-Infinity,q.eave)}
  });
}

// Houses are joined in squares. Each square is one part with three levels.
// near(x,z,row): does this house need depth around its windows.
export function buildHouses(store,rows,place,{cell=110,palette,near=()=>true}={}){
  const region=regionOf[place]??'florida',pen=new Pen(store),groups=new Map();
  const plans=rows.map(row=>plan(readRow(row,palette),region)).filter(Boolean);
  findNeighbours(plans);
  for(const p of plans){
    const [x,z]=p.ring[0],key=floor(x/cell)+','+floor(z/cell);
    p.near=near(x,z,p.row);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(p);
  }
  const out=[];
  for(const [key,list] of groups){
    const levels=[],add=draw=>{const start=store.indices;for(const p of list)draw(p);return {start,count:store.indices-start}};
    levels[1]=add(p=>house(pen,p,1));levels[2]=add(p=>house(pen,p,2));
    levels[0]=list.some(p=>p.near)?add(p=>house(pen,p,p.near?0:1)):levels[1];
    let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity,y0=Infinity,y1=-Infinity;
    for(const p of list){y0=min(y0,p.base-1.2);y1=max(y1,p.ridge+2);for(const [x,z] of p.ring){x0=min(x0,x);x1=max(x1,x);z0=min(z0,z);z1=max(z1,z)}}
    out.push({key,levels,centre:[(x0+x1)/2,(y0+y1)/2,(z0+z1)/2],radius:.5*hypot(x1-x0,y1-y0,z1-z0)+2.5,count:list.length});
  }
  return out;
}
