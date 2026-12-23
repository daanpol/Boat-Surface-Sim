// Distinguish liquid, fine droplets, breaking sheets and persistent airborne mist.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const b=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const page=await b.newPage({viewport:{width:1180,height:760},deviceScaleFactor:.35});
let errors=[];page.setDefaultTimeout(90000);
page.on('console',m=>{if(m.type()==='error')errors.push(m.text());console.log(m.type(),m.text().slice(0,1600))});page.on('pageerror',e=>{errors.push(e.message);console.log('Error',e.message,e.stack?.slice(0,600))});
await page.addInitScript(()=>{
  const req=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=fn=>{
    if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){window.mainTick=fn;return 0}
    return req(fn);
  };
  window.t=1000;
  // Skip rasterization only for intermediate simulation frames.
  const ogl=WebGL2RenderingContext.prototype;
  for(const name of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
    const fn=ogl[name];
    ogl[name]=function(...args){
      if(window.skipRaster)return;
      if(name==='drawElementsInstanced'&&args[4]>0&&window.sprayDraws){
        const p=this.getParameter(this.CURRENT_PROGRAM),has=key=>this.getAttribLocation(p,key)>=0;
        const quads=args[1]/6;
        const layer=has('aerosol')?'mist':has('parcel')?'sheets':
          has('originSize')&&has('release')?(quads===1?'liquid':'fines'):null;
        if(layer){
          const counts=window.sprayDraws;
          counts[layer]=Math.max(counts[layer],args[4]);
          if(layer==='fines')counts.copies=quads;
          // Keep the underlying sheet (first quad) when isolating beads.
          if(layer==='sheets'&&window.omit==='beads')args[1]=6;
          if(layer==='fines'&&window.omit==='fines')return;
        }
      }
      return fn.apply(this,args);
    };
  }
});
const snap=async(name,steps=1)=>{
  const data=await page.evaluate(n=>{
    window.skipRaster=true;
    for(let i=1;i<n;i++)window.mainTick(window.t+=100);
    window.skipRaster=false;
    window.sprayDraws={liquid:0,fines:0,copies:0,sheets:0,mist:0};
    window.mainTick(window.t+=100);
    return [document.querySelector('#clock').textContent,document.querySelector('#knots').textContent,window.sprayDraws]
  },steps);
  console.log(name,data);
  const {liquid,fines,copies,sheets,mist}=data[2];
  if(['idle','inspection','reset','hidden drives','coasting'].includes(name)){
    assert.equal(liquid+fines+sheets,0);
    // The jets are off, but windborne aerosol persists after the last drops land.
    if(name==='coasting')assert.ok(mist>0);
    else assert.equal(mist,0);
  }else{
    assert.ok(liquid>50&&liquid<=3072);
    assert.equal(fines,liquid);
    assert.equal(copies,16);
  }
  return liquid;
};
try{
 await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
 await page.evaluate(()=>{window.mainTick(window.t+=100);document.querySelector('#restart').click();document.querySelector('[data-id="waves"]').click()});
 await snap('idle');
 await page.evaluate(()=>{
   for(const id of ['driveSprayGain','crestSprayGain']){
     const gain=document.querySelector('#set-'+id);
     gain.value=0;gain.dispatchEvent(new Event('input'));
   }
   document.querySelector('#close').click();
 });
 await page.keyboard.down('w');
 await snap('cruise',87);
 await page.evaluate(()=>{document.querySelector('[data-id="waves"]').click();
 for(const [key,val] of [['wave',1.25],['direction',166],['choppiness',.93]]){
   const f=document.querySelector('#set-'+key);f.value=val;f.dispatchEvent(new Event('input'));
 }
 document.querySelector('#close').click()});
 await snap('impact',25);
 await page.evaluate(()=>{document.querySelector('#camera').click();[...document.querySelectorAll('#pop button')].find(e=>e.textContent==='Starboard view').click()});
 const sailing=await snap('along',15);
 await page.keyboard.up('w');
 await page.keyboard.press('Space');
 assert.equal(await snap('paused'),sailing);
 await page.keyboard.press('v');
 await snap('inspection');
 await page.keyboard.press('v');
 assert.equal(await snap('resumed view'),sailing);
 await page.keyboard.press('r');
 await snap('reset');
 // Isolate each emitter so an unrelated instanced draw cannot pass this test.
 const spray=async(bow,drive)=>page.evaluate(([bow,drive])=>{
   document.querySelector('[data-id="waves"]').click();
   for(const [key,value] of [['sprayGain',bow],['driveSprayGain',drive]]){
     const f=document.querySelector('#set-'+key);f.value=value;f.dispatchEvent(new Event('input'));
   }
   document.querySelector('#close').click();
 },[bow,drive]);
 await spray(0,1);
 await page.keyboard.press('Space');await page.keyboard.down('w');
 await snap('sterndrives',38);await page.keyboard.up('w');
 await page.locator('#project').click();
 await page.getByRole('button',{name:'Waterjet demo',exact:true}).click();
 await page.locator('#startJets').click();
 assert.equal(await page.locator('#cameraName').textContent(),'Stern view');
 await page.keyboard.press('Space');
 await spray(0,1);
 const jets=await snap('twin jets');
 assert.ok(jets>900);
 await spray(0,0);await snap('hidden drives');
 await spray(0,2);assert.equal(await snap('restored jets'),jets);
 await page.keyboard.press('Space');await page.keyboard.press('b');
 await snap('bucket',20);
 await page.keyboard.press('n');await snap('coasting',42);
 // Check the final image too. A missing shader branch or an opaque mist
 // pass could hide whole families of droplets despite correct draw counts.
 await page.goto(new URL('../Keel.html?detail#spray',import.meta.url).href);
 await snap('race',6);
 await page.keyboard.press('Space');
 const detail=await page.evaluate(()=>{
   const gl=document.querySelector('#scene').getContext('webgl2');
   const {drawingBufferWidth:w,drawingBufferHeight:h}=gl;
   function frame(omit=null){
     window.omit=omit;
     window.mainTick(window.t+=100);
     const pixels=new Uint8Array(w*h*4);
     gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
     return pixels;
   }
   frame();
   const full=frame();
   function changed(other){
     let count=0;
     for(let i=0;i<full.length;i+=4){
       if(Math.max(Math.abs(full[i]-other[i]),Math.abs(full[i+1]-other[i+1]),Math.abs(full[i+2]-other[i+2]))>2)count++;
     }
     return count;
   }
   return {fines:changed(frame('fines')),beads:changed(frame('beads')),drift:changed(frame()),error:gl.getError()};
 });
 console.log('Visible droplets',detail);
 assert.equal(detail.error,0);
 assert.equal(detail.drift,0);
 assert.ok(detail.fines>100&&detail.beads>100);
 assert.deepEqual(errors,[]);
}finally {await b.close()}
