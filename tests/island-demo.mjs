// Exercise the normal, unfragmented download instead of the Atlantic baseline.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {strFromU8,strToU8,zipSync,unzipSync} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const {page,errors,capture,download,click}=await waterProbe(browser);
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  const choice=async (id,name)=>{
    await click('#'+id);await page.getByRole('button',{name,exact:true}).click();
  };
  const set=(id,v)=>page.selectOption('#'+id,v);
  const slider=(id,v)=>page.locator('#set-'+id).evaluate((el,n)=>{
    el.value=String(n);el.dispatchEvent(new Event('input'));
  },v);
  const image=async()=>page.evaluate(()=>{
    window.trialFrame(window.t+=33.333);
    const gl=document.getElementById('scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,data=new Uint8Array(w*h*4);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
    let leafy=0;
    for(let i=0;i<data.length;i+=4){
      if(data[i+1]>data[i]*1.05&&data[i+1]>data[i+2]*1.34&&data[i+1]>20)leafy++;
    }
    return {leafy,error:gl.getError()};
  });
  const start=await image();
  assert.equal(start.error,0);assert.ok(start.leafy>60,'No green island vegetation at launch');
  assert.equal(await page.textContent('#groundState'),'Afloat');
  assert.equal(await page.isVisible('#scenery'),true);
  await click('#play');
  await choice('scenery','Open ocean');
  const sea=await image();
  assert.equal(sea.error,0);
  assert.ok(sea.leafy<start.leafy*.1,'Expected the islands to disappear in deep water');
  await choice('scenery','View nearest island');
  const view=await image();
  assert.ok(view.leafy>60,'Island finder must frame a visible island');
  assert.match(await page.textContent('#notice'),/Island centre/);
  await choice('scenery','Start in island channel');
  await click('#startIslands');await capture();
  assert.equal(await page.textContent('#clock'),'00:00:00');
  assert.equal(await page.textContent('#name'),'Aster 12');
  await click('[data-id="waves"]');
  assert.equal(await page.inputValue('#set-swell'),'1');
  await slider('swell',1.45);
  await click('#options');
  await set('antiAliasing','smaa');await set('rayShadows','high');await set('upscaler','balanced');
  await set('waterReflections','high');
  await slider('fsrSharpness',.8);
  await capture();
  await click('#project');
  const bytes=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  const changes={antiAliasing:'smaa',rayShadows:'high',waterReflections:'high',waterShadows:false,upscaler:'balanced',fsrSharpness:.8,swell:1.45};
  for(const [k,v] of Object.entries(changes))assert.equal(config.env[k],v);
  const load=async (name,env)=>{
    const data=zipSync({...files,'keel.json':strToU8(JSON.stringify({...config,name,env}))});
    await page.setInputFiles('#load',{name:'test.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
  };
  async function check(name,env,expected){
    await load(name,env);
    await page.waitForFunction(n=>document.querySelector('#name').textContent===n,name,{polling:100});
    await click('#options');
    for(const k of ['antiAliasing','rayShadows','waterReflections','upscaler'])assert.equal(await page.inputValue('#'+k),expected[k]);
    assert.equal(await page.isChecked('#waterShadows'),expected.waterShadows);
    assert.equal(+await page.inputValue('#set-fsrSharpness'),expected.fsrSharpness);
    await click('[data-id="waves"]');assert.equal(+await page.inputValue('#set-swell'),expected.swell);
    await click('#close');
  }
  await check('Island graphics',config.env,changes);
  const legacy={...config.env};
  for(const k in changes)delete legacy[k];
  await check('Legacy boat',legacy,{antiAliasing:'edge',rayShadows:'off',waterReflections:'off',waterShadows:true,upscaler:'native',fsrSharpness:.6,swell:0});
  const invalid={antiAliasing:'msaa64',rayShadows:'invalid',waterReflections:'invalid',waterShadows:'false',
    upscaler:'unavailable',fsrSharpness:2,swell:-1,crestBreakup:2.1,waveResolution3:25};
  for(const [k,v] of Object.entries(invalid)){
    await load('Invalid '+k,{...config.env,[k]:v});
    await page.waitForFunction(()=>!document.querySelector('#modal').open,null,{polling:60,timeout:6000});
    assert.match(await page.textContent('#notice'),/^Cannot load project\./);
    assert.equal(await page.textContent('#name'),'Legacy boat');
  }
  assert.deepEqual(errors,[]);console.log({start,sea,view});
  console.log('Island launch, finder, deep ocean, channel reset, settings and legacy projects passed.');
}finally{await browser.close()}
