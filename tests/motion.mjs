// Run with CHROME=/path/to/chromium node tests/motion.mjs after building.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {strFromU8,strToU8,unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:1140,height:760},deviceScaleFactor:.45});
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
    const gl=WebGL2RenderingContext.prototype;
    for(const key of ['drawArrays','drawElements']){
      const draw=gl[key];
      gl[key]=function(...args){
        const result=window.capture;
        if(!result||this.canvas.id!=='scene')return draw.apply(this,args);
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const uniform=name=>this.getUniformLocation(program,name);
        // Inspect the actual colour attachment while the ocean is drawn.
        // Checking extensions or shader precision alone cannot prove its format.
        if(uniform('responseMap')&&this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)){
          const read=p=>this.getFramebufferAttachmentParameter(this.DRAW_FRAMEBUFFER,this.COLOR_ATTACHMENT0,p);
          result.bits=['RED','GREEN','BLUE','ALPHA'].map(k=>read(this['FRAMEBUFFER_ATTACHMENT_'+k+'_SIZE']));
          result.floating=read(this.FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE)===this.FLOAT;
          const ext=this.getSupportedExtensions();
          result.fp32=['EXT_color_buffer_float','EXT_float_blend'].every(name=>ext.includes(name));
        }
        const scale=uniform('shutterScale');
        if(!scale)return draw.apply(this,args);
        result.scale=this.getUniform(program,scale);
        if(!result.compare||!result.scale)return draw.apply(this,args);

        // Render the same input twice, first with just the shutter closed.
        // No physics, camera, textures, particle data or timing can change
        // between the two readbacks. Leave the normal output on the screen.
        const w=this.drawingBufferWidth,h=this.drawingBufferHeight;
        const read=()=>{
          draw.apply(this,args);
          const pixels=new Uint8Array(4*w*h);
          this.readPixels(0,0,w,h,this.RGBA,this.UNSIGNED_BYTE,pixels);
          return pixels;
        };
        this.uniform1f(scale,0);
        const sharp=read();
        this.uniform1f(scale,result.scale);
        const blurred=read();
        result.pixels=w*h;result.changed=0;
        for(let i=0;i<sharp.length;i+=4){
          if(Math.abs(sharp[i+1]-blurred[i+1])>2)result.changed++;
        }
      };
    }
  });
  const click=selector=>page.evaluate(sel=>document.querySelector(sel).click(),selector);
  const frame=async(compare=false)=>{
    const state=await page.evaluate(compare=>{
      window.capture={compare,scale:0};
      window.trialFrame(window.t+=1000/30);
      const gl=document.querySelector('#scene').getContext('webgl2');
      const result=window.capture;window.capture=null;
      result.error=gl.getError();
      return result;
    },compare);
    assert.deepEqual(errors,[]);
    assert.equal(state.error,0,'WebGL error during camera effect');
    return state;
  };
  const slider=page.locator('#set-blur');
  const check=async value=>{
    assert.equal(Number(await slider.inputValue()),value);
    assert.equal(await page.textContent('#out-blur'),Math.round(value*100)+'%');
  };
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  const first=await frame();
  assert.equal(first.scale,0,'First frame must not smear');
  assert.ok(first.bits,'Expected the scene to use an offscreen colour attachment');
  if(first.fp32){
    assert.deepEqual(first.bits,[32,32,32,32]);
    assert.ok(first.floating);
  }
  await page.getByRole('button',{name:'Options',exact:true}).click();
  assert.deepEqual(await slider.evaluate(e=>[+e.min,+e.step,+e.max]),[0,.05,2]);
  await check(.75);
  const label=await page.textContent('#colourPrecision');
  assert.ok(label.includes(String(first.bits[0])),label);
  await frame();
  const normal=await frame();
  assert.ok(normal.scale>0,'Expected motion blur while the demo runs');
  await slider.fill('2');await check(2);
  const strong=await frame(true);
  console.log({label,bits:first.bits,normal:normal.scale,strong:strong.scale,
    changed:strong.changed,pixels:strong.pixels});
  assert.ok(strong.scale>normal.scale,'Strength slider must increase the shutter scale');
  assert.ok(strong.changed>strong.pixels*.001,'Motion blur should visibly modify moving water');
  await click('#blurPresets button:first-child');await check(0);
  assert.equal((await frame()).scale,0,'Off must disable motion blur immediately');
  await click('#blurPresets button:nth-child(2)');await check(.75);
  await click('#blurPresets button:last-child');await check(1.5);
  await click('#close');await frame();await frame();
  await click('#flyby');
  assert.equal((await frame()).scale,0,'Never blur across a cut');
  await frame();
  assert.ok((await frame()).scale>0,'Expected a running flyby to resume blur');
  await click('#play');
  assert.equal((await frame()).scale,0,'Pausing must stop blur');
  await click('#step');
  assert.equal((await frame()).scale,0,'Single-step inspection must stay sharp');
  await click('#play');await click('#xray');
  await frame();
  assert.equal((await frame()).scale,0,'Running X-ray must stay sharp');
  await click('#xray');
  await click('#options');await slider.fill('1.35');await check(1.35);
  await click('#project');
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Save project',exact:true}).click();
  const bytes=await readFile(await (await pending).path());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(config.env.blur,1.35);
  const load=async(data,name,expected)=>{
    await page.setInputFiles('#load',{name:'test.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:100});
    await click('#options');await check(expected);
  };
  delete config.env.blur;
  config.name='Legacy optics';files['keel.json']=strToU8(JSON.stringify(config));
  await load(zipSync(files),config.name,.75);
  await load(bytes,'Aster 12',1.35);
  assert.deepEqual(errors,[]);
  console.log('Motion blur, framebuffer precision, inspection, cuts and saved settings passed.');
} finally {await browser.close()}
