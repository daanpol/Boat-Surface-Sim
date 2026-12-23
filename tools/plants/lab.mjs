// Look at the plants outside the simulator.
//   node tools/plants/lab.mjs --plan shots.json
//   node tools/plants/lab.mjs --sheet red_mangrove,oak        all levels of a species next to each other
//   node tools/plants/lab.mjs --sheet all --opt '{"sun":[200,30]}'
//   node tools/plants/lab.mjs --levels all                    how much light and cover change where levels meet
// A plan is a list of {name,width,height,...} with the options of lab.shoot in lab-page.js.
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {gpuSlot} from '../gpu-slots.mjs';

const args={out:'C:/Claude Scratch/BoatSim/shots/plants',width:1920,height:1080,opt:'{}'};
for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
await fs.mkdir(args.out,{recursive:true});
const js=(await build({entryPoints:['tools/plants/lab-page.js'],bundle:true,format:'iife',target:'es2022',write:false,external:['node:fs/promises']}))
  .outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const assets=[];
for(const f of await fs.readdir('assets/plants'))
  assets.push(`<script type="application/octet-stream" id="asset:plants/${f}">${(await fs.readFile('assets/plants/'+f)).toString('base64')}</script>`);
const html=path.join(args.out,`lab-${process.pid}.html`);
await fs.writeFile(html,`<!doctype html><meta charset="utf-8"><style>body{margin:0;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style><canvas></canvas>${assets.join('')}<script>${js}</script>`);

const head=JSON.parse(await fs.readFile('assets/plants/plants.json','utf8'));
const extra=JSON.parse(args.opt);
// The same view four times. The level is chosen by pretending another distance.
function sheet(species,variant=0){
  const v=head.species[species].variants[variant],h=v.height,dist=2.0*Math.max(h,2.0*v.radius)+1,near=v.cards[0]||v.fronds;
  const [a,b,c]=[40,12+7.5*h,35+14*h];
  return {name:'sheet-'+species+(variant||''),dist,views:[[near?'near':'middle',near?20:Math.min(30,b*.5)],['middle',Math.max(a+1,(a+b)/2)],['far',(b+.88*c)/2],['picture',1.3*c]]
    .map(([label,at])=>({label,plants:[{s:species,h,yaw:.6,tint:.5}],eye:[0,Math.min(3,.35*h)+.2*h,dist],look:[0,.5*h,0],bias:at/dist,wind:2,...extra}))};
}
const plan=args.levels?[]:args.sheet?(args.sheet==='all'?Object.keys(head.species):args.sheet.split(',')).map(s=>sheet(...s.split(':').map((v,i)=>i?+v:v)))
  :JSON.parse(await fs.readFile(args.plan,'utf8'));
const release=await gpuSlot();
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio','--allow-file-access-from-files']});
try{
  const page=await browser.newPage({viewport:{width:+args.width,height:+args.height}}),seen=new Set();
  const complain=text=>{if(!seen.has(text)){seen.add(text);process.exitCode=1;console.log('ERROR',text.slice(0,3000))}};
  page.on('pageerror',e=>complain(e.message));
  page.on('console',m=>{if(m.type()==='error'||/THREE|WebGL|GL_/.test(m.text()))complain(m.text())});
  await page.goto(pathToFileURL(html).href);
  await page.waitForFunction(()=>window.lab,{timeout:60000});
  const take=async(shot,options)=>{
    const r=await page.evaluate(o=>lab.shoot(o),shot);
    const image=await page.screenshot(options);
    if(shot.time)r.gpu=await page.evaluate(()=>lab.time());
    return [image,r];
  };
  if(args.levels)for(const s of args.levels==='all'?Object.keys(head.species):args.levels.split(',')){
    const rows=await page.evaluate(o=>lab.levels(o),{s,h:head.species[s].variants[0].height});
    console.log(s.padEnd(18),rows.map(r=>`${r.from}>${r.from+1} at ${String(r.metres).padStart(3)} m  cover ${r.cover.toFixed(2)}  light ${r.light.toFixed(2)}  red ${r.red.toFixed(2)}  blue ${r.blue.toFixed(2)}`).join('   |   '));
  }
  for(const shot of plan){
    if(shot.views){
      const W=540,H=760,parts=[];
      await page.setViewportSize({width:W,height:H});
      for(const v of shot.views){
        const [input,r]=await take(v,{type:'png'});
        parts.push({input,left:W*parts.length,top:0});
        console.log(shot.name,v.label,JSON.stringify(r));
      }
      await sharp({create:{width:W*parts.length,height:H,channels:3,background:'#000'}}).composite(parts).jpeg({quality:92}).toFile(path.join(args.out,shot.name+'.jpg'));
      continue;
    }
    await page.setViewportSize({width:shot.width??+args.width,height:shot.height??+args.height});
    const [image,r]=await take({...shot,...extra},{type:'jpeg',quality:93});
    await fs.writeFile(path.join(args.out,shot.name+'.jpg'),image);
    console.log(shot.name,JSON.stringify(r));
  }
}finally{await browser.close();release();await fs.rm(html,{force:true})}
