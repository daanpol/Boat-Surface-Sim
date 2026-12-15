// Run with CHROME=/path/to/chromium node tests/illumination.mjs after building.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {strFromU8,strToU8,unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:1140,height:760},deviceScaleFactor:.5});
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
    window.t=1000;
    // Generate a silhouette mask with one extra frame. The main scene may
    // render to a floating-point target before display. Suppress lit hull
    // draws only at full resolution, keeping the smaller reflection and
    // refraction targets, shadow maps and postprocessing intact.
    const gl=WebGL2RenderingContext.prototype;
    for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
      const draw=gl[key];
      gl[key]=function(...args){
        if(window.maskFrame&&this.canvas.id==='scene'){
          const program=this.getParameter(this.CURRENT_PROGRAM);
          if(this.getUniformLocation(program,'hullVolume')){
            const [, ,width,height]=this.getParameter(this.VIEWPORT);
            if(width===this.drawingBufferWidth&&height===this.drawingBufferHeight)return;
          }
        }
        return draw.apply(this,args);
      };
    }
  });
  const click=selector=>page.evaluate(sel=>document.querySelector(sel).click(),selector);
  const panel=name=>click('[data-id="'+name+'"]');
  const set=(key,v)=>page.fill('#set-'+key,String(v));
  const check=async(key,value)=>{
    const input=page.locator('#set-'+key);
    const actual=await input.evaluate(e=>[Number(e.min),Number(e.value),Number(e.max)]);
    assert.deepEqual(actual,[0,value,2],key);
  };
  const frame=(mask=false)=>page.evaluate(mask=>{
    window.maskFrame=mask;
    window.trialFrame(window.t+=100);
    window.maskFrame=false;
    const gl=document.querySelector('#scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    const pixels=new Uint8Array(4*w*h);
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    const brightness=new Uint8Array(w*h);
    for(let i=0,j=0;i<brightness.length;i++,j+=4)
      brightness[i]=(3*pixels[j]+6*pixels[j+1]+pixels[j+2])/10;
    return Array.from(brightness);
  },mask);

  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  await frame();
  await click('#play');
  const time=await page.textContent('#clock');
  if(await page.getAttribute('#wakeView','aria-pressed')==='true')await click('#wakeView');
  await panel('light');
  await check('ao',1);await check('gi',1);
  await page.getByRole('button',{name:'Day',exact:true}).click();
  await page.selectOption('#formation','clear');
  // Keep the editor open for every comparison to preserve framing.
  await frame();
  const normal=await frame(),background=await frame(true);
  const mask=[];
  for(let i=0;i<normal.length;i++)if(Math.abs(normal[i]-background[i])>12)mask.push(i);
  assert.ok(mask.length>normal.length*.01,'Expected a visible PBR boat silhouette');
  await set('ao',0);const noAO=await frame();
  await set('ao',1);await set('gi',0);const noGI=await frame();
  await set('gi',1);const restored=await frame();
  const darker=mask.filter(i=>normal[i]+1<noAO[i]).length;
  const brighter=mask.filter(i=>normal[i]>noGI[i]+1).length;
  const unstable=mask.filter(i=>Math.abs(normal[i]-restored[i])>1).length;
  console.log({boatPixels:mask.length,darkerWithAO:darker,brighterWithGI:brighter,unstable});
  assert.ok(unstable<mask.length*.001,'Restoring both lighting settings must reproduce the paused frame');
  assert.ok(darker>mask.length*.005,'Ambient occlusion should darken some visible boat surfaces');
  assert.ok(brighter>mask.length*.005,'Indirect illumination should brighten some visible boat surfaces');
  assert.equal(await page.textContent('#clock'),time);

  const saved={ao:.5,gi:1.5,reach:1.8};
  await set('ao',saved.ao);await set('gi',saved.gi);
  await panel('waves');await check('reach',1);await set('reach',saved.reach);
  await click('#project');
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Save project',exact:true}).click();
  const bytes=await readFile(await (await pending).path());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  for(const [key,value] of Object.entries(saved)){
    assert.equal(config.env[key],value,key);
    delete config.env[key];
  }
  const load=async(data,name,expected)=>{
    await page.setInputFiles('#load',{name:'test.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    await panel('light');await check('ao',expected.ao);await check('gi',expected.gi);
    await panel('waves');await check('reach',expected.reach);
  };
  config.name='Legacy lighting';
  files['keel.json']=strToU8(JSON.stringify(config));
  await load(zipSync(files),config.name,{ao:1,gi:1,reach:1});
  await load(bytes,'Aster 12',saved);
  assert.deepEqual(errors,[]);
  console.log('Boat occlusion, indirect lighting, distant-wave settings and project compatibility passed.');
} finally {
  await browser.close();
}
