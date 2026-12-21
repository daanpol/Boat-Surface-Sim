// Run after npm run build with CHROME pointing at Chromium.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {strFromU8,unzipSync} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';
import {mirrorScale} from '../src/ray-reflections.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium'});
try{
  const {page,errors,click,capture,download}=await waterProbe(browser);
  await page.goto(new URL('../Keel.html#windsea',import.meta.url).href);
  await capture();
  await click('[data-id="waves"]');
  assert.equal(await page.inputValue('#waveFPS'),'30');
  const fill=(id,value)=>page.fill('#'+id,String(value));
  await fill('waveTopColor','#ff0000');
  await fill('set-waveTopThreshold',.74);
  assert.equal(await page.inputValue('#set-foamHeight'),'0.35');
  await fill('set-foamHeight',1.45);
  await fill('set-foamBlur',1.8);
  await capture();
  const live=await capture();
  assert.ok(live.foamShutter>.01);
  assert.ok(Math.abs(live.foamHeight-1.45)<.00001);
  assert.ok(Math.abs(live.waveTopThreshold-.74)<.00001);
  assert.deepEqual(Array.from(live.waveTopTint),[1,0,0]);
  assert.equal(await page.textContent('#waveTopValue'),'#FF0000');
  await fill('set-foamBlur',0);
  assert.equal((await capture()).foamShutter,0);
  await fill('set-foamBlur',1.8);
  await click('#play');
  assert.equal((await capture()).foamShutter,0);
  await click('#options');
  assert.equal(await page.inputValue('#set-reflectionRoughness'),'0');
  await fill('set-reflectionRoughness',.75);
  const medium=await capture();
  assert.ok(Math.abs(medium.hullSpread-.135)<1e-6);
  assert.equal(medium.hullRayCount,5);
  await page.selectOption('#waterReflections','high');
  assert.equal((await capture()).hullRayCount,13);
  await page.selectOption('#waterReflections','off');
  assert.ok(await page.isHidden('#set-reflectionRoughness'));
  await page.selectOption('#waterReflections','medium');
  await click('#internalMaps summary');
  const choices={swellResolution:256,windResolution:128,capillaryResolution:512,
    crestResolution:128,crestTrailResolution:256,detailResolution:128,foamResolution:256,
    cutoutResolution:512,trailResolution:384,falloutResolution:192,
    reflectionWidth:640,refractionWidth:512};
  for(const [key,n] of Object.entries(choices))await page.selectOption('#'+key,String(n));
  assert.equal(await page.textContent('#swellResolution option:first-child'),'Auto · 128');
  assert.equal(await page.textContent('#crestResolution option:first-child'),'Auto · 256');
  const result=await capture();
  console.log(result);
  for(const [key,n] of Object.entries({swellMap:256,windMap:128,capillaryMap:512,
    crestMap:128,trailMap:256,foamMap:256,hullMask:512}))assert.deepEqual(result[key],[n,n],key);
  assert.deepEqual(result.trailMask,[384,384+192]);
  assert.equal(result.mirrorMap[0],Math.ceil(640*mirrorScale));
  assert.equal(result.underMap[0],512);
  await click('#project');
  const bytes=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const {env}=JSON.parse(strFromU8(unzipSync(bytes)['keel.json']));
  for(const [key,n] of Object.entries({...choices,waveTopColor:'#ff0000',waveTopThreshold:.74,foamBlur:1.8,foamHeight:1.45,reflectionRoughness:.75,waveFPS:30}))
    assert.equal(env[key],n,key);
  await page.keyboard.press('Escape');
  if(!await page.locator('#resolutionReset').count())await click('#options');
  await click('#graphicsReset');
  assert.equal(await page.inputValue('#set-reflectionRoughness'),'0');
  assert.equal((await capture()).hullRayCount,1);
  await click('#resolutionReset');
  for(const key of Object.keys(choices))assert.equal(await page.inputValue('#'+key),'0');
  assert.deepEqual((await capture()).capillaryMap,[128,128]);
  await click('[data-id="waves"]');
  await click('#resetWaveTop');
  assert.equal(await page.textContent('#waveTopValue'),'Auto');
  assert.deepEqual(errors,[]);
  console.log('Wave colour, foam shutter, twelve map controls, project settings and reset passed.');
}finally{
  await browser.close();
}
