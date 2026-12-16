import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {strFromU8,strToU8,zipSync,unzipSync} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const {page,errors,capture,download,click}=await waterProbe(browser);
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  const max=await page.evaluate(()=>{
    const gl=document.querySelector('#scene').getContext('webgl2');
    const ext=gl.getExtension('EXT_texture_filter_anisotropic');
    const draw=gl.drawElements;
    gl.drawElements=function(mode,count,...rest){
      if(mode===gl.TRIANGLES&&count>=100000){
        const p=gl.getParameter(gl.CURRENT_PROGRAM);
        const loc=gl.getUniformLocation(p,'waterAnisotropy');
        if(loc){
          const prev=gl.getParameter(gl.ACTIVE_TEXTURE);
          const result={level:gl.getUniform(p,loc)};
          for(const name of ['swellMap','windMap','capillaryMap','crestMap','foamMap','responseMap','hullMask']){
            gl.activeTexture(gl.TEXTURE0+gl.getUniform(p,gl.getUniformLocation(p,name)));
            result[name]=ext?gl.getTexParameter(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT):1;
          }
          gl.activeTexture(prev);
          window.samplers=result;
        }
      }
      return draw.call(this,mode,count,...rest);
    };
    return ext?gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT):1;
  });
  const steps=[1,2,4,8,16].filter(n=>n<=max),limit=steps.at(-1);
  async function check(level){
    await page.evaluate(()=>window.samplers=null);
    await capture();
    assert.deepEqual(await page.evaluate(()=>window.samplers),{
      level,swellMap:level,windMap:level,capillaryMap:level,crestMap:level,
      foamMap:level,responseMap:1,hullMask:1
    });
  }
  await check(limit);
  await click('#play');
  await click('#options');
  assert.equal(+await page.inputValue('#anisotropy'),limit);
  for(const n of steps){
    if(limit>1)await page.selectOption('#anisotropy',String(n));
    await check(n);
  }
  assert.equal(await page.inputValue('#spectralResolution'),'128');
  await page.selectOption('#spectralResolution','256');
  await check(limit);
  const saved=Math.min(4,limit);
  if(limit>1)await page.selectOption('#anisotropy',String(saved));
  await click('[data-id="waves"]');
  assert.equal(await page.inputValue('#set-crestShape'),'1');
  await page.locator('#set-crestShape').fill('1.45');
  assert.equal(await page.textContent('#out-crestShape'),'145%');
  await click('#project');
  const bytes=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(config.env.crestShape,1.45);
  assert.equal(config.env.anisotropy,limit===1?16:saved);
  async function load(name,env){
    const data=zipSync({...files,'keel.json':strToU8(JSON.stringify({...config,name,env}))});
    await page.setInputFiles('#load',{name:'test.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
  }
  async function verify(name,env,level,crest){
    await load(name,env);
    await page.waitForFunction(n=>document.querySelector('#name').textContent===n,name,{polling:100});
    await check(level);
    await click('#options');
    assert.equal(+await page.inputValue('#anisotropy'),level);
    await click('[data-id="waves"]');
    assert.equal(+await page.inputValue('#set-crestShape'),crest);
    await click('#close');
  }
  await verify('Filtered',config.env,saved,1.45);
  const legacy={...config.env};
  delete legacy.anisotropy;delete legacy.crestShape;
  await verify('Legacy',legacy,1,0);
  for(const change of [{anisotropy:3},{crestShape:-.2},{crestShape:2.1}]){
    await load('Invalid',{...config.env,...change});
    await page.waitForFunction(()=>document.querySelector('#notice').textContent.startsWith('Cannot load project.'),null,{polling:60,timeout:6000});
    assert.equal(await page.textContent('#name'),'Legacy');
  }
  await click('#options');
  await click('#graphicsReset');
  await check(limit);
  assert.equal(+await page.inputValue('#anisotropy'),limit);
  // Cap the advertised extension without changing the saved project preference.
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,get=gl.getParameter;
    gl.getParameter=function(id){return id===0x84ff?Math.min(4,get.call(this,id)):get.call(this,id)};
  });
  await page.reload();await capture();await click('#options');
  const capped=Math.min(4,limit);
  assert.equal(+await page.inputValue('#anisotropy'),capped);
  assert.equal(await page.isDisabled('#anisotropy option[value="16"]'),true);
  assert.match(await page.textContent('#graphicsWarning'),new RegExp(capped+'× water mipmaps'));
  assert.deepEqual(errors,[]);
  console.log('Water mipmaps, live WebGL samplers, FFT replacement, crest settings, reset and save/load passed.',{steps,capped});
}finally{await browser.close()}
