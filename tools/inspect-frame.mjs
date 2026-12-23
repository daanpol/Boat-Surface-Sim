// Run the built page for some frames and print what a script finds in it.
//   node tools/inspect-frame.mjs --html Keel-dev.html --scene keys --view 1 --seconds 1 --eval "KEEL.renderer.info.memory"
//   --file script.js evaluates a file. The script may be async and sees `frame()`
//   (one simulated 60 Hz frame), `read(target,x,y)` (one pixel, normalised position)
//   and KEEL. --shot name.jpg saves the final canvas.
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';
import {gpuSlot} from './gpu-slots.mjs';

const seen=new Set();
const args={html:'Keel-dev.html',scene:'keys',view:1,seconds:1,width:1280,height:720,env:'{}',keys:'KeyW'};
for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
const release=await gpuSlot();
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio']});
try{
  const page=await browser.newPage({viewport:{width:+args.width,height:+args.height}});
  page.on('pageerror',e=>console.log('ERROR',e.message));
  // One line per kind of message, with the first compiler complaint.
  page.on('console',m=>{
    const text=m.text();
    if(m.type()!=='error'&&m.type()!=='warning'&&!text.startsWith('#')||/X4000|texture units/.test(text))return;
    const line=m.type()+' '+(text.match(/ERROR: [^\n]*(\n> [^\n]*)?/g)?.slice(0,3).join(' | ')??text.slice(0,300))+' '+(text.match(/> \d+:[^\n]*/)?.[0]??'')+' '+(text.match(/Material Name: [^\n]*/)?.[0]??'');
    if(!seen.has(line)&&seen.size<14){seen.add(line);console.log(line)}
  });
  await page.addInitScript(()=>{
    window.KEEL_DEV=true;window.trialIndex=0;
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      const s=fn.toString();
      if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
      return request(fn);
    };
    window.frame=()=>window.trialFrame(1000+window.trialIndex++*1000/60);
    window.read=(target,x,y)=>{
      const w=target.width,h=target.height,type=target.texture.type;
      const data=type===1016?new Uint16Array(4):type===1015?new Float32Array(4):new Uint8Array(4);
      window.KEEL.renderer.readRenderTargetPixels(target,Math.floor(x*w),Math.floor(y*h),1,1,data);
      return Array.from(data,v=>type===1016?+window.KEEL.T.DataUtils.fromHalfFloat(v).toPrecision(4):+v.toPrecision(4));
    };
  });
  await page.goto(pathToFileURL(path.resolve(args.html)).href+'#'+args.scene,{timeout:240000});
  await page.waitForFunction(()=>window.trialFrame,{timeout:240000});
  await page.keyboard.press('h');
  await page.evaluate(([v,env])=>{window.KEEL.view(v);window.KEEL.set(env)},[+args.view,JSON.parse(args.env)]);
  for(const key of args.keys.split(',').filter(Boolean))await page.keyboard.down(key);
  await page.evaluate(async n=>{for(let i=0;i<n;i++){frame();if(i%2)await new Promise(r=>setTimeout(r,0))}},Math.round(+args.seconds*60));
  const code=args.file?await fs.readFile(args.file,'utf8'):`return (${args.eval})`;
  const result=await page.evaluate(`(async()=>{${code}})()`);
  console.log(typeof result==='string'?result:JSON.stringify(result,null,1));
  if(args.shot)await page.screenshot({path:args.shot,type:'jpeg',quality:92});
}finally{await browser.close();release()}
