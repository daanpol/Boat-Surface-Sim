// Run with CHROME=/path/to/chromium node tests/ripples.mjs after building.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync,zipSync,strFromU8,strToU8} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:1140,height:760},deviceScaleFactor:.4});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  page.setDefaultTimeout(90000);
  await page.addInitScript(()=>{
    // Let Playwright process native input while the test controls simulation time.
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
    window.t=1000;
    // Observe real GPU submissions without changing the app or skipping draws.
    const gl=WebGL2RenderingContext.prototype;
    for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
      const draw=gl[key];
      gl[key]=function(...args){
        if(window.counts&&this.canvas.id==='scene'&&args[0]===this.TRIANGLES){
          const indices=args[key.startsWith('drawArrays')?2:1];
          const copies=key.endsWith('Instanced')?args.at(-1):1;
          window.counts.triangles+=indices/3*copies;
          if(indices>=100000){
            const program=this.getParameter(this.CURRENT_PROGRAM);
            const gain=this.getUniformLocation(program,'microGain');
            if(gain){
              window.counts.water+=indices/3*copies;
              window.counts.gain=this.getUniform(program,gain);
            }
          }
        }
        return draw.apply(this,args);
      };
    }
  });
  const click=selector=>page.evaluate(sel=>document.querySelector(sel).click(),selector);
  const panel=name=>click('[data-id="'+name+'"]');
  const slider=page.locator('#set-microWaves');
  const normal=page.locator('#set-normalIntensity');
  const changed=(a,b)=>a.green.filter((v,i)=>Math.abs(v-b.green[i])>3).length;
  const gain=value=>slider.fill(String(value));
  const check=async value=>assert.equal(Number(await slider.inputValue()),value);
  const download=async action=>{
    const pending=page.waitForEvent('download');
    await action();
    return readFile(await (await pending).path());
  };
  const grid=async()=>{
    await panel('data');
    const bytes=await download(()=>click('#wakeCSV'));
    await panel('waves');
    return bytes;
  };
  const upload=async(bytes,name)=>{
    await page.setInputFiles('#load',{name:'test.keel',mimeType:'application/octet-stream',buffer:Buffer.from(bytes)});
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    await panel('waves');
  };
  const frame=()=>page.evaluate(()=>{
    window.counts={triangles:0,water:0};
    window.trialFrame(window.t+=100);
    const gl=document.querySelector('#scene').getContext('webgl2');
    // Restrict the comparison to nearby water, away from the sky and hull.
    const w=gl.drawingBufferWidth,h=Math.floor(gl.drawingBufferHeight*.25);
    const pixels=new Uint8Array(4*w*h);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    const green=Array.from(pixels.filter((_,i)=>i%4===1));
    return {...window.counts,green,knots:document.querySelector('#knots').textContent};
  });

  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  await frame();
  await click('#play');await click('#wakeView');await panel('waves');
  await check(1);
  // Compare all 65,536 exported incident, hull and total height samples in
  // the paused running demo, where both types of displacement are nonzero.
  await gain(0);
  const original=await grid();
  assert.equal(original.toString().trim().split(/\r?\n/).length,1+256**2);
  await gain(2);
  assert.ok(original.equals(await grid()),'Ripple gain must not change the wake grid');
  await normal.fill('0');
  assert.ok(original.equals(await grid()),'Normal intensity must not change the wake grid');
  await normal.fill('1');

  // Isolate normal detail. Remove swell, spectral displacement, clouds,
  // froth and aerodynamic motion. The wind drives only visual ripples.
  await page.getByRole('button',{name:'Flat',exact:true}).click();
  await click('#windage');
  await click('#restart');
  if(!await normal.count())await panel('waves');
  assert.equal(Number(await normal.inputValue()),1);
  const calm=await frame();
  assert.deepEqual((await frame()).green,calm.green);
  await normal.fill('0');
  const mirror=await frame();
  await normal.fill('2');
  const strong=await frame();
  const tiny=changed(mirror,calm),enhanced=changed(mirror,strong);
  assert.ok(tiny>calm.green.length*.005&&enhanced>tiny,'Flat ripples must respond to the slider');
  assert.equal(mirror.water,strong.water);
  await click('#play');const drift=await frame();await click('#play');
  assert.ok(changed(strong,drift)>calm.green.length*.005);
  assert.equal(Number(drift.knots),0);
  console.log({flatPixels:calm.green.length,tiny,enhanced,drifting:changed(strong,drift)});
  await normal.fill('1');
  await page.fill('#set-detail','0');await page.fill('#set-whitecaps','0');
  await page.fill('#set-wind','7');
  await panel('light');await page.selectOption('#formation','clear');
  await click('#restart');await panel('waves');
  await gain(0);
  const base=await frame();
  await gain(2);
  const marked=await frame();
  const frozen=await frame();
  assert.equal(base.gain,0);
  assert.ok(marked.gain>0);
  assert.equal(base.water,2*448**2,'High should draw two triangles per cell in the 448 × 448 mesh');
  assert.ok(base.triangles>base.water);
  assert.equal(marked.triangles,base.triangles);
  assert.equal(marked.water,base.water);
  assert.deepEqual(marked.green,frozen.green,'Paused surface must stay still');
  const visible=changed(base,marked);
  assert.ok(visible>base.green.length*.01,'Detail should visibly change nearby water');
  await click('#play');
  const moving=await frame();
  await click('#play');
  assert.equal(Number(moving.knots),0);
  assert.equal(moving.water,base.water);
  const animated=changed(marked,moving);
  await gain(0);
  const control=await frame();
  const background=changed(base,control);
  assert.ok(animated>background+base.green.length*.005,'Detail must animate independently of other shading');
  console.log({waterTriangles:base.water,sample:base.green.length,visible,animated,background});

  await gain(1.65);await click('#project');
  const bytes=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(config.env.microWaves,1.65);
  delete config.env.microWaves;
  config.name='Legacy ripples';files['keel.json']=strToU8(JSON.stringify(config));
  await upload(zipSync(files),config.name);await check(1);
  await upload(bytes,'Aster 12');await check(1.65);
  assert.deepEqual(errors,[]);
  console.log('Ripple visibility, animation, mesh, heights, saved and legacy projects passed.');
} finally {
  await browser.close();
}
