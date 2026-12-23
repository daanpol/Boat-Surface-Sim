// CPU profile of the built page: node tools/profile.mjs --html Keel-dev.html --scene keys --view 1 --seconds 6 --frames 120
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {gpuSlot} from './gpu-slots.mjs';

const args={html:'Keel-dev.html',scene:'keys',view:1,seconds:6,frames:120,width:1920,height:1080,top:36};
for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
const release=await gpuSlot();
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio']});
try{
  const page=await browser.newPage({viewport:{width:+args.width,height:+args.height}});
  page.on('pageerror',e=>console.log('ERROR',e.message));
  await page.addInitScript(()=>{
    window.KEEL_DEV=true;window.trialIndex=0;
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      const s=fn.toString();
      if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
      return request(fn);
    };
  });
  await page.goto(pathToFileURL(path.resolve(args.html)).href+'#'+args.scene,{timeout:240000});
  await page.waitForFunction(()=>window.trialFrame,{timeout:240000});
  await page.keyboard.press('h');
  await page.evaluate(v=>window.KEEL.view(v),+args.view);
  const run=n=>page.evaluate(async n=>{
    const gl=document.querySelector('#scene').getContext('webgl2'),one=new Uint8Array(4),cpu=[],start=performance.now();
    for(let i=0;i<n;i++){
      const a=performance.now();
      trialFrame(1000+trialIndex++*1000/60);
      cpu.push(performance.now()-a);
      if(i%2)await new Promise(r=>setTimeout(r,0));
    }
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,one);
    const info=window.KEEL.renderer.info;
    cpu.sort((a,b)=>a-b);
    return {frameMs:+((performance.now()-start)/n).toFixed(2),cpuP50:+cpu[n>>1].toFixed(2),cpuP95:+cpu[Math.floor(n*.95)].toFixed(2),
      lastPassCalls:info.render.calls,lastPassTriangles:info.render.triangles,geometries:info.memory.geometries,textures:info.memory.textures,programs:info.programs.length};
  },n);
  await page.keyboard.down('KeyW');
  await run(+args.seconds*60);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:200});
  await cdp.send('Profiler.start');
  const timing=await run(+args.frames);
  const {profile}=await cdp.send('Profiler.stop');
  console.log(args.scene,'view',args.view,JSON.stringify(timing));
  const self={},total={},byId=new Map(profile.nodes.map(n=>[n.id,n])),parent=new Map();
  for(const n of profile.nodes)for(const c of n.children??[])parent.set(c,n.id);
  const name=n=>(n.callFrame.functionName||'anonymous')+':'+n.callFrame.lineNumber;
  for(const n of profile.nodes){
    self[name(n)]=(self[name(n)]||0)+n.hitCount;
    const seen=new Set();
    for(let id=n.id;id!==undefined;id=parent.get(id)){
      const k=name(byId.get(id));
      if(!seen.has(k)){seen.add(k);total[k]=(total[k]||0)+n.hitCount}
    }
  }
  const list=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,+args.top).map(([k,v])=>k.padEnd(44)+(v*100/profile.samples.length).toFixed(1)+' %').join('\n  ');
  console.log('SELF\n  '+list(self)+'\nTOTAL\n  '+list(total));
}finally{await browser.close();release()}
