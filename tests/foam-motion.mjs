// Compare identical simulated frames, keeping global camera blur enabled.
// Replay with the slider back at zero to measure unrelated pixel drift.
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium'});
try{
  const page=await browser.newPage({viewport:{width:960,height:600}});
  const errors=[];
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,320))});
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('startup')&&fn.toString().includes('requestAnimationFrame(')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
  });
  async function render(gain,noAir=false){
    if(page.url()==='about:blank')await page.goto(pathToFileURL('Keel.html').href+'#spray');
    else await page.reload();
    await page.click('[data-id="waves"]');
    await page.fill('#set-foamBlur',String(gain));
    if(noAir){
      await page.fill('#set-driveSprayGain','0');
      await page.fill('#set-sprayGain','0');
    }
    await page.click('#close');
    await page.keyboard.press('h');
    const data=await page.evaluate(()=>{
      for(let i=0;i<5;i++)window.trialFrame(1000+i*1000/30);
      const gl=document.querySelector('#scene').getContext('webgl2');
      const p=new Uint8Array(4*gl.drawingBufferWidth*gl.drawingBufferHeight);
      gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,p);
      let result='';
      for(let i=0;i<p.length;i+=16384)result+=String.fromCharCode(...p.subarray(i,i+16384));
      return btoa(result);
    });
    return Buffer.from(data,'base64');
  }
  for(const off of [true,false]){
    const a=await render(0,off),b=await render(1,off),c=await render(0,off);
    let drift=0,changed=0,max=0;
    for(let i=0;i<a.length;i+=4){
      const diff=(p,q)=>Math.max(Math.abs(p[i]-q[i]),Math.abs(p[i+1]-q[i+1]),Math.abs(p[i+2]-q[i+2]));
      if(diff(a,c)>2)drift++;
      if(diff(a,b)>2)changed++;
      max=Math.max(max,diff(a,b));
    }
    console.log({surfaceOnly:off,changed,drift,max,errors});
    assert.ok(changed>drift+100);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
