// CHROME=/path/to/chromium node tests/volumetric-spray.mjs after building Keel.html.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {strFromU8,strToU8,unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try{
  const page=await browser.newPage({viewport:{width:1160,height:760},deviceScaleFactor:.35});
  page.setDefaultTimeout(90000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;
        return 0;
      }
      return request(fn);
    };
    window.t=1000;
    window.volumePixels=0;
    // Count only actual draws by a linked shader sampling both the
    // simulated spray density and the Cloud Lab 3D noise field.
    const gl=WebGL2RenderingContext.prototype,programs=new WeakMap(),active=new WeakMap();
    const use=gl.useProgram;
    gl.useProgram=function(program){
      use.call(this,program);
      if(program&&!programs.has(program)){
        const names=new Set();
        if(this.getUniformLocation(program,'sprayDensity')){
          for(let i=0;i<this.getProgramParameter(program,this.ACTIVE_UNIFORMS);i++){
            const item=this.getActiveUniform(program,i);
            if(item.type===this.SAMPLER_3D)names.add(item.name);
          }
        }
        programs.set(program,names.has('sprayDensity')&&names.has('tailDensity')&&names.has('cells'));
      }
      active.set(this,!!program&&programs.get(program));
    };
    for(const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
      const draw=gl[name];
      gl[name]=function(...args){
        if(active.get(this)){
          const [, ,width,height]=this.getParameter(this.VIEWPORT);
          window.volumePixels=width*height;
        }
        return draw.apply(this,args);
      };
    }
  });
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  await page.evaluate(()=>document.fonts.ready);

  for(const jets of [false,true]){
    if(jets){
      await page.locator('#project').click();
      await page.getByRole('button',{name:'Waterjet demo',exact:true}).click();
      await page.locator('#startJets').click();
      assert.equal(await page.textContent('#cameraName'),'Stern view');
    }
    const result=await page.evaluate(jets=>{
      const el=id=>document.getElementById(id);
      const tick=()=>window.trialFrame(window.t+=100);
      tick();
      el('play').click();
      if(!jets)el('quickBow').click();
      if(el('wakeView').getAttribute('aria-pressed')==='true')el('wakeView').click();
      const clock=el('clock').textContent;
      const gl=el('scene').getContext('webgl2');
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
      function gains(bow,stern){
        document.querySelector('[data-id="waves"]').click();
        for(const [key,value] of Object.entries({sprayGain:bow,driveSprayGain:stern})){
          const input=el('set-'+key);
          input.value=value;
          input.dispatchEvent(new Event('input'));
        }
        el('close').click();
      }
      // Always close the options panel before drawing to avoid moving the camera.
      function quality(value){
        el('options').click();
        const field=el('sprayVolume');
        if(value){
          field.value=value;
          field.dispatchEvent(new Event('change'));
        }
        el('close').click();
        return field.value;
      }
      function capture(value){
        if(value)quality(value);
        window.volumePixels=0;
        tick();
        const pixels=new Uint8Array(4*w*h);
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        return {pixels,target:window.volumePixels};
      }
      function changed(a,b,threshold=0){
        let n=0;
        for(let i=0;i<a.pixels.length;i+=4){
          for(let c=0;c<3;c++){
            if(Math.abs(a.pixels[i+c]-b.pixels[i+c])>threshold){n++;break}
          }
        }
        return n;
      }
      const initial=quality();
      gains(jets?0:1,jets?1:0);
      tick(); // Settle camera and planar reflection after switching views.
      const high=capture(),repeat=capture();
      const off=capture('off'),performance=capture('performance'),ultra=capture('ultra');
      const restored=capture('high');
      gains(0,0);
      const dry=capture(),dryOff=capture('off');
      gains(jets?0:1,jets?1:0);
      el('xray').click();el('close').click();
      tick();
      const inspect=capture(),inspectUltra=capture('ultra');
      el('xray').click();
      return {
        initial,pixels:w*h,error:gl.getError(),frozen:clock===el('clock').textContent,
        targets:[off,performance,high,ultra,dry,inspectUltra].map(f=>f.target),
        visible:[performance,high,ultra].map(f=>changed(off,f,2)),
        quality:[changed(performance,high),changed(high,ultra)],
        repeat:changed(high,repeat),restored:changed(high,restored),
        dry:changed(dry,dryOff),inspection:changed(inspect,inspectUltra),
        particles:changed(off,dryOff,2)
      };
    },jets);
    console.log(jets?'Twin jets':'Bow',result);
    assert.deepEqual(errors,[]);
    assert.equal(result.error,0);
    assert.equal(result.initial,'high');
    assert.ok(result.frozen);
    assert.deepEqual(result.targets.map(Boolean),[false,true,true,true,false,false]);
    const [,low,high,ultra]=result.targets;
    assert.ok(low<high&&high<ultra,'Higher quality must ray-march more pixels');
    assert.ok(result.visible.every(n=>n>result.pixels*.0001),'Every volume mode should affect visible spray');
    assert.ok(result.quality.every(n=>n>0),'Quality modes must produce distinct samples');
    assert.equal(result.repeat,0,'Paused density must stay fixed');
    assert.equal(result.restored,0,'Restoring High must reproduce the paused frame');
    assert.equal(result.dry,0,'Both intensity sliders at zero must suppress the volume');
    assert.equal(result.inspection,0,'X-ray must bypass spray');
    assert.ok(result.particles>result.pixels*.0001,'Turning off mist must retain the particle layer');
  }

  await page.locator('#project').click();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Save project',exact:true}).click();
  const bytes=await readFile(await (await pending).path());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(config.env.sprayVolume,'ultra');
  assert.equal(config.env.sprayGain,0);
  assert.equal(config.env.driveSprayGain,1);
  async function load(data,name,quality){
    await page.setInputFiles('#load',{name:'spray.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    await page.locator('#options').click();
    assert.equal(await page.inputValue('#sprayVolume'),quality);
    await page.locator('[data-id="waves"]').click();
    assert.equal(await page.inputValue('#set-sprayGain'),'0');
    assert.equal(await page.inputValue('#set-driveSprayGain'),'1');
    await page.locator('#close').click();
  }
  const name=config.name;
  config.name='Legacy spray';
  delete config.env.sprayVolume;
  files['keel.json']=strToU8(JSON.stringify(config));
  await load(zipSync(files),config.name,'high');
  await load(bytes,name,'ultra');
  assert.deepEqual(errors,[]);
  console.log('Volumetric bow and jet spray, quality, pause, inspection and project persistence passed.');
}finally{await browser.close()}
