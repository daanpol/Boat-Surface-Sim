// CHROME=/path/to/chromium node tests/sky.mjs after building Keel.html.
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
  await page.evaluate(async()=>{
    await document.fonts.ready;
    window.trialFrame(1000);
    document.querySelector('#play').click();
    document.querySelector('#camera').click();
    [...document.querySelectorAll('#pop button')].find(b=>b.textContent==='Stern view').click();
    document.querySelector('[data-id="light"]').click();
  });
  const defaults={toneMap:'aces',exposure:0,cloudDetail:1,cloudCover:1,cirrus:1};
  const saved={toneMap:'neutral',exposure:.7,cloudDetail:2,cloudCover:1.25,cirrus:1.65};
  const settings=()=>page.evaluate(()=>({
    toneMap:document.querySelector('#toneMap').value,
    exposure:Number(document.querySelector('#set-exposure').value),
    cloudDetail:Number(document.querySelector('#cloudDetail').value),
    cirrus:Number(document.querySelector('#set-cirrus').value),
    cloudCover:Number(document.querySelector('#set-cloudCover').value)
  }));
  assert.deepEqual(await settings(),defaults);
  const clock=await page.textContent('#clock');
  const results=await page.evaluate(saved=>{
    const gl=document.querySelector('#scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    // In Stern view the upper 28% contains only sky. WebGL rows start at the bottom.
    const skyStart=4*w*Math.ceil(h*.72);
    const set=(key,value)=>{
      const el=document.getElementById(key)||document.getElementById('set-'+key);
      el.value=String(value);
      el.dispatchEvent(new Event(el.tagName==='SELECT'||key==='seed'?'change':'input'));
    };
    let t=1000;
    function frame(){
      window.trialFrame(t+=100);
      const rgba=new Uint8Array(4*w*h);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      return rgba;
    }
    function changed(a,b,start=0,tolerance=2){
      let n=0;
      for(let i=start;i<a.length;i+=4){
        if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>tolerance)n++;
      }
      return n;
    }
    function mean(rgba){
      let sum=0;
      for(let i=0;i<rgba.length;i+=4)sum+=.2126*rgba[i]+.7152*rgba[i+1]+.0722*rgba[i+2];
      return sum/(w*h);
    }
    frame();
    const base=frame();
    set('cirrus',0);const bare=frame();
    set('cirrus',2);const ice=frame();
    set('cirrus',1);
    set('formation','tower');const towers=frame();
    set('formation','shelf');const shelf=frame();
    set('formation','eagle');
    set('seed',4294967294);const near=frame();
    set('seed',4294967295);const far=frame();
    set('seed',18);
    set('cloudDetail',0);const low=frame();
    set('cloudDetail',2);const high=frame();
    set('cloudDetail',1);
    set('cloudCover',0);const empty=frame();
    set('formation','clear');set('cloudCover',1);const clear=frame();
    if(!document.getElementById('highClouds').hidden)throw Error('Clear sky still offers cirrus');
    set('formation','eagle');
    if(document.getElementById('highClouds').hidden)throw Error('Missing cirrus control');
    set('exposure',-1);const dark=frame();
    set('exposure',1);const bright=frame();
    document.querySelector('#resetExposure').click();
    set('toneMap','neutral');const neutral=frame();
    set('toneMap','off');const off=frame();
    set('toneMap','agx');const agx=frame();
    set('toneMap','aces');const restored=frame();
    document.querySelector('#xray').click();
    if(document.querySelector('[data-id="light"]').getAttribute('aria-pressed')!=='true')
      throw Error('X-ray must preserve the open lighting editor');
    const inspection=frame();
    set('formation','tower');
    for(const [key,value] of Object.entries(saved))set(key,value);
    const inspectionAfter=frame();
    document.querySelector('#xray').click();
    return {
      pixels:w*h,skyPixels:(base.length-skyStart)/4,
      coverage:changed(base,empty,skyStart),clear:changed(empty,clear,skyStart),
      ice:changed(bare,ice,skyStart),towers:changed(base,towers,skyStart),
      shelf:changed(towers,shelf,skyStart),seeds:changed(near,far,skyStart),
      detail:changed(low,high,skyStart),luminance:[mean(dark),mean(base),mean(bright)],
      tone:[changed(base,agx),changed(base,neutral),changed(base,off),changed(neutral,off)],
      paused:changed(base,restored,0,0),xray:changed(inspection,inspectionAfter,0,0)
    };
  },saved);
  console.log(results);
  assert.deepEqual(errors,[]);
  assert.ok(results.coverage>.01*results.skyPixels,'Coverage must affect the visible sky');
  assert.equal(results.clear,0,'Zero coverage should match Clear sky');
  for(const key of ['ice','towers','shelf','seeds'])
    assert.ok(results[key]>.001*results.skyPixels,key+' must change sky pixels');
  assert.ok(results.detail>.001*results.skyPixels,'Detail presets must change the cloud rendering');
  const [dark,normal,bright]=results.luminance;
  assert.ok(dark+5<normal&&normal+5<bright,'Exposure must change scene brightness in both directions');
  assert.ok(results.tone.every(n=>n>.05*results.pixels),'Each tone curve must produce a distinct image');
  assert.equal(results.paused,0,'Restoring the same settings must reproduce the paused frame');
  assert.equal(results.xray,0,'Photographic settings must leave waterline inspection unchanged');
  assert.equal(await page.textContent('#clock'),clock);
  assert.deepEqual(await settings(),saved);

  await page.locator('#project').click();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Save project',exact:true}).click();
  const bytes=await readFile(await (await pending).path());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(config.env.cloud,'tower');
  for(const [key,value] of Object.entries(saved)){
    assert.equal(config.env[key],value,key);
    delete config.env[key];
  }
  async function load(data,name,expected){
    await page.setInputFiles('#load',{name:'sky.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    await page.locator('[data-id="light"]').click();
    assert.equal(await page.inputValue('#formation'),'tower');
    assert.deepEqual(await settings(),expected);
  }
  config.name='Legacy sky';
  files['keel.json']=strToU8(JSON.stringify(config));
  await load(zipSync(files),config.name,{...defaults,toneMap:'agx'});
  await load(bytes,'Aster 12',saved);
  assert.deepEqual(errors,[]);
  console.log('Sky detail, coverage, exposure, tone mapping, X-ray, paused frames and saved projects passed.');
} finally {await browser.close()}
