// Isolate actual distant fragments using a separate false-colour readback.
// Never change shader calculations on the normal or enhanced frames.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage({viewport:{width:1180,height:770},deviceScaleFactor:.52});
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
    window.t=1000;
    const gl=WebGL2RenderingContext.prototype,source=gl.shaderSource,draw=gl.drawElements;
    gl.shaderSource=function(shader,code){
      if(code.includes('vec4 resolveSwell(')){
        code=code.replace('void main(){','uniform float rangeTest;\nvoid main(){');
        const i=code.lastIndexOf('}');
        code=code.slice(0,i)+`
          if(rangeTest>.5){
            gl_FragColor=(dist>=120.&&dist<260.)?vec4(1.,0.,1.,1.):
             (dist>=260.&&dist<620.)?vec4(0.,1.,0.,1.):vec4(0.,0.,0.,1.);
          }
        `+code.slice(i);
      }
      return source.call(this,shader,code);
    };
    const arrays=gl.drawArrays;
    gl.drawArrays=function(...args){
      // Keep diagnostic mask values exact through the final atmospheric
      // composite. The measured frames still include the full fog pass.
      if(args[2]===3){
        const loc=this.getUniformLocation(this.getParameter(this.CURRENT_PROGRAM),'airEnabled');
        if(loc)this.uniform1i(loc,window.mask?0:1);
      }
      return arrays.apply(this,args);
    };
    gl.drawElements=function(...args){
      // Only the instrumented ocean shader exposes rangeTest.
      if(this.canvas.id==='scene'&&args[1]>=100000){
        const loc=this.getUniformLocation(this.getParameter(this.CURRENT_PROGRAM),'rangeTest');
        if(loc)this.uniform1f(loc,window.mask?1:0);
      }
      return draw.apply(this,args);
    };
  });
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  await page.evaluate(()=>{
    window.trialFrame(window.t+=100);
    document.querySelector('#play').click();
    document.querySelector('#wakeView').click();
    document.querySelector('[data-id="waves"]').click();
    const group=document.querySelectorAll('#editor .seg button');
    [...group].find(b=>b.textContent==='Swell').click();
    // Keep an unobstructed deep-water horizon while changing the palette.
    document.querySelector('#seabed').value='deep';
    document.querySelector('#seabed').dispatchEvent(new Event('change'));
    document.querySelector('#waterColor').value='lagoon';
    document.querySelector('#waterColor').dispatchEvent(new Event('change'));
    document.querySelector('#close').click();
  });
  const result=await page.evaluate(()=>{
    const gl=document.querySelector('#scene').getContext('webgl2');
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    function frame(reach,mask=false){
      // A diagnostic distance mask encodes exact RGB identifiers. Bypass
      // the display curve for this one readback, retaining AgX for the
      // measured before, after and restored ocean images.
      if(window.mask!==mask){
        document.querySelector('[data-id="light"]').click();
        const curve=document.querySelector('#toneMap');
        curve.value=mask?'off':'agx';curve.dispatchEvent(new Event('change'));
        document.querySelector('#close').click();
      }
      window.mask=mask;
      document.querySelector('[data-id="waves"]').click();
      const f=document.querySelector('#set-reach');
      f.value=reach;f.dispatchEvent(new Event('input'));
      document.querySelector('#close').click();
      window.trialFrame(window.t+=100);
      const rgba=new Uint8Array(4*w*h);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      return rgba;
    }
    const before=frame(0),after=frame(1),map=frame(1,true),restored=frame(0);
    const bands=Array.from({length:2},()=>({pixels:0,changed:0,unstable:0,oldGradient:0,newGradient:0}));
    for(let i=4;i<map.length;i+=4){
      const b=map[i]>248&&map[i+1]<6&&map[i+2]>248?bands[0]:
        map[i+1]>248&&map[i]<6&&map[i+2]<6?bands[1]:null;
      if(!b)continue;
      b.pixels++;
      if(Math.abs(before[i+1]-after[i+1])>3)b.changed++;
      if(Math.abs(before[i+1]-restored[i+1])>1)b.unstable++;
      if(map[i-3]===map[i+1]) {
        b.oldGradient+=Math.abs(before[i+1]-before[i-3]);
        b.newGradient+=Math.abs(after[i+1]-after[i-3]);
      }
    }
    return bands;
  });
  console.log(result);
  assert.deepEqual(errors,[]);
  for(const band of result){
    assert.ok(band.pixels>120);
    assert.ok(band.changed>.10*band.pixels);
    assert.ok(band.newGradient>1.1*band.oldGradient,'More resolved wave contrast in each distance band');
    assert.equal(band.unstable,0);
  }
} finally {await browser.close()}
