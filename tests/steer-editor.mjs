// Run with CHROME=/path/to/chromium node tests/steer-editor.mjs after rebuilding.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync,zipSync,strFromU8,strToU8} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:1250,height:800},deviceScaleFactor:.25});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.setDefaultTimeout(75000);
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
    window.t=1000;
    // The test reads the drive instruments and CSV. Keep solving at 60 Hz
    // but avoid software rasterization of the ocean on every input sample.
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
  const drives=()=>click('[data-id="drives"]');
  const unit=i=>page.selectOption('[data-current]',String(i));
  const field=k=>page.locator('[data-num="'+k+'"]');
  const edit=async(k,v)=>{
    await field(k).fill(String(v));await field(k).blur();
    assert.equal(+await field(k).inputValue(),v,k);
  };
  const dimensions=async(area,span)=>{
    assert.equal(+await field('legArea').inputValue(),area,'leg area');
    assert.equal(+await field('legSpan').inputValue(),span,'leg span');
  };
  const reading=async sel=>{
    const value=parseFloat((await page.textContent(sel)).replace('−','-').replace(/,/g,''));
    assert.ok(Number.isFinite(value),sel);return value;
  };
  const save=async label=>{
    await click('#project');
    const pending=page.waitForEvent('download');
    await page.locator('#pop').getByRole('button',{name:label,exact:true}).click();
    return readFile(await (await pending).path());
  };
  const load=async(bytes,name)=>{
    await page.setInputFiles('#load',{name:'drive.keel',mimeType:'application/octet-stream',buffer:Buffer.from(bytes)});
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100,timeout:15000});
    await drives();await tick();
  };
  const lastSample=async()=>{
    const [header,...lines]=(await save('Export trial CSV')).toString().trim().split(/\r?\n/);
    const keys=header.split(','),values=lines.at(-1).split(',').map(Number);
    assert.equal(keys.length,values.length);
    assert.ok(values.every(Number.isFinite));
    for(const k of ['leg_side_N','drive_yaw_Nm','yaw_rate_dps'])assert.ok(keys.includes(k),k);
    return Object.fromEntries(keys.map((k,i)=>[k,values[i]]));
  };

  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  await tick();await drives();
  assert.equal(await page.locator('[data-current] option').count(),2);
  await dimensions(.15,.64);

  // The demo starts on held throttle. A right helm pushes the stern to port.
  await page.keyboard.down('d');await tick(4);
  assert.ok(await reading('[data-leg]')<0);
  assert.ok(await reading('[data-turn]')>0);
  const powered=await lastSample();
  assert.ok(powered.thrust_N>0&&powered.leg_side_N<0&&powered.drive_yaw_Nm>0);
  assert.ok(powered.yaw_rate_dps>0);

  // Neutral clears the input latch. Apply the same helm with no prop thrust.
  await page.keyboard.up('d');await page.keyboard.press('n');
  await page.keyboard.down('d');await tick(5);
  const coast=await lastSample();
  assert.ok(coast.time_s>powered.time_s&&coast.speed_kn>5&&coast.steer_pct>80);
  assert.equal(coast.thrust_N,0);
  assert.ok(coast.leg_side_N<0&&coast.drive_yaw_Nm>0&&coast.yaw_rate_dps>0);
  assert.ok(await reading('[data-leg]')<0);
  assert.ok(await reading('[data-turn]')>0);

  // Removing the projected area on both legs eliminates the coasting wrench.
  await edit('legArea',0);await unit(1);await dimensions(.15,.64);
  await edit('legArea',0);await tick(3);
  const bare=await lastSample();
  assert.ok(bare.time_s>coast.time_s&&bare.steer_pct>80&&bare.speed_kn>5);
  assert.equal(bare.leg_side_N,0);assert.equal(bare.drive_yaw_Nm,0);
  assert.equal(await reading('[data-leg]'),0);
  assert.equal(await reading('[data-turn]'),0);
  await page.keyboard.up('d');

  // Retain a deliberate zero on port and custom values on starboard.
  await edit('legArea',.12);await edit('legSpan',.58);
  const bytes=await save('Save project');
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.deepEqual(config.items.map(d=>[d.legArea,d.legSpan]),[[0,.64],[.12,.58]]);
  for(const d of config.items){delete d.legArea;delete d.legSpan}
  config.name='Legacy sterndrive trial';files['keel.json']=strToU8(JSON.stringify(config));
  await load(zipSync(files),config.name);
  await dimensions(.15,.64);await unit(1);await dimensions(.15,.64);
  await load(bytes,'Aster 12');
  await dimensions(0,.64);await unit(1);await dimensions(.12,.58);
  assert.deepEqual(errors,[]);
  console.log('Sterndrive editor, powered and coasting steering, zero area, CSV and legacy project backfill passed.');
} finally {
  await browser.close();
}
