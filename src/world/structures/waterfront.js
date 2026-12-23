// Docks, sea walls and channel marks from their lines. Writes into the store
// with the pen of the houses, returns levels and rows. Runs in Node.
import {layerOf} from './surfaces.js';
import {special} from './codes.js';
import {Pen,tone} from './houses.js';
import {hash,quaternion} from './bridges.js';

const {hypot,atan2,sin,cos,round,max,min,floor}=Math;
const paint=(surface,hex,rough,metal=0)=>({layer:special[surface]??layerOf[surface],tone:tone(hex),rough:round(rough*255),metal:round(metal*255),bits:0});
const boards=paint('planks','#a2978a',.9),beam=paint('timber','#8a7b69',.92),slab=paint('concrete','#bbb6aa',.86),
  wall={concrete:paint('concrete','#b0aca0',.88),stone:paint('stone','#948d80',.92),plaster:paint('stucco','#c9bda3',.92),sheetpile:paint('steel','#7d7f7c',.7),riprap:paint('stone','#a49d8e',.95)},
  coping={concrete:slab,stone:paint('ashlar','#b3ab9b',.85),plaster:paint('ashlar','#b9b09f',.85),sheetpile:slab,riprap:slab};
const pairs=p=>typeof p[0]==='number'?Array.from({length:p.length/2},(_,i)=>[p[2*i],p[2*i+1]]):p;

// Box between two points on the ground plane, y from a to b, w to each side.
function plank(pen,[ax,az],[bx,bz],y0,y1,w,m,{side=m,under=true,ends=true}={}){
  const l=hypot(bx-ax,bz-az)||1,dx=(bx-ax)/l,dz=(bz-az)/l,nx=dz*w,nz=-dx*w,h=y1-y0;
  // V runs across the boards of a deck, so they lie square to the walk.
  const P=(t,s,y)=>[ax+dx*l*t+nx*s,y,az+dz*l*t+nz*s];
  pen.face([P(0,-1,y1),P(1,-1,y1),P(1,1,y1),P(0,1,y1)],[[0,0],[l,0],[l,2*w],[0,2*w]],m,1);
  if(under)pen.face([P(0,1,y0),P(1,1,y0),P(1,-1,y0),P(0,-1,y0)],[[0,0],[l,0],[l,2*w],[0,2*w]],side,.4);
  pen.face([P(0,-1,y0),P(1,-1,y0),P(1,-1,y1),P(0,-1,y1)],[[0,0],[l,0],[l,h],[0,h]],side,[.7,.7,1,1]);
  pen.face([P(1,1,y0),P(0,1,y0),P(0,1,y1),P(1,1,y1)],[[0,0],[l,0],[l,h],[0,h]],side,[.7,.7,1,1]);
  if(ends)for(const [t,s] of [[0,1],[1,-1]])pen.face([P(t,s,y0),P(t,-s,y0),P(t,-s,y1),P(t,s,y1)],[[0,0],[2*w,0],[2*w,h],[0,h]],side,.85);
}

function dock(pen,{line,width=1.8,top=1.1,kind='wood',piles=true},level,rows){
  const pts=pairs(line),wood=kind==='wood',w=width/2;
  for(let i=1;i<pts.length;i++){
    const [a,b]=[pts[i-1],pts[i]],l=hypot(b[0]-a[0],b[1]-a[1]);
    if(l<.4)continue;
    if(kind==='floating'){plank(pen,a,b,-.25,.45,w,boards,{side:slab});continue}
    plank(pen,a,b,top-(wood?.06:.28),top,w,wood?boards:slab,{side:wood?beam:slab,ends:i===1||i===pts.length-1});
    if(!wood)continue;
    const d=[(b[0]-a[0])/l,(b[1]-a[1])/l],n=[d[1],-d[0]];
    if(level<2)for(const s of [-1,1]){
      const o=(w-.12)*s,p=q=>[q[0]+n[0]*o,q[1]+n[1]*o];
      plank(pen,p(a),p(b),top-.34,top-.06,.05,beam,{ends:false});
    }
    if(level===0&&piles&&rows){
      const k=max(1,round(l/3));
      for(let j=i===1?0:1;j<=k;j++)for(const s of [-1,1]){
        const t=l*j/k-(j?.1:-.1),x=a[0]+d[0]*t+n[0]*(w+.1)*s,z=a[1]+d[1]*t+n[1]*(w+.1)*s,r=hash(x,z);
        rows.push({part:r<.75?'pile_plain':'pile_cap',x,y:top-1.1+(r-.5)*.3,z,q:quaternion(r*6.28),seed:r});
      }
    }
  }
}

function seaWall(pen,{line,p,top,y0,y1,kind='concrete'},level){
  const pts=pairs(line??p),kinds={dry:'stone',quay:'stone',garden:'plaster'},k=kinds[kind]??kind,m=wall[k]??wall.concrete,t=top??y1??1.2,foot=min(y0??-2,t-.4)-.6;
  for(let i=1;i<pts.length;i++){
    const [ax,az]=pts[i-1],[bx,bz]=pts[i],l=hypot(bx-ax,bz-az);
    if(l<.3)continue;
    const nx=(bz-az)/l,nz=-(bx-ax)/l,h=t-foot;
    // Both faces: the list does not always know on which side the water is.
    for(const s of [1,-1]){
      const a=s>0?[bx,bz]:[ax,az],b=s>0?[ax,az]:[bx,bz],o=.22*s;
      pen.face([[a[0]+nx*o,foot,a[1]+nz*o],[b[0]+nx*o,foot,b[1]+nz*o],[b[0]+nx*o,t,b[1]+nz*o],[a[0]+nx*o,t,a[1]+nz*o]],[[0,0],[l,0],[l,h],[0,h]],m,[.75,.75,1,1]);
    }
    plank(pen,[ax,az],[bx,bz],t,t+(level<2?.14:.1),.3,coping[k]??slab,{under:false,ends:level===0});
  }
}

// Squares of docks and walls, like the houses. Returns {tiles, rows}.
export function buildWaterfront(store,{docks=[],walls=[]},{cell=200}={}){
  const pen=new Pen(store),groups=new Map(),rows=[];
  const put=(item,draw)=>{
    const [x,z]=pairs(item.line??item.p)[0],key=floor(x/cell)+','+floor(z/cell);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push([item,draw]);
  };
  for(const d of docks)if(d.line)put(d,dock);
  for(const w of walls)put(w,seaWall);
  const tiles=[];
  for(const list of groups.values()){
    const levels=[0,1,2].map(level=>{const start=store.indices;for(const [item,draw] of list)draw(pen,item,level,rows);return {start,count:store.indices-start}});
    let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
    for(const [item] of list)for(const [x,z] of pairs(item.line??item.p)){x0=min(x0,x);x1=max(x1,x);z0=min(z0,z);z1=max(z1,z)}
    tiles.push({levels,centre:[(x0+x1)/2,1,(z0+z1)/2],radius:.5*hypot(x1-x0,z1-z0)+4});
  }
  return {tiles,rows};
}

// ---- channel marks -----------------------------------------------------------------------

const colours={red:'#c2261d',green:'#12803c',yellow:'#e9b824',white:'#f4f4ee',orange:'#e8601c',black:'#17181a'};
// Printed board of a day mark, 0.9 m. Drawn once per number.
export function board(pen,signs,{colour='red',shape='triangle',number='',name=''}){
  const back=colours[colour]??colours.white,key=`mark ${colour} ${shape} ${number}`;
  const ink=colour==='white'?'#111':'#fff',rim=colour==='white'?colours.orange:'#e8e8e0';
  const [u0,v0,u1,v1]=signs.rect(key,{w:160,h:160,draw(g,w,h){
    g.fillStyle=rim;g.fillRect(0,0,w,h);g.fillStyle=back;
    if(shape==='triangle'){g.beginPath();g.moveTo(w/2,h*.13);g.lineTo(w*.90,h*.93);g.lineTo(w*.10,h*.93);g.fill()}
    else if(shape==='diamond'){g.beginPath();g.moveTo(w/2,h*.09);g.lineTo(w*.91,h/2);g.lineTo(w/2,h*.91);g.lineTo(w*.09,h/2);g.fill()}
    else g.fillRect(w*.07,h*.07,w*.86,h*.86);
    g.fillStyle=ink;g.textAlign='center';g.textBaseline='middle';
    g.font=`800 ${h*(String(number).length>2?.34:.46)}px Inter, Arial, sans-serif`;
    g.fillText(String(number),w/2,h*(shape==='triangle'?.68:.53));
  }});
  void name;
  const m={layer:special.decal,tone:[255,255,255],rough:110,metal:0,bits:0},backside=paint('metal','#9a9d9e',.5,1),s=.46;
  const outline=shape==='triangle'?[[0,1.02],[-.52,.0],[.52,.0]]:shape==='diamond'?[[0,1.1],[-.55,.55],[0,0],[.55,.55]]:[[-s,0],[s,0],[s,2*s],[-s,2*s]];
  const lo=outline.reduce((a,[x,y])=>[min(a[0],x),min(a[1],y)],[9,9]),hi=outline.reduce((a,[x,y])=>[max(a[0],x),max(a[1],y)],[-9,-9]);
  const ccw=outline.reduce((t,[x,y],i)=>{const [a,b]=outline[(i+1)%outline.length];return t+x*b-a*y},0)>0?outline:[...outline].reverse();
  const start=pen.store.indices;
  // Two boards back to back, seen from both directions of the channel.
  for(const side of [1,-1]){
    const P=([x,y])=>[x*side,y,.20*side],uv=([x,y])=>[u0+(u1-u0)*(x-lo[0])/(hi[0]-lo[0]),v0+(v1-v0)*(y-lo[1])/(hi[1]-lo[1])];
    pen.face(ccw.map(P),ccw.map(uv),m,1);
    pen.face([...ccw].reverse().map(([x,y])=>[x*side,y,.185*side]),ccw.map(uv),backside,.8);
  }
  return {start,count:pen.store.indices-start};
}

export function chartMarks(store,signs,marks){
  const pen=new Pen(store),known=new Map(),rows=[],blocks=[];
  for(const m of marks){
    if(m.type&&m.type!=='chart')continue;
    const {x,z,shape='square',colour='green',number='',height=4,pile}=m,r=hash(x,z);
    if(shape==='can'||shape==='nun'||!pile&&/can|nun|buoy/.test(shape)){rows.push({float:shape==='nun'?'buoy_nun':'buoy_can',x,z,heading:r*6.28});continue}
    const lighted=shape==='lighted'||!!m.light,face=shape==='lighted'?(colour==='red'?'triangle':'square'):shape;
    rows.push({part:lighted?'mark_dolphin':'mark_pile',x,y:lighted?0:height-4.2,z,q:quaternion(r*6.28),seed:r});
    blocks.push({x,z,r:lighted?1.2:.4});
    if(face==='none')continue;
    const key=[colour,face,number].join();
    if(!known.has(key)){
      const level=board(pen,signs,{...m,shape:face});
      known.set(key,store.part('',[level],{centre:[0,.5,0],radius:.8}));
    }
    // Turn the board across the channel: without a direction in the chart, towards the open water in the south-west.
    rows.push({part:known.get(key),x,y:lighted?4.3:height-.4,z,q:quaternion(m.heading??.7+(r-.5)*.5),seed:r});
  }
  return {rows,blocks};
}
