// Drive the page a little and evaluate an expression in it.
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {gpuSlot} from '../tools/gpu-slots.mjs';
const [,,html,scene,seconds,code]=process.argv;
const release=await gpuSlot();
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--mute-audio']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  page.on('pageerror',e=>console.log('PAGE ERROR',e.message));
  page.on('console',m=>{if(['error','warning'].includes(m.type()))console.log(m.type(),m.text().slice(0,300))});
  await page.addInitScript(()=>{window.KEEL_DEV=true;const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{const s=fn.toString();if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}return request(fn)}});
  await page.goto(pathToFileURL(path.resolve(html)).href+'#'+scene,{timeout:240000});
  await page.waitForFunction(()=>window.trialFrame,{timeout:240000});
  await page.keyboard.down('KeyW');
  await page.evaluate(async n=>{for(let i=0;i<n;i++){trialFrame(1000+i*1000/60);await new Promise(r=>setTimeout(r,10))}},Math.round(seconds*60));
  console.log(JSON.stringify(await page.evaluate(code),null,1));
}finally{await browser.close();release()}
