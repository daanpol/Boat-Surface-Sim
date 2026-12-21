// Compare the same paused scene, including reproducibility after a reset.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium'});
try{
  const page=await browser.newPage({viewport:{width:1180,height:720}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-420))});
  await page.addInitScript(()=>{
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
  });
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  await page.evaluate(()=>{
    let time=1000;
    window.step=()=>trialFrame(time+=50);
    const el=sel=>document.querySelector(sel);
    window.toggle=()=>el('[data-id="waves"]').click();
    window.set=(k,v)=>{
      const input=el('#set-'+k);
      input.value=String(v);input.dispatchEvent(new Event('input'));
    };
    window.preset=name=>[...document.querySelectorAll('#editor .seg button')].find(b=>b.textContent===name).click();
    window.frames={};
    step();
    if(el('#wakeView').getAttribute('aria-pressed')==='true')el('#wakeView').click();
    el('#restart').click();
    toggle();preset('Flat');set('microWaves',0);el('#close').click();
    el('#options').click();
    const mode=el('#waterReflections');
    mode.value='high';mode.dispatchEvent(new Event('change'));
    for(let i=0;i<8;i++)step();
    el('#play').click();
  });
  await page.keyboard.press('h');
  const capture=async (name,key,value)=>{
    const data=await page.evaluate(({name,key,value,save})=>{
      set(key,value);step();step();
      const canvas=document.querySelector('#scene'),gl=canvas.getContext('webgl2');
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
      const bytes=frames[name]=new Uint8Array(4*w*h);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
      return {error:gl.getError(),image:save?canvas.toDataURL():null};
    },{name,key,value,save:!!process.env.KEEL_SHOTS});
    assert.equal(data.error,0);assert.deepEqual(errors,[]);
    if(data.image)await writeFile(join(process.env.KEEL_SHOTS,'KEEL-35-'+name+'.png'),Buffer.from(data.image.split(',')[1],'base64'));
  };
  const diff=(a,b)=>page.evaluate(([a,b])=>{
    let changed=0,light=0,peak=0;
    for(let i=0;i<frames[a].length;i+=4){
      const delta=frames[a][i+1]-frames[b][i+1];
      if(Math.abs(delta)>2)changed++;
      peak=Math.max(peak,Math.abs(delta));light+=delta;
    }
    return {changed,light,peak};
  },[a,b]);
  await capture('sharp','reflectionRoughness',0);
  await capture('rough','reflectionRoughness',.85);
  await capture('restored','reflectionRoughness',0);
  console.log('Traced hull',await diff('sharp','rough'),'reset',await diff('sharp','restored'));
  assert.ok((await diff('sharp','rough')).changed>100);
  assert.equal((await diff('sharp','restored')).changed,0);
  await page.evaluate(()=>{
    toggle();preset('Storm');set('crestSprayGain',0);
    for(let i=0;i<4;i++)step();
  });
  await capture('all-crests','foamHeight',0);
  await capture('high-crests','foamHeight',1.25);
  await capture('no-crests','foamHeight',12);
  await capture('again','foamHeight',0);
  const a=await diff('all-crests','high-crests'),b=await diff('high-crests','no-crests');
  console.log('Foam at 0, 1.25 and 12 metres',a,b,'reset',await diff('all-crests','again'));
  assert.ok(a.changed>100&&b.changed>100&&a.light>0&&b.light>0);
  assert.equal((await diff('all-crests','again')).changed,0);
}finally{await browser.close()}
