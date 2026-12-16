// CHROME=/path/to/chromium node tests/weather.mjs after building Keel.html.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {strFromU8,strToU8,unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:1140,height:760},deviceScaleFactor:.4});
  page.setDefaultTimeout(90000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
  });
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  const defaults={rain:0,lightning:0};
  const saved={rain:37,lightning:.55};
  const settings=()=>page.evaluate(keys=>{
    document.querySelector('[data-id="light"]').click();
    const values=Object.fromEntries(keys.map(k=>[k,Number(document.getElementById('set-'+k).value)]));
    document.getElementById('close').click();
    return values;
  },Object.keys(defaults));
  await page.evaluate(async()=>{
    await document.fonts.ready;
    window.trialFrame(1000);
    document.getElementById('play').click();
    const wake=document.getElementById('wakeView');
    if(wake.getAttribute('aria-pressed')==='true')wake.click();
  });
  assert.deepEqual(await settings(),defaults);
  const results=await page.evaluate(saved=>{
    const gl=document.getElementById('scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    const el=id=>document.getElementById(id);
    let t=1000;
    function frame(){
      window.trialFrame(t+=100);
      const rgba=new Uint8Array(4*w*h);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      return rgba;
    }
    const presets={};
    function snapshot(choice){
      document.querySelector('[data-id="light"]').click();
      if(typeof choice==='string'){
        const button=[...el('weatherPresets').querySelectorAll('button')].find(b=>b.textContent===choice);
        button.click();
        presets[choice]=[+el('set-rain').value,+el('set-lightning').value,button.getAttribute('aria-pressed')];
      }else{
        for(const [key,value] of Object.entries(choice)){
          const input=el('set-'+key);
          input.value=value;
          input.dispatchEvent(new Event('input'));
        }
      }
      el('close').click();
      return frame();
    }
    function changed(a,b,threshold=2){
      let n=0;
      for(let i=0;i<a.length;i+=4){
        if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>threshold)n++;
      }
      return n;
    }
    frame();
    const clock=el('clock').textContent;
    document.querySelector('[data-id="light"]').click();
    const ranges=['rain','lightning'].map(k=>[+el('set-'+k).min,+el('set-'+k).max]);
    el('close').click();
    const dry=snapshot('Dry'),drizzle=snapshot('Drizzle'),rain=snapshot('Rain');
    const paused=changed(rain,frame(),0);
    const dryAgain=changed(dry,snapshot('Dry'),0);
    const rainAgain=changed(rain,snapshot({rain:18}),0);
    snapshot('Thunderstorm');
    el('xray').click();
    el('close').click();
    frame();
    const xray=changed(snapshot('Dry'),snapshot({rain:100}),0);
    el('xray').click();
    snapshot(saved);
    return {
      pixels:w*h,frozen:clock===el('clock').textContent,error:gl.getError(),ranges,presets,
      drizzle:changed(dry,drizzle),rain:changed(dry,rain),difference:changed(drizzle,rain),
      paused,dryAgain,rainAgain,xray
    };
  },saved);
  console.log(results);
  assert.deepEqual(errors,[]);
  assert.equal(results.error,0);
  assert.equal(results.frozen,true);
  assert.deepEqual(results.ranges,[[0,100],[0,1]]);
  assert.deepEqual(results.presets,{
    Dry:[0,0,'true'],Drizzle:[2,0,'true'],Rain:[18,0,'true'],Thunderstorm:[48,.8,'true']
  });
  assert.ok(results.drizzle>results.pixels*.0001,'Drizzle must be visible');
  assert.ok(results.rain>results.pixels*.001,'Rain must be visible');
  assert.ok(results.difference>results.pixels*.0001,'Drizzle and rain must look distinct');
  assert.equal(results.paused,0,'Paused rain should remain stationary');
  assert.equal(results.dryAgain,0,'Dry must recover the original frame');
  assert.equal(results.rainAgain,0,'Restoring the same rain rate must reproduce the paused frame');
  assert.equal(results.xray,0,'Rain must stay hidden during waterline inspection');
  assert.deepEqual(await settings(),saved);

  await page.locator('#project').click();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Save project',exact:true}).click();
  const bytes=await readFile(await (await pending).path());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  for(const [key,value] of Object.entries(saved)){
    assert.equal(config.env[key],value,key);
    delete config.env[key];
  }
  async function load(data,name,expected){
    await page.setInputFiles('#load',{name:'weather.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    assert.deepEqual(await settings(),expected);
  }
  config.name='Legacy weather';
  files['keel.json']=strToU8(JSON.stringify(config));
  await load(zipSync(files),config.name,defaults);
  await load(bytes,'Aster 12',saved);
  // Loading a storm resets the strike timeline. Stop during the first flash
  // and remove lightning at the same camera pose and rainfall rate.
  const strike=await page.evaluate(()=>{
    const el=id=>document.getElementById(id);
    const gl=el('scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    let t=4000;
    const frame=()=>{
      window.trialFrame(t+=100);
      const pixels=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      return pixels;
    };
    frame();
    el('play').click();
    for(let i=0;i<13;i++)window.trialFrame(t+=100);
    el('play').click();
    const lit=frame(),held=frame();
    document.querySelector('[data-id="light"]').click();
    el('set-lightning').value=0;
    el('set-lightning').dispatchEvent(new Event('input'));
    el('close').click();
    const unlit=frame();
    let bright=0,unstable=0;
    for(let i=2;i<lit.length;i+=4){
      if(lit[i]>unlit[i]+15)bright++;
      if(lit[i]!==held[i])unstable++;
    }
    return {pixels:w*h,bright,unstable,error:gl.getError()};
  });
  console.log(strike);
  assert.equal(strike.error,0);
  assert.equal(strike.unstable,0,'A paused flash must hold its brightness');
  assert.ok(strike.bright>strike.pixels*.05,'Lightning must visibly illuminate the scene');
  assert.deepEqual(errors,[]);
  console.log('Weather presets, rain, lightning, pause, X-ray and saved settings passed.');
} finally {await browser.close()}
