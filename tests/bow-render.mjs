// Count the instanced two-triangle quads submitted to WebGL for airborne spray.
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
  window.t=1000;window.particles=0;
  // Skip rasterization only for intermediate simulation frames.
  const ogl=WebGL2RenderingContext.prototype;
  for(const name of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
    const fn=ogl[name];
    ogl[name]=function(...args){
      if(name==='drawElementsInstanced'&&args[1]===6)window.particles=Math.max(window.particles,args[4]);
      if(!window.skipRaster)return fn.apply(this,args);
    };
  }
});
const snap=async(name,steps=1)=>{
  const data=await page.evaluate(n=>{
    window.skipRaster=true;
    for(let i=1;i<n;i++)window.mainTick(window.t+=100);
    window.skipRaster=false;window.particles=0;
    window.mainTick(window.t+=100);
    return [document.querySelector('#clock').textContent,document.querySelector('#knots').textContent,window.particles]
  },steps);
  console.log(name,data);
  if(['idle','inspection','reset'].includes(name))assert.equal(data[2],0);
  else assert.ok(data[2]>50&&data[2]<=3072);
  return data[2];
};
try{
 await page.goto(new URL('../Keel.html',import.meta.url).href);
 await page.evaluate(()=>{window.mainTick(window.t+=100);document.querySelector('#restart').click();document.querySelector('[data-id="waves"]').click()});
 await snap('idle');
 await page.evaluate(()=>{document.querySelector('#close').click()});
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
 assert.deepEqual(errors,[]);
}finally {await b.close()}
