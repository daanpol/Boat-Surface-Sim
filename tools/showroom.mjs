// Look at one boat under fixed light, without starting the simulator.
//
//   node tools/showroom.mjs --serve [--port 4178]        keep a bundler and a browser ready, for work on src/hifi
//   node tools/showroom.mjs --serve --frozen             the same for everybody else: bundled once, one caller after another
//   node tools/showroom.mjs --out DIR --boat cat --light sun --cam bow --name cat-bow
//   node tools/showroom.mjs --out DIR --plan shots.json  [{name,boat,light,cam,pos,look,fov,control,...}]
//
// light: sun dusk overcast night studio. cam: bow side stern top paint helm, or pos/look in hull metres.
// control: {throttle,steer,trim,speed,heel,pitch,heading}. finishes: user edits. --assets adds asset folders.
// The photographed skies come from the owner's CC0 library and never ship.
import {context} from 'esbuild';
import {chromium} from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {gpuSlot} from './gpu-slots.mjs';

const args={};
for(let i=2;i<process.argv.length;i++){
  const next=process.argv[i+1];
  args[process.argv[i].slice(2)]=next===undefined||next.startsWith('--')?true:(i++,next);
}
const port=+(args.port??4177),library=args.hdri??'G:/My Drive/Claude/Personal/Stunts/horizon/assets/hdri';
const json=v=>v===undefined?undefined:JSON.parse(v),number=v=>v===undefined?undefined:+v;
const plan=args.plan?JSON.parse(await fs.readFile(args.plan,'utf8')):[{name:args.name??args.cam??'shot',boat:args.boat,light:args.light,cam:args.cam,
  pos:json(args.pos),look:json(args.look),fov:number(args.fov),yaw:number(args.yaw),pitch:number(args.pitch),control:json(args.control),
  width:number(args.width),height:number(args.height),finishes:json(args.finishes),wet:number(args.wet),drops:number(args.drops),shadow:number(args.shadow)}];

async function files(dir,prefix=''){
  const out=[];
  for(const e of await fs.readdir(dir,{withFileTypes:true}).catch(()=>[])){
    if(e.isDirectory())out.push(...await files(path.join(dir,e.name),prefix+e.name+'/'));
    else out.push([prefix+e.name,path.join(dir,e.name)]);
  }
  return out;
}
// Only what one boat needs. Later folders win.
async function assetsFor(boats,dirs){
  const all=new Map();
  for(const dir of dirs){
    for(const [name,file] of await files(path.join(dir,'../tools/blender/fleet')))
      if(name.endsWith('/station.json'))all.set('fleet/'+name.replace('/station.json','-station.json'),file);
    for(const [name,file] of await files(dir))all.set(name,file);
  }
  return [...all].filter(([name])=>/^(materials|drives)\//.test(name)||boats.some(id=>name==='fleet/'+id+'.glb'||name.startsWith('fleet/'+id+'-')));
}

async function studio(){
  const bundle=await context({entryPoints:['src/hifi/showroom.js'],bundle:true,format:'iife',target:'es2022',write:false,logLevel:'silent',
    external:['path','crypto','fs','node:fs/promises'],loader:{'.wasm':'binary','.dat':'binary','.gz':'binary','.glsl':'text','.png':'dataurl','.jpg':'dataurl'}});
  let script='',assets=[],browser,queue=Promise.resolve();
  const server=http.createServer(async(req,res)=>{
    try{
      const url=decodeURIComponent(req.url);
      if(req.method==='POST'){
        let text='';
        for await(const c of req)text+=c;
        res.end(JSON.stringify(await shoot(JSON.parse(text)).catch(e=>({error:String(e.message??e)}))));
      }else if(url==='/'){
        const held=await Promise.all(assets.map(async([name,file])=>
          `<script type="application/octet-stream" id="asset:${name}">${(await fs.readFile(file)).toString('base64')}</script>`));
        res.setHeader('content-type','text/html');
        res.end('<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#000}canvas{display:block}</style><body>'+held.join('\n')+'<script src="/room.js"></script>');
      }else if(url==='/room.js'){
        res.setHeader('content-type','text/javascript');res.end(script);
      }else if(url.startsWith('/hdri/'))res.end(await fs.readFile(library+url.slice(5)));
      else{res.statusCode=404;res.end()}
    }catch(e){res.statusCode=500;res.end(String(e))}
  });
  server.requestTimeout=0;
  if(args.frozen)script=(await bundle.rebuild()).outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
  await new Promise((ok,no)=>server.once('error',no).listen(port,'127.0.0.1',ok));
  const shoot=job=>queue=queue.catch(()=>{}).then(async()=>{
    const {shots,out,dirs}=job,rows=[],t0=Date.now();
    // A broken edit must not stop the others: keep the last bundle that worked.
    if(!script||!args.frozen)script=(await bundle.rebuild().catch(e=>{if(!script)throw e;return {outputFiles:[{text:script}]}})).outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
    const built=Date.now()-t0;
    assets=await assetsFor([...new Set(shots.map(s=>s.boat??'cat'))],dirs);
    const release=await gpuSlot();
    try{
      browser??=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
        args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--mute-audio']});
      const page=await browser.newPage(),errors=[];
      page.setDefaultTimeout(300000);
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errors.push(m.text().slice(0,1500))});
      await page.goto('http://127.0.0.1:'+port+'/');
      await page.waitForFunction(()=>window.ready,null,{timeout:120000}).catch(()=>{});
      await fs.mkdir(out,{recursive:true});
      for(const shot of shots){
        const {width=1600,height=900}=shot;
        await page.setViewportSize({width,height});
        const info=await page.evaluate(s=>window.show(s),shot).catch(e=>({error:e.message}));
        const file=path.join(out,shot.name+'.jpg');
        await page.screenshot({path:file,type:'jpeg',quality:93});
        rows.push({name:shot.name,file,...info,errors:errors.splice(0)});
      }
      await page.close();
    }finally{release()}
    return {built,ms:Date.now()-t0,rows};
  });
  return {shoot,close:async()=>{await browser?.close();server.close();server.closeAllConnections();await bundle.dispose()}};
}

const dirs=['assets',...(typeof args.assets==='string'?args.assets.split(','):[])].map(d=>path.resolve(d));
if(args.serve){
  await studio();
  console.log('Showroom on port '+port);
}else{
  const job={shots:plan,out:path.resolve(args.out??'shots'),dirs};
  // Another caller may be starting or closing a room of its own on this port.
  let reply;
  for(let i=0;i<60&&!reply;i++){
    reply=await fetch('http://127.0.0.1:'+port,{method:'POST',body:JSON.stringify(job),signal:AbortSignal.timeout(900000)}).then(r=>r.json()).catch(()=>null);
    if(reply)break;
    const room=await studio().catch(e=>{if(e.code==='EADDRINUSE')return null;throw e});
    if(room)try{reply=await room.shoot(job)}finally{await room.close()}
    else await new Promise(r=>setTimeout(r,1000));
  }
  if(!reply)throw Error('No showroom answers on port '+port);
  if(reply.error){console.error(reply.error);process.exitCode=1}
  else{
    for(const row of reply.rows)console.log(JSON.stringify(row));
    console.log('bundle',reply.built,'ms, total',reply.ms,'ms');
  }
}
