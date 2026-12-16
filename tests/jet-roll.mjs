// Run with CHROME=/path/to/chromium node tests/jet-roll.mjs after building.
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
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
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
    // Keep all drive updates, solver steps and instruments. Rasterize only
    // selected frames so the timing is independent of the local GPU.
    const gl=WebGL2RenderingContext.prototype;
    for(const name of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
      const fn=gl[name];
      gl[name]=function(...args){if(!window.skipRaster)return fn.apply(this,args)};
    }
  });
  const tick=(n=1,render=false)=>page.evaluate(([n,render])=>{
    for(let i=0;i<n;++i){
      window.skipRaster=!render||i<n-1;
      window.trialFrame(window.t+=100);
    }
    window.skipRaster=false;
  },[n,render]);
  const click=sel=>page.evaluate(sel=>document.querySelector(sel).click(),sel);
  const drives=()=>click('[data-id="drives"]');
  const unit=i=>page.selectOption('[data-current]',String(i));
  const field=k=>page.locator('[data-num="'+k+'"]');
  const slider=page.locator('[data-slider="roll"]');
  const edit=async(k,v)=>{
    await field(k).fill(String(v));
    await field(k).blur();
  };
  const check=async roll=>{
    assert.equal(await field('roll').inputValue(),String(roll));
    assert.equal(await slider.inputValue(),String(roll));
  };
  const save=async label=>{
    await click('#project');
    const pending=page.waitForEvent('download');
    await page.locator('#pop').getByRole('button',{name:label,exact:true}).click();
    return readFile(await (await pending).path());
  };
  const upload=bytes=>page.setInputFiles('#load',{
    name:'jet.keel',mimeType:'application/octet-stream',buffer:Buffer.from(bytes)
  });
  const load=async(bytes,name)=>{
    await upload(bytes);
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    await drives();await tick();
  };
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  await tick();
  await click('[data-id="waves"]');
  await page.getByRole('button',{name:'Flat',exact:true}).click();
  await page.locator('#interaction').uncheck();
  await page.locator('#windage').uncheck();
  await drives();
  assert.equal(await field('roll').count(),0,'A sterndrive has trim instead of jet roll');
  await click('[data-remove]');await click('[data-remove]');
  await page.selectOption('[data-kind]','jet');await click('[data-add]');
  assert.equal(await field('x').inputValue(),'0');
  await check(0);
  await edit('roll',22.4);await check(22.4);
  await slider.fill('-31.7');await check(-31.7);
  await edit('roll',181);await check(180);
  await edit('roll',-181);await check(-180);

  // The same wheel input acts sideways with the jet level. Rolling the
  // installed pump ±90° rotates the reaction into a stern-down/up pair.
  const trial=async angle=>{
    await slider.fill(String(angle));await slider.blur();await check(angle);
    await click('#restart');
    await page.keyboard.down('w');await page.keyboard.down('d');
    await tick(4,angle===90);
    if(angle===0){
      // Move the slider and restore it during this same powered turn.
      await slider.fill('90');await tick();
      await slider.fill('0');await tick();
    }
    await page.keyboard.up('d');await page.keyboard.up('w');
    const [header,...lines]=(await save('Export trial CSV')).toString().trim().split(/\r?\n/);
    const keys=header.split(',');
    const rows=lines.map(line=>Object.fromEntries(line.split(',').map((v,i)=>[keys[i],Number(v)])));
    const r=rows.find(row=>row.time_s===.4);
    assert.ok(r.thrust_N>10000&&r.steer_pct>90&&r.throttle_pct>80);
    if(angle===0){
      const rolled=rows.find(row=>row.time_s===.5),restored=rows.find(row=>row.time_s===.6);
      assert.ok(rolled.thrust_N>10000&&rolled.steer_pct>90);
      assert.ok(Math.abs(rolled.drive_yaw_Nm)<.05*r.drive_yaw_Nm);
      assert.ok(restored.drive_yaw_Nm>r.drive_yaw_Nm);
    }
    return {yaw:r.drive_yaw_Nm,pitch:r.pitch_deg,height:r.cg_height_m};
  };
  const level=await trial(0),down=await trial(90),up=await trial(-90);
  console.log({level,down,up});
  assert.ok(level.yaw>20000&&Math.abs(down.yaw)<5&&Math.abs(up.yaw)<5);
  assert.ok(down.pitch>level.pitch+.2&&up.pitch<level.pitch-.2);
  assert.ok(down.height<level.height-.01&&up.height>level.height+.01);

  // Duplicating the centreline installation keeps its orientation.
  // Mirroring a port installation reverses both position and roll.
  await edit('roll',27.4);
  await click('[data-copy]');await check(27.4);
  await click('[data-remove]');
  await edit('x',-.61);
  await click('[data-copy]');await check(-27.4);
  assert.equal(await field('x').inputValue(),'0.61');
  const bytes=await save('Save project');
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.deepEqual(config.items.map(d=>[d.type,d.x,d.roll]),[['jet',-.61,27.4],['jet',.61,-27.4]]);
  const variant=(name,roll)=>{
    const copy=structuredClone(config);
    copy.name=name;
    for(const d of copy.items)d.roll=roll;
    return zipSync({...files,'keel.json':strToU8(JSON.stringify(copy))});
  };
  await load(variant('Legacy jets',undefined),'Legacy jets');
  await check(0);await unit(1);await check(0);
  for(const roll of [181,-181,'20',null]){
    await upload(variant('Invalid jets',roll));
    // Wait for this upload to finish, even if a previous error is visible.
    await page.waitForFunction(()=>{
      const note=document.getElementById('notice');
      return !document.getElementById('modal').open&&!note.hidden&&/invalid waterjet roll/i.test(note.textContent);
    },null,{polling:50,timeout:5000});
    assert.equal(await page.textContent('#name'),'Legacy jets');
    await check(0);
  }
  await load(bytes,config.name);
  await check(27.4);await unit(1);await check(-27.4);
  await click('#project');
  await page.locator('#pop').getByRole('button',{name:'Waterjet demo',exact:true}).click();
  assert.equal(await page.isChecked('#rolledJets'),false);
  await page.check('#rolledJets');
  await click('#startJets');
  await tick(1,true);
  await drives();await check(15);await unit(1);await check(-15);
  assert.deepEqual(errors,[]);
  console.log('Waterjet roll controls, steering forces, duplicate, mirror, save and project validation passed.');
} finally {
  await browser.close();
}
