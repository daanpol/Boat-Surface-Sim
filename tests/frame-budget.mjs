// Main thread budget of the built page in fixed scenes on the real GPU:
//
//   node build.mjs --dev && node tests/frame-budget.mjs
//   node tests/frame-budget.mjs --html old.html,Keel-dev.html --scenes keys --views chase
//   node tests/frame-budget.mjs --json now.json          keep the numbers
//   node tests/frame-budget.mjs --against now.json       print the change
//
// Every frame gets the same input, the same clock and exactly one 60 Hz step,
// so frame n shows the same picture in every run. Frames start on the display
// rhythm: workers get the time between two frames, as they do for a player.
//
//   cpu    processor time of the main thread in the frame callback
//   wall   time by the clock, with the moments when another program held the
//          processor
//   gc     pauses of the garbage collector on the main thread in the measured
//          frames, all of them and the longest one
//   alloc  JavaScript memory allocated per frame
//
// Every measurement has a browser of its own and starts from rest. It takes one
// of the machine's graphics slots for itself and gives it back at once, so that
// short jobs of others get their turn in between. On a shared
// machine the same page can still differ from itself by a tenth. With --rounds 3
// every file replays each view three times in turns, and each frame counts with
// its best round ('best'). Compare builds by that number.
// --parts 1 adds the median time in the main parts of a frame.
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';
import {gpuSlot} from '../tools/gpu-slots.mjs';

const args={html:'Keel-dev.html',scenes:'hydro,keys,f1,como,islands',views:'chase,helm,helicopter',
  seconds:4,frames:120,rounds:1,parts:0,width:1920,height:1080,pace:60,keys:'KeyW',env:'{}',json:'',against:'',exclusive:0};
for(let i=2;i<process.argv.length;i+=2){
  const key=process.argv[i].slice(2);
  if(!(key in args))throw Error('Unknown option '+process.argv[i]);
  args[key]=process.argv[i+1];
}
const cameras={orbit:0,chase:1,follow:2,helm:3,starboard:4,overhead:5,flyby:6,underwater:7,bow:8,stern:9,pass:10,helicopter:11};
const files=args.html.split(','),count=+args.frames;
const at=(list,q)=>{const s=[...list].sort((a,b)=>a-b);return s[Math.min(s.length-1,Math.floor(s.length*q))]??0};

// The page keeps its own frame function. This harness decides when it runs.
// It is sent to the page as text.
function harness(){
  window.KEEL_DEV=true;
  const request=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=fn=>{
    const s=fn.toString();
    if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
    return request(fn);
  };
  let index=0;
  // Time spent in each part of the frame that is running.
  const spent={};
  window.budgetParts=function(){
    const {body,spray,driveSpray,wake,sea,cine,clouds,sound,pilot}=window.KEEL;
    const wrap=(object,key,label)=>{
      const f=object?.[key];
      if(!f||f.budget)return;
      object[key]=function(...a){
        const start=performance.now();
        try{return f.apply(this,a)}finally{spent[label]=(spent[label]??0)+performance.now()-start}
      };
      object[key].budget=true;
    };
    wrap(body,'step','physics');wrap(spray,'step','spray step');wrap(driveSpray,'step','spray step');
    wrap(wake,'update','wake foam');wrap(spray,'draw','spray draw');wrap(driveSpray,'draw','spray draw');
    wrap(sea,'draw','sea draw');wrap(clouds,'update','clouds');wrap(cine,'render','render');
    wrap(sound,'update','sound');wrap(pilot,'aim','camera');wrap(sea.cutout,'update','cutout');
  };
  window.budgetFrames=async function(frames,pace){
    const wall=[],heap=[],parts=[],period=1000/pace;
    let due=performance.now();
    for(let i=0;i<frames;i++){
      await new Promise(done=>{
        const wait=()=>performance.now()+.3>=due?done():setTimeout(wait,Math.max(0,due-performance.now()-1.5));
        wait();
      });
      // After a slow frame start afresh instead of rushing to catch up.
      due=Math.max(due+period,performance.now()+period*.25);
      const before=performance.memory?.usedJSHeapSize??0,start=performance.now();
      performance.mark('budget-start');
      window.trialFrame(1000+index++*1000/60);
      performance.mark('budget-end');
      wall.push(performance.now()-start);
      heap.push((performance.memory?.usedJSHeapSize??0)-before);
      parts.push({...spent});for(const key in spent)spent[key]=0;
    }
    return {wall,heap,parts};
  };
}

// One browser with one page. Drawing calls cost more with every further page
// that holds a graphics context, open or idle.
async function measure(file,scene,view){
  const release=await gpuSlot({exclusive:args.exclusive==='1'});
  let browser;
  try{browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--mute-audio','--enable-precise-memory-info',
      '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
    const page=await browser.newPage({viewport:{width:+args.width,height:+args.height}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300))});
    await page.addInitScript(harness);
    const start=Date.now();
    await page.goto(pathToFileURL(path.resolve(file)).href+'#'+scene,{timeout:240000});
    await page.waitForFunction(()=>window.trialFrame,{timeout:240000,polling:50});
    const load=Date.now()-start;
    await page.keyboard.press('h');
    await page.evaluate(([env,view,parts])=>{
      const {KEEL}=window;
      KEEL.set(env);KEEL.view(view);
      if(parts)window.budgetParts();
    },[JSON.parse(args.env),cameras[view],+args.parts]);
    await page.keyboard.down(args.keys);
    const run=n=>page.evaluate(([n,pace])=>window.budgetFrames(n,pace),[n,+args.pace]);
    await run(Math.round(+args.seconds*60));
    await browser.startTracing(page,{categories:['blink.user_timing','devtools.timeline','v8','disabled-by-default-v8.gc','-*']});
    const frames=await run(count);
    const trace=readTrace(JSON.parse((await browser.stopTracing()).toString()).traceEvents);
    const info=await page.evaluate(()=>{
      const {renderer,body,trial}=window.KEEL,{info}=renderer;
      return {programs:info.programs.length,textures:info.memory.textures,geometries:info.memory.geometries,
        speed:Math.hypot(body.v.x,body.v.z)*1.94384,ended:trial?.result??''};
    });
    return {...frames,...trace,...info,load,errors};
  }finally{
    try{await browser?.close()}finally{release()}
  }
}

// Pair the marks of each frame. Collector pauses and thread time come from the
// browser's own trace, which also sees what performance.now() cannot.
function readTrace(events){
  const starts=events.filter(e=>e.name==='budget-start').sort((a,b)=>a.ts-b.ts);
  const ends=events.filter(e=>e.name==='budget-end').sort((a,b)=>a.ts-b.ts);
  if(!starts.length)return {cpu:[],gc:0,longest:0,pauses:0};
  const {pid,tid}=starts[0],cpu=[];
  for(let i=0;i<starts.length;i++)if(ends[i]?.tts!==undefined&&starts[i].tts!==undefined)cpu.push((ends[i].tts-starts[i].tts)/1000);
  // Only outermost collector events count. Their phases are nested inside.
  const pauses=events.filter(e=>e.ph==='X'&&e.pid===pid&&e.tid===tid&&/^(MinorGC|MajorGC|V8\.GC_|V8\.GCScavenger|V8\.GCIncrementalMarking|V8\.GCFinalizeMC|V8\.GCCompactor)/.test(e.name))
    .sort((a,b)=>a.ts-b.ts||b.dur-a.dur);
  let gc=0,longest=0,n=0,end=-1;
  for(const e of pauses){
    if(e.ts<end)continue;
    end=e.ts+e.dur;gc+=e.dur/1000;n++;longest=Math.max(longest,e.dur/1000);
  }
  return {cpu,gc,longest,pauses:n};
}

process.setMaxListeners(0); // every slot listens for the end of the process
const results={},failed=[];
const past=args.against?JSON.parse(await fs.readFile(args.against,'utf8')):null;
for(const scene of args.scenes.split(','))for(const view of args.views.split(',')){
  const runs=files.map(()=>[]);
  for(let round=0;round<+args.rounds;round++)for(let i=0;i<files.length;i++){
    const j=(i+round)%files.length;
    runs[j].push(await measure(files[j],scene,view));
  }
  for(let j=0;j<files.length;j++){
    const all=k=>runs[j].flatMap(r=>r[k]),sum=k=>runs[j].reduce((s,r)=>s+r[k],0);
    const key=scene+' '+view+(files.length>1?' '+path.basename(files[j]):'');
    const wall=all('wall'),cpu=all('cpu'),heap=all('heap').filter(x=>x>=0);
    const best=runs[j][0].wall.map((_,n)=>Math.min(...runs[j].map(r=>r.cpu.length===count?r.cpu[n]:r.wall[n])));
    const row=results[key]={best50:at(best,.5),best95:at(best,.95),p50:at(wall,.5),p95:at(wall,.95),worst:Math.max(...wall),
      cpu50:at(cpu,.5),cpu95:at(cpu,.95),cpuWorst:Math.max(0,...cpu),
      gc:sum('gc'),pauses:sum('pauses'),longest:Math.max(...runs[j].map(r=>r.longest)),
      alloc:heap.reduce((a,b)=>a+b,0)/Math.max(1,heap.length)/1024,load:at(runs[j].map(r=>r.load),.5),
      speed:runs[j][0].speed,programs:runs[j][0].programs,textures:runs[j][0].textures,geometries:runs[j][0].geometries};
    const old=past?.[key]??past?.[scene+' '+view];
    const delta=k=>old?.[k]===undefined?'':` (${row[k]-old[k]>=0?'+':''}${(row[k]-old[k]).toFixed(1)})`;
    console.log(key.padEnd(34)+
      (+args.rounds>1?`best p50 ${row.best50.toFixed(1)}${delta('best50')}  p95 ${row.best95.toFixed(1)}${delta('best95')} · `:'')+
      `cpu p50 ${row.cpu50.toFixed(1)}${delta('cpu50')}  p95 ${row.cpu95.toFixed(1)}${delta('cpu95')}  worst ${row.cpuWorst.toFixed(1)} ms · `+
      `wall p50 ${row.p50.toFixed(1)}  p95 ${row.p95.toFixed(1)}  worst ${row.worst.toFixed(1)} ms · `+
      `gc ${row.gc.toFixed(1)} ms in ${row.pauses}, longest ${row.longest.toFixed(1)} · alloc ${row.alloc.toFixed(0)} KiB · ${row.speed.toFixed(0)} kn · load ${(row.load/1000).toFixed(1)} s`);
    if(+args.parts){
      // The best round of each frame again, part by part.
      const names=[...new Set(runs[j].flatMap(r=>r.parts.flatMap(Object.keys)))];
      const part=name=>runs[j][0].parts.map((_,n)=>Math.min(...runs[j].map(r=>r.parts[n][name]??0)));
      row.parts=Object.fromEntries(names.map(name=>[name,at(part(name),.5)]).sort((a,b)=>b[1]-a[1]));
      console.log('    '+Object.entries(row.parts).map(([name,ms])=>name+' '+ms.toFixed(2)).join(', ')+' ms');
    }
    for(const r of runs[j]){
      if(r.errors.length)failed.push(key+': '+r.errors[0]);
      if(r.ended)failed.push(key+' ended early: '+r.ended);
    }
  }
}
if(args.json)await fs.writeFile(args.json,JSON.stringify(results,null,1));
for(const e of failed)console.log('ERROR '+e);
if(failed.length)process.exitCode=1;
