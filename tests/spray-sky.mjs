// Run with CHROME=/path/to/chromium after building Keel.html.
// Measure spray only where the underlying depth is sky, with the
// unmodified display transform and a fog bank opaque at the horizon.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const {page,errors}=await waterProbe(browser);
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,source=gl.shaderSource,draw=gl.drawArrays;
    gl.shaderSource=function(shader,code){
      if(code.includes('vec3 aerial(') && code.includes('sprayEnabled')){
        code=code.replace('void main(){','uniform bool skyProbe;\nvoid main(){');
        const i=code.lastIndexOf('}');
        code=code.slice(0,i)+`
          if(skyProbe)gl_FragColor=vec4(vec3(step(1.,texture2D(sceneDepth,tex).r)),1.);
        `+code.slice(i);
      }
      return source.call(this,shader,code);
    };
    gl.drawArrays=function(...args){
      if(args[2]===3){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const probe=this.getUniformLocation(program,'skyProbe');
        if(probe){
          this.uniform1i(probe,Number(window.mask));
          const key=window.omit&&this.getUniformLocation(program,window.omit);
          if(key){
            const saved=this.getUniform(program,key);
            this.uniform1i(key,0);
            try{return draw.apply(this,args)}
            finally{this.uniform1i(key,+saved)}
          }
        }
      }
      return draw.apply(this,args);
    };
  });
  await page.goto(new URL('../Keel.html#atlantic',import.meta.url).href);
  await page.evaluate(()=>{
    document.querySelector('#project').click();
    [...document.querySelectorAll('#pop button')].find(e=>e.textContent==='Waterjet demo').click();
    document.querySelector('#startJets').click();
    window.trialFrame(window.t+=100);
    document.querySelector('#play').click();
    document.querySelector('[data-id="light"]').click();
    const fog=document.querySelector('#set-fog');
    fog.value='.78';fog.dispatchEvent(new Event('input'));
    document.querySelector('#close').click();
  });
  // Put the stern camera just above the waterline.
  await page.mouse.move(604,360);
  await page.mouse.down();
  await page.mouse.move(604,318);
  await page.mouse.up();
  const result=await page.evaluate(()=>{
    const gl=document.querySelector('#scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    function frame(mask=false,omit=null){
      window.mask=mask;
      window.omit=omit;
      window.trialFrame(window.t+=100);
      const data=new Uint8Array(4*w*h);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data);
      return data;
    }
    const sky=frame(true),normal=frame(),noMist=frame(false,'sprayEnabled');
    const noDrops=frame(false,'dropsEnabled'),repeat=frame();
    const result={sky:0,mist:0,drops:0,unstable:0,error:gl.getError()};
    for(let i=0;i<normal.length;i+=4){
      if(sky[i]!==255)continue;
      result.sky++;
      const delta=other=>Math.max(...[0,1,2].map(c=>Math.abs(normal[i+c]-other[i+c])));
      if(delta(noMist)>2)result.mist++;
      if(delta(noDrops)>2)result.drops++;
      if(delta(repeat)>0)result.unstable++;
    }
    return result;
  });
  console.log('Spray over sky in fog',result);
  assert.deepEqual(errors,[]);
  assert.equal(result.error,0);
  assert.ok(result.sky>5000,'No sky in test camera');
  assert.equal(result.unstable,0);
  assert.ok(result.mist>30,'Horizon fog erased nearby volumetric mist');
  assert.ok(result.drops>30,'Horizon fog erased nearby drops and liquid sheets');
}finally{await browser.close()}
