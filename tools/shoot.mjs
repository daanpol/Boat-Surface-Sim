// Deterministic captures and frame timings of a built simulator on the real GPU.
//
//   node tools/shoot.mjs --html Keel.html --out shots/a --scene keys --view 1 --seconds 6
//   node tools/shoot.mjs --plan shots.json
//
// One shot: {name, scene, boat, view, seconds, keys, env, eval, width, height, hud, pilot, timing}
//   scene    URL fragment without '#', for example keys, hydro, como, spray, islands
//   boat     replace the boat of the scene (fleet id), through the developer hook
//   view     camera index (see src/pilot.js views), applied before the run
//   cam      {yaw,pitch,distance} for the orbit, chase and helm cameras
//   free     {pos:[x,y,z],look:[x,y,z],fov} camera in boat-local metres, set for the last frame
//   seconds  simulated time to run at 60 Hz before the capture
//   keys     key codes held during the run, for example ["KeyW","KeyD"]
//   env      trial settings merged through the developer hook, if the build has one
//   eval     JavaScript evaluated in the page after the run and before the capture
//   timing   number of extra frames to time after the capture
//
// --keep lets shots that follow each other in the same scene, boat and size share one page. The race goes on between them.
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';
import {gpuSlot} from './gpu-slots.mjs';

const args={};
for(let i=2;i<process.argv.length;i++){
  const a=process.argv[i];
  if(!a.startsWith('--'))throw Error('Unexpected argument '+a);
  const next=process.argv[i+1];
  args[a.slice(2)]=next===undefined||next.startsWith('--')?true:(i++,next);
}
const chrome=process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const html=path.resolve(args.html||'Keel.html');
const out=path.resolve(args.out||'shots');
const plan=args.plan?JSON.parse(await fs.readFile(args.plan,'utf8')):[{
  name:args.name||args.scene||'shot',scene:args.scene||'pilot',view:args.view===undefined?undefined:+args.view,
  seconds:+(args.seconds??4),keys:args.keys?args.keys.split(','):[],timing:+(args.timing??0),
  width:+(args.width??1920),height:+(args.height??1080),hud:args.hud!==undefined,
  boat:args.boat,eval:args.eval,cam:args.cam?JSON.parse(args.cam):undefined,free:args.free?JSON.parse(args.free):undefined,env:args.env?JSON.parse(args.env):undefined
}];
await fs.mkdir(out,{recursive:true});
const release=await gpuSlot();
const browser=await chromium.launch({executablePath:chrome,headless:args.headed===undefined,
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu-rasterization',
    '--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio','--autoplay-policy=no-user-gesture-required',
    '--allow-file-access-from-files']});
const report=[];
let page=null,open='',errors=[];
try{
  for(const shot of plan){
    const {width=1920,height=1080}=shot;
    const setting=[shot.scene,shot.boat,width,height].join(),fresh=!args.keep||open!==setting;
    const t0=Date.now();
    if(fresh){
    await page?.close();
    page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
    open=setting;errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,600))});
    // Take over the simulator's own frame callback and leave others alone.
    await page.addInitScript(()=>{
      window.KEEL_DEV=true;
      const request=window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame=fn=>{
        const s=fn.toString();
        if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
        return request(fn);
      };
      window.trialIndex=0;
    });
    await page.goto(pathToFileURL(html).href+'#'+shot.scene,{timeout:240000});
    await page.waitForFunction(()=>window.trialFrame,null,{timeout:240000,polling:100});
    }else await page.evaluate(()=>{window.KEEL.free=null;window.KEEL.pause(false)});
    const loadMs=Date.now()-t0;
    const run=frames=>page.evaluate(async frames=>{
      const gl=document.querySelector('#scene').getContext('webgl2'),one=new Uint8Array(4),cpu=[];
      const start=performance.now();
      for(let i=0;i<frames;i++){
        const a=performance.now();
        window.trialFrame(1000+(window.trialIndex++)*1000/60);
        cpu.push(performance.now()-a);
        // Workers deliver their results between callbacks.
        if(i%2===1)await new Promise(r=>setTimeout(r,0));
      }
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,one);
      cpu.sort((a,b)=>a-b);
      return {ms:(performance.now()-start)/frames,p50:cpu[frames>>1],p95:cpu[Math.floor(frames*.95)],
        w:gl.drawingBufferWidth,h:gl.drawingBufferHeight,error:gl.getError()};
    },frames);
    if(fresh&&shot.boat)await page.evaluate(id=>window.KEEL.boatOnly(id),shot.boat);
    if(fresh&&!shot.hud)await page.keyboard.press('h');
    if(shot.view!==undefined){
      await page.evaluate(v=>{
        if(window.KEEL?.view)return window.KEEL.view(v);
        document.getElementById('camera').click();
        document.querySelectorAll('#pop button')[v].click();
      },shot.view);
    }
    if(shot.env)await page.evaluate(e=>window.KEEL?.set?.(e),shot.env);
    if(shot.cam)await page.evaluate(c=>Object.assign(window.KEEL.pilot,c),shot.cam);
    if(shot.before)await page.evaluate(shot.before);
    for(const key of shot.keys??[])await page.keyboard.down(key);
    await run(Math.max(2,Math.round((shot.seconds??4)*60)));
    for(const key of shot.keys??[])await page.keyboard.up(key);
    if(shot.eval)await page.evaluate(shot.eval);
    // Hold the boat still and look from a point fixed to the hull.
    if(shot.free)await page.evaluate(f=>{window.KEEL.pause(true);window.KEEL.free=f},shot.free);
    if(shot.eval||shot.free)await run(3);
    const file=path.join(out,shot.name+(args.png!==undefined?'.png':'.jpg'));
    await page.screenshot({path:file,...(args.png!==undefined?{}:{type:'jpeg',quality:92})});
    let timing;
    if(shot.timing)timing=await run(shot.timing);
    const gpu=await page.evaluate(()=>{
      const gl=document.querySelector('#scene').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
      return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'WebGL2';
    });
    const row={name:shot.name,file,loadMs,gpu,timing,errors};
    report.push(row);
    console.log(JSON.stringify(row));
  }
}finally{await browser.close();release()}
await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,1));
if(report.some(r=>r.errors.length))process.exitCode=1;
