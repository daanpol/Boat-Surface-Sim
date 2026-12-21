import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Keep control of the simulation clock and inspect the GPU resources in
// use at the ocean draw, independently of any text shown by Options.
export async function waterProbe(browser,inspectFields=false){
  const page=await browser.newPage({viewport:{width:1250,height:800},deviceScaleFactor:.25});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.setDefaultTimeout(90000);
  await page.addInitScript(inspect=>{
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
    window.t=1000;
    // Inspect the textures actually bound to the ocean draw, even when
    // earlier objects allocated other textures with the same dimensions.
    const gl=WebGL2RenderingContext.prototype,sizes=new WeakMap();
    for(const name of ['texStorage2D','texImage2D']){
      const allocate=gl[name];
      gl[name]=function(...args){
        if(args[0]===this.TEXTURE_2D&&(name==='texStorage2D'||(args[1]===0&&args.length>=9))){
          const texture=this.getParameter(this.TEXTURE_BINDING_2D);
          if(texture)sizes.set(texture,[args[3],args[4]]);
        }
        return allocate.apply(this,args);
      };
    }
    // A worker can leave placeholder tiles bound until the first large
    // transform completes. Track actual spatial variation on upload.
    const filled=new WeakSet();
    if(inspect){
      for(const name of ['texSubImage2D','texImage2D']){
        const upload=gl[name];
        gl[name]=function(...args){
          const data=args[8];
          if(args[0]===this.TEXTURE_2D&&args[1]===0&&ArrayBuffer.isView(data)){
            const texture=this.getParameter(this.TEXTURE_BINDING_2D);
            if(texture){
              filled.delete(texture);
              const stride=data instanceof Float32Array?1:4;
              for(let i=0;i<data.length;i+=stride*257){
                if(Number.isFinite(data[i])&&data[i]!==data[0]){
                  filled.add(texture);break;
                }
              }
            }
          }
          return upload.apply(this,args);
        };
      }
    }
    const draw=gl.drawElements;
    gl.drawElements=function(mode,count,...rest){
      if(this.canvas.id==='scene'&&mode===this.TRIANGLES&&count>=100000){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const rect=this.getUniformLocation(program,'responseRect');
        if(rect){
          const unit=this.getParameter(this.ACTIVE_TEXTURE);
          const water={triangles:count/3,rect:Array.from(this.getUniform(program,rect))};
          for(const sampler of ['responseMap','swellMap','windMap','capillaryMap','mirrorMap','underMap','crestMap','trailMap','foamMap','hullMask','trailMask']){
            const loc=this.getUniformLocation(program,sampler);
            if(!loc)continue;
            this.activeTexture(this.TEXTURE0+this.getUniform(program,loc));
            const bound=this.getParameter(this.TEXTURE_BINDING_2D);
            water[sampler]=sizes.get(bound);
            if(inspect&&sampler!=='mirrorMap'&&sampler!=='underMap')(water.filled??={})[sampler]=filled.has(bound);
          }
          for(const name of ['foamShutter','waveTopTint','waveTopThreshold','foamHeight','hullSpread','hullRayCount']){
            const loc=this.getUniformLocation(program,name);
            if(loc)water[name]=this.getUniform(program,loc);
          }
          this.activeTexture(unit);
          window.water=water;
        }
      }
      return draw.call(this,mode,count,...rest);
    };
  },inspectFields);

  const click=selector=>page.evaluate(sel=>document.querySelector(sel).click(),selector);
  const download=async action=>{
    const pending=page.waitForEvent('download');
    await action();
    return readFile(await (await pending).path());
  };
  const capture=async()=>{
    const data=await page.evaluate(()=>{
      window.water=null;
      window.trialFrame(window.t+=100);
      const gl=document.querySelector('#scene').getContext('webgl2');
      return {water:window.water,error:gl.getError()};
    });
    assert.equal(data.error,0);
    const {water}=data;
    assert.ok(water,'Missing ocean draw');
    return water;
  };
  return {page,errors,click,download,capture};
}
