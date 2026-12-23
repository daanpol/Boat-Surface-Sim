// Run with CHROME=/path/to/chromium node tests/engine-samples.mjs after building.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {strFromU8,strToU8,zipSync,unzipSync} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';

// Fixture with a known frequency. Decode in the browser just as a local
// WAV recording would be decoded. Stereo playback is tested separately.
function wav(hz){
  const n=48000,buf=Buffer.alloc(44+2*n);
  buf.write('RIFF');buf.writeUInt32LE(buf.length-8,4);
  buf.write('WAVEfmt ',8);buf.writeUInt32LE(16,16);
  buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);
  buf.writeUInt32LE(n,24);buf.writeUInt32LE(2*n,28);
  buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);
  buf.write('data',36);buf.writeUInt32LE(n*2,40);
  for(let i=0;i<n;i++)buf.writeInt16LE(Math.round(18000*Math.sin(i*2*Math.PI*hz/n)),44+2*i);
  return buf;
}

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const {page,errors,click,download}=await waterProbe(browser);
  await page.addInitScript(()=>{
    for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced'])
      WebGL2RenderingContext.prototype[key]=()=>{};
  });
  const frame=()=>page.evaluate(()=>window.trialFrame(window.t+=100));
  const open=async()=>{
    await click('#options');
    await click('#engineSamples summary');
  };
  const upload=(name,hz)=>page.setInputFiles('#clipFile',{name,mimeType:'audio/wav',buffer:wav(hz)});
  const status=word=>page.waitForFunction(t=>document.querySelector('#clipStatus').textContent.includes(t),word,{polling:100});
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  await frame();
  await open();
  assert.match(await page.textContent('#engineVoice'),/recordings with synthesized/);
  await page.fill('#set-windVolume','0.37');
  await page.fill('#set-heliVolume','0.68');
  await page.fill('#clipRPM','825');
  await upload('idle.wav',110);
  await status('idle.wav');
  await frame();
  await page.selectOption('#clipSlot',{index:2});
  await page.fill('#clipRPM','4800');
  await upload('full.wav',400);
  await status('full.wav');
  await frame();
  await upload('silent.wav',0);
  await status('silent');
  await page.selectOption('#clipSlot',{index:1});
  await page.fill('#clipRPM','5300');
  await upload('wrong.wav',320);
  await status('must increase');
  await click('#project');
  const bytes=await download(()=>page.getByRole('button',{name:'Save project',exact:true}).click());
  const files=unzipSync(bytes),config=JSON.parse(strFromU8(files['keel.json']));
  assert.equal(config.env.windVolume,.37);
  assert.equal(config.env.heliVolume,.68);
  assert.equal(config.engineSamples[0].rpm,825);
  assert.equal(config.engineSamples[1],null);
  assert.equal(config.engineSamples[2].name,'full.wav');
  assert.equal(config.engineSamples[2].rpm,4800);
  assert.equal(files['engine/0'].length,2*24000*.88);
  assert.equal(files['engine/2'].length,2*24000*.88);
  const data=zipSync({...files,'keel.json':strToU8(JSON.stringify({...config,name:'Recorded boat'}))});
  await page.setInputFiles('#load',{name:'recorded.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
  await page.waitForFunction(()=>document.querySelector('#name').textContent==='Recorded boat',null,{polling:100});
  await frame();
  await open();
  assert.equal(await page.inputValue('#set-windVolume'),'0.37');
  assert.equal(await page.inputValue('#set-heliVolume'),'0.68');
  await status('idle.wav');
  await click('#clipRemove');
  await page.selectOption('#clipSlot',{index:2});
  assert.equal(await page.inputValue('#clipRPM'),'4800');
  await status('full.wav');
  await click('#clipRemove');
  assert.match(await page.textContent('#engineVoice'),/Built in/);
  assert.deepEqual(errors,[]);
  console.log('Engine sample import, RPM order, silent-clip rejection, save, load and removal passed.');
} finally {await browser.close();}
