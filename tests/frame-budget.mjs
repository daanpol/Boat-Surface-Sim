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
//   wall   time in the frame callback, including moments when another program
//          held the processor. Compare builds in one run on a busy machine.
//   cpu    processor time of the main thread in the same callback
//   gc     pauses of the garbage collector on the main thread, all of them and
//          the longest one, in the measured frames
//   alloc  JavaScript memory allocated per frame
//
// Several files run in turns of --block frames, so drift hits all alike.
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';
import {gpuSlot} from '../tools/gpu-slots.mjs';

const args={html:'Keel-dev.html',scenes:'hydro,keys,f1,como,islands',views:'chase,helm,helicopter',
  seconds:8,frames:240,block:60,width:1920,height:1080,pace:60,keys:'KeyW',env:'{}',json:'',against:'',exclusive:0};
for(let i=2;i<process.argv.length;i+=2){
  const key=process.argv[i].slice(2);
  if(!(key in args))throw Error('Unknown option '+process.argv[i]);
  args[key]=process.argv[i+1];
}
const cameras={orbit:0,chase:1,follow:2,helm:3,starboard:4,overhead:5,flyby:6,underwater:7,bow:8,stern:9,pass:10,helicopter:11};
const files=args.html.split(','),count=+args.frames;
const at=(list,q)=>{const s=[...list].sort((a,b)=>a-b);return s[Math.min(s.length-1,Math.floor(s.length*q))]??0};

// The page keeps its own frame function. This harness decides when it runs.
function harness(){
  window.KEEL_DEV=true;
  const request=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=fn=>{
    const s=fn.toString();
    if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
    return request(fn);
  };
  let index=0;
  // A named function, so that the trace can tell our frames from others.
  window.budgetFrames=async function(frames,pace){
    const wall=[],heap=[],period=1000/pace;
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
    }
    return {wall,heap};
  };
}

async function openPage(browser,file,scene){
  const page=await browser.newPage({viewport:{width:+args.width,height:+args.height}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300))});
  await page.addInitScript(harness);
  const start=Date.now();
  await page.goto(pathToFileURL(path.resolve(file)).href+'#'+scene,{timeout:240000});
  await page.waitForFunction(()=>window.trialFrame,{timeout:240000,polling:50});
  const load=Date.now()-start;
  await page.keyboard.press('h');
  await page.evaluate(env=>window.KEEL.set(env),JSON.parse(args.env));
  const warm=n=>page.evaluate(([n,pace])=>window.budgetFrames(n,pace),[n,+args.pace]);
  return {file,page,errors,load,warm};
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

const release=await gpuSlot({exclusive:args.exclusive==='1'});
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--mute-audio','--enable-precise-memory-info',
    '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
const results={},failed=[];
const past=args.against?JSON.parse(await fs.readFile(args.against,'utf8')):null;
try{
  for(const scene of args.scenes.split(',')){
    const pages=[];
    for(const file of files)pages.push(await openPage(browser,file,scene));
    for(const view of args.views.split(',')){
      const sums=pages.map(()=>({wall:[],cpu:[],heap:[],gc:0,longest:0,pauses:0}));
      for(const {page,warm} of pages){
        // Every view starts from rest, before a boat without a helmsman can
        // reach the shore.
        await page.keyboard.up(args.keys);
        await page.evaluate(v=>{window.KEEL.action('reset');window.KEEL.pause(false);window.KEEL.view(v)},cameras[view]);
        await page.keyboard.down(args.keys);
        await warm(Math.round(+args.seconds*60));
      }
      for(let done=0,turn=0;done<count;done+=+args.block,turn++)for(let i=0;i<pages.length;i++){
        const j=(i+turn)%pages.length,{page,warm}=pages[j],s=sums[j];
        await browser.startTracing(page,{categories:['blink.user_timing','devtools.timeline','v8','disabled-by-default-v8.gc','-*']});
        const {wall,heap}=await warm(Math.min(+args.block,count-done));
        const trace=JSON.parse((await browser.stopTracing()).toString());
        const t=readTrace(trace.traceEvents);
        s.wall.push(...wall);s.cpu.push(...t.cpu);s.heap.push(...heap.filter(x=>x>=0));
        s.gc+=t.gc;s.pauses+=t.pauses;s.longest=Math.max(s.longest,t.longest);
      }
      for(let j=0;j<pages.length;j++){
        const s=sums[j],key=scene+' '+view+(files.length>1?' '+path.basename(files[j]):'');
        const info=await pages[j].page.evaluate(()=>{
          const {info}=window.KEEL.renderer;
          return {programs:info.programs.length,textures:info.memory.textures,geometries:info.memory.geometries,
            speed:Math.hypot(window.KEEL.body.v.x,window.KEEL.body.v.z)*1.94384,ended:window.KEEL.trial?.result??''};
        });
        if(info.ended)failed.push(key+' ended early: '+info.ended);
        const row=results[key]={p50:at(s.wall,.5),p95:at(s.wall,.95),worst:Math.max(...s.wall),
          cpu50:at(s.cpu,.5),cpu95:at(s.cpu,.95),cpuWorst:Math.max(0,...s.cpu),
          gc:s.gc,pauses:s.pauses,longest:s.longest,alloc:s.heap.reduce((a,b)=>a+b,0)/Math.max(1,s.heap.length)/1024,
          load:pages[j].load,...info};
        const old=past?.[key]??past?.[scene+' '+view];
        const delta=k=>old?` (${row[k]-old[k]>=0?'+':''}${(row[k]-old[k]).toFixed(1)})`:'';
        console.log(key.padEnd(40)+
          `wall p50 ${row.p50.toFixed(1)}${delta('p50')}  p95 ${row.p95.toFixed(1)}${delta('p95')}  worst ${row.worst.toFixed(1)} ms · `+
          `cpu p50 ${row.cpu50.toFixed(1)}${delta('cpu50')}  p95 ${row.cpu95.toFixed(1)}${delta('cpu95')}  worst ${row.cpuWorst.toFixed(1)} ms · `+
          `gc ${row.gc.toFixed(1)} ms in ${row.pauses}, longest ${row.longest.toFixed(1)} · alloc ${row.alloc.toFixed(0)} KiB · ${row.speed.toFixed(0)} kn · load ${(row.load/1000).toFixed(1)} s`);
      }
    }
    for(const {page,errors,file} of pages){
      if(errors.length)failed.push(scene+' '+file+': '+errors[0]);
      await page.close();
    }
  }
}finally{await browser.close();release()}
if(args.json)await fs.writeFile(args.json,JSON.stringify(results,null,1));
for(const e of failed)console.log('ERROR '+e);
if(failed.length)process.exitCode=1;
