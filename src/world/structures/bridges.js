// From the lists of a place to seats of bridge parts. Pure functions: they
// return rows for the batch and blocks for the race, no graphics.
const {hypot,atan2,sin,cos,PI}=Math;

// Heading (0 = north, clockwise) and slope to a quaternion: bow at -z.
export function quaternion(heading,slope=0){
  const a=-heading/2,b=Math.atan(slope)/2,ca=cos(a),sa=sin(a),cb=cos(b),sb=sin(b);
  return [ca*sb,sa*cb,-sa*sb,ca*cb];
}
const turn=a=>{while(a>PI)a-=2*PI;while(a<-PI)a+=2*PI;return a};
export const hash=(a,b=0)=>{
  let h=Math.imul(Math.round(a*10)|0,73856093)^Math.imul(Math.round(b*10)|0,19349663);
  h=Math.imul(h^h>>>15,0x846ca68b);h^=h>>>13;
  return (h>>>0)/4294967296;
};

// Height and place on a polyline [[x,y,z],...] at the point nearest to x, z.
export function nearestOn(line,x,z){
  let best=Infinity,out=null,run=0;
  for(let i=1;i<line.length;i++){
    const [ax,ay,az]=line[i-1],[bx,by,bz]=line[i],dx=bx-ax,dz=bz-az,l=hypot(dx,dz)||1;
    const t=Math.min(1,Math.max(0,((x-ax)*dx+(z-az)*dz)/(l*l))),px=ax+dx*t,pz=az+dz*t,d=hypot(x-px,z-pz);
    if(d<best){best=d;out={x:px,y:ay+(by-ay)*t,z:pz,s:run+l*t,d}}
    run+=l;
  }
  return out;
}

// One span per gap between two piers, bent so that neighbours meet in one line.
export function spans(points,part,length,{skip=()=>false,tint}={}){
  const n=points.length,rows=[];
  if(n<2)return rows;
  const heading=[],slope=[];
  const between=i=>{const a=points[i],b=points[i+1],d=hypot(b[0]-a[0],b[2]-a[2]);return [atan2(b[0]-a[0],-(b[2]-a[2])),(b[1]-a[1])/d,d]};
  for(let i=0;i<n;i++){
    const a=i?between(i-1):between(0),b=i<n-1?between(i):between(n-2);
    heading.push(a[0]+turn(b[0]-a[0])/2);slope.push((a[1]+b[1])/2);
  }
  for(let i=0;i<n-1;i++){
    const [chord,,d]=between(i);
    if(skip(i)||d>1.6*length||d<.4*length)continue;
    const [x,y,z]=points[i],h0=chord-turn(heading[i+1]-heading[i])/2,k=turn(heading[i+1]-heading[i])/length;
    const s0=(points[i+1][1]-points[i][1])/d-(slope[i+1]-slope[i])/2;
    rows.push({part,x,y,z,q:quaternion(h0,s0),scale:d/length,mode:1,shape:[k,(slope[i+1]-slope[i])/length,0,0],seed:hash(x,z),tint:tint?.(i)});
  }
  return rows;
}

const pier=(part,p,top,model,from,tint)=>({part,x:p.x,y:0,z:p.z,q:quaternion(p.heading+(hash(p.x,p.z)<.5?PI:0)),mode:2,
  shape:[top-model,from,0,0],seed:hash(p.x,p.z),tint});

// ---- the two bridges at Marathon ----------------------------------------------------

const NEW={part:'smb_span',length:41.148,deck:2.26,low:6.62,high:19.7},OLD={part:'old_span',length:24.384},ARCH={part:'old_arch',length:13.106};
const legs={twin:'smb_pier',joint:'smb_pier_cap',box:'smb_pier_high',box_joint:'smb_pier_high'};
// Paint of the old girders: repaired and pale as far as Pigeon Key, faded blue to grey beyond.
const FRESH=[.52,.55,.56],FADED=[[.20,.29,.31],[.27,.33,.34],[.17,.27,.31],[.33,.35,.33]];

export function newBridge({line,piers}){
  const rows=[],blocks=[];
  const at=piers.map(p=>[p.x,nearestOn(line,p.x,p.z).y,p.z]);
  rows.push(...spans(at,NEW.part,NEW.length));
  piers.forEach((p,i)=>{
    if(p.kind==='abutment')return;
    const top=at[i][1]-NEW.deck,kind=legs[p.kind]??(top>8.6?'smb_pier_high':i%7===3?'smb_pier_cap':'smb_pier'),high=kind==='smb_pier_high';
    rows.push(pier(kind,p,top,high?NEW.high:NEW.low,high?4:2.6));
    blocks.push({x:p.x,z:p.z,w:high?10.4:5.6,l:high?4.7:1.5,heading:p.heading,y0:-4,y1:top});
  });
  return {rows,blocks};
}

export function oldBridge({line,piers,gaps=[]},{fresh=()=>false,oval=()=>false}={}){
  const rows=[],blocks=[],at=piers.map(p=>[p.x,nearestOn(line,p.x,p.z).y,p.z]);
  const run=piers.map(p=>nearestOn(line,p.x,p.z).s);
  const open=i=>gaps.some(([a,b])=>run[i+1]>a+2&&run[i]<b-2);
  const tint=p=>fresh(p)?FRESH:FADED[Math.floor(hash(p.x,p.z)*4)];
  const arch=i=>piers[i].kind==='arch'&&piers[i+1]?.kind==='arch';
  const repaired=i=>fresh(piers[i]);
  rows.push(...spans(at,OLD.part,OLD.length,{skip:i=>open(i)||arch(i)||repaired(i),tint:i=>tint(piers[i])}),
    ...spans(at,OLD.part+'_fresh',OLD.length,{skip:i=>open(i)||arch(i)||!repaired(i),tint:i=>tint(piers[i])}),
    ...spans(at,ARCH.part,ARCH.length,{skip:i=>!arch(i)}));
  piers.forEach((p,i)=>{
    if(p.kind==='arch'){blocks.push({x:p.x,z:p.z,w:7.2,l:2.4,heading:p.heading,y0:-4,y1:8});return}
    const end=p.kind?p.kind==='rest':open(i)||i&&open(i-1),r=hash(p.z,p.x),round=oval(p);
    if(end){
      rows.push(pier('old_draw_end',p,5.72,5.72,99));
      rows[rows.length-1].q=quaternion(p.heading+(open(i)?0:PI));
    }else rows.push(pier(round?(r<.6?'old_pier_oval':'old_pier_oval2'):r<.7?'old_pier_rect':'old_pier_rect2',p,(at[i][1]??9.2)-3.5,5.72,1.6,tint(p)));
    blocks.push({x:p.x,z:p.z,w:end?9:5.4,l:end?4.4:2.8,heading:p.heading,y0:-4,y1:5.7});
  });
  return {rows,blocks};
}

// Pieces of one length laid along a polyline on the ground plane.
export function along(line,step,make){
  const out=[];
  let carry=0;
  for(let i=1;i<line.length;i++){
    const [ax,az]=line[i-1],[bx,bz]=line[i],l=hypot(bx-ax,bz-az);
    if(l<1e-3)continue;
    const h=atan2(bx-ax,-(bz-az));
    for(let s=carry;s<l-.25*step;s+=step)out.push(make(ax+(bx-ax)*s/l,az+(bz-az)*s/l,h));
    carry=Math.max(0,Math.ceil((l-carry-.25*step)/step)*step+carry-l);
  }
  return out;
}

export function fenders(list){
  const rows=[],blocks=[];
  for(const {line,top=2.4} of list)if(top<3.2)rows.push(...along(line,6,(x,z,h)=>{
    blocks.push({x:x+3*sin(h),z:z-3*cos(h),w:1.2,l:6,heading:h,y0:-4,y1:top});
    return {part:'timber_fender',x,y:0,z,q:quaternion(h),mode:2,shape:[top-2.1,1.2,0,0],seed:hash(x,z)};
  }));
  return {rows,blocks};
}

// Poles of one run and the wires between them.
export function poles(list){
  const rows=[],blocks=[],wires=[];
  const runs=new Map();
  for(const p of list){
    const heading=p.heading??0;
    rows.push({part:'tx_pole',x:p.x,y:p.y??0,z:p.z,q:quaternion(heading),mode:2,shape:[(p.height??20)-20,6,0,0],seed:hash(p.x,p.z)});
    blocks.push({x:p.x,z:p.z,r:1.3});
    if(!runs.has(p.run??0))runs.set(p.run??0,[]);
    runs.get(p.run??0).push({...p,heading});
  }
  const clamps=[[-1.5,13.7],[1.5,14.9],[-1.5,16.2],[0,19.9]];
  for(const run of runs.values())for(let i=1;i<run.length;i++){
    const [a,b]=[run[i-1],run[i]],d=hypot(a.x-b.x,a.z-b.z);
    if(d>420)continue;
    for(const [x,y] of clamps){
      const end=p=>[p.x+x*cos(p.heading),(p.y??0)+y+(p.height??20)-20,p.z+x*sin(p.heading)];
      wires.push([end(a),end(b),d*d/(y>19?21000:15500),y>19?.008:.015]);
    }
  }
  return {rows,blocks,wires};
}
