// CHROME=/path/to/chromium node tests/coastal.mjs after building Keel.html.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {strFromU8,strToU8,unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const {page,errors,capture,download,click}=await waterProbe(browser,true);
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  const launch=await capture();
  assert.equal(await page.getAttribute('#wakeView','aria-pressed'),'false');
  assert.equal(launch.filled.responseMap,true,'Missing hull displacement on the normal ocean draw');
  await click('#play');
  const waves=()=>click('[data-id="waves"]');
  const grid=async()=>{
    await click('[data-id="data"]');
    const bytes=await download(()=>click('#wakeCSV'));
    await click('#close');
    return bytes;
  };
  // Compare the 3D framebuffer without HUD pixels. Always close the editor
  // before drawing to avoid moving the camera between measurements.
  async function frame(reference=false,camera='orbit'){
    const result=await page.evaluate(([save,key])=>{
      window.trialFrame(window.t+=100);
      const gl=document.getElementById('scene').getContext('webgl2');
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,data=new Uint8Array(4*w*h);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
      const baselines=window.coastalFrames??={};
      if(save)baselines[key]=data;
      const base=baselines[key];
      let changed=0,blue=0;
      for(let i=0;i<data.length;i+=4){
        if(Math.max(Math.abs(data[i]-base[i]),Math.abs(data[i+1]-base[i+1]),Math.abs(data[i+2]-base[i+2]))>2)changed++;
        if(data[i+2]>base[i+2]+20)blue++;
      }
      const text=id=>document.getElementById(id).textContent;
      return {changed,blue,error:gl.getError(),state:[text('clock'),text('groundDepth'),text('groundClearance')]};
    },[reference,camera]);
    assert.deepEqual(errors,[]);
    assert.equal(result.error,0);
    return result;
  }
  const plain=await frame(true);
  const before=await grid();
  const [header,...rows]=before.toString().trim().split(/\r?\n/);
  const col=header.split(',').indexOf('hull_change_m');
  assert.ok(col>=0);
  assert.equal(rows.length,launch.rect[3]**2);
  let trough=Infinity,crest=-Infinity;
  for(const row of rows){
    const height=Number(row.split(',')[col]);
    trough=Math.min(trough,height);crest=Math.max(crest,height);
  }
  assert.ok(trough<-.1&&crest>.1,'Expected a depression and crest with contours off');
  await click('#wakeView');
  const marked=await frame();
  assert.ok(marked.blue>10,'No visible depression contours');
  assert.deepEqual(marked.state,plain.state);
  assert.ok(before.equals(await grid()),'Contours changed the physical surface or velocity field');
  // The depression shortcut should keep the same close-up with or
  // without contours, then restore the launch view on its second tap.
  await click('#quickTrough');
  assert.equal(await page.textContent('#cameraName'),'Stern view');
  await click('#wakeView');
  await frame(true,'stern');
  assert.equal(await page.getAttribute('#quickTrough','aria-pressed'),'true');
  await click('#wakeView');
  const closeUp=await frame(false,'stern');
  assert.ok(closeUp.blue>10,'No visible depression in close-up');
  assert.deepEqual(closeUp.state,plain.state);
  await click('#quickTrough');
  assert.equal(await page.textContent('#cameraName'),'Orbit camera');
  await click('#wakeView');
  assert.deepEqual(await frame(),plain);
  console.log({trough,crest,markedPixels:marked.blue,closeUpPixels:closeUp.blue});

  const appearance={normalIntensity:1.35,crossRipples:.45,shoreFoam:1.55,causticGain:.8};
  const defaults={normalIntensity:1,crossRipples:1,shoreFoam:1,causticGain:1,spread:1};
  const custom={...appearance,spread:1.25};
  const slider=(key,value)=>page.locator('#set-'+key).fill(String(value));
  async function checkControls(expected){
    await waves();
    for(const [key,value] of Object.entries(expected)){
      const actual=await page.locator('#set-'+key).evaluate(s=>[+s.min,+s.max,+s.value,s.disabled]);
      assert.deepEqual(actual,[0,2,value,false],key);
    }
    await click('#close');
  }
  await checkControls(defaults);
  const changes={};
  for(const key in appearance){
    await waves();await slider(key,0);await click('#close');
    const altered=await frame();
    assert.deepEqual(altered.state,plain.state);
    assert.ok(altered.changed>5,key+' had no visible effect on the water');
    changes[key]=altered.changed;
    await waves();await slider(key,defaults[key]);await click('#close');
  }
  assert.deepEqual(await frame(),plain,'Restoring the controls must reproduce the paused frame');
  await waves();
  for(const [key,value] of Object.entries(appearance))await slider(key,value);
  await click('#close');
  assert.ok(before.equals(await grid()),'Water appearance changed the physical surface or velocity field');
  // Spread, unlike the appearance sliders, has to change the incident sea.
  await waves();await slider('spread',custom.spread);await click('#close');
  const spreadRows=(await grid()).toString().trim().split(/\r?\n/).slice(1);
  const incident=header.split(',').indexOf('incident_m');
  assert.ok(rows.some((row,i)=>row.split(',')[incident]!==spreadRows[i].split(',')[incident]),
    'Directional spread left the incident waves unchanged');
  await click('#project');
  const saved=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const files=unzipSync(saved),config=JSON.parse(strFromU8(files['keel.json']));
  for(const [key,value] of Object.entries(custom))assert.equal(config.env[key],value,key);
  async function open(name,env,expected){
    const data=zipSync({...files,'keel.json':strToU8(JSON.stringify({...config,name,env}))});
    await page.setInputFiles('#load',{name:'water.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
    await page.waitForFunction(()=>!document.getElementById('modal').open,null,{polling:60});
    const notice=await page.textContent('#notice');
    if(expected){
      assert.equal(await page.textContent('#name'),name,notice);
      await checkControls(expected);
    }else{
      assert.match(notice,/^Cannot load project\./);
      assert.equal(await page.textContent('#name'),'Legacy ocean');
    }
  }
  await open('Custom ocean',config.env,custom);
  const legacy={...config.env};
  for(const key in defaults)delete legacy[key];
  await open('Legacy ocean',legacy,defaults);
  for(const [key,value] of Object.entries({normalIntensity:2.05,crossRipples:-.1,shoreFoam:2.1,causticGain:999,spread:3})){
    await open('Invalid '+key,{...config.env,[key]:value});
  }
  assert.deepEqual(errors,[]);
  console.log(changes,'Coastal shading, wake displacement, project and legacy checks passed.');
}finally{await browser.close()}
