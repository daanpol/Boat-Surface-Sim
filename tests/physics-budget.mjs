// Headless micro benchmark of one 60 Hz physics step, without spray:
//
//   node tests/physics-budget.mjs
//   node tests/physics-budget.mjs --src ../base/src,src --scenes keys,hydro --steps 900
//
// Runs what app.js does in simulate() apart from the spray pools, sound and
// screen. Several source folders are timed in alternating blocks, because the
// machine is shared and a drifting clock would favour one of them. 'cpu' is the
// processor time of this thread per step, which leaves out the moments when
// other programs held the core. Trust it on a busy machine. After the timing
// each version replays the same trial and the trajectories are compared
// value by value: 'exact' means every recorded number has the same bits.
//
//   --cold 1    empty the caches before every step, as the rest of a real frame
//               does. The number to watch for the game.
//   --parts 1   time the parts of the step in a separate pass
//   --cpuprofile file   write a V8 profile of the last source folder
//   --alloc 1   list the functions that allocate memory in the last folder
import path from 'node:path';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {performance,PerformanceObserver} from 'node:perf_hooks';
import {Group,Quaternion,Scene,Vector3} from 'three';

const args={src:'src',scenes:'keys,cat,hydro,f1,como,islands',steps:900,warm:300,block:30,parts:0,trace:600,cpuprofile:'',alloc:0,cold:0};
for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
const dt=1/60;

async function load(dir){
  const get=name=>import(pathToFileURL(path.resolve(dir,name+'.js')).href);
  const [hydro,ocean,drives,aero,fleet,vessel,neck,courses,waves,resolution,instruments,settings]=await Promise.all(
    ['hydro','ocean','drives','aero','fleet','vessel','neck','courses','wave-settings','water-resolution','instruments','water-settings'].map(get));
  // The values of src/storage.js that reach the physics. That module itself
  // needs the bundler for its images.
  const defaults={...waves.waveDefaults,...settings.opticsDefaults,...resolution.resolutionDefaults,
    swell:1,crestShape:1,wave:.3,period:4.7,steepness:.72,choppiness:.5,wind:4,direction:32,hour:15.5,
    windage:true,interaction:true,groundEffect:true,grip:1,spread:1,windLinked:true,waterColor:'atlantic',
    airCdFront:.55,airCdAft:.60,airCdSide:.90,neckStiffness:1};
  return {...hydro,...ocean,...drives,...aero,...fleet,...vessel,...neck,...courses,...instruments,
    defaults,tropicalPreset:settings.tropicalPreset};
}

// Scene name: [boat, adventure or null, extra settings, throttle, running start m/s]
const scenes={
  keys:['offshore','keys',{},1,20],
  cat:['cat','keys',{},1,24],
  hydro:['unlimited','hydro',{},.8,40],
  f1:['f1','f1',{},.8,30],
  jam:['pwc','jam',{},.8,14],
  como:['aquarama','como',{},.7,12],
  islands:['aster',null,{islands:true},.6,8]
};

function makeTrial(M,name){
  const [id,course,extra,throttle,speed]=scenes[name];
  const adventure=course?M.adventures.find(c=>c.id===course):null;
  const boat=id==='aster'?M.makeVessel():M.makeDesign(id).boat;
  const items=id==='aster'?[-.61,.61].map(x=>({...M.makeDrive('stern',boat),x,hp:260})):M.makeDesign(id).items;
  const env={...M.defaults,islands:false,seabed:'deep',...adventure?.env,
    ...(name==='islands'?M.tropicalPreset:{}),...extra};
  if(env.windLinked)env.windDirection=env.direction;
  const sea=new M.Ocean(new Scene()),body=new M.Hydro(boat.triangles,boat);
  const drives=new M.Drives(new Group()),aero=new M.WindLoad(boat);
  sea.set({...env,clear:env.cloud==='clear'});
  drives.rebuild(items,boat);
  boat.designDraft=body.designDraft;
  body.neck=new M.PilotNeck(boat);
  const race=adventure?new M.TimeTrial(adventure,boat.beam,false):null,rec=new M.Recorder();
  const input={throttle:0,steer:0,lateral:0,bucket:0,trim:0,flap:0};
  let step=0,elapsed=0;
  const loads=()=>{
    const out=drives.update(dt,body,sea,input);
    aero.apply(out,body,env,sea);
    return out;
  };
  function reset(){
    step=elapsed=sea.time=0;
    body.reset();body.neck.reset(body);sea.interaction.reset();rec.reset();race?.reset();
    body.q.setFromAxisAngle(new Vector3(0,1,0),name==='islands'?-Math.PI/6:0);
    body.v.set(0,0,-speed).applyQuaternion(body.q);
    Object.assign(input,{throttle:0,steer:0});
    drives.update(0,body,sea,input);
    body.prime(sea);aero.apply(null,body,env,sea);
  }
  function simulate(){
    // A repeatable drive: build up, then weave.
    input.throttle=Math.min(throttle,step/60);
    input.steer=.28*Math.sin(step*.011);
    step++;elapsed+=dt;sea.time=elapsed;
    body.neck.begin(body);
    body.step(dt,sea,loads);
    body.neck.step(dt,body,env);
    race?.step(dt,body,input.throttle);
    rec.pilot.add(body.neck,env);
    if(elapsed+1e-6>=rec.next)rec.add(M.readings(body,input,elapsed,drives,env));
  }
  reset();
  return {name,body,sea,drives,aero,rec,reset,simulate,
    size:{vertices:body.vertices.length,faces:body.faces.length,waves:sea.components.length,grid:sea.interaction.size}};
}

const fields=['draft','wetted','buoyancy','friction','pressure','slamming','planingLift','waveDrag','bowImpactN',
  'bowImpulse','gripN','gripYaw','gripHeel','waterlineLength','waterlineBeam','bowWave','wakeCrest','wakeTrough',
  'airForward','airSide','airYaw','airHeel','tunnelLift','flapLift','deckLift','finSide','clearance','squatN'];
function snapshot(t){
  const {pos,q,v,omega,force,torque,stats,neck}=t.body;
  return [...pos,...q,...v,...omega,...force,...torque,...fields.map(k=>stats[k]??0),
    neck.loads.head_g,neck.loads.neck_force_N,t.drives.output.force.x,t.drives.output.force.y,t.drives.output.force.z];
}
const labels=['x','y','z','qx','qy','qz','qw','vx','vy','vz','wx','wy','wz','Fx','Fy','Fz','Tx','Ty','Tz',...fields,
  'head_g','neck_N','drive_x','drive_y','drive_z'];
function trace(t,steps){
  t.reset();
  const n=labels.length,{height,potential}=t.sea.interaction;
  const out=new Float64Array(n*steps+height.length+potential.length);
  for(let i=0;i<steps;i++){t.simulate();out.set(snapshot(t),i*n)}
  out.set(t.sea.interaction.height,n*steps);out.set(t.sea.interaction.potential,n*steps+height.length);
  return out;
}
function compare(a,b,steps){
  if(Buffer.from(a.buffer).equals(Buffer.from(b.buffer)))return 'exact';
  // Report the largest deviation relative to the span of each quantity.
  const n=labels.length,worst=[];
  let first=-1;
  for(let k=0;k<n;k++){
    let lo=Infinity,hi=-Infinity,d=0;
    for(let i=0;i<steps;i++){
      const x=a[i*n+k],e=Math.abs(x-b[i*n+k]);
      lo=Math.min(lo,x);hi=Math.max(hi,x);d=Math.max(d,e);
      if(e>0&&(first<0||i<first))first=i;
    }
    if(d>0)worst.push([labels[k],d,d/Math.max(1e-12,hi-lo)]);
  }
  worst.sort((x,y)=>y[2]-x[2]);
  let field=0;
  for(let i=n*steps;i<a.length;i++)field=Math.max(field,Math.abs(a[i]-b[i]));
  return 'first difference at step '+first+', '+worst.slice(0,4).map(([k,d,r])=>k+' '+d.toExponential(1)+' ('+(100*r).toExponential(1)+' %)').join(', ')+
    ', wake field '+field.toExponential(1);
}
const at=(sorted,q)=>sorted[Math.min(sorted.length-1,Math.floor(sorted.length*q))]??0;

const attic=new Float64Array(+args.cold?3<<20:1);
function chill(){for(let i=0;i<attic.length;i+=8)attic[i]+=1}

let gcMs=0,gcCount=0;
new PerformanceObserver(list=>{for(const e of list.getEntries()){gcMs+=e.duration;gcCount++}}).observe({entryTypes:['gc']});

function shares(t,steps){
  // Wrap the main parts once. The timers cost a little, so use shares only.
  const time={},wrap=(object,key,label)=>{
    const proto=object;if(!proto?.[key])return;
    const f=proto[key];
    proto[key]=function(...a){const s=performance.now();try{return f.apply(this,a)}finally{time[label]=(time[label]??0)+performance.now()-s}};
  };
  wrap(t.sea.interaction,'advance','wake solver');wrap(t.drives,'update','drives');wrap(t.aero,'apply','wind loads');
  wrap(t.body,'_evaluate','hull');wrap(t.sea,'prepareStep','dispersion');wrap(t.body.neck,'step','neck');
  wrap(t.rec,'add','recorder');
  t.reset();
  const start=performance.now();
  for(let i=0;i<steps;i++)t.simulate();
  const total=performance.now()-start;
  return Object.entries(time).sort((a,b)=>b[1]-a[1]).map(([k,v])=>k+' '+(v/steps).toFixed(3)).join(', ')+' ms of '+(total/steps).toFixed(3);
}

const dirs=args.src.split(',');
const versions=[];
for(const dir of dirs)versions.push(await load(dir));
let session;
if(args.cpuprofile||+args.alloc){
  const {Session}=await import('node:inspector/promises');
  session=new Session();session.connect();
  await session.post('Profiler.enable');await session.post('Profiler.setSamplingInterval',{interval:100});
}
for(const name of args.scenes.split(',')){
  const trials=versions.map(M=>makeTrial(M,name));
  const {vertices,faces,waves,grid}=trials[0].size;
  console.log(`\n${name}: ${vertices} hull corners, ${faces} panels, ${waves} waves, ${grid}² wake grid, ${Math.max(1,Math.ceil(dt/trials[0].body._maxDt))} substeps`);
  const times=trials.map(()=>new Float64Array(+args.steps));
  for(const t of trials)for(let i=0;i<+args.warm;i++)t.simulate();
  const heap=trials.map(()=>0),cpu=trials.map(()=>0);
  for(let done=0;done<+args.steps;done+=+args.block){
    for(let v=0;v<trials.length;v++){
      const j=(v+done/args.block)%trials.length,t=trials[j],out=times[j];
      const before=process.memoryUsage().heapUsed,used=process.threadCpuUsage();
      for(let i=done;i<Math.min(+args.steps,done+ +args.block);i++){
        if(+args.cold)chill();
        const a=performance.now();
        t.simulate();
        out[i]=performance.now()-a;
      }
      const {user,system}=process.threadCpuUsage(used);
      cpu[j]+=(user+system)/1000;
      const grown=process.memoryUsage().heapUsed-before;
      if(grown>0)heap[j]+=grown/args.block;
    }
  }
  const blocks=+args.steps/args.block;
  trials.forEach((t,j)=>{
    const s=times[j].sort();
    console.log('  '+dirs[j].padEnd(26)+(+args.cold?'cold':`cpu ${(cpu[j]/args.steps).toFixed(3)}`)+`  p50 ${at(s,.5).toFixed(3)}  best decile ${at(s,.1).toFixed(3)}  p95 ${at(s,.95).toFixed(3)}  worst ${s.at(-1).toFixed(2)} ms · ${(heap[j]/blocks/1024).toFixed(1)} KiB per step`);
  });
  if(+args.parts)trials.forEach((t,j)=>console.log('  '+dirs[j].padEnd(26)+shares(makeTrial(versions[j],name),300)));
  if(trials.length>1){
    const base=trace(trials[0],+args.trace);
    for(let j=1;j<trials.length;j++)console.log('  '+dirs[j].padEnd(26)+'against '+dirs[0]+': '+compare(base,trace(trials[j],+args.trace),+args.trace));
  }
  // The same trial twice in one version must repeat exactly.
  trials.forEach((t,j)=>{
    const again=compare(trace(t,+args.trace),trace(t,+args.trace),+args.trace);
    if(again!=='exact')console.log('  '+dirs[j].padEnd(26)+'NOT REPEATABLE: '+again);
  });
  if(+args.alloc){
    const t=trials.at(-1),self={},steps=600;t.reset();
    await session.post('HeapProfiler.startSampling',{samplingInterval:2048,includeObjectsCollectedByMinorGC:true,includeObjectsCollectedByMajorGC:true});
    for(let i=0;i<steps;i++)t.simulate();
    const {profile}=await session.post('HeapProfiler.stopSampling');
    const walk=n=>{
      const k=(n.callFrame.functionName||'anonymous')+' '+path.basename(n.callFrame.url)+':'+(n.callFrame.lineNumber+1);
      self[k]=(self[k]??0)+n.selfSize;n.children.forEach(walk);
    };
    walk(profile.head);
    console.log('  allocation per step\n  '+Object.entries(self).sort((a,b)=>b[1]-a[1]).slice(0,16).map(([k,v])=>(v/steps/1024).toFixed(1).padStart(7)+' KiB '+k).join('\n  '));
  }
  if(args.cpuprofile){
    const t=trials.at(-1);t.reset();
    await session.post('Profiler.start');
    for(let i=0;i<1200;i++)t.simulate();
    const {profile}=await session.post('Profiler.stop');
    fs.writeFileSync(args.cpuprofile,JSON.stringify(profile));
    const self={};
    for(const n of profile.nodes){const k=(n.callFrame.functionName||'anonymous')+' '+path.basename(n.callFrame.url)+':'+(n.callFrame.lineNumber+1);self[k]=(self[k]??0)+n.hitCount}
    const total=profile.samples.length;
    console.log('  '+Object.entries(self).sort((a,b)=>b[1]-a[1]).slice(0,24).map(([k,v])=>(100*v/total).toFixed(1).padStart(5)+' % '+k).join('\n  '));
  }
  for(const t of trials){t.drives.dispose();t.sea.dispose()}
}
if(gcCount)console.log(`\nGarbage collection in the whole run: ${gcCount} pauses, ${gcMs.toFixed(1)} ms`);
