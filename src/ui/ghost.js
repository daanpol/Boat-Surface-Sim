// The best run on a course, kept in the browser, and played back with the same
// interface as the pace boat of src/courses.js.
import {Vector3} from 'three';

const key=(course,boat)=>'keel.best.v1.'+course+'.'+boat;
const pack=values=>{
  const bytes=new Uint8Array(new Float32Array(values).buffer);
  let text='';
  for(let i=0;i<bytes.length;i+=4096)text+=String.fromCharCode(...bytes.subarray(i,i+4096));
  return btoa(text);
};
const unpack=text=>new Float32Array(Uint8Array.from(atob(text),c=>c.charCodeAt(0)).buffer);

export function saveRun(course,boat,trial,watch,store=globalThis.localStorage){
  const splits=trial.splits,laps=splits.map((t,i)=>t-(splits[i-1]??0));
  const run={v:1,start:trial.start,total:trial.total,lap:Math.min(...laps),
    passes:trial.passes.map(p=>[p.lap,p.gate,p.time]),
    path:pack(watch.track.flatMap(([t,x,z])=>[t,x,z]))};
  try{store.setItem(key(course,boat),JSON.stringify(run))}catch{return false}
  return true;
}
export function bestRun(course,boat,store=globalThis.localStorage){
  try{
    const run=JSON.parse(store.getItem(key(course,boat)));
    if(run?.v!==1||!(run.total>0)||!(run.lap>0)||!Array.isArray(run.passes))return null;
    const path=unpack(run.path);
    return path.length>=9&&path.length%3===0&&path.every(Number.isFinite)?{...run,path}:null;
  }catch{return null}
}
export class RecordedRun{
  constructor({total,start,passes,path}){
    this.path=path;this.n=path.length/3;this.finish=total;this.flying=start!=='throttle'&&start!=='lights';
    this.gates=new Map(passes.map(([lap,gate,time])=>[(gate?lap:lap+1)+'/'+gate,time]));
    this.position=new Vector3();this.direction=new Vector3(0,0,-1);this.speed=0;
  }
  timeAt(lap,gate){return this.gates.get(lap+'/'+gate)??this.finish}
  sample(time){
    const p=this.path;
    let a=0,b=this.n-1;
    while(b-a>1){const m=(a+b)>>1;if(p[3*m]>time)b=m;else a=m}
    // Before the first and after the last point it goes straight on.
    const t=(time-p[3*a])/Math.max(1e-6,p[3*b]-p[3*a]),c=Math.max(0,a-1),d=Math.min(this.n-1,b+1);
    const dx=p[3*b+1]-p[3*a+1],dz=p[3*b+2]-p[3*a+2];
    this.position.set(p[3*a+1]+t*dx,0,p[3*a+2]+t*dz);
    const ex=p[3*d+1]-p[3*c+1],ez=p[3*d+2]-p[3*c+2],l=Math.hypot(ex,ez);
    if(l>.01)this.direction.set(ex/l,0,ez/l);
    this.speed=l/Math.max(1e-6,p[3*d]-p[3*c]);
    return this.position;
  }
}
