// Look at structures outside the simulator.
//   node tools/structures/lab.mjs --plan shots.json      list of {name,width,height,...options of lab.shoot}
//   node tools/structures/lab.mjs --surfaces             the synthesised layers, also as maps for Blender (HZ_TMP/surfaces)
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {gpuSlot} from '../gpu-slots.mjs';
import {surfaces} from '../../src/world/structures/surfaces.js';

const args={out:'C:/Claude Scratch/BoatSim/shots/structures',width:1600,height:900};
for(let i=2;i<process.argv.length;i++){const a=process.argv[i].slice(2);args[a]=a==='surfaces'?true:process.argv[++i]}
await fs.mkdir(args.out,{recursive:true});
const js=(await build({entryPoints:['tools/structures/lab-page.js'],bundle:true,format:'iife',target:'es2022',write:false,external:['node:fs/promises'],loader:{'.glsl':'text','.gz':'binary'}}))
  .outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const assets=[];
for(const f of await fs.readdir('assets/structures'))
  assets.push(`<script type="application/octet-stream" id="asset:structures/${f}">${(await fs.readFile('assets/structures/'+f)).toString('base64')}</script>`);
const html=path.join(args.out,`lab-${process.pid}.html`);
await fs.writeFile(html,`<!doctype html><meta charset="utf-8"><style>body{margin:0;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style><canvas></canvas>${assets.join('')}<script>${js}</script>`);
const release=await gpuSlot();
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio','--allow-file-access-from-files']});
try{
  const page=await browser.newPage({viewport:{width:+args.width,height:+args.height}}),seen=new Set();
  const complain=text=>{if(!seen.has(text)){seen.add(text);process.exitCode=1;console.log('ERROR',text.slice(0,2500))}};
  page.on('pageerror',e=>complain(e.message+'\n'+e.stack));
  page.on('console',m=>{if(m.type()==='error'||/THREE|WebGL|GL_/.test(m.text()))complain(m.text())});
  await page.goto(pathToFileURL(html).href,{timeout:240000});
  await page.waitForFunction(()=>window.lab,{timeout:240000});
  if(args.surfaces){
    const dir=path.join(process.env.HZ_TMP||'C:/Claude Scratch/BoatSim/hz/tmp','surfaces'),tiles=[];
    await fs.mkdir(dir,{recursive:true});
    await page.setViewportSize({width:1024,height:1024});
    for(const [i,[name]] of surfaces.entries())for(const kind of ['albedo','normal','rough']){
      await page.evaluate(([i,k])=>lab.layer(i,k),[i,kind]);
      const png=await page.screenshot({type:'png'});
      await fs.writeFile(path.join(dir,`${name}-${kind}.png`),png);
      if(kind!=='rough')tiles.push({input:await sharp(png).resize(300).toBuffer(),left:300*((i%6)*2+(kind==='normal')),top:300*Math.floor(i/6)});
    }
    await fs.writeFile(path.join(dir,'sizes.json'),JSON.stringify(Object.fromEntries(surfaces.map(([n,m])=>[n,m]))));
    await sharp({create:{width:3600,height:300*Math.ceil(surfaces.length/6),channels:3,background:'#000'}}).composite(tiles).jpeg({quality:90}).toFile(path.join(args.out,'surfaces.jpg'));
  }
  for(const shot of args.plan?JSON.parse(await fs.readFile(args.plan,'utf8')):[]){
    await page.setViewportSize({width:shot.width??+args.width,height:shot.height??+args.height});
    const r=await page.evaluate(o=>lab.shoot(o),shot).catch(e=>{complain(shot.name+': '+e.message);return null});
    if(!r)continue;
    await page.screenshot({path:path.join(args.out,shot.name+'.jpg'),type:'jpeg',quality:92});
    console.log(shot.name,JSON.stringify(r));
  }
}finally{await browser.close();release();await fs.rm(html,{force:true})}
