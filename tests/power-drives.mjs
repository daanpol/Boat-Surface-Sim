// CHROME=/path/to/chromium node tests/power-drives.mjs after building.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {unzipSync,zipSync,strFromU8,strToU8} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const {page,errors,click,capture,download}=await waterProbe(browser);
  const number=key=>page.locator('[data-num="'+key+'"]');
  const edit=async(key,v)=>{
    await number(key).fill(String(v));
    await number(key).blur();
    assert.equal(+await number(key).inputValue(),v);
  };
  const add=async type=>{
    await page.selectOption('[data-kind]',type);
    await click('[data-add]');
  };
  const view=()=>click('[data-id="drives"]');
  const rating=async()=>await page.textContent('[data-rating]');
  const check=async(i,mode)=>{
    await page.selectOption('[data-current]',String(i));
    assert.equal(await rating(),mode);
  };
  const reading=async sel=>parseFloat((await page.textContent(sel)).replace(/,/g,''));
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  await capture();await view();
  assert.equal(await rating(),'Set by N');
  await edit('hp',240);
  assert.equal(await rating(),'Set by hp');
  const first=+await number('thrust').inputValue();
  await edit('hp',480);
  assert.ok(+await number('thrust').inputValue()>first*1.5);
  await capture();
  assert.ok(await reading('[data-drive-watts]')>0);
  assert.ok(await reading('[data-load]')>0);
  await edit('thrust',12460);
  assert.equal(await rating(),'Set by N');

  await add('mercury');
  assert.equal(await page.inputValue('[data-mercury]'),'300');
  await page.selectOption('[data-mercury]','450');
  assert.equal(+await number('hp').inputValue(),450);
  await edit('hp',475);
  assert.equal(await page.inputValue('[data-mercury]'),'');
  await click('[data-copy]');
  assert.equal(+await number('hp').inputValue(),475);
  await add('arneson');await edit('hp',700);
  await add('shaft');await edit('hp',220);
  await add('jet');await edit('hp',550);
  await add('electric');await edit('hp',18);
  await capture();
  assert.ok(await page.evaluate(()=>document.querySelector('#editor').scrollWidth<=document.querySelector('#editor').clientWidth));
  await click('#project');
  const bytes=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.deepEqual(config.items.map(d=>d.type),['stern','stern','mercury','mercury','arneson','shaft','jet','electric']);
  assert.deepEqual(config.items.map(d=>d.hp),[undefined,undefined,475,475,700,220,550,18]);
  assert.equal(config.items[0].thrust,12460);
  config.name='Mixed power ratings';
  files['keel.json']=strToU8(JSON.stringify(config));
  await page.setInputFiles('#load',{name:'mixed.keel',mimeType:'application/octet-stream',buffer:Buffer.from(zipSync(files))});
  await page.waitForFunction(n=>document.querySelector('#name').textContent===n,config.name,{polling:100,timeout:12000});
  await view();await capture();
  await check(0,'Set by N');assert.equal(+await number('thrust').inputValue(),12460);
  for(let i=2;i<config.items.length;i++){
    await check(i,'Set by hp');
    assert.equal(+await number('hp').inputValue(),config.items[i].hp);
  }
  assert.deepEqual(errors,[]);
  console.log('Per-drive hp and force editing, Mercury presets, mirroring, running thrust and mixed project round trip passed.');
} finally {await browser.close()}
