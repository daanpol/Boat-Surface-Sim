// CHROME=/path/to/chromium node tests/spindrift.mjs after building Keel.html.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:1200,height:760},deviceScaleFactor:.4});
  page.setDefaultTimeout(90000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
    // Only skip rasterisation between snapshots. Let the fixed simulation
    // steps generate droplets naturally at the actual storm settings.
    const gl=WebGL2RenderingContext.prototype;
    for(const key of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
      const draw=gl[key];
      gl[key]=function(...args){
        if(!window.fastForward||this.canvas.id!=='scene')return draw.apply(this,args);
      };
    }
  });
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  const stats=await page.evaluate(()=>{
    let time=1000;
    const frame=()=>window.trialFrame(time+=100);
    const el=sel=>document.querySelector(sel);
    const waves=()=>el('[data-id="waves"]').click();
    const preset=name=>[...document.querySelectorAll('#editor .seg button')].find(b=>b.textContent===name).click();
    const set=(key,value)=>{
      const input=el('#set-'+key);
      input.value=String(value);input.dispatchEvent(new Event('input'));
    };
    frame();
    if(el('#wakeView').getAttribute('aria-pressed')==='true')el('#wakeView').click();
    waves();
    const gain=el('#set-crestSprayGain');
    const range=[gain.min,gain.value,gain.max].map(Number);
    preset('Storm');
    set('sprayGain',0);set('driveSprayGain',0);
    el('#close').click();
    el('#restart').click();
    // A wide orbit at rest keeps the hull in the middle half of the frame.
    el('#scene').dispatchEvent(new WheelEvent('wheel',{deltaY:400}));
    window.fastForward=true;
    for(let i=0;i<30;i++)frame();
    window.fastForward=false;
    el('#play').click();
    frame();
    const pausedAt=el('#clock').textContent;
    const gl=el('#scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    function snapshot(value){
      waves();set('crestSprayGain',value);
      if(el('#out-crestSprayGain').textContent!==value*100+'%')throw Error('Incorrect spray percentage');
      el('#close').click();
      frame();
      const rgba=new Uint8Array(4*w*h);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      return rgba;
    }
    function compare(a,b){
      let changed=0,brighter=0,outer=0,light=0;
      for(let i=0;i<a.length;i+=4){
        const dr=b[i]-a[i],dg=b[i+1]-a[i+1],db=b[i+2]-a[i+2];
        if(dr||dg||db)changed++;
        const gain=(dr+2*dg+db)/4;
        if(gain<=3)continue;
        light+=gain;brighter++;
        const x=i/4%w;
        if(x<w*.25||x>w*.75)outer++;
      }
      return {changed,brighter,outer,light};
    }
    const off=snapshot(0),normal=snapshot(1),strong=snapshot(2),restored=snapshot(0);
    const frozen=el('#clock').textContent===pausedAt;
    el('#xray').click();
    const xray=compare(snapshot(0),snapshot(2));
    el('#xray').click();
    // Keep the high sea state and remove only the wind.
    waves();set('wind',0);el('#close').click();
    frame();
    // A plunging wave can eject droplets even without wind. Switch
    // breaking off to isolate the separate wind-stripping emitter.
    const impact=compare(snapshot(0),snapshot(2));
    waves();set('breaking',0);el('#close').click();
    frame();
    const calm=compare(snapshot(0),snapshot(2));
    waves();set('breaking',1);preset('Flat');el('#close').click();
    el('#restart').click();
    frame(); // Resolve the camera cut after reset before recording the baseline.
    const flat=compare(snapshot(0),snapshot(2));
    return {range,pixels:w*h,frozen,normal:compare(off,normal),strong:compare(off,strong),
      restored:compare(off,restored).changed,xray:xray.changed,impact:impact.changed,calm:calm.changed,
      flat:flat.changed,error:gl.getError()};
  });
  console.log(stats);
  assert.deepEqual(errors,[]);
  assert.equal(stats.error,0);
  assert.deepEqual(stats.range,[0,1,2]);
  assert.ok(stats.frozen,'Changing gain must not advance the paused trial');
  assert.ok(stats.normal.brighter>stats.pixels*.0001,'Storm spray must be visible at 100%');
  assert.ok(stats.strong.light>stats.normal.light,'200% should increase spray brightness or extent');
  assert.ok(stats.strong.outer>5,'Spray must appear on wave crests away from the hull');
  assert.equal(stats.restored,0,'Restoring the slider should recover the same paused image');
  assert.equal(stats.xray,0,'Spray must stay hidden in X-ray');
  assert.ok(stats.impact>0&&stats.impact<stats.strong.changed,'An impact ejects water in still air without wind-blown streaks');
  assert.equal(stats.calm,0,'Nonbreaking high waves without wind must have no spindrift');
  assert.equal(stats.flat,0,'Flat water with a fresh reset must have no wind-blown spray');
} finally {await browser.close()}
