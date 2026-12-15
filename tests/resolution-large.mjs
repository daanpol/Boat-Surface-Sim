// CHROME=/path/to/chromium node tests/resolution-large.mjs after building Keel.html.
// Drive the maximum mesh in WebGL. Use 512² texture and solver settings here
// to keep the default browser regression run within a modest memory budget.
// KEEL_TEST_4096=1 adds two steps with all settings at maximum on capable hosts.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {unzipSync,zipSync,strFromU8,strToU8} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try{
  const {page,errors,click,download,capture}=await waterProbe(browser,true);
  const defaults={waterResolution:'high',waterTriangles:0,spectralResolution:128,wakeResolution:256,wakeSpacing:0};
  const custom={waterResolution:'standard',waterTriangles:2000000,spectralResolution:512,wakeResolution:512,wakeSpacing:.1};
  const choose=(key,value)=>page.selectOption('#'+key,String(value));
  async function checkControls(expected){
    for(const [key,value] of Object.entries(expected)){
      assert.equal(await page.inputValue('#'+key),String(value),key);
    }
  }
  async function checkDraw(triangles,spectrum,grid,spacing){
    const w=await capture();
    assert.equal(w.triangles,triangles);
    for(const key of ['swellMap','windMap','capillaryMap']){
      assert.deepEqual(w[key],[spectrum,spectrum],key);
    }
    assert.deepEqual(w.responseMap,[grid,grid]);
    assert.equal(w.rect[3],grid);
    // A project opens at rest with no disturbance. Only the active solver
    // publishes nonzero spacing in the displacement shader's responseRect.
    if(spacing!==undefined)assert.ok(Math.abs(w.rect[2]-spacing)<1e-6,'Unexpected physical spacing '+w.rect[2]);
    return w;
  }
  const upload=data=>page.setInputFiles('#load',{
    name:'water.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)
  });
  async function load(data,name){
    await upload(data);
    await page.waitForFunction(value=>document.getElementById('name').textContent===value,name,{polling:100});
    await click('#options');
  }

  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  const high=await checkDraw(401408,128,256,.2);
  await click('#play');
  await click('#options');
  await checkControls(defaults);
  assert.match(await page.textContent('#waterMeshInfo'),/401,408.*128²/);
  assert.match(await page.textContent('#wakeGridInfo'),/0\.20 m.*51\.2/);
  for(const key of ['spectralResolution','wakeResolution']){
    const sizes=await page.locator('#'+key+' option').evaluateAll(options=>options.map(o=>Number(o.value)));
    assert.deepEqual(sizes.filter(n=>n>0),[128,256,512,1024,2048,4096]);
  }

  // Set mesh and spectrum independently, then change the optical profile.
  await choose('waterTriangles',2000000);
  await checkDraw(2000000,128,256,.2);
  await choose('spectralResolution',512);
  await choose('waterResolution','standard');
  const standard=await checkDraw(2000000,512,256,.2);
  assert.ok(standard.mirrorMap[0]<high.mirrorMap[0]);
  assert.match(await page.textContent('#waterMeshInfo'),/2,000,000.*512/);

  await choose('wakeResolution',512);
  await choose('wakeSpacing',.02);
  await checkDraw(2000000,512,512,2.4*12/512);
  assert.match(await page.textContent('#wakeGridInfo'),/0\.056 m.*28\.8/);
  assert.ok(await page.isVisible('#wakeLimit'));
  assert.equal(await page.inputValue('#wakeSpacing'),'0.02','Keep the requested spacing when the hull needs a larger patch');
  await choose('wakeSpacing',.1);
  await click('#step');
  const selected=await checkDraw(2000000,512,512,.1);
  assert.match(await page.textContent('#wakeGridInfo'),/0\.10 m.*51\.2/);
  assert.ok(await page.isHidden('#wakeLimit'));
  const maps=['swellMap','windMap','capillaryMap','responseMap'];
  for(const key of maps)assert.ok(selected.filled[key],key+' was blank');
  await checkControls(custom);
  await click('#project');
  const bytes=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  for(const [key,value] of Object.entries(custom))assert.equal(config.env[key],value,key);

  if(process.env.KEEL_TEST_4096==='1'){
    await choose('wakeSpacing',.02);
    await choose('wakeResolution',4096);
    await choose('spectralResolution',4096);
    assert.ok(await page.isVisible('#resolutionWarning'));
    assert.ok(await page.isHidden('#wakeLimit'));
    assert.match(await page.textContent('#wakeGridInfo'),/0\.02 m.*81\.92/);
    await click('#step');
    let maximum=await checkDraw(2000000,4096,4096,.02);
    const busy=()=>page.getAttribute('#lamp','data-busy');
    assert.equal(await busy(),'true','An FFT step should be in flight');
    const deadline=Date.now()+120000;
    while(((await busy())==='true'||!maps.every(key=>maximum.filled[key]))&&Date.now()<deadline){
      await page.waitForTimeout(250);
      maximum=await checkDraw(2000000,4096,4096,.02);
    }
    for(const key of maps)assert.ok(maximum.filled[key],key+' still blank at 4096²');
    assert.equal(await busy(),'false','The physical step failed to finish');
    // Run a second step so the output buffers have to cycle.
    await click('#step');
    await checkDraw(2000000,4096,4096,.02);
    assert.equal(await busy(),'true');
    while((await busy())==='true'&&Date.now()<deadline){
      await page.waitForTimeout(300);
      await checkDraw(2000000,4096,4096,.02);
    }
    assert.equal(await busy(),'false','Second step timed out');
    assert.ok(!/Paused\.|error/i.test(await page.textContent('#notice')));
    console.log({maximum});
  }

  await click('#resolutionReset');
  await checkControls(defaults);
  await checkDraw(401408,128,256,.2);

  // A KEEL 14 file specifies a visual profile and a solver size only.
  const legacy=structuredClone(config);
  legacy.name='KEEL 14 water';
  for(const key of ['waterTriangles','spectralResolution','wakeSpacing'])delete legacy.env[key];
  legacy.env.wakeResolution=128;
  const pack=project=>zipSync({...files,'keel.json':strToU8(JSON.stringify(project))});
  await load(pack(legacy),legacy.name);
  await checkControls({...defaults,waterResolution:'standard',spectralResolution:0,wakeResolution:128});
  await checkDraw(165888,128,128);
  // Saved Auto still follows High, independent of the new fixed default.
  const automatic={...legacy,name:'Saved Auto',env:{...legacy.env,waterResolution:'high',spectralResolution:0}};
  await load(pack(automatic),automatic.name);
  await checkControls({...defaults,spectralResolution:0,wakeResolution:128});
  await checkDraw(401408,256,128);
  await load(bytes,config.name);
  await checkControls(custom);
  await checkDraw(2000000,512,512);

  // Reject unsupported dimensions before an untrusted file can allocate them.
  for(const [key,value] of Object.entries({waterTriangles:2000002,spectralResolution:8192,wakeResolution:3072,wakeSpacing:-.02})){
    const invalid=structuredClone(config);
    invalid.name='Invalid '+key;
    invalid.env[key]=value;
    await page.evaluate(()=>{document.getElementById('notice').hidden=true});
    await upload(pack(invalid));
    await page.waitForFunction(()=>{
      const note=document.getElementById('notice');
      return !note.hidden&&note.textContent.startsWith('Cannot load project.');
    },null,{polling:50,timeout:5000});
    assert.equal(await page.textContent('#name'),config.name);
    await checkControls(custom);
  }
  assert.deepEqual(errors,[]);
  console.log({high,selected});
  console.log('Independent mesh, spectrum, grid, spacing, reset, save, legacy and validation checks passed.');
}finally{
  await browser.close();
}
