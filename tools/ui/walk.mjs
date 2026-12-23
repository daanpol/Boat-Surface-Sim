// Walk through the interface and take pictures: node tools/ui/walk.mjs --plan walk.json --out dir [--html Keel-dev.html]
//
// A plan is a list of walks {hash,width,height,ui,prefs,steps}. Steps:
//   {"key":"ArrowRight","times":2}   {"down":"KeyW"} {"up":"KeyW"}   {"type":"wave"}   {"click":"#play"}
//   {"pad":[0]} press and let go, {"hold":{"buttons":{"7":1},"axes":[0,0,0,0]}} keep a gamepad state
//   {"until":"KEEL.ui.screen==='race'"}  {"run":120} frames of 1/60 s   {"eval":"..."}  prints the result
//   {"shot":"name"}   {"text":"#say"} prints the text
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';
import {gpuSlot} from '../gpu-slots.mjs';

export async function openPage(browser,{hash='',width=1920,height=1080,prefs=null,html='Keel-dev.html'}){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1}),errors=[];
  page.on('pageerror',e=>errors.push(e.stack?.split('\n').slice(0,3).join(' ')??e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))});
  await page.addInitScript(prefs=>{
    window.KEEL_DEV=true;window.trialIndex=0;
    if(prefs)localStorage.setItem('keel.ui.v1',JSON.stringify(prefs));
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      const s=fn.toString();
      if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
      return request(fn);
    };
    window.fakePad=null;
    navigator.getGamepads=()=>window.fakePad?[window.fakePad]:[];
    window.setPad=({buttons={},axes=[0,0,0,0],id='Xbox 360 Controller'})=>{window.fakePad={id,connected:true,mapping:'standard',axes,buttons:Array.from({length:17},(_,i)=>({value:buttons[i]??0,pressed:!!buttons[i]}))}};
    window.pump=async(n,until)=>{
      const f=until?new Function('return '+until):null,t0=performance.now();
      for(let i=0;i<n;i++){
        if(f&&f())return i;
        window.trialFrame?.(1000+(window.trialIndex++)*1000/60);
        if(i%2||f)await new Promise(r=>setTimeout(r,f?4:0));
        if(f&&performance.now()-t0>200000)throw Error('Waited too long for '+until);
      }
      return n;
    };
  },prefs);
  await page.goto(pathToFileURL(path.resolve(html)).href+(hash?'#'+hash:''),{timeout:300000});
  await page.waitForFunction(()=>window.trialFrame,null,{timeout:600000,polling:200});
  return {page,errors};
}
if(process.argv[1]?.endsWith('walk.mjs')){
  const args={html:'Keel-dev.html',out:'shots'};
  for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
  const plan=JSON.parse(await fs.readFile(args.plan,'utf8')),out=path.resolve(args.out);
  await fs.mkdir(out,{recursive:true});
  const release=await gpuSlot();
  const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio','--allow-file-access-from-files']});
  let bad=0;
  try{
    for(const walk of plan){
      const {page,errors}=await openPage(browser,{html:args.html,...walk});
      try{
        for(const s of walk.steps){
          if(s.key)for(let i=0;i<(s.times??1);i++){await page.keyboard.press(s.key);await page.evaluate(()=>pump(2))}
          if(s.down)await page.keyboard.down(s.down);
          if(s.up)await page.keyboard.up(s.up);
          if(s.type)await page.keyboard.type(s.type);
          if(s.click)await page.click(s.click,{timeout:8000});
          if(s.pad)await page.evaluate(async b=>{setPad({});await pump(2);setPad({buttons:Object.fromEntries(b.map(i=>[i,1]))});await pump(2);setPad({});await pump(2)},s.pad);
          if(s.hold)await page.evaluate(h=>setPad(h),s.hold);
          if(s.until)await page.evaluate(u=>pump(1e6,u),s.until);
          if(s.run)await page.evaluate(n=>pump(n),s.run);
          if(s.eval)console.log(walk.hash||'title','|',s.eval.slice(0,60),'=>',JSON.stringify(await page.evaluate(s.eval)));
          if(s.text)console.log(s.text,'=>',(await page.textContent(s.text))?.replace(/\s+/g,' ').trim());
          if(s.shot){
            await page.waitForTimeout(s.wait??320);await page.evaluate(()=>pump(2));
            await page.screenshot({path:path.join(out,s.shot+'.jpg'),type:'jpeg',quality:90});
            console.log('shot',s.shot);
          }
        }
      }catch(e){bad++;console.log('FAILED',e.message.split('\n')[0]);await page.screenshot({path:path.join(out,'failed.jpg'),type:'jpeg',quality:80}).catch(()=>{})}
      if(errors.length){bad++;console.log('ERRORS',[...new Set(errors)].slice(0,8).join('\n   '))}
      await page.close();
    }
  }finally{await browser.close();release()}
  if(bad)process.exitCode=1;
}
