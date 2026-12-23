// Run the built page for some frames and print what a script finds in it.
//   node tools/inspect-frame.mjs --html Keel-dev.html --scene keys --view 1 --seconds 1 --eval "KEEL.renderer.info.memory"
//   --file script.js evaluates a file. The script may be async and sees `frame()`
//   (one simulated 60 Hz frame), `read(target,x,y)` (one pixel, normalised position)
//   and KEEL. --shot name.jpg saves the final canvas. A result {images:{name:url}}
//   with url from `image(target,pick)` is written next to the shot.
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
    // A render target as an image. pick maps [r,g,b,a] to display values 0..1.
    window.image=(target,pick=([r,g,b])=>[r,g,b].map(v=>Math.sqrt(Math.min(1,v))))=>{
      const {width:w,height:h}=target,type=target.texture.type,n=w*h*4;
      const data=type===1016?new Uint16Array(n):type===1015?new Float32Array(n):new Uint8Array(n);
      window.KEEL.renderer.readRenderTargetPixels(target,0,0,w,h,data);
      const c=Object.assign(document.createElement('canvas'),{width:w,height:h}),g=c.getContext('2d'),im=g.createImageData(w,h);
      const half=window.KEEL.T.DataUtils.fromHalfFloat;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=4*((h-1-y)*w+x),o=4*(y*w+x),v=[0,1,2,3].map(k=>type===1016?half(data[i+k]):type===1009?data[i+k]/255:data[i+k]);
        const p=pick(v);im.data[o]=255*p[0];im.data[o+1]=255*p[1];im.data[o+2]=255*p[2];im.data[o+3]=255;
      }
      g.putImageData(im,0,0);return c.toDataURL('image/png');
    };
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
  if(result?.images){
    for(const [name,url] of Object.entries(result.images))
      await fs.writeFile(path.join(path.dirname(args.shot??'x'),name+'.png'),Buffer.from(url.split(',')[1],'base64'));
    result.images=Object.keys(result.images);
  }
  console.log(typeof result==='string'?result:JSON.stringify(result,null,1));
  if(args.shot)await page.screenshot({path:args.shot,type:'jpeg',quality:92});
}finally{await browser.close();release()}
