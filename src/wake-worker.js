// Compute exactly one physical time step at a time. The UI can keep drawing
// the previous complete field and inspecting its CSV while this one runs.
import {HullWaves} from './interaction.js';
import {bankElevation} from './sandbanks.js';

const channels=['height','potential','rise','pressure','east','south','vertical'];
const inputs=channels.slice(0,4);
const bounds=['xMin','xMax','zMin','zMax','pending','active'];

export function startWakeWorker(){
  const sea={conditions:{},bedHeight(x,z){
    return bankElevation(x,z,sea.conditions.bankDepth,sea.conditions.islands);
  }};
  let field;
  self.onmessage=({data})=>{
    const {size,spacing,body,fields,state,rect,depth,bankDepth,islands,dt}=data;
    Object.assign(sea.conditions,{bankDepth,islands});
    sea.waveDepth=depth;
    if(!field){
      field=new HullWaves(128);
      field.setSize(size,spacing,fields);
      field.bindBody(body);
    }else{
      // The worker is reused only while the same hull and grid remain.
      Object.assign(field,fields);
      field.body=body;
    }
    Object.assign(field,state);
    field.rect.fromArray(rect);
    field.advance(dt,body,sea);
    const {x0,z0,stats,active}=field;
    self.postMessage({x0,z0,stats,active,rect:field.rect.toArray(),fields},
      channels.map(k=>fields[k].buffer));
  };
}

function launch(field){
  const url=URL.createObjectURL(new Blob([__KEEL_WAKE_WORKER__],{type:'text/javascript'}));
  let worker;
  try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
  const job={worker};
  field.work=job;
  field.cancelWork=()=>{
    worker.terminate();
    field.work=null;field.completed=null;
    field.cancelWork=null;
  };
  worker.onmessage=({data})=>{
    if(field.work===job)job.result=data;
  };
  worker.onerror=e=>{
    e.preventDefault();
    if(field.work===job)job.error=new Error('The wake solver could not finish. Choose a smaller grid.');
  };
  return job;
}

export function prepareWakeStep(field,body,sea,dt){
  if(field.size<1024||!field.enabled||(!field.active&&!field.pending))return true;
  if(typeof __KEEL_WAKE_WORKER__==='undefined'||typeof Worker==='undefined')return true;
  const job=field.work??launch(field);
  if(job.error)throw job.error;
  if(job.result){
    const result=job.result;
    job.result=null;job.running=false;
    field.completed=()=>{
      // Transfer the old fields back as reusable scratch on the next step.
      job.spare=Object.fromEntries(channels.map(k=>[k,field[k]]));
      Object.assign(field,result.fields);
      field.map.image.data=field.height;
      field.map.needsUpdate=true;
      field.x0=result.x0;field.z0=result.z0;
      field.rect.fromArray(result.rect);
      Object.assign(field.stats,result.stats);
      field.active=result.active;field.pending=false;
    };
    return true;
  }
  if(job.running)return false;
  const {size,spacing,rect}=field;
  const fields=job.spare??Object.fromEntries(channels.map(k=>[k,new Float32Array(size*size)]));
  job.spare=null;
  for(const key of inputs)fields[key].set(field[key]);
  const {length,beam,designDraft,pos,v}=body;
  const state=Object.fromEntries(bounds.map(k=>[k,field[k]]));
  const {bankDepth,islandsOn}=sea.uniforms;
  job.running=true;
  job.worker.postMessage({
    size,spacing,rect:rect.toArray(),fields,state,dt,
    body:{length,beam,designDraft,pos:{x:pos.x,z:pos.z},v:{x:v.x,z:v.z}},
    depth:sea.nextDepth(body,dt),bankDepth:bankDepth.value,islands:islandsOn.value
  },channels.map(k=>fields[k].buffer));
  return false;
}
