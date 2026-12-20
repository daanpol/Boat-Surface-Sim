// Run after npm run build using CHROME=/path/to/chrome.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium'});
try{
  const page=await browser.newPage({viewport:{width:1360,height:840}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'||/CDMX|incomplete|WebGL.*INVALID/i.test(m.text()))errors.push(m.text())});
  await page.addInitScript(()=>{
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('startup')&&fn.toString().includes('requestAnimationFrame(')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
  });
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  let now=1000;
  const tick=()=>page.evaluate(t=>{window.trialFrame(t);return document.querySelector('#scene').getContext('webgl2').getError()},now+=100);
  const shot=async label=>{if(process.env.KEEL_SHOTS)await page.screenshot({path:'node_modules/keel29-'+label+'.png'})};
  assert.equal(await tick(),0);
  await page.click('#play');
  await page.click('#camera');
  await page.getByText('Stern view',{exact:true}).click();
  assert.equal(await tick(),0);
  await shot('sky');
  await page.click('[data-id="light"]');
  assert.equal(await page.inputValue('#formation'),'eagle');
  await page.selectOption('#formation','clear');await tick();
  await page.selectOption('#formation','eagle');await tick();
  await page.click('[data-id="waves"]');
  assert.equal(await page.locator('#set-breaking').count(),0);
  await page.selectOption('#waveFPS','50');
  await page.selectOption('#waveResolution','24');
  await page.fill('#set-wave','0.30');
  await page.fill('#set-swell','1');
  for(const i of [2,3]){
    await page.click('#layerTab'+(i-1));
    await page.check('#waveEnabled'+i);
    await page.selectOption('#waveResolution'+i,'24');
    await page.fill('#set-swell'+i,'1');
  }
  await page.fill('#set-wave3','0.83');
  await page.fill('#set-choppiness3','0.79');
  await page.fill('#waveName','Cross sea');
  await page.click('#waveSave');
  await tick();await shot('layers');
  await page.fill('#set-normalSpeed','1.75');
  await page.fill('#set-crestLife','5.65');
  await page.fill('#set-crestThreshold','0.85');
  await page.click('#waveSave');
  const pending=page.waitForEvent('download');
  await page.click('#waveExport');
  const bytes=await readFile(await (await pending).path());
  const preset=JSON.parse(bytes);
  assert.equal(preset.settings.waveFPS,50);
  assert.equal(preset.settings.crestLife,5.65);
  assert.equal(preset.settings.waveResolution2,24);
  assert.equal(preset.settings.wave3,.83);
  assert.ok(!('hour' in preset.settings));
  await page.getByRole('button',{name:'Flat',exact:true}).click();
  assert.equal(await tick(),0);
  assert.equal(await page.textContent('#wave'),'0.00 m');
  assert.equal(await page.isChecked('#waveEnabled3'),false);
  await page.selectOption('#waveFPS','240');
  await page.click('#waveLoad');
  assert.equal(await page.inputValue('#waveFPS'),'50');
  assert.equal(await tick(),0);
  assert.equal(await page.isChecked('#waveEnabled3'),true);
  assert.equal(await page.textContent('#wave'),Math.hypot(.3,.45,.83).toFixed(2)+' m');
  await page.fill('#set-normalSpeed','0');
  const upload=data=>page.setInputFiles('#waveFile',{name:'Cross sea.json',mimeType:'application/json',buffer:data});
  await upload(bytes);
  await page.waitForFunction(()=>document.querySelector('#set-normalSpeed').value==='1.75');
  preset.settings.wave3=9;
  await upload(Buffer.from(JSON.stringify(preset)));
  await page.waitForFunction(()=>document.querySelector('#waveNotice').textContent.includes('Invalid'));
  assert.equal(await page.inputValue('#set-wave3'),'0.83');
  await page.selectOption('#waveLibraryList','example');
  await page.click('#waveLoad');
  assert.equal(await page.inputValue('#set-wave2'),'0.85');
  assert.equal(await page.isChecked('#waveEnabled3'),true);
  await page.click('#close');assert.equal(await tick(),0);await shot('cross');
  assert.deepEqual(errors,[]);
  console.log('CDMX sky, 84 components, preset library, export, re-import and invalid data checks passed.');
}finally{await browser.close()}
