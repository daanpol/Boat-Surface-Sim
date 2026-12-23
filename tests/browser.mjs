// Bundle smoke test. Use a controllable requestAnimationFrame clock & simulated
// standard Gamepad input for repeatability on a software rasterizer.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const work=await mkdtemp(join(tmpdir(),'keel-'));
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1250,height:800},deviceScaleFactor:.22});
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.log('Error',e.message,e.stack?.slice(0,600))});
page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.log(m.text().slice(0,600))}});
await page.addInitScript(()=>{
  // Hold just this application's recurring animation callback.
  const req=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=fn=>{
    if(fn.toString().includes('requestAnimationFrame(')&&(window.mainTick===undefined||window.mainTick===fn)&&fn.toString().includes('startup')){window.mainTick=fn;return 0}
    return req(fn);
  };
  window.t=1000;
  window.pad={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:18},()=>({value:0}))};
  Object.defineProperty(navigator,'getGamepads',{value:()=>[window.pad]});
});
const tick=(steps=1)=>page.evaluate(n=>{for(let i=0;i<n;++i)window.mainTick(window.t+=100)},steps);
const click=s=>page.evaluate(sel=>{const el=document.querySelector(sel);if(!el)throw Error('Missing '+sel);el.click()},s);
const text=s=>page.locator(s).textContent();
const menu=label=>page.evaluate(t=>[...document.querySelectorAll('#pop button')].find(e=>e.textContent===t).click(),label);
const save=async(name)=>{
  const pending=page.waitForEvent('download');await click('#project');await menu(name);
  const out=await pending,f=join(work,out.suggestedFilename());await out.saveAs(f);return f;
};
page.setDefaultTimeout(75000);
try{
  await page.goto(process.env.KEEL_URL||new URL('../Keel.html#islands',import.meta.url).href);
  assert.ok(await page.evaluate(()=>document.querySelector('#scene').getContext('webgl2') instanceof WebGL2RenderingContext));
  await tick();
  assert.equal(await text('#name'),'Aster 12');
  await click('[data-id="waves"]');await click('.seg button');
  await click('#restart');await tick();
  assert.equal(await text('#wave'),'0.00 m');
  assert.equal(await text('#draft'),'0.54');
  if(process.env.KEEL_URL){
    await page.locator('#provider').waitFor();
    await click('#provider');await tick();
    assert.match(await text('#editor'),/External grid/);
    await click('#provider');
  }
  console.log('Demo loaded and flat-water reference passed');
  await page.keyboard.down('w');await tick(3);await page.keyboard.up('w');
  assert.ok(+await text('#power')>45);
  assert.ok(+await text('#knots')>.1);
  await page.keyboard.press('r');
  await page.evaluate(()=>{pad.buttons[7].value=.75;pad.buttons[3].value=1});
  await tick(2);
  assert.ok(+await text('#power')>25);
  assert.equal(await text('#cameraName'),'Chase camera');
  await page.evaluate(()=>{pad.buttons[7].value=0;pad.buttons[3].value=0});
  await click('#camera');await menu('Fixed follow');
  assert.equal(await text('#cameraName'),'Fixed follow');
  await click('#play');await click('#xray');await tick();
  assert.equal(await text('#cameraName'),'Fixed follow');
  assert.equal(await page.getAttribute('#xray','aria-pressed'),'true');
  await click('[data-id="data"]');await tick();
  assert.ok(+((await text('#stat-wetted_m2')).split(' ')[0])>0);
  const pendingLine=page.waitForEvent('download');await click('#wlCSV');
  const crossing=await pendingLine;const coordinates=await readFile(await crossing.path(),'utf8');
  assert.match(coordinates,/x_starboard_m/);
  assert.ok(coordinates.split('\n').length>5);
  await click('#xray');await click('[data-id="vessel"]');
  await click('#weigh');await click('#addLoad');
  const inputs=page.locator('#loadRows .loadrow').last().locator('input');
  await inputs.nth(1).fill('1500');await inputs.nth(2).fill('.5');await inputs.nth(3).fill('2');await inputs.nth(4).fill('-2');
  await click('#useLoads');
  assert.equal(await page.locator('#vMass').inputValue(),'10000');
  assert.equal(await page.locator('#vCg0').inputValue(),'0.075');
  await click('[data-id="drives"]');
  for(const kind of ['jet','electric','ducktail']){
    await page.locator('[data-kind]').selectOption(kind);await click('[data-add]');
  }
  assert.equal(await page.locator('[data-current] option').count(),5);
  await click('#step');await tick();
  const csv=await readFile(await save('Export trial CSV'),'utf8');
  assert.match(csv,/waterline_length_m/);
  assert.match(csv,/choppiness_pct/);
  const file=await save('Save project');
  console.log('Keyboard, simulated gamepad, camera, X-ray, weight list, drives, CSV and demo save passed');
  await click('#project');await menu('Import model');
  const obj='o Hull\nv 0 0 0\nv 4 0 0\nv 0 3 0\nv 0 0 8\nf 1 2 3\nf 2 4 3\nf 4 1 3\nf 1 2 4\n';
  await page.setInputFiles('#files',{name:'keelcheck.obj',mimeType:'text/plain',buffer:Buffer.from(obj)});
  await page.locator('#acceptHull').waitFor();await click('#acceptHull');
  assert.equal(await text('#name'),'keelcheck');
  await tick();
  const model=await save('Save project');
  await page.setInputFiles('#load',file);
  console.log('Opening project',await text('#name'),await text('#notice'));
  await page.waitForFunction(()=>document.querySelector('#name').textContent==='Aster 12',null,{polling:100,timeout:6000});
  await click('[data-id="vessel"]');
  assert.equal(await page.locator('#vMass').inputValue(),'10000');
  await page.setInputFiles('#load',model);
  console.log('Opening project',await text('#name'),await text('#notice'));
  await page.waitForFunction(()=>document.querySelector('#name').textContent==='keelcheck',null,{polling:100,timeout:6000});
  await tick();
  await click('#project');await menu('Import model');
  await page.setInputFiles('#files',fileURLToPath(new URL('../node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp',import.meta.url)));
  await page.locator('#acceptHull').waitFor();
  assert.match(await text('#modelVolume'),/0.027/);
  console.log('STEP parse passed');await click('#cancelHull');await page.keyboard.press('/');
  assert.match(await text('#content'),/RT/);await click('#dismiss');
  console.log('OBJ and STEP import, project round trip with embedded model and controls passed');
  assert.deepEqual(errors,[]);
}catch(e){
  console.log('Current state',await text('#name'),await text('#notice'),(await text('#content')).slice(0,400));throw e;
}finally{
  await browser.close();await rm(work,{recursive:true,force:true});
}
