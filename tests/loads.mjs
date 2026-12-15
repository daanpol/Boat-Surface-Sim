// Run with CHROME=/path/to/chromium node tests/loads.mjs after rebuilding.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync,zipSync,strFromU8,strToU8} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:1250,height:800},deviceScaleFactor:.3});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  page.setDefaultTimeout(90000);
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
    window.t=1000;
    // Keep solving at 60 Hz. Rasterize the frames used for visual comparison.
    const gl=WebGL2RenderingContext.prototype;
    for(const name of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
      const fn=gl[name];
      gl[name]=function(...args){if(!window.skipRaster)return fn.apply(this,args)};
    }
  });
  const tick=(n=1)=>page.evaluate(n=>{
    window.skipRaster=true;
    for(let i=0;i<n;++i)window.trialFrame(window.t+=100);
    window.skipRaster=false;
  },n);
  const click=sel=>page.evaluate(sel=>document.querySelector(sel).click(),sel);
  const panel=name=>click('[data-id="'+name+'"]');
  const slider=key=>page.locator('#set-'+key);
  const set=(key,v)=>slider(key).fill(String(v));
  const check=async(key,v)=>assert.equal(Number(await slider(key).inputValue()),v,key);
  const keys=['air_forward_N','air_side_N','apparent_wind_mps','grip_N','leeway_deg','bow_slam_N','bow_peak_N'];
  const read=async()=>{
    await panel('data');await tick();
    const values=await page.evaluate(keys=>Object.fromEntries(keys.map(k=>
      [k,parseFloat(document.getElementById('stat-'+k).textContent.replace('−','-'))])),keys);
    for(const k of keys)assert.ok(Number.isFinite(values[k]),k);
    await panel('waves');
    return values;
  };
  const download=async fn=>{
    const pending=page.waitForEvent('download');await fn();
    return readFile(await (await pending).path());
  };
  const upload=async(bytes,name)=>{
    await page.setInputFiles('#load',{name:'vessel.keel',mimeType:'application/octet-stream',buffer:Buffer.from(bytes)});
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100,timeout:15000});
    await panel('waves');
  };
  const snapshot=()=>page.evaluate(()=>{
    window.trialFrame(window.t+=100);
    const gl=document.querySelector('#scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    const rgba=new Uint8Array(4*w*h);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    return Array.from(rgba.filter((_,i)=>i%4===0));
  });
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  await tick();await click('#play');
  const frozen=await page.textContent('#clock');
  const knots=Number(await page.textContent('#knots'));
  assert.ok(knots>10);

  // Compare the same paused view twice. The gain must affect visible particles.
  await click('#quickBow');await click('#wakeView');await panel('waves');
  await set('sprayGain',0);
  const clear=await snapshot();
  await set('sprayGain',2);
  const spray=await snapshot();
  const brighter=spray.filter((v,i)=>v>clear[i]+15).length;
  assert.ok(brighter>clear.length*.0003,'Visible spray pixels '+brighter);

  // Change only the wind while paused. A northbound hull sees a headwind
  // when air travels south. A faster northbound wind drives the same hull.
  await page.getByRole('button',{name:'Flat',exact:true}).click();
  assert.ok(await page.isChecked('#windLinked'));
  assert.ok(await slider('windDirection').isDisabled());
  await set('direction',180);await check('windDirection',180);
  const still=await read();
  assert.ok(Math.abs(still.apparent_wind_mps-knots/1.94384449)<.1);
  assert.ok(still.air_forward_N<0);
  await set('wind',16);
  const head=await read();
  assert.ok(head.air_forward_N<still.air_forward_N&&head.apparent_wind_mps>still.apparent_wind_mps+15);
  await set('airCdFront',1.1);
  assert.ok((await read()).air_forward_N<head.air_forward_N);
  await click('#windLinked');
  assert.ok(await slider('windDirection').isEnabled());
  await set('windDirection',0);
  const tail=await read();
  assert.ok(tail.air_forward_N>0);
  await set('airCdAft',.95);
  assert.ok((await read()).air_forward_N>tail.air_forward_N);
  await set('windDirection',270);
  assert.ok((await read()).air_side_N<0);
  await set('windDirection',90);await check('direction',180);
  const cross=await read();
  assert.ok(cross.air_side_N>0);
  await set('airCdSide',1.3);
  assert.ok((await read()).air_side_N>cross.air_side_N);
  await click('#windage');
  const disabled=await read();
  assert.ok(!disabled.air_forward_N&&!disabled.air_side_N);
  assert.equal(await page.textContent('#clock'),frozen);
  await click('#windage');

  // Steer into a short head sea, then verify both the sampled loads and
  // the ability to disable the extra lateral force without stopping the run.
  const settings={sprayGain:1.5,driveSprayGain:1.3,crestSprayGain:.75,airCdFront:1.1,airCdAft:.95,airCdSide:1.3,grip:1.2,windDirection:90};
  for(const [k,v] of Object.entries(settings))await set(k,v);
  await click('#headSeas');
  await check('wave',1.25);await check('direction',180);await check('windDirection',90);
  await check('choppiness',.9);await check('wind',8);
  await check('windDirection',90);
  await click('#close');await click('#play');
  await page.keyboard.down('w');await page.keyboard.down('d');
  await tick(40);await page.keyboard.up('d');await page.keyboard.up('w');
  await panel('waves');await set('grip',0);await tick(4);
  await click('#play');await panel('data');
  const [header,...lines]=(await download(()=>click('#csv'))).toString().trim().split(/\r?\n/);
  const columns=header.split(',');
  for(const k of keys)assert.ok(columns.includes(k),k);
  const rows=lines.map(line=>{
    const values=line.split(',').map(Number);
    assert.equal(values.length,columns.length);
    assert.ok(values.every(Number.isFinite));
    return Object.fromEntries(columns.map((k,i)=>[k,values[i]]));
  });
  assert.ok(rows.some(r=>r.time_s>2.2&&Math.abs(r.leeway_deg)>.1&&Math.abs(r.grip_N)>1));
  assert.ok(rows.some(r=>r.time_s>2.2&&r.bow_peak_N>0&&r.bow_slam_N>0));
  assert.ok(rows.some(r=>r.time_s>2.2&&r.air_side_N>0));
  assert.equal(rows.at(-1).grip_N,0);

  await panel('waves');await set('grip',settings.grip);
  const levels={volume:.42,engineVolume:.87,waterVolume:.29};
  await panel('options');
  for(const [k,v] of Object.entries(levels))await set(k,v);
  await click('#project');
  const bytes=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(config.env.windLinked,false);
  for(const [k,v] of Object.entries({...settings,...levels}))assert.equal(config.env[k],v,k);
  for(const k of [...Object.keys(settings),...Object.keys(levels),'windLinked'])delete config.env[k];
  config.name='Legacy loads trial';files['keel.json']=strToU8(JSON.stringify(config));
  await upload(zipSync(files),config.name);
  assert.ok(await page.isChecked('#windLinked'));
  await check('windDirection',180);await check('grip',1);await check('sprayGain',1);await check('driveSprayGain',1);await check('crestSprayGain',1);
  await check('airCdFront',.55);await check('airCdAft',.6);await check('airCdSide',.9);
  await panel('options');
  await check('volume',.55);await check('engineVolume',.8);await check('waterVolume',.75);
  await upload(bytes,'Aster 12');
  assert.equal(await page.isChecked('#windLinked'),false);
  for(const [k,v] of Object.entries(settings))await check(k,v);
  await panel('options');
  for(const [k,v] of Object.entries(levels))await check(k,v);
  assert.deepEqual(errors,[]);
  console.log('Spray pixels brightened',brighter,'of',clear.length);
  console.log('Apparent wind, aerodynamic forces, lateral grip, bow loads, CSV and project compatibility passed.');
} finally {
  await browser.close();
}
