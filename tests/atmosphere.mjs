// CHROME=/path/to/chromium node tests/atmosphere.mjs after building Keel.html.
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
  const defaults={haze:1,fog:.12,fogHeight:55,rays:1};
  const saved={haze:1.75,fog:.52,fogHeight:95,rays:.65};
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
    // Close the editor before every capture so its camera offset cannot
    // contribute to any of the measured pixel differences.
    function snapshot(changes){
      document.querySelector('[data-id="light"]').click();
      for(const [key,val] of Object.entries(changes)){
        const field=el('set-'+key)||el(key);
        field.value=String(val);
        field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input'));
      }
      el('close').click();
      return frame();
    }
    function changed(a,b,threshold=2){
      let n=0;
      for(let i=0;i<a.length;i+=4){
        const d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
        if(d>threshold)n++;
      }
      return n;
    }
    frame();
    const clock=el('clock').textContent;
    const clean=snapshot({rays:0,fog:0,haze:0});
    const haze=snapshot({haze:3});
    const dense=snapshot({haze:0,fog:.90});
    const shallow=snapshot({fog:.48,fogHeight:5});
    const tall=snapshot({fogHeight:250});
    const restored=snapshot({fog:0,fogHeight:55});

    document.querySelector('[data-id="light"]').click();
    [...el('airPresets').querySelectorAll('button')].find(b=>b.textContent.trim()==='Sun shafts').click();
    const hour=Number(el('set-hour').value);
    el('close').click();
    frame();
    const noShafts=snapshot({rays:0}),shafts=snapshot({rays:2});
    const repeat=snapshot({rays:0});
    const clear=changed(snapshot({formation:'clear'}),snapshot({rays:2}),0);
    // Let the planar hull reflection pick up the new directional shadow
    // after changing the time of day. Change only ray strength between reads.
    snapshot({formation:'cumulus',hour:23});
    const night=changed(snapshot({rays:2}),snapshot({rays:0}),0);
    snapshot({hour:17.5});
    el('xray').click();
    el('close').click();
    frame();
    const xray=changed(snapshot({haze:0,fog:0,rays:0}),snapshot(saved),0);
    el('xray').click();
    return {
      pixels:w*h,frozen:clock===el('clock').textContent,error:gl.getError(),hour,
      haze:changed(clean,haze),fog:changed(clean,dense),height:changed(shallow,tall),
      rays:changed(noShafts,shafts),restored:changed(clean,restored,0),
      repeated:changed(noShafts,repeat,0),clear,night,xray
    };
  },saved);
  console.log(results);
  assert.deepEqual(errors,[]);
  assert.equal(results.error,0);
  assert.equal(results.frozen,true);
  assert.equal(results.hour,17.5);
  assert.ok(results.haze>results.pixels*.005,'Aerosol haze must affect the image');
  assert.ok(results.fog>results.pixels*.05,'Dense fog must visibly obscure the scene');
  assert.ok(results.height>results.pixels*.001,'Fog height must change the illuminated volume');
  assert.ok(results.rays>results.pixels*.0005,'Cloud shadows must produce visible sun shafts');
  assert.equal(results.restored,0,'Restoring the air settings must reproduce the paused frame');
  assert.equal(results.repeated,0,'Turning shafts back off must restore the same image');
  assert.equal(results.clear,0,'No cloud shadows under clear sky');
  assert.equal(results.night,0,'No sun shafts at night');
  assert.equal(results.xray,0,'The inspection view must bypass atmospheric effects');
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
    await page.setInputFiles('#load',{name:'air.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    assert.deepEqual(await settings(),expected);
  }
  config.name='Legacy atmosphere';
  files['keel.json']=strToU8(JSON.stringify(config));
  await load(zipSync(files),config.name,defaults);
  await load(bytes,'Aster 12',saved);
  assert.deepEqual(errors,[]);
  console.log('Atmospheric haze, volumetric fog, sun shafts, X-ray and saved settings passed.');
} finally {await browser.close()}
