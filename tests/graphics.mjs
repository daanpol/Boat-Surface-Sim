// CHROME=/path/to/chromium node tests/graphics.mjs after building Keel.html
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const {page,errors,click}=await waterProbe(browser);
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  await page.evaluate(()=>{
    // Measure the actual scene attachment. The default framebuffer can be
    // single sampled at full resolution while the scene uses MSAA or FSR.
    const gl=document.getElementById('scene').getContext('webgl2');
    const draw=gl.drawElements;
    gl.drawElements=function(mode,count,...rest){
      if(mode===gl.TRIANGLES&&count>=100000){
        const program=gl.getParameter(gl.CURRENT_PROGRAM);
        if(gl.getUniformLocation(program,'responseRect')){
          const matrix=gl.getUniform(program,gl.getUniformLocation(program,'projectionMatrix'));
          window.sceneDraw={
            projection:[matrix[8],matrix[9]],samples:gl.getParameter(gl.SAMPLES),
            shadowMap:!!gl.getUniformLocation(program,'directionalShadowMap[0]'),
            cloudMask:!!gl.getUniformLocation(program,'sunMask'),
            size:Array.from(gl.getParameter(gl.VIEWPORT)).slice(2)
          };
        }
      }
      return draw.call(this,mode,count,...rest);
    };
    const frames=new Map();
    window.measureFrame=(key,compare)=>{
      window.sceneDraw=null;
      window.trialFrame(window.t+=1000/30);
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
      const data=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
      const ref=frames.get(compare);
      let total=0,changed=0;
      for(let i=0;i<data.length;i+=4){
        total+=data[i+1];
        if(ref&&Math.max(Math.abs(ref[i]-data[i]),Math.abs(ref[i+1]-data[i+1]),
          Math.abs(ref[i+2]-data[i+2]))>2)changed++;
      }
      if(key)frames.set(key,data);
      return {...window.sceneDraw,output:[w,h],mean:total/(w*h),changed,error:gl.getError()};
    };
  });
  async function frame(key,compare){
    const r=await page.evaluate(([k,c])=>window.measureFrame(k,c),[key,compare]);
    assert.deepEqual(errors,[]);
    assert.equal(r.error,0,'WebGL error at '+key);
    assert.ok(r.size,'Missing ocean draw at '+key);
    assert.ok(r.mean>35&&r.mean<245,'Missing or blown-out colour at '+key);
    return r;
  }
  const option=(name,value)=>page.selectOption('#'+name,value);
  const aa=mode=>option('antiAliasing',mode);
  const first=await frame('start');
  await click('#options');
  assert.equal(await page.inputValue('#antiAliasing'),'taa');
  assert.equal(await page.inputValue('#rayShadows'),'medium');
  assert.equal(await page.inputValue('#waterReflections'),'medium');
  assert.equal(await page.isChecked('#waterShadows'),false);
  assert.ok(!first.shadowMap&&!first.cloudMask,'Disabled water still samples shadows');
  assert.equal(await page.inputValue('#upscaler'),'native');

  // Hold the panel and camera mode fixed while checking subpixel jitter.
  await frame();
  const a=await frame('a'),b=await frame('b','a');
  assert.notDeepEqual(a.projection,b.projection,'TAA must jitter the scene projection');
  assert.ok(b.changed>0);
  await click('#play');
  const paused=await frame('paused'),held=await frame('held','paused');
  assert.deepEqual(held.projection,paused.projection);
  assert.equal(held.changed,0,'Paused TAA shimmered');
  const clock=await page.textContent('#clock');

  await aa('off');
  await option('rayShadows','off');
  assert.equal(await page.inputValue('#waterReflections'),'medium');
  const baseline=await frame('off');
  assert.equal(baseline.samples,0);
  assert.deepEqual(baseline.size,first.output);
  assert.deepEqual(baseline.projection,paused.projection,'Paused TAA left a projection offset');
  // With both sun tracing and water shadows disabled the hull still reflects.
  await option('waterReflections','off');
  await frame('planar');
  await option('waterReflections','high');
  const changes={reflections:(await frame('traced','planar')).changed};
  assert.ok(changes.reflections>0,'Water rays had no visible effect on the paused sea');
  await option('waterReflections','medium');
  assert.equal((await frame(null,'off')).changed,0,'Medium reflections failed to restore the image');
  for(const mode of ['edge','fxaa','smaa']){
    await aa(mode);
    if(mode==='smaa')await frame(); // allow the two embedded lookups to decode
    const r=await frame(mode,'off');
    assert.equal(r.samples,0);
    assert.ok(r.changed>10,mode+' had no visible effect');
    assert.ok(Math.abs(r.mean-baseline.mean)<8,mode+' changed the display transfer');
    changes[mode]=r.changed;
  }
  assert.ok((await frame(null,'fxaa')).changed>10,'SMAA did not switch from the loading fallback');
  const supported=await page.locator('#antiAliasing option').evaluateAll(options=>
    options.filter(o=>!o.disabled&&/^msaa\d+$/.test(o.value)).map(o=>o.value));
  for(const mode of supported){
    await aa(mode);
    const r=await frame(mode,'off');
    assert.equal(r.samples,Number(mode.slice(4)),mode+' sample count');
    assert.ok(r.changed>0,mode+' left the image untouched');
    changes[mode]=r.changed;
  }
  await aa('off');
  const restored=await frame('restored','off');
  assert.equal(restored.samples,0);
  assert.equal(restored.changed,0,'Leaving spatial or multisample AA changed the paused image');

  const sizes={native:baseline.size};
  for(const [mode,scale] of [['ultra',1.3],['quality',1.5],['balanced',1.7],['performance',2]]){
    await option('upscaler',mode);
    const r=await frame(mode,'off');
    assert.deepEqual(r.output,baseline.output,'The output resolution must remain unchanged');
    assert.ok(r.size.every((v,i)=>Math.abs(v-baseline.size[i]/scale)<=2),mode+' render dimensions');
    assert.ok(r.changed>10,mode+' failed to reconstruct');
    sizes[mode]=r.size;
  }
  const slider=page.locator('#set-fsrSharpness');
  await slider.fill('0');await frame('soft');
  await slider.fill('1');
  changes.sharpen=(await frame('sharp','soft')).changed;
  assert.ok(changes.sharpen>10,'Sharpening has no visible effect');
  await option('upscaler','native');
  assert.equal((await frame(null,'off')).changed,0,'Native resolution did not restore the image');

  for(const quality of ['medium','high']){
    await option('rayShadows',quality);
    changes[quality]=(await frame(quality,'off')).changed;
    assert.ok(changes[quality]>0,quality+' shadows absent');
  }
  assert.equal((await frame(null,'high')).changed,0,'Shadows changed while paused');
  await click('#waterShadows');
  const shadowed=await frame('water','high');
  assert.ok(shadowed.shadowMap&&shadowed.cloudMask,'Missing water shadow samplers');
  assert.ok(shadowed.changed>0,'Water shadow switch had no effect');
  await click('#waterShadows');
  assert.equal((await frame(null,'high')).changed,0,'Turning water shadows off changed the original image');
  await click('#waterShadows');
  assert.equal(await page.inputValue('#waterReflections'),'medium');
  await option('waterReflections','off');
  assert.equal(await page.isChecked('#waterShadows'),true);
  assert.equal(await page.inputValue('#rayShadows'),'high');
  await click('#graphicsReset');
  assert.equal(await page.inputValue('#waterReflections'),'medium');
  assert.equal(await page.isChecked('#waterShadows'),false);
  const defaults=await frame();
  assert.ok(!defaults.shadowMap&&!defaults.cloudMask);
  assert.equal(await page.textContent('#clock'),clock);
  await aa('taa');await option('upscaler','quality');
  await click('#close');await click('#play');
  await frame();await frame();
  await click('#flyby');await frame('cut');await frame();
  await click('#restart');await frame('reset');
  console.log({sizes,changes,jitter:[a.projection,b.projection],supported});
  console.log('Spatial, temporal and multisample AA, FSR, shadows, pause, cut and reset passed.');
}finally{await browser.close()}
