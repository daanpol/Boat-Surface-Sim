// CHROME=/path/to/chromium node tests/grounding.mjs after building Keel.html.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {strFromU8,strToU8,unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try{
  const page=await browser.newPage({viewport:{width:1250,height:800},deviceScaleFactor:.25});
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
    // Keep every solver and HUD update. Rasterize the start, grounding and reset.
    const gl=WebGL2RenderingContext.prototype;
    for(const name of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
      const original=gl[name];
      gl[name]=function(...args){if(!window.skipRaster)return original.apply(this,args)};
    }
    window.t=1000;
    window.stepTrial=(draw=true)=>{
      window.skipRaster=!draw;
      window.trialFrame(window.t+=100);
      window.skipRaster=false;
      const text=id=>document.getElementById(id).textContent.trim();
      const number=id=>parseFloat(text(id).replace('−','-'));
      return {state:text('groundState'),depth:number('groundDepth'),clearance:number('groundClearance'),
        knots:number('knots'),clock:text('clock')};
    };
  });
  const click=sel=>page.locator(sel).click();
  const step=()=>page.evaluate(()=>window.stepTrial());
  const exportFile=async label=>{
    await click('#project');
    const pending=page.waitForEvent('download');
    await page.getByRole('button',{name:label,exact:true}).click();
    return readFile(await (await pending).path());
  };
  const load=async(bytes,name)=>{
    await page.setInputFiles('#load',{name:'trial.keel',mimeType:'application/octet-stream',buffer:Buffer.from(bytes)});
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    await click('[data-id="waves"]');
    return page.isChecked('#islands');
  };
  await page.goto(new URL('../Keel.html',import.meta.url).href+'#atlantic');
  await step();
  assert.equal(await page.isVisible('#groundReadout'),false,'Open ocean has no seabed readings');
  await click('[data-id="waves"]');
  await click('#groundingTrial');
  assert.ok(await page.isVisible('#modal #startGround'));
  await click('#startGround');
  const start=await step();
  assert.ok(await page.isVisible('#groundReadout'));
  assert.equal(start.state,'Afloat');
  assert.ok(start.knots>0&&start.depth>0&&start.clearance>0,JSON.stringify(start));
  const contact=await page.evaluate(()=>{
    let hud;
    for(let i=0;i<200;i++){
      hud=window.stepTrial(false);
      if(hud.state==='Grounded')break;
    }
    return hud;
  });
  assert.equal(contact.state,'Grounded',JSON.stringify(contact));
  assert.equal(contact.clearance,0);
  await click('#play');
  assert.deepEqual(await step(),contact,'Pausing must preserve the grounding and readings');

  const [header,...lines]=(await exportFile('Export trial CSV')).toString().trim().split(/\r?\n/);
  const names=header.split(',');
  const keys=['water_depth_m','under_keel_m','grounded','ground_load_N','shallow_drag_N','squat_N'];
  for(const key of keys)assert.ok(names.includes(key),key);
  const rows=lines.map(line=>{
    const values=line.split(',');
    const row=Object.fromEntries(keys.map(key=>[key,parseFloat(values[names.indexOf(key)])]));
    assert.ok(Object.values(row).every(Number.isFinite),line);
    return row;
  });
  assert.ok(rows.some(r=>r.grounded===0&&r.under_keel_m>0&&r.ground_load_N===0));
  assert.ok(rows.some(r=>r.shallow_drag_N>0&&r.squat_N>0));
  assert.ok(rows.some(r=>r.grounded===1&&r.under_keel_m===0&&r.ground_load_N>0),'Missing bottom reaction');

  await click('#restart');
  const reset=await step();
  assert.equal(reset.clock,'00:00:00');
  assert.equal(reset.knots,0);
  assert.equal(reset.state,'Afloat');
  assert.ok(reset.clearance>0);
  await click('[data-id="waves"]');
  await page.locator('#islands').uncheck();
  const bytes=await exportFile('Save project');
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(config.env.islands,false);
  const name=config.name;
  config.name='Legacy banks';
  delete config.env.islands;
  files['keel.json']=strToU8(JSON.stringify(config));
  assert.equal(await load(zipSync(files),config.name),true);
  assert.equal(await load(bytes,name),false);
  assert.deepEqual(errors,[]);
  console.log({start,contact,reset,peakReactionN:Math.max(...rows.map(r=>r.ground_load_N))});
  console.log('Grounding trial, HUD, trial CSV, reset and island persistence passed.');
}finally{
  await browser.close();
}
