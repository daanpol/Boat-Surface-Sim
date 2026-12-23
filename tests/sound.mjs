// The sound of the built page, live, opened from a file like a double click.
//   node build.mjs --dev && node tests/sound.mjs [page]      (CHROME = path of the browser)
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const page0=path.resolve(process.argv[2]??'Keel-dev.html');
const browser=await chromium.launch({
  executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']
});
try{
  const page=await browser.newPage({viewport:{width:900,height:600},deviceScaleFactor:.4});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||/^(Sound|Engine voice)/.test(m.text()))errors.push(m.text())});
  await page.addInitScript(()=>{
    window.KEEL_DEV=true;window.clock=1000;
    // Listen to what goes to the speakers, change nothing.
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(node,...rest){
      if(node===this.context.destination){
        window.meter=this.context.createAnalyser();window.meter.fftSize=16384;
        connect.call(this,window.meter);
      }
      return connect.call(this,node,...rest);
    };
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      const s=fn.toString();
      if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
      return request(fn);
    };
    // The picture does not matter here.
    for(const k of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced'])WebGL2RenderingContext.prototype[k]=()=>{};
  });
  await page.goto(pathToFileURL(page0).href+'#keys',{timeout:240000});
  await page.waitForFunction(()=>window.trialFrame,null,{timeout:240000});
  // Pictures for a stretch of sound, then the level of its last third of a second.
  const run=(seconds,frames=12)=>page.evaluate(async([seconds,frames])=>{
    const {context}=meter,until=context.currentTime+seconds;
    let n=0;
    while(context.currentTime<until||n<frames){window.trialFrame(window.clock+=1000/30);n++;await new Promise(r=>setTimeout(r,8))}
    const x=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(x);
    let peak=0,sum=0;for(const v of x){peak=Math.max(peak,Math.abs(v));sum+=v*v}
    return {rms:Math.sqrt(sum/x.length),peak};
  },[seconds,frames]);
  await page.evaluate(()=>window.trialFrame(window.clock+=16));
  assert.ok(!await page.evaluate(()=>!!window.meter),'no audio before a user action');
  await page.mouse.click(450,300);
  await page.waitForFunction(()=>KEEL.sound.node&&KEEL.sound.state==='running',null,{timeout:60000});
  await page.evaluate(()=>KEEL.sound.ready);
  await page.keyboard.down('KeyW');
  const drive=await run(3);
  assert.ok(drive.rms>.01&&drive.peak<.9,'audible, no clipping '+JSON.stringify(drive));
  const with_=async(env,s=1.2)=>{await page.evaluate(e=>Object.assign(KEEL.env,e),env);return run(s)};
  const loud=await with_({volume:.9}),soft=await with_({volume:.09});
  assert.ok(loud.rms>4*soft.rms,'master volume scales');
  const off={engineVolume:0,waterVolume:0,windVolume:0,heliVolume:0};
  assert.ok((await with_({volume:.55,...off},1.6)).rms<1e-4,'all parts off is silence');
  const parts={};
  for(const [k,v] of [['engineVolume',.8],['waterVolume',.75],['windVolume',.65]]){parts[k]=(await with_({...off,[k]:v})).rms;assert.ok(parts[k]>1e-4,k+' alone is audible')}
  await with_({engineVolume:.8,waterVolume:.75,windVolume:.65,heliVolume:.75});
  assert.ok((await with_({volume:0},1)).rms===0,'mute');
  await with_({volume:.55});
  await page.evaluate(()=>KEEL.pause(true));
  assert.equal((await run(1)).rms,0,'pause');
  await page.evaluate(()=>KEEL.sound.cue('select'));
  assert.ok((await run(.12,2)).peak>.005,'the interface sounds while paused');
  await page.evaluate(()=>KEEL.pause(false));
  assert.ok((await run(1.4)).rms>.005,'resume');
  // Every camera, then other boats and a reset, without a click to full scale.
  const views=await page.evaluate(()=>document.querySelectorAll('#camera').length?12:12);
  const levels=[];
  for(let v=0;v<views;v++){await page.evaluate(v=>KEEL.view(v),v);const m=await run(.7);assert.ok(m.peak<.9&&m.rms>1e-4,'view '+v+' '+JSON.stringify(m));levels.push(+m.rms.toFixed(3))}
  for(const id of ['aquarama','unlimited','pwc']){
    await page.evaluate(id=>KEEL.boatOnly(id),id);
    await page.evaluate(()=>KEEL.view(3));
    const m=await run(1.5);
    assert.ok(m.rms>.002&&m.peak<.9,id+' '+JSON.stringify(m));
  }
  assert.equal(await page.evaluate(()=>KEEL.sound.voices.length),1,'old engine voices are gone');
  const cost=await page.evaluate(()=>{
    const s=KEEL.sound,update=s.update;let sum=0,n=0;
    s.update=function(o){const a=performance.now();update.call(s,o);sum+=performance.now()-a;n++};
    for(let i=0;i<120;i++)window.trialFrame(window.clock+=1000/60);
    s.update=update;return sum/n;
  });
  assert.deepEqual(errors,[]);
  console.log('Sound of the page is fine.',JSON.stringify({drive,parts,levels,updateMs:+cost.toFixed(3),scene:await page.evaluate(()=>KEEL.sound.measure())}));
}finally{await browser.close()}
