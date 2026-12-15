// CHROME=/path/to/chromium node tests/resolution.mjs after building Keel.html.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {waterProbe} from './water-probe.js';
import {unzipSync,zipSync,strFromU8,strToU8} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try{
  const {page,errors,click,download,capture}=await waterProbe(browser);
  const quality=level=>page.selectOption('#waterResolution',level);
  const resolution=n=>page.selectOption('#wakeResolution',String(n));
  const frame=async(level,n,active=true)=>{
    const water=await capture();
    const segments={standard:288,high:448,ultra:576}[level];
    const spectral=128;
    assert.equal(water.triangles,2*segments*segments);
    for(const k of ['swellMap','windMap','capillaryMap'])
      assert.deepEqual(water[k],[spectral,spectral],k);
    assert.deepEqual(water.responseMap,[n,n]);
    assert.equal(water.rect[3],n);
    if(active)assert.ok(Math.abs(water.rect[2]*n-51.2)<1e-4);
    return water;
  };
  const grid=async n=>{
    await click('[data-id="data"]');
    const bytes=await download(()=>click('#wakeCSV'));
    await click('#options');
    const [header,...lines]=bytes.toString().trim().split(/\r?\n/);
    assert.match(header,/^time_s,east_m,north_m,incident_m,hull_change_m,surface_m,/);
    assert.equal(lines.length,n*n);
    const [time,east,north]=lines[0].split(',').map(Number);
    const dx=51.2/n;
    let crest=0,trough=0,detail=0,prev=0,prev2=0;
    for(let i=0;i<lines.length;i++){
      const [t,x,y,incident,delta,surface]=lines[i].split(',').map(Number);
      assert.equal(t,time);
      assert.ok(Math.abs(x-east-dx*(i%n))<1e-6);
      assert.ok(Math.abs(y-north+dx*Math.floor(i/n))<1e-6);
      assert.ok(Math.abs(surface-incident-delta)<2e-7);
      crest=Math.max(crest,delta);trough=Math.min(trough,delta);
      // A 128² grid upscaled by bilinear interpolation cannot resolve
      // independent height at the odd-indexed points between its nodes.
      if(i%n>=2&&i%2===0&&Math.abs(prev-.5*(prev2+delta))>1e-4)detail++;
      prev2=prev;prev=delta;
    }
    assert.ok(crest>.05&&trough<-.05,'Grid change erased the live wake');
    return {bytes,time,detail};
  };
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  const high=await frame('high',256);
  await click('#play');
  await click('#options');
  assert.equal(await page.inputValue('#waterResolution'),'high');
  assert.equal(await page.inputValue('#spectralResolution'),'128');
  assert.equal(await page.inputValue('#wakeResolution'),'256');
  const start=await grid(256);
  assert.ok(start.detail>256,'The fine wake must resolve independent structure between coarse grid points');
  assert.match(await page.textContent('#wakeGridInfo'),/0\.20 m.*51\.2/);

  await quality('standard');const standard=await frame('standard',256);
  await quality('ultra');const ultra=await frame('ultra',256);
  for(const key of ['mirrorMap','underMap'])for(const axis of [0,1]){
    assert.ok(standard[key][axis]<high[key][axis]&&high[key][axis]<ultra[key][axis],key);
  }
  assert.ok(start.bytes.equals((await grid(256)).bytes),'Graphics changes altered the physical wake');
  await resolution(128);await frame('ultra',128);
  assert.match(await page.textContent('#wakeGridInfo'),/0\.40 m.*51\.2/);
  const coarse=await grid(128);
  assert.equal(coarse.time,start.time);
  await resolution(256);await frame('ultra',256);
  assert.equal((await grid(256)).time,start.time);
  await click('#step');await frame('ultra',256);
  const advanced=await grid(256);
  assert.ok(advanced.time>start.time,'Fine grid failed to advance');
  assert.ok(advanced.detail>256,'The solver did not restore fine structure after switching back');

  await click('#project');
  const bytes=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(config.env.waterResolution,'ultra');
  assert.equal(config.env.spectralResolution,128);
  assert.equal(config.env.wakeResolution,256);
  const load=async(buffer,name,level,n)=>{
    await page.setInputFiles('#load',{name:'resolution.keel',mimeType:'application/octet-stream',buffer:Buffer.from(buffer)});
    await page.waitForFunction(v=>document.getElementById('name').textContent===v,name,{polling:100});
    await click('#options');
    assert.equal(await page.inputValue('#waterResolution'),level);
    assert.equal(await page.inputValue('#spectralResolution'),'128');
    assert.equal(await page.inputValue('#wakeResolution'),String(n));
    await frame(level,n,false);
  };
  const name=config.name;
  config.name='Legacy grid';delete config.env.waterResolution;delete config.env.wakeResolution;
  files['keel.json']=strToU8(JSON.stringify(config));
  await load(zipSync(files),config.name,'high',128);
  await load(bytes,name,'ultra',256);
  assert.deepEqual(errors,[]);
  console.log({standard,high,ultra,independentWakePoints:start.detail});
  console.log('Water mesh, spectral textures, optical targets, wake resampling, CSV and legacy settings passed.');
}finally{
  await browser.close();
}
