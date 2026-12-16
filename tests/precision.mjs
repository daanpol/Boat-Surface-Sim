// Exercise the lower-precision paths without relying on a particular GPU.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  for(const bits of [16,8]){
    const page=await browser.newPage({viewport:{width:980,height:700},deviceScaleFactor:.3});
    page.setDefaultTimeout(90000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    await page.addInitScript(bits=>{
      const gl=WebGL2RenderingContext.prototype,extension=gl.getExtension,draw=gl.drawElements;
      const hidden=new Set(['EXT_float_blend']);
      if(bits===8){hidden.add('EXT_color_buffer_float');hidden.add('EXT_color_buffer_half_float')}
      gl.getExtension=function(k){return hidden.has(k)?null:extension.call(this,k)};
      const request=window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame=fn=>{
        if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
          window.frame=fn;return 0;
        }
        return request(fn);
      };
      gl.drawElements=function(...args){
        // Identify the ocean pass by its shader, independently of mesh density.
        if(this.canvas.id==='scene'&&args[1]>=100000&&
          this.getUniformLocation(this.getParameter(this.CURRENT_PROGRAM),'microGain'))
          window.bits=this.getFramebufferAttachmentParameter(this.DRAW_FRAMEBUFFER,this.COLOR_ATTACHMENT0,
            this.FRAMEBUFFER_ATTACHMENT_RED_SIZE);
        return draw.apply(this,args);
      };
      window.hasHalf=!!document.createElement('canvas').getContext('webgl2').getExtension('EXT_color_buffer_float');
    },bits);
    await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
    const r=await page.evaluate(()=>{
      window.frame(1000);
      document.querySelector('#options').click();
      window.frame(1033);window.frame(1066);
      const gl=document.querySelector('#scene').getContext('webgl2');
      const p=new Uint8Array(4*gl.drawingBufferWidth*gl.drawingBufferHeight);
      gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,p);
      return {bits:window.bits,label:document.querySelector('#colourPrecision').textContent,
        error:gl.getError(),hasHalf:window.hasHalf,visible:p.filter((v,i)=>i%4===1&&v>24).length/(p.length/4)};
    });
    console.log(r);
    assert.deepEqual(errors,[]);
    assert.equal(r.error,0);
    if(bits===8||r.hasHalf)assert.equal(r.bits,bits);
    assert.ok(r.label.includes('RGBA'+r.bits));
    assert.ok(r.visible>.50);
    await page.close();
  }
} finally {await browser.close()}
