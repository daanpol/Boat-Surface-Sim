// Run after npm run build. Set KEEL_TEST_WAVEWORKS=1 to also check a freshly built experimental edition.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium'});
try{
  const editions=['Keel.html'];
  if(process.env.KEEL_TEST_WAVEWORKS==='1')editions.push('Keel-WaveWorks-2.2.html');
  for(const name of editions){
    const page=await browser.newPage({viewport:{width:980,height:660}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    await page.addInitScript(()=>{
      const request=requestAnimationFrame.bind(window);
      window.requestAnimationFrame=fn=>{
        if(fn.toString().includes('startup')&&fn.toString().includes('requestAnimationFrame(')){
          window.trialFrame=fn;return 0;
        }
        return request(fn);
      };
      // Count callbacks that actually draw, independent of the FPS readout.
      const gl=WebGL2RenderingContext.prototype,draw=gl.drawElements;
      gl.drawElements=function(...args){
        window.drew=true;
        return draw.apply(this,args);
      };
      window.frameIndex=0;
      window.advance=n=>{
        let count=0;
        for(let i=0;i<n;i++){
          window.drew=false;
          window.trialFrame(1000+1000*window.frameIndex++/60);
          if(window.drew)count++;
        }
        return count;
      };
    });
    await page.goto(new URL('../'+name+'#windsea',import.meta.url).href);
    const frames=n=>page.evaluate(n=>window.advance(n),n);
    assert.equal(await frames(1),1);
    await page.click('#options');
    const number=page.locator('#frameLimit');
    const enter=async v=>{await number.fill(v);await number.press('Enter')};
    assert.equal(await number.inputValue(),'240');
    await enter('23');
    assert.equal(await number.inputValue(),'24');
    assert.equal(await frames(1),1);
    const start=await page.textContent('#clock');
    assert.equal(await frames(60),24);
    assert.notEqual(await page.textContent('#clock'),start,'simulation time advances while capped');
    await frames(6); // Instruments refresh at a lower cadence than the renderer.
    assert.equal(await page.textContent('#frameRate'),'24.0 FPS');
    await enter('301');
    assert.equal(await number.inputValue(),'240');
    assert.equal(await frames(4),4);
    await page.fill('#set-frameLimit','71');
    assert.equal(await number.inputValue(),'71');
    await enter('59.94');
    assert.equal(await number.inputValue(),'59.94');
    await page.click('[data-id="waves"]');
    assert.equal(await page.inputValue('#waveFPS'),'30');
    await page.selectOption('#waveFPS','24');
    await page.click('#options');
    assert.equal(await number.inputValue(),'59.94');
    await page.reload();
    await frames(1);
    await page.click('#options');
    assert.equal(await number.inputValue(),'59.94');
    await page.click('#graphicsReset');
    assert.equal(await number.inputValue(),'240');
    assert.equal(await page.evaluate(()=>document.querySelector('#scene').getContext('webgl2').getError()),0);
    assert.deepEqual(errors,[]);
    console.log(name,'24 drawn frames in 60 callbacks, fractional input, persistence and independent Wave FPS passed.');
    await page.close();
  }
}finally{await browser.close()}
