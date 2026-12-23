// One number per subsystem of the main thread, from Chrome's own profiler:
//
//   node build.mjs --dev && node tools/subsystem-budget.mjs
//   node tools/subsystem-budget.mjs --scenes keys --views chase --modules 1
//   node tools/subsystem-budget.mjs --page budget.html --json now.json --against old.json
//   node tools/subsystem-budget.mjs --load 1           opening the file, switching boats
//
// The dev build names the source file of every line. A sample belongs to the
// module that asked for the work: library code, native calls and the shared
// wave query count for their caller. Drawing through three.js is a line of its
// own, because its cost follows the number of objects and not the caller.
// A frame is the run of samples inside the frame callback, so every frame has
// its own sum and a slow one names its cause.
//
//   median, p95   milliseconds per frame
//   KiB           memory allocated per frame, from a second run
//   hitches       frames above --hitch ms and what took longer than usual
import fs from 'node:fs/promises';
import {drivePage} from './drive-page.mjs';

const args={html:'Keel-dev.html',scenes:'keys,hydro,f1,como,islands',views:'chase,helm',boats:'offshore,cat,aquarama',
  seconds:4,frames:150,rounds:1,width:2560,height:1440,hitch:8,modules:0,load:0,page:'',json:'',against:''};
for(let i=2;i<process.argv.length;i+=2){
  const key=process.argv[i].slice(2);
  if(!(key in args))throw Error('Unknown option '+process.argv[i]);
  args[key]=process.argv[i+1];
}

// The first pattern that fits decides. The names follow design/CONTRACT.md.
const owners=[
  ['physics',/^(hydro|interaction|wake-(worker|kernel)|drives|aero|foils|flight|ground-effect|hydroplane|grounding|neck|pilot-log|fft)\.js/],
  ['crew',/^crew\//],
  ['spray',/^(spray|drive-spray|spindrift|mist-field|wake\.js)/],
  ['sound',/^(audio\/|sound|engine-|listener|field-recordings)/],
  ['world',/^(world\/|course|islands|atoll|palms)/],
  ['boat',/^(hifi\/|fleet|cockpit|marine-finish|finish-settings|vessel|aster|batboat|classic|race-graphics|drive-detail|shipyard|hifi)/],
  ['sea',/^(ocean|water|foam|crest|gpu-water|surface-detail|cutout|submerged|spectral|sea-distance|offshore|caustics|sandbanks|dry-interior|wave)/],
  ['cameras',/^(pilot|race-cameras)\.js/],
  ['panels',/^(ui\/|instruments|g-meter|adventure-ui|editors|settings-dock|wake-display|annotations|mass-ui|drives-ui|import)/],
  ['light and picture',/^(cinema|picture|lens|temporal-aa|spatial-aa|air-volume|illumination|ray-|atmosphere|daylight|eagle-sky|cloud|sky-probe|solid-light|sun-|film|targets|scene-depth|surface-tag|weather|rain|graphics|voxel|fidelity)/],
  ['frame loop',/^app\.js/]
];
const ownerOf=module=>owners.find(([,pattern])=>pattern.test(module))?.[0]??'other';
const shared=/^(wave-query|wasm)\.js/,queries=new Set(['sample','sampleMany','_local','_phase']);

async function moduleMap(html){
  const marks=[];
  (await fs.readFile(html,'utf8')).split('\n').forEach((text,line)=>{
    const found=/^\s*\/\/ ((?:src|node_modules|models|vendor)\/\S+)/.exec(text);
    if(found)marks.push([line,found[1]]);
  });
  if(marks.length<20)throw Error(html+' has no module names. Build it with --dev.');
  return ({url,lineNumber})=>{
    if(!url||url.startsWith('wasm'))return '';
    let lo=0,hi=marks.length;
    while(lo<hi){const mid=lo+hi>>1;if(marks[mid][0]<=lineNumber)lo=mid+1;else hi=mid}
    const module=marks[lo-1]?.[1]??'';
    return module.startsWith('src/')?module.slice(4):'';
  };
}

// Owner and module for each node of a call tree, from its nearest ancestor
// that is code of the game.
function attribute(root,moduleOf,visit){
  const walk=(node,above)=>{
    const {functionName:name}=node.callFrame,module=moduleOf(node.callFrame);
    let here=above;
    if(name==='(garbage collector)')here={owner:'garbage',module:'garbage'};
    else if(module&&!shared.test(module)&&!(module==='ocean.js'&&queries.has(name)&&above.module))
      here={owner:ownerOf(module),module};
    else if(name.includes('WebGLRenderer.render')||name==='WebGLRenderer.renderBufferDirect')here={owner:'drawing',module:'drawing for '+above.module};
    const inFrame=above.inFrame||(module==='app.js'&&/^frame\d*$/.test(name));
    here={...here,inFrame};
    visit(node,here);
    for(const child of node.children??[])walk(child,here);
  };
  walk(root,{owner:'browser',module:'',inFrame:false});
}
function tree(profile){
  const byId=new Map(profile.nodes.map(n=>[n.id,{...n}]));
  for(const n of byId.values())n.children=(n.children??[]).map(id=>byId.get(id));
  return {root:byId.get(profile.nodes[0].id),byId};
}

// Milliseconds per owner and per module for each frame.
function framesOf(profile,moduleOf){
  const {root}=tree(profile),labels=new Map();
  attribute(root,moduleOf,(node,label)=>labels.set(node.id,label));
  const frames=[];
  let frame=null;
  profile.samples.forEach((id,i)=>{
    const label=labels.get(id),ms=Math.max(0,profile.timeDeltas[i+1]??0)/1000;
    // The collector interrupts a frame without being called by it.
    if(!label.inFrame&&!(frame&&label.owner==='garbage')){frame=null;return}
    if(!frame)frames.push(frame={total:0,owners:{},modules:{}});
    frame.total+=ms;
    frame.owners[label.owner]=(frame.owners[label.owner]??0)+ms;
    frame.modules[label.module]=(frame.modules[label.module]??0)+ms;
  });
  return frames.filter(f=>f.total>.3);
}
const at=(list,q)=>{const s=[...list].sort((a,b)=>a-b);return s[Math.min(s.length-1,Math.floor(s.length*q))]??0};
const names=(frames,key)=>[...new Set(frames.flatMap(f=>Object.keys(f[key])))];
const table=(frames,key)=>Object.fromEntries(names(frames,key).map(name=>{
  const values=frames.map(f=>f[key][name]??0);
  return [name,{median:at(values,.5),p95:at(values,.95)}];
}).sort((a,b)=>b[1].median-a[1].median));

async function measure(scene,view,moduleOf){
  const drive={html:args.html,scene,view,width:args.width,height:args.height},warm=Math.round(+args.seconds*60);
  let best=null;
  const errors=[];
  for(let round=0;round<+args.rounds;round++){
    const result=await drivePage(drive,async({run,session})=>{
      await run(warm);
      const cdp=await session();
      await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:100});
      await cdp.send('Profiler.start');
      await run(+args.frames);
      const {profile}=await cdp.send('Profiler.stop');
      const frames=framesOf(profile,moduleOf);
      await cdp.send('HeapProfiler.startSampling',{samplingInterval:4096,includeObjectsCollectedByMinorGC:true,includeObjectsCollectedByMajorGC:true});
      await run(60);
      const heap=(await cdp.send('HeapProfiler.stopSampling')).profile,memory={},allocators={};
      attribute(heap.head,moduleOf,(node,{owner,module,inFrame})=>{
        if(!inFrame||!node.selfSize)return;
        memory[owner]=(memory[owner]??0)+node.selfSize/60/1024;
        const name=(module||'browser')+' '+node.callFrame.functionName;
        allocators[name]=(allocators[name]??0)+node.selfSize/60/1024;
      });
      return {frames,memory,allocators};
    });
    errors.push(...result.errors);
    // The round that other programs disturbed least.
    if(!best||at(result.frames.map(f=>f.total),.5)<at(best.frames.map(f=>f.total),.5))best=result;
  }
  const {frames,memory,allocators}=best,owned=table(frames,'owners');
  const hitches=frames.map((f,n)=>[n,f]).filter(([,f])=>f.total>+args.hitch).map(([n,f])=>{
    const [cause,extra]=Object.entries(f.owners).map(([k,ms])=>[k,ms-(owned[k]?.median??0)]).sort((a,b)=>b[1]-a[1])[0];
    return {frame:n,ms:f.total,cause,extra};
  });
  return {frames:frames.length,median:at(frames.map(f=>f.total),.5),p95:at(frames.map(f=>f.total),.95),worst:at(frames.map(f=>f.total),1),
    owners:owned,modules:table(frames,'modules'),memory,allocators,hitches,errors};
}

// Milliseconds of main thread work per owner while the page opens.
async function measureLoad(moduleOf){
  let cdp;
  const work=(profile,all=true)=>{
    const {root}=tree(profile),labels=new Map(),sums={},modules={};
    attribute(root,moduleOf,(node,label)=>labels.set(node.id,{...label,name:node.callFrame.functionName}));
    profile.samples.forEach((id,i)=>{
      const {owner,module,name}=labels.get(id),ms=Math.max(0,profile.timeDeltas[i+1]??0)/1000;
      const key=name==='(idle)'?'waiting':name==='(program)'?'browser':owner;
      sums[key]=(sums[key]??0)+ms;
      const place=key===owner?(module||'browser')+' '+name:key;
      modules[place]=(modules[place]??0)+ms;
    });
    const sort=o=>Object.fromEntries(Object.entries(o).sort((a,b)=>b[1]-a[1]));
    return {owners:sort(sums),places:sort(modules)};
  };
  const record=async f=>{
    await cdp.send('Profiler.start');
    const result=await f();
    return {result,...work((await cdp.send('Profiler.stop')).profile)};
  };
  return drivePage({html:args.html,scene:args.scenes.split(',')[0],width:args.width,height:args.height,async before(session){
    cdp=session;
    await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:500});
    await cdp.send('Profiler.start');
  }},async({page})=>{
    const ready=await page.evaluate(()=>performance.now());
    const first=await page.evaluate(()=>{const start=performance.now();window.trialFrame(1000);
      const gl=document.querySelector('#scene').getContext('webgl2');gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
      return {frame:performance.now()-start,shown:performance.now()}});
    const opening=work((await cdp.send('Profiler.stop')).profile),switches={};
    for(const id of args.boats.split(',')){
      const {result,...rest}=await record(()=>page.evaluate(async id=>{
        const start=performance.now();
        await window.KEEL.boatOnly(id);
        const built=performance.now();
        window.trialFrame(2000+start);
        const gl=document.querySelector('#scene').getContext('webgl2');gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
        return {ready:built-start,shown:performance.now()-start};
      },id));
      switches[id]={...result,...rest};
    }
    return {ready,...first,opening,switches};
  });
}

const ms=x=>x.toFixed(2).padStart(7),list=(o,n)=>Object.entries(o).slice(0,n);
const moduleOf=await moduleMap(args.html),results={};
const past=args.against?JSON.parse(await fs.readFile(args.against,'utf8')):null;
if(+args.load){
  const r=results.load=await measureLoad(moduleOf);
  console.log(`opening #${args.scenes.split(',')[0]}: ready after ${(r.ready/1000).toFixed(2)} s, first frame ${r.frame.toFixed(0)} ms, on screen after ${(r.shown/1000).toFixed(2)} s`);
  const show=({owners,places})=>{
    console.log('  '+list(owners,12).map(([k,v])=>k+' '+v.toFixed(0)).join(', ')+' ms');
    for(const [k,v] of list(places,16))if(v>8)console.log('  '+v.toFixed(0).padStart(7)+' ms  '+k);
  };
  show(r.opening);
  for(const [id,s] of Object.entries(r.switches)){
    console.log(`switching to ${id}: ready after ${s.ready.toFixed(0)} ms, on screen after ${s.shown.toFixed(0)} ms`);
    show(s);
  }
  for(const e of r.errors)console.log('ERROR '+e);
}else for(const scene of args.scenes.split(','))for(const view of args.views.split(',')){
  const key=scene+' '+view,r=results[key]=await measure(scene,view,moduleOf),old=past?.[key];
  const delta=(a,b)=>b===undefined?'':` (${a-b>=0?'+':''}${(a-b).toFixed(2)})`;
  console.log(`\n${key}: median ${r.median.toFixed(2)}${delta(r.median,old?.median)}  p95 ${r.p95.toFixed(2)}  worst ${r.worst.toFixed(2)} ms in ${r.frames} frames, ${Object.values(r.memory).reduce((a,b)=>a+b,0).toFixed(0)} KiB per frame`);
  for(const [name,t] of Object.entries(r.owners))if(t.p95>.02||r.memory[name]>1)
    console.log(`  ${ms(t.median)}${delta(t.median,old?.owners[name]?.median)} ms  p95 ${ms(t.p95)}  ${(r.memory[name]??0).toFixed(0).padStart(5)} KiB  ${name}`);
  if(+args.modules){
    for(const [name,t] of list(r.modules,+args.modules===1?30:+args.modules))console.log(`      ${ms(t.median)} ms  p95 ${ms(t.p95)}  ${name}`);
    for(const [name,kib] of Object.entries(r.allocators).sort((a,b)=>b[1]-a[1]).slice(0,+args.modules===1?20:+args.modules))console.log(`      ${kib.toFixed(1).padStart(7)} KiB  ${name}`);
  }
  if(r.hitches.length)console.log(`  ${r.hitches.length} frames above ${args.hitch} ms. Slowest: `+
    [...r.hitches].sort((a,b)=>b.ms-a.ms).slice(0,4).map(h=>`frame ${h.frame} ${h.ms.toFixed(1)} ms (${h.cause} +${h.extra.toFixed(1)})`).join(', '));
  for(const e of r.errors)console.log('  ERROR '+e);
}
if(args.json)await fs.writeFile(args.json,JSON.stringify(results));
if(args.page)await fs.writeFile(args.page,report(results));
if(Object.values(results).some(r=>r.errors.length))process.exitCode=1;

// A page with the scenes side by side, one row per subsystem.
function report(results){
  const cases=Object.entries(results).filter(([key])=>key!=='load'),rows=[...new Set(cases.flatMap(([,r])=>Object.keys(r.owners)))];
  const order=name=>-Math.max(...cases.map(([,r])=>r.owners[name]?.median??0));
  rows.sort((a,b)=>order(a)-order(b));
  const cell=(r,name)=>{
    const t=r.owners[name];
    if(!t)return '<td>·</td>';
    return `<td style="--share:${Math.min(100,100*t.median/8).toFixed(1)}%"><b>${t.median.toFixed(2)}</b><small>${t.p95.toFixed(2)} · ${(r.memory[name]??0).toFixed(0)} KiB</small></td>`;
  };
  return `<!doctype html><meta charset="utf-8"><title>KEEL 42 frame budget</title><style>
body{font:14px/1.4 system-ui,sans-serif;margin:32px;background:#0f1720;color:#dbe4ec}h1{font-size:20px;margin:0 0 4px}p{margin:0 0 20px;color:#93a4b3}
table{border-collapse:collapse}th,td{padding:7px 14px;text-align:right;border-bottom:1px solid #22303d;font-variant-numeric:tabular-nums}
th:first-child{text-align:left;font-weight:500}thead th{color:#93a4b3;font-weight:500}small{display:block;color:#7f909f;font-size:11px}
td{background:linear-gradient(90deg,#1d4a63 var(--share,0),transparent var(--share,0)) no-repeat 0 100%/100% 3px}
tfoot td,tfoot th{border-top:2px solid #3a4c5b;border-bottom:0}.over{color:#ff9d7a}</style>
<h1>Main thread per frame</h1><p>${args.html} · ${args.width} × ${args.height} · ${new Date().toLocaleString('en-GB')}. Milliseconds: median, below it the 95th percentile and the memory allocated per frame. The bar is the share of 8 ms.</p>
<table><thead><tr><th></th>${cases.map(([key])=>`<th>${key}</th>`).join('')}</tr></thead><tbody>
${rows.map(name=>`<tr><th>${name}</th>${cases.map(([,r])=>cell(r,name)).join('')}</tr>`).join('\n')}
</tbody><tfoot><tr><th>Whole frame</th>${cases.map(([,r])=>`<td class="${r.median>8?'over':''}"><b>${r.median.toFixed(1)}</b><small>${r.p95.toFixed(1)} · worst ${r.worst.toFixed(1)}</small></td>`).join('')}</tr>
<tr><th>Frames above ${args.hitch} ms</th>${cases.map(([,r])=>`<td>${r.hitches.length} of ${r.frames}</td>`).join('')}</tr></tfoot></table>`;
}
