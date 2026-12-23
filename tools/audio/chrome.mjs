// Renders rides in headless Chrome through the real audio nodes, with the
// real engine voices. No picture, no graphics card.
//
//   node tools/audio/chrome.mjs --boat cat --course keys --views 3,1 --script full --seconds 40 --out "C:/Claude Scratch/BoatSim/shots/sound/x"
import {chromium} from 'playwright-core';
import {build} from 'esbuild';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const names=['orbit','chase','fixed','helm','starboard','overhead','flyby','under','bow','stern','pass','heli'];

export async function openStudio(){
  const bundle=await build({entryPoints:['tools/audio/page.js'],bundle:true,format:'esm',write:false,external:['node:module','node:fs/promises','path','crypto','fs'],
    loader:{'.png':'empty','.jpg':'empty','.gz':'empty','.dat':'empty','.wasm':'empty','.glsl':'text'},logLevel:'error'});
  const assets=[];
  for(const f of await fs.readdir('assets/audio'))
    assets.push(`<script type="application/octet-stream" id="asset:audio/${f}">${(await fs.readFile('assets/audio/'+f)).toString('base64')}</script>`);
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'keel-studio-')),file=path.join(dir,'studio.html');
  await fs.writeFile(file,`<!doctype html><meta charset="utf-8">${assets.join('\n')}<script type="module">${bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')}</script>`);
  const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--headless=new','--disable-gpu','--mute-audio','--autoplay-policy=no-user-gesture-required']});
  const errors=[];
  return {
    errors,
    async render(options){
      const page=await browser.newPage();
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text())});
      // A file page, like the double-clicked game.
      await page.goto(pathToFileURL(file).href);
      await page.waitForFunction(()=>window.renderRide,{timeout:120000});
      const r=await page.evaluate(o=>window.renderRide(o),options);
      await page.close();
      const raw=Buffer.from(r.pcm,'base64'),x=new Int16Array(raw.buffer,raw.byteOffset,raw.length/2),n=x.length/2;
      const channels=[new Float32Array(n),new Float32Array(n)];
      for(let i=0;i<n;i++){channels[0][i]=x[2*i]/32767;channels[1][i]=x[2*i+1]/32767}
      return {...r,channels};
    },
    async close(){await browser.close();await fs.rm(dir,{recursive:true,force:true})}
  };
}

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve('tools/audio/chrome.mjs')){
  const {writeWav}=await import('./render.mjs');
  const args={boat:'cat',course:'keys',views:'3',script:'full',seconds:40,out:'C:/Claude Scratch/BoatSim/shots/sound/chrome'};
  for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
  const studio=await openStudio();
  try{
    for(const view of args.views.split(',').map(Number)){
      const r=await studio.render({boat:args.boat,course:args.course==='none'?undefined:args.course,view,script:args.script,seconds:+args.seconds,
        env:args.env?JSON.parse(args.env):{},start:args.start?JSON.parse(args.start):{},change:args.change?JSON.parse(args.change):[],rate:+(args.rate??1),fps:+(args.fps??60)});
      const file=path.join(args.out,`${args.boat}-${args.script}-${names[view]}${args.tag?'-'+args.tag:''}.wav`);
      await writeWav(file,r.channels);
      console.log(file,'frame',r.frame.toFixed(3),'ms, wall',(r.wall/1000).toFixed(1),'s, voices',r.voices,JSON.stringify(r.stats));
    }
  }finally{await studio.close()}
  if(studio.errors.length){console.log('ERRORS',[...new Set(studio.errors)].slice(0,8).join('\n'));process.exitCode=1}
}
