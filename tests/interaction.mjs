// Run against the rebuilt standalone HTML with CHROME=/path/to/chromium.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync,zipSync,strFromU8,strToU8} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try{
  const page=await browser.newPage({viewport:{width:1250,height:800},deviceScaleFactor:.22});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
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
    // Keep the solver and all editor updates running on intermediate frames.
    // Render the visible sea and X-ray at specific checkpoints on software GL.
    const gl=WebGL2RenderingContext.prototype;
    for(const name of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
      const fn=gl[name];
      gl[name]=function(...args){if(!window.skipRaster)return fn.apply(this,args)};
    }
  });
  const click=selector=>page.evaluate(sel=>document.querySelector(sel).click(),selector);
  const select=label=>page.getByRole('button',{name:label,exact:true}).click();
  const panel=name=>click('[data-id="'+name+'"]');
  const tick=(count=1,render=false)=>page.evaluate(([n,renderLast])=>{
    for(let i=0;i<n;i++){
      window.skipRaster=!renderLast||i<n-1;
      window.trialFrame(window.t+=100);
    }
    window.skipRaster=false;
    const value=id=>parseFloat(document.getElementById(id)?.textContent);
    return {crest:value('stat-wake_crest_m'),trough:value('stat-wake_trough_m'),
      knots:value('knots'),clock:document.getElementById('clock').textContent};
  },[count,render]);
  const download=async action=>{
    const pending=page.waitForEvent('download');await action();
    return readFile(await (await pending).path());
  };
  const csv=async sel=>{
    const [head,...rows]=(await download(()=>click(sel))).toString().trim().split(/\r?\n/);
    const keys=head.split(',');
    assert.ok(rows.length>0);
    return rows.map(line=>Object.fromEntries(line.split(',').map((v,i)=>[keys[i],Number(v)])));
  };
  const load=async(bytes,name)=>{
    await page.setInputFiles('#load',{name:'trial.keel',mimeType:'application/octet-stream',buffer:Buffer.from(bytes)});
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    await panel('waves');
  };
  const flat=s=>assert.ok(s.crest===0&&s.trough===0,JSON.stringify(s));
  const nonzero=s=>assert.ok(s.crest>0&&s.trough<0,JSON.stringify(s));
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  await tick(1,true);
  assert.ok(Number(await page.textContent('#knots'))>10);
  assert.equal(await page.getAttribute('#wakeView','aria-pressed'),'true');
  assert.ok(await page.isVisible('#wakeReadout'));
  const firstDrop=parseFloat((await page.textContent('#troughValue')).replace('−','-'));
  const firstRise=parseFloat(await page.textContent('#crestValue'));
  assert.ok(firstDrop<-.1&&firstRise>.1);
  // Compare just the 3D framebuffer, with identical time, hull and camera.
  await click('#play');
  const snapshot=()=>page.evaluate(()=>{
    window.trialFrame(window.t+=100);
    const gl=document.querySelector('#scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    const p=new Uint8Array(4*w*h);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,p);
    return Array.from(p);
  });
  const marked=await snapshot();
  await click('#wakeView');
  const plain=await snapshot();
  assert.equal(await page.isVisible('#wakeReadout'),false);
  let changed=0;
  for(let i=0;i<plain.length;i+=4)if(marked[i+2]>plain[i+2]+20)changed++;
  assert.ok(changed>plain.length/4*.002,'Blue depression must be visible in the normal orbit view');
  await click('#wakeView');
  await click('#quickBow');assert.equal(await page.textContent('#cameraName'),'Bow view');
  await click('#quickBow');assert.equal(await page.textContent('#cameraName'),'Orbit camera');
  await page.keyboard.press('g');assert.equal(await page.textContent('#cameraName'),'Flyby');
  await page.keyboard.press('g');assert.equal(await page.textContent('#cameraName'),'Orbit camera');
  await click('#play');
  console.log('Launch bow and trough, metres',firstRise,firstDrop,'blue-marked framebuffer pixels',changed);
  await panel('waves');await select('Flat');
  assert.equal(await page.isChecked('#interaction'),true);
  await click('#restart');await panel('data');
  flat(await tick(2));
  await page.keyboard.down('w');
  const underway=await tick(60,true);
  await page.keyboard.up('w');
  assert.ok(underway.knots>1);nonzero(underway);
  console.log('Flat-water trial at speed',underway);
  await click('#play');await click('#xray');
  const paused=await tick(1,true);
  assert.equal(await page.getAttribute('#xray','aria-pressed'),'true');
  assert.equal(await page.textContent('#cameraName'),'Orbit camera');
  assert.equal(paused.clock,underway.clock);
  nonzero(paused);assert.deepEqual(await tick(),paused);
  const trial=await csv('#csv');
  assert.ok(trial.some(row=>row.hull_interaction===1&&row.Hs_m===0&&row.bow_wave_m>.1&&row.wake_crest_m>=row.bow_wave_m&&row.wake_trough_m<0));
  const cut=await csv('#wlCSV');
  assert.ok(cut.some(row=>Math.abs(row.height_m)>1e-5),'Hull-generated height must reach the pressure mesh');
  await click('#wakeMap');await tick(1,true);
  assert.equal(await page.textContent('#cameraName'),'Overhead');
  const grid=await csv('#wakeCSV');
  const n=256,step=.20;
  assert.equal(grid.length,n*n);
  // Preserve the full Aster patch, with twice as many samples per metre.
  const {east_m:east,north_m:north}=grid[0];
  assert.ok(grid.every((r,i)=>Math.abs(r.east_m-east-(i%n)*step)<1e-6&&
    Math.abs(r.north_m-north+Math.floor(i/n)*step)<1e-6));
  assert.ok(grid.every(r=>r.incident_m===0&&r.surface_m===r.hull_change_m));
  assert.ok(grid.some(r=>Math.abs(r.hull_north_m_s)>.001&&Math.abs(r.hull_up_m_s)>.001));
  // Avoid spreading the entire grid onto the JavaScript argument stack.
  let crest=-Infinity,trough=Infinity;
  for(const {hull_change_m:h} of grid){
    crest=Math.max(crest,h);
    trough=Math.min(trough,h);
  }
  assert.ok(Math.abs(crest-underway.crest)<.00051);
  assert.ok(Math.abs(trough-underway.trough)<.00051);
  await click('#wakeMap');await tick();
  assert.equal(await page.textContent('#cameraName'),'Starboard view');
  await click('#xray');
  assert.equal(await page.textContent('#cameraName'),'Starboard view','Explicit side-view selection survives X-ray');
  await panel('waves');await click('#interaction');
  assert.equal(await page.isChecked('#interaction'),false);
  await panel('data');flat(await tick());
  assert.equal(await page.locator('#wakeCSV').count(),0);
  const uncoupled=await csv('#wlCSV');
  assert.ok(uncoupled.every(row=>Math.abs(row.height_m)<1e-5),'Disabling interaction must restore flat water');
  await click('#play');await page.keyboard.down('w');
  const off=await tick(6);flat(off);assert.ok(off.knots>1);
  await page.keyboard.up('w');
  const last=(await csv('#csv')).at(-1);
  assert.ok(last.hull_interaction===0&&last.bow_wave_m===0&&last.wake_crest_m===0&&last.wake_trough_m===0);
  await click('#project');
  const bytes=await download(()=>select('Save project'));
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(config.env.interaction,false);
  await panel('waves');await click('#interaction');await panel('data');
  await page.keyboard.down('w');nonzero(await tick(12));await page.keyboard.up('w');
  await click('#restart');const reset=await tick(2);
  flat(reset);assert.equal(reset.knots,0);
  config.name='Legacy trial';delete config.env.interaction;
  files['keel.json']=strToU8(JSON.stringify(config));
  await load(zipSync(files),config.name);
  assert.equal(await page.isChecked('#interaction'),true);
  await load(bytes,'Aster 12');
  assert.equal(await page.isChecked('#interaction'),false);
  assert.deepEqual(errors,[]);
  console.log('Interaction, X-ray, waterline and trial exports, on/off, reset, legacy and saved projects passed.');
} finally {
  await browser.close();
}
