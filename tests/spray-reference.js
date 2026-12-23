// Reference for the spray sources in plain JavaScript. It draws parcels from
// emitter rows by the contract in src/spray/emitters.js and lets them fly with
// drag and gravity. It leaves out what only shapes the picture: folds, streaks
// and eddies. The shader itself is checked in tests/spray-gpu.mjs.
import {EmitterList} from '../src/spray/emitters.js';

export const g=9.80665;
let seed=1;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const mix=(a,b,t)=>a+(b-a)*t;

export function draw(row,n=Math.min(200,row.clusters),dt=1/60){
  const parcels=[];
  for(let i=0;i<n;i++){
    const t=random(),age=dt*random(),w=random(),v=row.bond?w:random(),u=random(),pace=mix(row.slow,1,Math.sqrt(random()));
    const s=mix(row.side0,row.side1,w),f=mix(row.run0,row.run1,v),r=mix(row.rise0,row.rise1,u);
    const velocity=['X','Y','Z'].map(k=>row['base'+k]+pace*(s*row['side'+k]+f*row['run'+k]+r*row['rise'+k]));
    const place=['X','Y','Z'].map((k,j)=>row['origin'+k]+t*row['edge'+k]+(velocity[j]-row['source'+k])*age);
    parcels.push({x:place[0],y:place[1],z:place[2],vx:velocity[0],vy:velocity[1],vz:velocity[2],age,row});
  }
  return parcels;
}

// Highest point of a parcel over still water, and where it comes down.
export function flight(p,{wind=[0,0]}={}){
  let {x,y,z,vx,vy,vz}=p,top=y,time=0;
  const h=1/240,{drag,aero}=p.row;
  while(y>=0&&time<12){
    const ax=vx-wind[0],az=vz-wind[1],k=drag+aero*Math.hypot(ax,vy,az);
    vx-=k*ax*h;vz-=k*az*h;vy-=(g+k*vy)*h;
    x+=vx*h;y+=vy*h;z+=vz*h;top=Math.max(top,y);time+=h;
  }
  return {top,x,z,time};
}

// One list per rig, emptied by every step like the real one.
export function recorder(){
  const list=new EmitterList();
  return {list,take(){const rows=list.rows();list.clear();return rows}};
}
export const parcelsOf=rows=>rows.flatMap(r=>draw(r));
export const total=(rows,key='clusters')=>rows.reduce((s,r)=>s+r[key],0);
export const waterOf=rows=>rows.reduce((s,r)=>s+r.clusters*r.area,0);
