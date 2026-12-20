// Run with CHROME=/path/to/chromium node tests/sea-controls.mjs after building.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {unzipSync,zipSync,strFromU8,strToU8} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:1250,height:800},deviceScaleFactor:.22});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  page.setDefaultTimeout(45000);
  // Only render one frame, keeping the browser's own event processing live.
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(!window.trialFrame && fn.toString().includes('startup') && fn.toString().includes('requestAnimationFrame('))
        window.trialFrame=fn;
      if(window.trialFrame===fn)return 0;
      return request(fn);
    };
  });
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  await page.evaluate(()=>window.trialFrame(performance.now()));
  const slider=page.locator('#set-choppiness');
  const openWaves=()=>page.locator('[data-id="waves"]').click();
  const expectPercent=async (key,value)=>{
    const control=page.locator('#set-'+key);
    assert.equal(Number(await control.inputValue()),value);
    const pct=Math.round(100*value)+'%';
    assert.equal(await page.locator('#out-'+key).textContent(),pct);
    assert.equal(await control.getAttribute('aria-valuetext'),pct);
  };
  const expectChop=value=>expectPercent('choppiness',value);
  const expectSurface=async (color,detail,whitecaps,crestBreakup)=>{
    assert.equal(await page.locator('#waterColor').inputValue(),color);
    await expectPercent('detail',detail);
    await expectPercent('whitecaps',whitecaps);
    await expectPercent('crestBreakup',crestBreakup);
  };
  const upload=async(data,name)=>{
    await page.setInputFiles('#load',{name:'vessel.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
    await page.waitForFunction(target=>document.getElementById('name').textContent===target,name,{polling:100,timeout:10000});
    await openWaves();
  };
  await openWaves();
  assert.equal(await page.inputValue('#waveFPS'),'30');
  await page.selectOption('#waveFPS','144');
  await expectChop(.5);
  await expectSurface('atlantic',1,1,1);
  const otherValues=()=>page.locator('#set-wave,#set-period,#set-steepness,#set-wind,#set-direction')
    .evaluateAll(els=>els.map(el=>el.value));
  const baseline=await otherValues();
  await slider.press('Home');await expectChop(0);
  await slider.press('End');await expectChop(1);
  await slider.fill('0.78');await expectChop(.78);
  for(const color of ['coastal','nordic','tropical'])await page.selectOption('#waterColor',color);
  for(const [key,max] of [['detail',1.5],['whitecaps',2],['crestBreakup',2]]){
    const f=page.locator('#set-'+key);
    await f.press('Home');await expectPercent(key,0);
    await f.press('End');await expectPercent(key,max);
  }
  await page.fill('#set-whitecaps','1.35');
  await page.fill('#set-crestBreakup','1.45');
  await page.fill('#set-detail','0.86');
  await expectSurface('tropical',.86,1.35,1.45);
  await expectChop(.78);
  assert.deepEqual(await otherValues(),baseline);
  await page.locator('#project').click();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Save project',exact:true}).click();
  const download=await pending;
  const bytes=await readFile(await download.path());
  const files=unzipSync(bytes);
  const saved=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(saved.env.choppiness,.78);
  assert.equal(saved.env.waveFPS,144);
  assert.equal(saved.env.waterColor,'tropical');
  assert.equal(saved.env.detail,.86);
  assert.equal(saved.env.whitecaps,1.35);
  assert.equal(saved.env.crestBreakup,1.45);

  // Loading an older project restores defaults even after editing the active trial.
  for(const key of ['choppiness','waterColor','detail','whitecaps','crestBreakup','waveFPS'])delete saved.env[key];
  saved.name='Legacy trial';
  files['keel.json']=strToU8(JSON.stringify(saved));
  await upload(zipSync(files),saved.name);
  assert.equal(await page.inputValue('#waveFPS'),'30');
  await expectChop(.5);
  await expectSurface('atlantic',1,1,1);
  assert.deepEqual(await otherValues(),baseline);
  await upload(bytes,'Aster 12');
  assert.equal(await page.inputValue('#waveFPS'),'144');
  await expectChop(.78);
  await expectSurface('tropical',.86,1.35,1.45);
  assert.deepEqual(await otherValues(),baseline);
  await page.getByRole('button',{name:'Wind sea',exact:true}).click();
  await expectChop(.67);
  assert.deepEqual((await otherValues()).slice(0,2),['1.65','5.2']);
  assert.equal(await page.inputValue('#set-wind'),'12');
  await page.getByRole('button',{name:'Storm',exact:true}).click();
  assert.ok(Number(await slider.inputValue())>.5);
  await page.getByRole('button',{name:'Flat',exact:true}).click();
  await expectChop(0);
  await expectSurface('tropical',.86,1.35,1.45);
  assert.deepEqual(errors,[]);
  console.log('Choppiness, water appearance, independent settings, presets, saved and legacy projects passed.');
} finally {
  await browser.close();
}
