// Open the built page, run some frames and print every console message.
//   node tools/spray/debug.mjs --scene spray --seconds 3 --eval "KEEL.spray.parcels.born"
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {gpuSlot} from '../gpu-slots.mjs';

const args={html:'Keel-dev.html',scene:'spray',seconds:2,width:1280,height:720,eval:'',keys:'KeyW',view:''};
for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
const release=await gpuSlot();
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio']});
try{
  const page=await browser.newPage({viewport:{width:+args.width,height:+args.height}});
  let told=0;
  page.on('pageerror',e=>console.log('PAGE ERROR',e.message,(e.stack||'').split('\n').slice(1,6).join('\n')));
  page.on('console',m=>{if(told++<40)console.log(m.type().toUpperCase(),m.text().slice(0,2600))});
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
  await page.waitForFunction(()=>window.trialFrame,null,{timeout:120000});
  await page.keyboard.press('h');
  if(args.view)await page.evaluate(v=>KEEL.view(v),+args.view);
  await page.keyboard.down(args.keys);
  await page.evaluate(async n=>{for(let i=0;i<n;i++){trialFrame(1000+trialIndex++*1000/60);if(i%2)await new Promise(r=>setTimeout(r,0))}},Math.round(+args.seconds*60));
  if(args.eval)console.log('RESULT',JSON.stringify(await page.evaluate(args.eval),null,1));
}catch(e){console.log('FAILED',e.message)}finally{await browser.close();release()}
