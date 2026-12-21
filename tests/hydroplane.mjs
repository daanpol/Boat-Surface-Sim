// Offline flight-control, instrument, CSV and persistence checks in Chromium.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {strFromU8,unzipSync} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const {page,errors,capture,download,click}=await waterProbe(browser);
  await page.addInitScript(()=>{
    // Exercise the real render path for initial and final frames. Suppress
    // intermediate raster work while changing a paused trim setting.
    for(const k of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
      const gl=WebGL2RenderingContext.prototype,draw=gl[k];
      gl[k]=function(...args){if(!window.skipRaster)return draw.apply(this,args)};
    }
    window.stick=0;
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[
      {connected:true,mapping:'standard',axes:[0,window.stick,0,0],buttons:[]}
    ]});
  });
  const scene=process.env.KEEL_FILE||'../Keel.html#hydroplane';
  await page.goto(new URL(scene,import.meta.url).href);
  const water=await capture();
  for(const key of ['windMap','swellMap','capillaryMap'])assert.deepEqual(water[key],[128,128]);
  assert.equal(await page.textContent('#name'),'U-11 Miss FLAV-R-PAC');
  assert.ok(await page.isVisible('#flapControl'));
  const frame=()=>page.evaluate(()=>{window.skipRaster=true;window.trialFrame(window.t+=100)});
  const stat=async sel=>parseFloat((await page.textContent(sel)).replaceAll(',',''));
  const angle=()=>stat('#flapAngle');
  const change=async (sel,value)=>{
    await page.evaluate(([sel,n])=>{
      const el=document.querySelector(sel);
      el.value=n;el.dispatchEvent(new Event('input'));
    },[sel,value]);
    await frame();
  };
  await click('#play');
  await click('[data-id="data"]');
  await frame();
  const lift=await stat('#stat-tunnel_lift_N');
  assert.ok(lift>0);
  assert.ok(await stat('#stat-fin_area_m2')>0);
  await change('#flapRange',10);
  assert.equal(await angle(),10);
  const pitch=await stat('#stat-flap_pitch_Nm');
  assert.ok(pitch>0);
  await change('#flapRange',-10);
  assert.ok(await stat('#stat-flap_pitch_Nm')<0);
  await click('#close');
  for(const [key,direction] of [['p',0],['u',1],['p',0],['y',-1]]){
    await page.keyboard.down(key);await frame();await page.keyboard.up(key);
    assert.equal(Math.sign(await angle()),direction);
  }
  await click('#flapAngle');await frame();assert.equal(await angle(),0);
  await click('[data-id="drives"]');
  const trim='[data-slider="finBias"]';
  assert.equal(Number(await page.inputValue(trim)),.92);
  await change(trim,0);
  await change('#wingAngle',6.5);
  for(const [axis,degrees] of [[1,15],[-1,-15],[0,6.5]]){
    await page.evaluate(a=>{window.stick=a},axis);
    await frame();assert.equal(await angle(),degrees);
    assert.equal(Number(await page.inputValue('#wingAngle')),degrees);
  }
  await click('#centreWing');await frame();assert.equal(await angle(),0);
  await click('[data-id="waves"]');
  assert.equal(await page.isChecked('#groundEffect'),true);
  await click('#groundEffect');await frame();
  await click('[data-id="data"]');await frame();
  assert.equal(await stat('#stat-tunnel_lift_N'),0);
  await click('#play');
  await change('#flapRange',7);
  await frame();
  const csv=(await download(()=>click('#csv'))).toString().trim().split(/\r?\n/);
  const header=csv[0].split(','),last=csv.at(-1).split(',').map(Number);
  for(const line of csv)assert.equal(line.split(',').length,header.length);
  assert.equal(last[header.indexOf('ground_effect')],0);
  assert.equal(last[header.indexOf('flap_deg')],7);
  assert.ok(last[header.indexOf('fin_area_m2')]>0);
  await click('#project');
  const project=await download(()=>page.evaluate(()=>{
    [...document.querySelectorAll('#pop button')].find(el=>el.textContent==='Save project').click();
  }));
  const cfg=JSON.parse(strFromU8(unzipSync(project)['keel.json']));
  assert.equal(cfg.env.groundEffect,false);
  assert.equal(cfg.fleetId,'unlimited');
  assert.equal(cfg.items[0].finBias,0);
  await click('[data-id="waves"]');await click('#groundEffect');
  await click('#close');
  await page.evaluate(()=>{window.skipRaster=false});
  await capture();
  assert.deepEqual(errors,[]);
  console.log({lift,pitch,recorded:csv.length-1,stick:'both limits and return',errors});
}finally{await browser.close()}
