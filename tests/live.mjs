import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const b=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
const page=await b.newPage({viewport:{width:840,height:550},deviceScaleFactor:.28});
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
try{
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href,{timeout:80000});
  await page.waitForSelector('#startup',{state:'hidden',timeout:45000});
  console.log('Launched');
  await page.locator('#restart').click();
  await page.keyboard.down('w');
  await page.waitForFunction(()=>Number(document.querySelector('#knots').textContent)>.2,null,{polling:200,timeout:65000});
  console.log('Under way',await page.locator('#knots').textContent());
  await page.keyboard.up('w');await page.keyboard.press('Space');await page.waitForSelector('#lamp.off',{timeout:45000});
  await page.keyboard.press('v');await page.locator('[data-id="data"]').click();await page.waitForSelector('#wlCSV');
  assert.equal(await page.locator('#cameraName').textContent(),'Orbit camera');
  console.log('Paused, viewed X-ray and trial data');
  for(const name of ['Aster-Jets','Aster-Rolled-Jets','Aster-Trim','Aster-Static','Aster-Chop','Aster-Wake','Aster-Turn','Aster-Ripples','Aster-Lagoon','Aster-Storm','Aster-Sunshafts','Aster-Thunderstorm','Aster-Sandbanks']){
    await page.setInputFiles('#load',new URL('../examples/'+name+'.keel',import.meta.url).pathname);
    await page.waitForFunction(n=>document.getElementById('name').textContent===n,name,{polling:200,timeout:55000});
    console.log('Opened',name);
  }
  assert.deepEqual(errors,[]);console.log('Live test passed');
}finally{await b.close()}
