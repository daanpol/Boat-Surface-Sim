// CHROME=/path/to/chromium node tests/sandbanks.mjs after building Keel.html.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {strFromU8,strToU8,unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:1140,height:760},deviceScaleFactor:.4});
  page.setDefaultTimeout(90000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
  });
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  const defaults={seabed:'auto',ior:1.339,bankDepth:2.2,clarity:1};
  const saved={seabed:'sand',ior:1.333,bankDepth:3.7,clarity:1.35};
  const settings=()=>page.evaluate(()=>{
    const el=id=>document.getElementById(id);
    document.querySelector('[data-id="waves"]').click();
    const values={seabed:el('seabed').value,ior:+el('set-ior').value,
      bankDepth:+el('set-bankDepth').value,clarity:+el('set-clarity').value};
    el('close').click();
    return values;
  });
  await page.evaluate(async()=>{
    await document.fonts.ready;
    window.trialFrame(1000);
    document.getElementById('play').click();
    const wake=document.getElementById('wakeView');
    if(wake.getAttribute('aria-pressed')==='true')wake.click();
    document.getElementById('restart').click();
  });
  assert.deepEqual(await settings(),defaults);
  const results=await page.evaluate(saved=>{
    const el=id=>document.getElementById(id);
    const waves=()=>document.querySelector('[data-id="waves"]').click();
    const gl=el('scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    let t=1000;
    const step=()=>window.trialFrame(t+=100);
    function view(name){
      el('camera').click();
      [...el('pop').querySelectorAll('button')].find(b=>b.textContent===name).click();
    }
    // Close the editor between changes and readbacks to keep the viewing
    // angle and the apparent width of the scene constant.
    function snapshot(changes){
      if(changes){
        waves();
        for(const [key,value] of Object.entries(changes)){
          const field=el('set-'+key)||el(key);
          if(field.disabled)throw new Error(key+' should be editable');
          if(field.type==='checkbox'){
            if(field.checked!==value)field.click();
            continue;
          }
          field.value=value;
          field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input'));
        }
        el('close').click();
      }
      step();
      const rgba=new Uint8Array(4*w*h);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      return rgba;
    }
    function changed(a,b,threshold=2){
      let n=0;
      for(let i=0;i<a.length;i+=4){
        if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>threshold)n++;
      }
      return n;
    }
    // Measure the sand's contribution relative to open water at the
    // same clarity. Deeper or murkier water should obscure the bed.
    function contrast(a,b){
      let sum=0;
      for(let i=0;i<a.length;i+=4){
        sum+=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);
      }
      return sum/(w*h*3);
    }
    waves();
    el('sandbanks').click();
    const preset={colour:el('waterColor').value,bed:el('seabed').value,
      wave:+el('set-wave').value,wind:+el('set-wind').value};
    el('close').click();
    view('Overhead');
    step();
    const clock=el('clock').textContent;
    const sand=snapshot(),held=snapshot();
    const deep=snapshot({seabed:'deep'}),auto=snapshot({seabed:'auto'});
    // Isolate bottom light from island occlusion and changes in dispersion.
    // Return to the live preset for the subsequent camera and X-ray checks.
    const flat=snapshot({islands:false,wave:0}),open=snapshot({seabed:'deep'});
    const lower=snapshot({seabed:'sand',bankDepth:12});
    const turbid=snapshot({bankDepth:2.2,clarity:.25});
    const turbidDeep=snapshot({seabed:'deep'});
    const restored=snapshot({seabed:'auto',clarity:1,islands:true,wave:preset.wave});
    const tropical=changed(snapshot({waterColor:'tropical'}),snapshot({seabed:'sand'}),0);
    const atlantic=changed(snapshot({waterColor:'atlantic',seabed:'auto'}),snapshot({seabed:'deep'}),0);

    // Test the interface with no bottom, then the sand just below the
    // surface. Raising the underwater lens keeps it above even the shoals.
    view('Orbit camera');
    const ior=changed(snapshot({waterColor:'lagoon',ior:1.3}),snapshot({ior:1.4}),0);
    view('Underwater');
    document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'PageUp',bubbles:true}));
    for(let i=0;i<5;i++)step();
    document.body.dispatchEvent(new KeyboardEvent('keyup',{code:'PageUp',bubbles:true}));
    const submerged=snapshot({ior:1.339});
    const depth=el('cameraDepth').hidden?0:parseFloat(el('cameraDepth').textContent);
    const bottom=snapshot({seabed:'sand'});
    const underwater=changed(submerged,bottom);
    const underwaterHeld=changed(bottom,snapshot(),0);

    el('xray').click();
    el('close').click();
    step();
    // A different physical bed alters the actual waterline. Compare optics
    // only, keeping depth and island geometry identical in the two frames.
    const xray=changed(snapshot({...saved,ior:1.4,clarity:.25}),snapshot(saved),0);
    el('xray').click();
    return {pixels:w*h,error:gl.getError(),frozen:clock===el('clock').textContent,preset,
      bed:changed(sand,deep),held:changed(sand,held,0),auto:changed(sand,auto,0),
      contrast:{normal:contrast(flat,open),lower:contrast(lower,open),turbid:contrast(turbid,turbidDeep)},
      depthChange:changed(flat,lower),clarity:changed(flat,turbid),restored:changed(sand,restored,0),
      tropical,atlantic,ior,depth,underwater,underwaterHeld,xray};
  },saved);
  console.log(results);
  assert.deepEqual(errors,[]);
  assert.equal(results.error,0);
  assert.equal(results.frozen,true);
  assert.deepEqual(results.preset,{colour:'lagoon',bed:'sand',wave:.16,wind:2});
  assert.ok(results.bed>results.pixels*.1,'Sandbanks must be visible from above');
  assert.ok(results.depthChange>results.pixels*.05,'Changing bank depth must affect the water colour');
  assert.ok(results.clarity>results.pixels*.05,'Changing water clarity must affect the view of the sand');
  assert.ok(results.contrast.lower<results.contrast.normal,'Deeper sand must contribute less light');
  assert.ok(results.contrast.turbid<results.contrast.normal,'Turbidity must obscure the bottom');
  assert.equal(results.held,0);
  assert.equal(results.restored,0);
  assert.equal(results.auto,0,'Automatic lagoon should match sand');
  assert.equal(results.tropical,0,'Automatic tropical should match sand');
  assert.equal(results.atlantic,0,'Automatic Atlantic should match deep water');
  assert.ok(results.ior>results.pixels*.01,'IOR must also affect open water');
  assert.ok(results.depth>0&&results.depth<1,'The underwater lens should be just below the surface');
  assert.ok(results.underwater>results.pixels*.01,'Sand should also appear below the surface');
  assert.equal(results.underwaterHeld,0);
  assert.equal(results.xray,0,'Water optics must not affect waterline inspection');
  assert.deepEqual(await settings(),saved);

  await page.locator('#project').click();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Save project',exact:true}).click();
  const bytes=await readFile(await (await pending).path());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  for(const [key,value] of Object.entries(saved)){
    assert.equal(config.env[key],value,key);
    delete config.env[key];
  }
  const upload=data=>page.setInputFiles('#load',{
    name:'sandbanks.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)
  });
  async function load(data,name,expected){
    await upload(data);
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    assert.deepEqual(await settings(),expected);
  }
  config.name='Legacy lagoon';
  files['keel.json']=strToU8(JSON.stringify(config));
  await load(zipSync(files),config.name,defaults);
  await load(bytes,'Aster 12',saved);
  // An invalid optical ratio would feed division by zero into the shader.
  config.env.ior=0;
  files['keel.json']=strToU8(JSON.stringify(config));
  await upload(zipSync(files));
  await page.waitForFunction(()=>document.getElementById('notice').textContent.startsWith('Cannot load project.'),null,{polling:100});
  assert.deepEqual(await settings(),saved,'Reject malformed optics without replacing the active project');
  assert.deepEqual(errors,[]);
  console.log('Sandbanks, clarity, IOR, underwater view, X-ray, pause and saved settings passed.');
} finally {await browser.close()}
