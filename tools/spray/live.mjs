// Live session for work on spray and wake. The page is loaded once per scene.
// Each job bundles src/spray and src/wake.js only, swaps them into the running
// page, lets the trial run and takes pictures or timings. That takes seconds
// where a full build and page load take minutes on a busy machine.
//
//   node tools/spray/live.mjs --dir <folder>       serves jobs until <folder>/stop
//   job file <folder>/<name>.json: {scene, boat, seconds, keys, env, hot, shots:[{name, view, cam, free, more, eval}],
//                                   gpu: frames, cpu: frames, eval, width, height}
//   answer in <folder>/<name>.done, pictures in <folder>/<name>/
// A graphics slot is held only while frames are running.
import {chromium} from 'playwright-core';
import {build} from 'esbuild';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs/promises';
import {existsSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {gpuSlot} from '../gpu-slots.mjs';

const args={html:'Keel-dev.html',dir:'shots/live',pages:2,idle:1500};
for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
await fs.mkdir(args.dir,{recursive:true});

const pageThree={name:'page-three',setup(b){
  b.onResolve({filter:/^three$/},()=>({path:'three',namespace:'page'}));
  b.onLoad({filter:/.*/,namespace:'page'},()=>({contents:'module.exports=window.KEEL.T',loader:'js'}));
}};
async function bundle(){
  const out=await build({stdin:{contents:"export {SprayField} from './src/spray/index.js';export {Wake} from './src/wake.js';",resolveDir:process.cwd()},
    bundle:true,format:'iife',globalName:'__hot',target:'es2022',write:false,external:['path','fs','node:fs/promises'],plugins:[pageThree],loader:{'.glsl':'text'},logLevel:'silent'});
  return out.outputFiles[0].text+'\nwindow.__hot=__hot;';
}

let browser;
const pages=new Map();
async function open(scene,job){
  if(pages.has(scene)){const p=pages.get(scene);pages.delete(scene);pages.set(scene,p);return p}
  browser??=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio',
      '--enable-webgl-developer-extensions','--enable-webgl-draft-extensions','--disable-gpu-driver-bug-workarounds=disable_timestamp_queries']});
  while(pages.size>=+args.pages){const [old,p]=pages.entries().next().value;pages.delete(old);await p.close()}
  const page=await browser.newPage({viewport:{width:job.width??1920,height:job.height??1080}});
  page.problems=[];
  page.on('pageerror',e=>page.problems.push('PAGE '+e.message+' '+(e.stack??'').split('\n')[1]));
  page.on('console',m=>{if(m.type()==='error'||(m.type()==='warning'&&/WebGL|THREE/.test(m.text())))page.problems.push(m.text().slice(0,1800))});
  await page.addInitScript(()=>{
    window.KEEL_DEV=true;window.trialIndex=0;
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      const s=fn.toString();
      if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
      return request(fn);
    };
    window.runFrames=async n=>{
      const gl=document.querySelector('#scene').getContext('webgl2'),one=new Uint8Array(4),cpu=[];
      for(let i=0;i<n;i++){
        const a=performance.now();
        trialFrame(1000+trialIndex++*1000/60);
        cpu.push(performance.now()-a);
        if(i%2)await new Promise(r=>setTimeout(r,0));
      }
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,one);
      cpu.sort((a,b)=>a-b);
      return cpu[n>>1];
    };
  });
  await page.goto(pathToFileURL(path.resolve(args.html)).href+'#'+scene,{timeout:600000});
  await page.waitForFunction(()=>window.trialFrame,null,{timeout:600000});
  await page.keyboard.press('h');
  pages.set(scene,page);
  return page;
}

// The page still holds the maps of its last full build. Hand over the files.
async function maps(){
  const names=await fs.readdir('assets/spray');
  return Object.fromEntries(await Promise.all(names.map(async n=>['spray/'+n,(await fs.readFile('assets/spray/'+n)).toString('base64')])));
}
const swap=({code,files})=>{
  for(const [name,text] of Object.entries(files)){
    let el=document.getElementById('asset:'+name);
    if(!el){el=document.createElement('script');el.type='application/octet-stream';el.id='asset:'+name;document.body.append(el)}
    el.textContent=text;
  }
  (0,eval)(code);
  const K=window.KEEL,{spray,wake,driveSpray}=K,{SprayField,Wake}=window.__hot;
  const graft=(old,fresh)=>{
    for(const k of Object.keys(old))delete old[k];
    Object.setPrototypeOf(old,Object.getPrototypeOf(fresh));Object.assign(old,fresh);
    return old;
  };
  wake.dispose();spray.dispose();
  const fresh=new SprayField(K.scene,K.renderer,K.sea,K.cine);
  fresh.drive=graft(driveSpray,fresh.drive);
  graft(spray,fresh);
  graft(wake,new Wake());
};

const gpuTimes=async frames=>{
  const {renderer}=KEEL,gl=renderer.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if(!ext)return {error:'no timer queries'};
  const pending=[],times={},render=renderer.render.bind(renderer);
  let depth=0,frame=0;
  const label=scene=>{
    const t=renderer.getRenderTarget();let first='';
    if(scene.isMesh)first=scene.material?.name||scene.name;
    else scene.traverseVisible(o=>{if(!first&&o.isMesh)first='scene:'+(o.material?.name||o.name||o.type)});
    return first+' @'+(t?t.width+'x'+t.height:'screen');
  };
  renderer.render=(scene,camera)=>{
    if(depth)return render(scene,camera);
    depth++;
    const key=label(scene),query=gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
    try{render(scene,camera)}finally{gl.endQuery(ext.TIME_ELAPSED_EXT);depth--}
    pending.push({key,query,frame});
  };
  for(;frame<frames;frame++){
    trialFrame(1000+trialIndex++*1000/60);
    for(const p of pending.splice(0)){
      for(let i=0;i<600&&!gl.getQueryParameter(p.query,gl.QUERY_RESULT_AVAILABLE);i++)await new Promise(r=>setTimeout(r,1));
      ((times[p.key]??={})[p.frame]??=0);times[p.key][p.frame]+=gl.getQueryParameter(p.query,gl.QUERY_RESULT)/1e6;
      gl.deleteQuery(p.query);
    }
  }
  renderer.render=render;
  // The card is shared. The lowest quarter shows what a pass costs undisturbed.
  const low=a=>{a=[...a].sort((x,y)=>x-y);return +(a[a.length>>2]??0).toFixed(3)};
  const rows=Object.entries(times).map(([k,t])=>[low(Object.values(t)),k]).sort((a,b)=>b[0]-a[0]);
  const mine=rows.filter(([,k])=>/spray|foam|wake|landing|sea height/i.test(k)&&!/scene:/.test(k));
  return {all:+rows.reduce((s,[v])=>s+v,0).toFixed(3),spray:+mine.reduce((s,[v])=>s+v,0).toFixed(3),mine,other:rows.filter(r=>!mine.includes(r)).slice(0,12)};
};
const cpuTimes=async frames=>{
  const {spray,wake}=KEEL,times={},wrap=(o,name,key)=>{
    const f=o[name];times[key]=[];let sum=0;
    o[name]=function(...a){const t=performance.now();try{return f.apply(o,a)}finally{sum+=performance.now()-t}};
    return ()=>{times[key].push(sum);sum=0};
  };
  const ends=[wrap(spray,'step','step'),wrap(spray,'update','update'),wrap(spray,'prepare','prepare'),wrap(spray,'renderDrops','picture'),wrap(wake,'update','wake')];
  const all=[];
  for(let i=0;i<frames;i++){
    const t=performance.now();trialFrame(1000+trialIndex++*1000/60);all.push(performance.now()-t);
    for(const e of ends)e();
    if(i%2)await new Promise(r=>setTimeout(r,0));
  }
  delete spray.step;delete spray.update;delete spray.prepare;delete spray.renderDrops;delete wake.update;
  const low=a=>{a=[...a].sort((x,y)=>x-y);return +a[a.length>>2].toFixed(3)};
  const out=Object.fromEntries(Object.entries(times).map(([k,v])=>[k,low(v)]));
  out.sum=+Object.values(out).reduce((a,b)=>a+b,0).toFixed(3);out.frame=low(all);
  return out;
};

async function serve(name){
  const job=JSON.parse(await fs.readFile(path.join(args.dir,name+'.json'),'utf8')),answer={name,shots:[]},t0=Date.now();
  const dir=path.join(args.dir,name);
  await fs.mkdir(dir,{recursive:true});
  const release=await gpuSlot();
  answer.waited=Date.now()-t0;
  try{
    const scene=job.scene??'spray',page=await open(scene,job);
    answer.loaded=Date.now()-t0;
    page.problems.length=0;
    if(job.width)await page.setViewportSize({width:job.width,height:job.height});
    if(job.boat&&page.boat!==job.boat){await page.evaluate(id=>KEEL.boatOnly(id),job.boat);page.boat=job.boat}
    if(job.hot!==false)await page.evaluate(swap,{code:await bundle(),files:await maps()});
    await page.evaluate(()=>{KEEL.free=null;KEEL.pause(false)});
    if(job.restart)await page.evaluate(()=>KEEL.action('reset'));
    if(job.env)await page.evaluate(e=>KEEL.set(e),job.env);
    const look=s=>page.evaluate(s=>{
      KEEL.free=s.free??null;
      if(s.view!==undefined&&KEEL.pilot.mode!==s.view)KEEL.view(s.view);
      if(s.cam)Object.assign(KEEL.pilot,s.cam);
    },s);
    const keys=job.keys??['KeyW'],shots=job.shots??[];
    if(shots[0])await look(shots[0]);
    for(const k of keys)await page.keyboard.down(k);
    const run=n=>page.evaluate(n=>runFrames(n),Math.max(1,Math.round(n)));
    await run((job.seconds??4)*60);
    for(const s of shots){
      await look(s);
      if(s.eval)await page.evaluate(s.eval);
      await run(s.more?s.more*60:3);
      const file=path.join(dir,s.name+(s.png?'.png':'.jpg'));
      await page.screenshot({path:file,...(s.png?{}:{type:'jpeg',quality:93})});
      answer.shots.push(file);
    }
    if(job.cpu)answer.cpu=await page.evaluate(cpuTimes,job.cpu);
    if(job.gpu)answer.gpu=await page.evaluate(gpuTimes,job.gpu);
    if(job.eval)answer.value=await page.evaluate(job.eval);
    for(const k of keys)await page.keyboard.up(k);
    answer.problems=[...new Set(page.problems)].slice(0,8);
  }catch(e){answer.error=String(e.message??e).slice(0,3000);answer.problems=[...pages.values()].flatMap(p=>p.problems).slice(0,6)}
  finally{release()}
  answer.ms=Date.now()-t0;
  await fs.writeFile(path.join(args.dir,name+'.done'),JSON.stringify(answer,null,1));
  console.log(name,answer.error??'ok',answer.ms+' ms');
}

let quiet=0;
for(;;){
  if(existsSync(path.join(args.dir,'stop')))break;
  const next=readdirSync(args.dir).filter(f=>f.endsWith('.json')&&!existsSync(path.join(args.dir,f.replace(/json$/,'done')))).sort()[0];
  if(next){quiet=0;await serve(next.slice(0,-5))}
  else{
    await new Promise(r=>setTimeout(r,400));
    // Give the memory back when nobody asks for pictures.
    if(++quiet*.4>+args.idle&&browser){await browser.close();browser=null;pages.clear()}
  }
}
await browser?.close();
