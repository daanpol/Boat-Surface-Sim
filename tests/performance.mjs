// CHROME=... node tests/performance.mjs [baseline.html] [candidate.html]
// Fixed input and simulation clock. End each batch with one GPU readback
// to include outstanding GPU work without synchronising on every frame.
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const files=process.argv.slice(2);
if(!files.length)files.push('Keel.html');
const {CHROME,PROFILE,SCENES='spray,windsea,islands',FRAMES=60,ROUNDS=2,HZ=60,WIDTH=1280,HEIGHT=720}=process.env;
const browser=await chromium.launch({executablePath:CHROME||'/usr/bin/chromium',
  args:['--disable-frame-rate-limit','--disable-gpu-vsync']});
const errors=[];
try{
  for(const scene of SCENES.split(',')){
    const cases=[];
    for(const file of files){
      const page=await browser.newPage({viewport:{width:+WIDTH,height:+HEIGHT}});
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,400))});
      await page.addInitScript(()=>{
        const request=window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame=fn=>{
          if(fn.toString().includes('startup')&&fn.toString().includes('requestAnimationFrame(')){
            window.trialFrame=fn;return 0;
          }
          return request(fn);
        };
        window.index=0;
      });
      await page.goto(pathToFileURL(file).href+'#'+scene);
      await page.keyboard.press('h');
      if(scene==='spray'||scene==='vortex')await page.keyboard.press('3');
      const run=async(frames,capture=false)=>page.evaluate(({frames,capture,hz})=>{
        const gl=document.querySelector('#scene').getContext('webgl2');
        const result=[],one=new Uint8Array(4),start=performance.now();
        for(let i=0;i<frames;i++){
          const a=performance.now();
          window.trialFrame(1000+(window.index++)*1000/hz);
          result.push(performance.now()-a);
        }
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,one);
        const ms=(performance.now()-start)/frames;
        const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
        let pixels='';
        if(capture){
          const bytes=new Uint8Array(4*w*h);
          gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
          for(let j=0;j<bytes.length;j+=16384)pixels+=String.fromCharCode(...bytes.subarray(j,j+16384));
        }
        return {result,ms,w,h,pixels:btoa(pixels),error:gl.getError()};
      },{frames,capture,hz:+HZ});
      const warm=await run(60);
      const gpu=await page.evaluate(()=>{
        const gl=document.querySelector('#scene').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
        return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'WebGL2';
      });
      console.log(scene,file,warm.w,warm.h,gpu);
      assert.equal(warm.error,0);assert.deepEqual(errors,[]);
      cases.push({page,file,run,ms:[],cpu:[]});
    }
    for(let i=0;i<+ROUNDS;i++){
      let ref;
      for(const c of (i%2?[...cases].reverse():cases)){
        const sample=await c.run(+FRAMES,true);
        assert.equal(sample.error,0);assert.deepEqual(errors,[]);
        c.ms.push(sample.ms);c.cpu.push(...sample.result);
        const pixels=Buffer.from(sample.pixels,'base64');
        const hash=createHash('sha256').update(pixels).digest('hex').slice(0,16);
        let changed=0,max=0;
        if(ref){
          assert.equal(pixels.length,ref.length);
          for(let j=0;j<ref.length;j+=4){
            const d=Math.max(Math.abs(pixels[j]-ref[j]),Math.abs(pixels[j+1]-ref[j+1]),
              Math.abs(pixels[j+2]-ref[j+2]),Math.abs(pixels[j+3]-ref[j+3]));
            if(d)changed++;
            max=Math.max(max,d);
          }
        }
        ref=pixels;
        console.log(c.file,i,sample.ms.toFixed(2)+' ms',hash,{changed,max});
        assert.equal(changed,0,'Rendered frames differ');
      }
    }
    for(const {page,file,run,ms,cpu} of cases){
      cpu.sort((a,b)=>a-b);
      const avg=ms.reduce((a,b)=>a+b)/ms.length;
      console.log(scene,file,'mean ms',avg.toFixed(2),'frame callback p50/p95',cpu[Math.floor(cpu.length*.5)].toFixed(2),cpu[Math.floor(cpu.length*.95)].toFixed(2));
      if(PROFILE){
        const cdp=await page.context().newCDPSession(page);
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval',{interval:250});
        await cdp.send('Profiler.start');await run(+FRAMES);
        const {profile}=await cdp.send('Profiler.stop');
        const nodes=profile.nodes.sort((a,b)=>b.hitCount-a.hitCount);
        const times={};
        for(const n of nodes){
          const f=n.callFrame.functionName||'anon'+n.callFrame.lineNumber;
          times[f]=(times[f]||0)+n.hitCount;
        }
        console.log(Object.entries(times).sort((a,b)=>b[1]-a[1]).slice(0,30).map(([k,v])=>k+' '+(v*100/profile.samples.length).toFixed(1)).join(', '));
      }
      await page.close();
    }
  }
}finally{await browser.close()}
