// Run after npm run build and npm run build:waveworks.
// Optionally set KEEL_SHOTS to a directory for full-resolution captures.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {join} from 'node:path';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium'});
try{
  for(const [file,version] of [['Keel-WaveWorks-2.2.html','WaveWorks'],['Keel.html','Gerstner']]){
    const page=await browser.newPage({viewport:{width:1680,height:1050}});
    page.setDefaultTimeout(16000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    await page.addInitScript(()=>{
      const request=requestAnimationFrame.bind(window);
      window.requestAnimationFrame=fn=>{
        if(fn.toString().includes('startup')&&fn.toString().includes('requestAnimationFrame(')){
          window.trialFrame=fn;return 0;
        }
        return request(fn);
      };
      const gl=WebGL2RenderingContext.prototype,draw=gl.drawElementsInstanced;
      gl.drawElementsInstanced=function(...args){
        if(args[1]===6&&this.getAttribLocation(this.getParameter(this.CURRENT_PROGRAM),'parcel')>=0)
          window.fans.push(args[4]);
        return draw.apply(this,args);
      };
    });
    let time=1000;
    async function tick(){
      const result=await page.evaluate(t=>{
        window.fans=[];
        window.trialFrame(t);
        return {fans:window.fans,error:document.querySelector('#scene').getContext('webgl2').getError()};
      },time+=1000/60);
      assert.deepEqual(errors,[]);
      assert.equal(result.error,0);
      return result.fans;
    }
    const shoot=async label=>{
      if(process.env.KEEL_SHOTS)await page.screenshot({path:join(process.env.KEEL_SHOTS,version+'-'+label+'.png')});
    };
    await page.goto(new URL('../'+file+'#windsea',import.meta.url).href);
    await tick();
    for(const [id,button,angle] of [['cat','sprayOver','overhead'],['cat','sprayLow','waterline'],['offshore','sprayLow','vortex']]){
      await page.click('#project');
      await page.getByRole('button',{name:'Offshore spray demo',exact:true}).click();
      await page.selectOption('#sprayBoat',id);
      await page.click('#'+button);
      const fans=await tick();
      assert.equal(await page.textContent('#name'),id==='cat'?'Offshore tunnel cat':'Vortex 38');
      assert.ok(fans.length>=2&&fans.every(n=>n>0&&n<=4096),'live side and drive fans');
      await page.click('#play');
      await page.keyboard.press('h');
      await tick();await tick();
      await shoot(angle);
      await page.keyboard.press('h');
      console.log(version,angle,fans.slice(-2));
    }
    await page.click('[data-id="waves"]');
    await page.fill('#set-sprayGain','0');
    await page.fill('#set-driveSprayGain','0');
    assert.equal((await tick()).length,0);
    await page.fill('#set-driveSprayGain','1');
    assert.ok((await tick()).length>0);
    await page.click('#close');await page.click('#xray');
    assert.equal((await tick()).length,0);
    await page.close();
  }
}finally{await browser.close()}
