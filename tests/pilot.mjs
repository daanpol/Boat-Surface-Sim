// Test the offline demo, full-rate download, camera isolation and project round trip.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {strFromU8,strToU8,unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const {page,errors,capture,download,click}=await waterProbe(browser);
  await page.addInitScript(()=>{
    for(const k of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
      const gl=WebGL2RenderingContext.prototype,draw=gl[k];
      gl[k]=function(...args){if(!window.skipRaster)return draw.apply(this,args)};
    }
  });
  await page.goto(new URL(process.env.KEEL_FILE||'../Keel.html#pilot',import.meta.url).href);
  const frame=()=>page.evaluate(()=>{window.skipRaster=true;window.trialFrame(window.t+=100)});
  const change=async (id,value)=>page.evaluate(([id,value])=>{
    const el=document.querySelector(id);el.value=value;el.dispatchEvent(new Event('input'));
  },[id,value]);
  const open=name=>click('[data-id="'+name+'"]');
  const menu=name=>page.evaluate(name=>{
    [...document.querySelectorAll('#pop button')].find(el=>el.textContent===name).click();
  },name);
  const save=async()=>{
    await click('#project');
    return download(()=>menu('Save project'));
  };
  const upload=async cfg=>{
    await page.setInputFiles('#load',{name:'trial.keel',mimeType:'application/octet-stream',
      buffer:Buffer.from(zipSync({'keel.json':strToU8(JSON.stringify(cfg))}))});
    await page.waitForFunction(()=>!document.getElementById('modal').open,null,{polling:100});
  };
  const log=async()=>{
    const [header,...lines]=(await download(()=>click('#pilotCSV'))).toString().trim().split(/\r?\n/);
    const keys=header.split(',');
    return lines.map(line=>{
      const v=line.split(',').map(Number);
      assert.ok(v.every(Number.isFinite)&&v.length===keys.length);
      return Object.fromEntries(keys.map((k,i)=>[k,v[i]]));
    });
  };
  await capture();
  assert.equal(await page.textContent('#cameraName'),'Helm view');
  assert.ok(await page.isVisible('#gMeter'));
  const original=await page.textContent('#gPeak');
  await click('#play');
  await frame();
  assert.equal(await page.textContent('#gPeak'),original);
  await page.keyboard.press('c');await frame();
  assert.ok(!await page.isVisible('#gMeter'));
  await page.keyboard.press('1');await frame();
  assert.ok(await page.isVisible('#gMeter'));
  await open('data');await frame();
  const first=await log();
  assert.equal(first.length,122); // initial sample + 2 s pre-roll + first 1/60 s frame
  assert.ok(first.some(r=>r.head_g>2));
  assert.equal(first[0].head_g,1);
  assert.equal(parseFloat(original),Number(first.at(-1).head_peak_g.toFixed(2)));
  for(const [j,r] of first.entries()){
    assert.ok(Math.abs(r.time_s- j/60)<1e-6);
    assert.ok(Math.abs(r.neck_force_N-5*9.80665*r.head_g)<.0002);
  }
  await click('#step');await frame();
  assert.equal((await log()).length,first.length+1);
  const current=await page.textContent('#stat-head_g');
  await open('options');
  await change('#set-neckStiffness',1.45);
  await change('#set-lookAhead',.68);
  await click('#headMotion');
  assert.ok(await page.isDisabled('#set-headRoll'));
  assert.ok(await page.isEnabled('#set-neckStiffness'));
  await click('#close');await frame();
  assert.ok(await page.isVisible('#gMeter'));
  await open('data');await frame();
  assert.equal(await page.textContent('#stat-head_g'),current);
  await open('vessel');
  await change('#vEye0',.045);await click('#commitMass');await frame();
  await open('data');
  const reset=await log();
  assert.equal(reset.length,1);assert.equal(reset[0].head_g,1);
  assert.equal(reset[0].eye_x_m,.045);
  assert.equal(reset[0].neck_stiffness_pct,145);
  await click('#close');
  const config=JSON.parse(strFromU8(unzipSync(await save())['keel.json']));
  assert.equal(config.helmOverride[0],.045);
  assert.equal(config.env.lookAhead,.68);
  assert.equal(config.env.headMotion,false);
  await upload(config);await frame();
  await open('vessel');
  assert.equal(Number(await page.inputValue('#vEye0')),.045);
  await click('#resetEye');assert.equal(Number(await page.inputValue('#vEye0')),0);
  await open('options');
  assert.ok(!await page.isChecked('#headMotion'));
  await click('#pilotReset');assert.ok(await page.isChecked('#headMotion'));
  assert.equal(Number(await page.inputValue('#set-neckStiffness')),1);
  await click('#headMeter');await click('#close');await page.keyboard.press('1');await frame();
  assert.ok(!await page.isVisible('#gMeter'));
  delete config.helmOverride;
  for(const key of ['headMotion','headMeter','headStrength','neckStiffness','headRoll','headPitch','lookAhead'])delete config.env[key];
  await upload(config);await page.keyboard.press('1');await frame();
  assert.ok(await page.isVisible('#gMeter'));
  assert.equal(await page.textContent('#gHead'),'1.00 g');
  await page.evaluate(()=>{window.skipRaster=false});
  await capture();
  assert.deepEqual(errors,[]);
  console.log('Pilot controls, fixed step, G-meter, 60 Hz log, eye position, save/reload and legacy projects passed.',first.length,original);
}finally{await browser.close()}
