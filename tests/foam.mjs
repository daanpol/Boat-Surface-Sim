// Compare actual framebuffer pixels with the simulation paused.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {strFromU8,strToU8,unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const {page,errors,capture,download,click}=await waterProbe(browser);
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  await capture();await click('#play');await click('[data-id="waves"]');
  const compare=async (key,value)=>page.evaluate(([k,val])=>{
    if(k){
      const el=document.getElementById('set-'+k);el.value=val;el.dispatchEvent(new Event('input'));
    }
    window.trialFrame(window.t+=100);
    const gl=document.getElementById('scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,data=new Uint8Array(4*w*h);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
    const ref=window.baseFoam??=data;
    let changes=0,light=0;
    for(let i=0;i<data.length;i+=4){
      if(Math.max(...[0,1,2].map(j=>Math.abs(ref[i+j]-data[i+j])))>2)changes++;
      light+=data[i]+data[i+1]+data[i+2];
    }
    return {changes,light,error:gl.getError(),time:document.getElementById('clock').textContent};
  },[key,value]);
  const start=await compare();
  const results={};
  for(const [key,val] of [['wakeFoam',0],['foamLife',.5],['hullFoam',0],['foamOpacity',0]]){
    const changed=await compare(key,val);
    results[key]=changed.changes;
    assert.equal(changed.error,0);assert.equal(changed.time,start.time);
    assert.ok(changed.changes>0,key+' did not change foam');
    await click('#lightFoam');
    assert.deepEqual(await compare(),start);
  }
  await click('#oldFoam');
  assert.ok((await compare()).light>start.light);
  await compare('foamLife',3.5);
  await compare('wakeFoam',.35);
  await click('#project');
  const project=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const files=unzipSync(project),spec=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(spec.env.foamLife,3.5);
  assert.equal(spec.env.wakeFoam,.35);
  const load=async name=>{
    files['keel.json']=strToU8(JSON.stringify({...spec,name}));
    await page.setInputFiles('#load',{name:'foam.keel',mimeType:'application/octet-stream',buffer:Buffer.from(zipSync(files))});
  };
  for(const [name,legacy] of [['Foam 19',false],['Foam 18',true]]){
    if(legacy)for(const k of Object.keys(results))delete spec.env[k];
    await load(name);
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    await click('[data-id="waves"]');
    assert.equal(await page.inputValue('#set-foamLife'),legacy?'9':'3.5');
    assert.equal(await page.inputValue('#set-wakeFoam'),legacy?'1':'0.35');
    await click('#close');
  }
  spec.env.foamLife=-5;await load('Negative lifetime');
  await page.waitForFunction(()=>document.getElementById('notice').textContent.includes('Invalid foam setting'),null,{polling:100});
  assert.deepEqual(errors,[]);
  console.log('Foam pixel changes',results,'restoration, presets, persistence and validation passed');
}finally{await browser.close()}
