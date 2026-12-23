// Exercise the distributed, offline WebGL 2 build in Chromium.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {strFromU8,strToU8,unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const {page,errors,capture,download,click}=await waterProbe(browser);
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  await capture();await click('#play');await click('[data-id="light"]');
  assert.equal(await page.inputValue('#toneMap'),'aces');
  assert.equal(await page.inputValue('#film'),'off');
  const stats=await page.evaluate(()=>{
    const gl=document.querySelector('#scene').getContext('webgl2');
    const set=(key,value)=>{
      const el=document.getElementById(key)||document.getElementById('set-'+key);
      el.value=value;el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input'));
    };
    const frame=()=>{
      window.trialFrame(window.t+=100);
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,data=new Uint8Array(4*w*h);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);return data;
    };
    const diff=(a,b)=>a.reduce((n,x,i)=>n+(Math.abs(x-b[i])>1),0);
    frame();
    const base=frame();
    set('contactAO',0);const contact=diff(base,frame());set('contactAO',1);
    set('finish','paint');set('pbr-metalness',1);set('pbr-clearcoat',0);
    const metal=diff(base,frame());
    document.getElementById('resetFinish').click();
    const reset=diff(base,frame());
    const profiles=[];
    for(const id of ['negative','slide','cinema','silver']){
      set('film',id);profiles.push(frame());
    }
    const mono=profiles.at(-1);
    let coloured=0;
    for(let i=0;i<mono.length;i+=4)if(Math.abs(mono[i]-mono[i+1])+Math.abs(mono[i]-mono[i+2])>2)coloured++;
    const paused=diff(mono,frame());
    set('filmMix',0);const off=diff(base,frame());set('filmMix',1);
    set('film','cinema');set('grain',0);set('halation',0);const dry=frame();
    set('halation',1);const halo=diff(dry,frame());
    const glow=frame();set('grain',.75);const grain=diff(glow,frame());
    document.getElementById('xray').click();
    const raw=frame();set('film','off');const inspect=diff(raw,frame());
    document.getElementById('xray').click();
    set('film','negative');set('vignette',.31);set('filmMix',.72);set('contactAO',.65);
    set('finish','paint');set('pbr-clearcoat',.47);
    set('finish','leather');set('pbr-sheen',.55);
    return {contact,metal,reset,paused,off,inspect,halo,grain,coloured,error:gl.getError(),
      profiles:profiles.map((p,i)=>diff(p,i?profiles[i-1]:base))};
  });
  console.log(stats);
  assert.deepEqual(errors,[]);
  for(const key of ['reset','paused','off','inspect','error','coloured'])assert.equal(stats[key],0,key);
  for(const key of ['contact','metal','halo','grain'])assert.ok(stats[key]>10,key);
  assert.ok(stats.profiles.every(n=>n>500));
  await click('#project');
  const bytes=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  const {env}=config;
  assert.deepEqual(env.finishes,{paint:{clearcoat:.47},leather:{sheen:.55}});
  assert.equal(env.film,'negative');
  assert.equal(env.toneMap,'aces');
  await click('#close');
  config.name='Film reload';files['keel.json']=strToU8(JSON.stringify(config));
  await page.setInputFiles('#load',{name:'film.keel',mimeType:'application/octet-stream',buffer:Buffer.from(zipSync(files))});
  await page.waitForFunction(()=>document.getElementById('name').textContent==='Film reload');
  await capture();
  await click('[data-id="light"]');
  for(const [key,val] of Object.entries({film:'negative',toneMap:'aces','set-filmMix':.72,'set-vignette':.31,
    'set-halation':1,'set-grain':.75,'set-contactAO':.65,'set-pbr-clearcoat':.47}))
    assert.equal(await page.inputValue('#'+key),String(val),key);
  await page.selectOption('#finish','leather');
  assert.equal(await page.inputValue('#set-pbr-sheen'),'0.55');
  await click('#close');
  await page.evaluate(()=>{
    window.trialFrame(window.t+=100);
    window.testFrame=document.getElementById('scene').toDataURL();
  });
  await page.keyboard.press('F1');
  assert.ok(await page.evaluate(()=>document.getElementById('mkPhoto').toDataURL()===window.testFrame));
  console.log('Verified saved finish profiles, contact AO, film controls and exact F1 grain capture.');
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
