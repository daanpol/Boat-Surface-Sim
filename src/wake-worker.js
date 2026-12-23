// The wake solver works on the next physical step while the frame is drawn.
//
// Everything a step needs is known as soon as the last one ends: the fields,
// the water pushed by the hull, its place and speed. So the page posts the next
// step at once and collects it when it is due. If the answer is not there yet,
// a normal grid computes the same step itself. Both threads run the same code
// on the same numbers, so a trial never shows which of them did the work.
// Grids of 1024² and more take too long for that and wait for the worker.
import {HullWaves} from './interaction.js';
import {bankElevation} from './sandbanks.js';

const outputs=['height','potential','vertical','east','south'];
// Below 256² the step costs less than the messages.
const smallest=256,patient=1024;

export function startWakeWorker(){
  const sea={conditions:{},bedHeight(x,z){
    return bankElevation(x,z,sea.conditions.bankDepth,sea.conditions.islands);
  }};
  let field;
  self.onmessage=({data})=>{
    const {size,spacing,body,dt,depth,bed,state,sources,rows,box,patch,spare}=data;
    if(field?.size!==size||field.spacing!==spacing)field=new HullWaves(size,spacing);
    const {length,beam,designDraft}=field.body??{};
    if(length!==body.length||beam!==body.beam||designDraft!==body.designDraft)field.bindBody(body);
    field.body=body;
    Object.assign(sea.conditions,bed);
    sea.waveDepth=depth;
    for(const name in state){spare.push(field[name]);field[name]=state[name]}
    if(rows){
      const n=sources.length/2;
      field.rise.set(sources.subarray(0,n),rows[0]*size);
      field.pressure.set(sources.subarray(n),rows[0]*size);
    }
    Object.assign(field,box,{pending:!!rows,active:patch.active,dt:patch.dt,depth:patch.depth});
    field.rect.fromArray(patch.rect);
    field.advance(dt,body,sea);
    // Send the fields themselves. Elevation and potential also stay here for
    // the next step.
    const fields={};
    for(const name of outputs){
      const kept=spare.pop()??new Float32Array(size*size);
      if(name==='height'||name==='potential')kept.set(field[name]);
      fields[name]=field[name];field[name]=kept;
    }
    const {x0,z0,stats}=field;
    self.postMessage({id:data.id,fields,sources,x0,z0,stats,
      patch:{active:field.active,dt:field.dt,depth:field.depth,rect:field.rect.toArray()}},
      [...outputs.map(name=>fields[name].buffer),...(sources?[sources.buffer]:[])]);
  };
}

function launch(field){
  const url=URL.createObjectURL(new Blob([__KEEL_WAKE_WORKER__],{type:'text/javascript'}));
  let worker;
  try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
  // 'holds' is the version of the fields that the worker has after its job.
  const job=field.work={worker,id:0,running:false,result:null,error:null,holds:-1,spare:[],sources:null};
  worker.onmessage=({data})=>{
    if(data.id===job.id){job.running=false;job.result=data}
    else recycle(job,data);
  };
  worker.onerror=e=>{
    e.preventDefault();
    job.error=new Error('The wake solver could not finish. Choose a smaller grid.');
  };
  return job;
}
function recycle(job,{fields,sources}){
  job.spare.push(...outputs.map(name=>fields[name]));
  job.sources=sources??job.sources;
}
const available=field=>field.enabled&&(field.active||field.pending)&&field.size>=smallest&&
  typeof __KEEL_WAKE_WORKER__!=='undefined'&&typeof Worker!=='undefined';

// Every number that the step depends on, besides the fields of this version.
function conditions(field,body,sea,dt){
  const {length,beam,designDraft,pos,v}=body,{bankDepth,islandsOn}=sea.uniforms;
  return [field.version,field.size,field.spacing,length,beam,designDraft,pos.x,pos.z,v.x,v.z,dt,
    sea.nextDepth(body,dt),bankDepth.value,islandsOn.value];
}
const current=(job,now)=>now.every((x,i)=>Object.is(x,job.conditions?.[i]));

function submit(field,job,now){
  const [version,size,spacing,length,beam,designDraft,x,z,vx,vz,dt,depth,bankDepth,islands]=now,cells=size*size;
  const {xMin,xMax,zMin,zMax,pending,active}=field;
  // Only the rows that the hull has touched.
  let rows=null,sources=null;
  const from=Math.max(0,zMin),to=Math.min(size,zMax+1);
  if(pending&&to>from){
    const n=(to-from)*size;
    sources=job.sources?.buffer.byteLength>=8*n?new Float32Array(job.sources.buffer,0,2*n):new Float32Array(2*n);
    sources.set(field.rise.subarray(from*size,to*size));
    sources.set(field.pressure.subarray(from*size,to*size),n);
    rows=[from,to];
  }
  const spare=job.spare.filter(a=>a.length===cells);
  let state=null;
  if(job.holds!==version){
    state={};
    for(const name of ['height','potential']){
      state[name]=spare.pop()??new Float32Array(cells);
      state[name].set(field[name]);
    }
  }
  Object.assign(job,{conditions:now,rows,running:true,result:null,holds:version+1,spare:[],sources:null});
  job.worker.postMessage({
    id:++job.id,size,spacing,dt,depth,bed:{bankDepth,islands},state,sources,rows,spare,
    body:{length,beam,designDraft,pos:{x,z},v:{x:vx,z:vz}},
    box:{xMin,xMax,zMin,zMax},patch:{active,dt:field.dt,depth:field.depth,rect:field.rect.toArray()}
  },[...spare,...Object.values(state??{}),...(sources?[sources]:[])].map(a=>a.buffer));
}

function adopt(field,job,result){
  const {fields,x0,z0,stats,patch}=result,{size}=field;
  for(const name of outputs){[field[name],fields[name]]=[fields[name],field[name]]}
  recycle(job,result);
  // The hull's push went into this step.
  if(job.rows)for(const push of [field.rise,field.pressure])push.fill(0,job.rows[0]*size,job.rows[1]*size);
  field.map.image.data=field.height;
  field.map.needsUpdate=true;
  field.rect.fromArray(patch.rect);
  Object.assign(field.stats,stats);
  Object.assign(field,{x0,z0,active:patch.active,dt:patch.dt,depth:patch.depth,pending:false});
}

// Before a step. False while a large grid still needs its worker.
export function prepareWakeStep(field,body,sea,dt){
  if(!available(field))return true;
  const waits=field.size>=patient,job=field.work??(waits?launch(field):null);
  if(!job)return true;
  if(job.error&&waits){
    job.worker.terminate();field.work=null;
    throw job.error;
  }
  const now=conditions(field,body,sea,dt),{result}=job;
  if(result){
    job.result=null;
    if(current(job,now)){
      field.completed=()=>adopt(field,job,result);
      return true;
    }
    recycle(job,result);
  }
  if(waits&&!(job.running&&current(job,now)))submit(field,job,now);
  return !waits;
}

// After the last step of a frame. Harmless to repeat.
export function startWakeStep(field,body,sea,dt){
  if(!available(field)||field.work?.error)return;
  const job=field.work??launch(field);
  // One job at a time. A page that outruns its worker computes some steps
  // itself instead of queueing them up.
  if(job.running)return;
  const now=conditions(field,body,sea,dt);
  if(job.result){
    if(current(job,now))return;
    recycle(job,job.result);job.result=null;
  }
  submit(field,job,now);
}
