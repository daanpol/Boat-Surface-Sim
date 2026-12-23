// Live session for camera work. Keeps esbuild, Chrome and the loaded trials
// alive. A job swaps src/pilot.js and src/camera of this checkout into the
// running page, drives a scripted run and takes a strip of pictures plus the
// numbers of every frame.
//
//   node tools/camera-lab.mjs --root <checkout to build> --dir <folder>
//   job <folder>/<name>.json: {build, runs:[{name, scene, course, boat, view, env, cam, width, height, before,
//       script:[[seconds,[keys]],...], acts:[[seconds,code],...], shots:[seconds,...], end, eval, png}]}
//   answer <folder>/<name>.done, pictures <folder>/<name>/<run>-<seconds>.jpg, numbers <run>.json
// The key "Auto" switches the attract mode on, so the boat drives itself.
import {createRequire} from 'node:module';
import {pathToFileURL,fileURLToPath} from 'node:url';
import fs from 'node:fs/promises';
import {existsSync,readdirSync,statSync} from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright-core';
import {build,context} from 'esbuild';
import {gpuSlot} from './gpu-slots.mjs';

const args={root:'.',dir:'shots/camera',idle:2400};
for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
const here=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=path.resolve(args.root),dir=path.resolve(args.dir);
await fs.mkdir(dir,{recursive:true});
const log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);

async function assetFiles(at,prefix=''){
  const found=[];
  for(const e of await fs.readdir(at,{withFileTypes:true}).catch(()=>[])){
    if(e.name.startsWith('.'))continue;
    if(e.isDirectory())found.push(...await assetFiles(path.join(at,e.name),prefix+e.name+'/'));
    else if(/\.(glb|webp|avif|png|jpg|bin|json|opus|ogg|m4a|wasm)$/.test(e.name))found.push([prefix+e.name,path.join(at,e.name)]);
  }
  return found;
}
// The plug-in of the real build, without the CAD engine.
let app;
async function buildPage(){
  const t=Date.now();process.chdir(root);
  const text=await fs.readFile('build.mjs','utf8'),a=text.indexOf('const cloudPlugin='),b=text.indexOf('// Models, textures, maps');
  const plugin=new Function('fs','gzipSync','path',text.slice(a,b)+';return cloudPlugin')(fs,()=>new Uint8Array(1),path);
  const names=[...new Set(text.match(/__KEEL_\w+__/g))],define=Object.fromEntries(names.map(n=>[n,'undefined']));
  for(const [,name,file,entry] of text.matchAll(/(__KEEL_\w+__):await workerSource\('([^']+)','([^']+)'\)/g))
    define[name]=JSON.stringify((await build({alias:{three:'./node_modules/three/build/three.core.js'},
      stdin:{contents:`import {${entry}} from './src/${file}.js';${entry}()`,resolveDir:root},absWorkingDir:root,bundle:true,format:'iife',target:'es2022',write:false})).outputFiles[0].text);
  // Camera files come from this checkout.
  const mine={name:'mine',setup(k){k.onLoad({filter:/[\\/]src[\\/](pilot\.js|race-cameras\.js|camera[\\/].*\.js|ui[\\/]keymap\.js)$/},async({path:p})=>{
    const q=path.join(here,path.relative(root,p));
    return {contents:await fs.readFile(existsSync(q)?q:p,'utf8'),loader:'js'};
  });k.onResolve({filter:/^\.\.?\/.*(camera|keymap|race-cameras)/},({path:p,resolveDir})=>{
    const q=path.resolve(resolveDir,p);if(existsSync(q))return;
    const own=path.join(here,path.relative(root,q));return existsSync(own)?{path:q}:undefined;
  })}};
  app?.dispose();
  app=await context({absWorkingDir:root,define,entryPoints:['src/app.js'],bundle:true,format:'iife',target:'es2022',write:false,plugins:[mine,plugin],external:['path','crypto','fs','node:fs/promises'],
    loader:{'.wasm':'binary','.dat':'binary','.gz':'binary','.glsl':'text','.png':'dataurl','.jpg':'dataurl'},legalComments:'none',logLevel:'silent'});
  const js=(await app.rebuild()).outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
  const parts=[];
  for(const [name,file] of await assetFiles('assets'))parts.push(`<script type="application/octet-stream" id="asset:${name}">${(await fs.readFile(file)).toString('base64')}</script>`);
  const html=(await fs.readFile('src/shell.html','utf8')).replace('/*STYLES*/',()=>'').replace('<!--ASSETS-->',()=>parts.join('\n')).replace('/*SIMULATOR*/',()=>js).replace('/*NOTICES*/',()=>'');
  const css=await fs.readFile('src/ui.css','utf8');
  await fs.writeFile(path.join(dir,'lab.html'),html.replace('</head>',()=>'<style>'+css.replace('INTER','').replace('MONO','')+'</style></head>'));
  process.chdir(here);
  log('built in',Date.now()-t,'ms',Math.round(html.length/1048576),'MiB');
}
const pageThree={name:'page-three',setup(b){
  b.onResolve({filter:/^three$/},()=>({path:'three',namespace:'page'}));
  b.onLoad({filter:/.*/,namespace:'page'},()=>({contents:'module.exports=window.KEEL.T',loader:'js'}));
}};
async function hot(){
  const out=await build({stdin:{contents:"export {Pilot,views} from './src/pilot.js';",resolveDir:here},absWorkingDir:here,
    bundle:true,format:'iife',globalName:'__hot',target:'es2022',write:false,plugins:[pageThree],logLevel:'silent'});
  return out.outputFiles[0].text+'\nwindow.__hot=__hot;';
}

let browser;
const pages=new Map();
async function open(scene,size){
  browser??=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio','--allow-file-access-from-files']});
  let page=pages.get(scene);
  if(page){await page.setViewportSize(size);return page}
  while(pages.size>=3){const [k,p]=pages.entries().next().value;pages.delete(k);await p.close()}
  page=await browser.newPage({viewport:size});page.problems=[];
  page.on('pageerror',e=>page.problems.push('PAGE '+e.message+' '+(e.stack??'').split('\n').slice(1,4).join('|')));
  page.on('console',m=>{if(m.type()==='error')page.problems.push(m.text().slice(0,900))});
  await page.addInitScript(()=>{
    window.KEEL_DEV=true;window.trialIndex=0;
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      const s=fn.toString();
      if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
      return request(fn);
    };
  });
  await page.goto(pathToFileURL(path.join(dir,'lab.html')).href+'#'+scene,{timeout:600000});
  await page.waitForFunction(()=>window.trialFrame,null,{timeout:600000});
  await page.evaluate(()=>{if(!document.body.classList.contains('hidehud'))KEEL.action('hud')});
  pages.set(scene,page);
  return page;
}
// Frames with a record of what the lens does.
const drive=async({frames,keys,hz})=>{
  const {T,pilot,camera,sea}=KEEL,p=new T.Vector3(),e=new T.Euler(),rows=[];
  pilot.attract=keys.includes('Auto');
  for(const k of pilot.keys)if(!keys.includes(k))pilot.keys.delete(k);
  for(const k of keys)if(k!=='Auto')pilot.keys.add(k);
  for(let i=0;i<frames;i++){
    trialFrame(window.labTime=(window.labTime??1000)+1000/hz);
    if(i%2)await new Promise(r=>setTimeout(r,0));
    const {body,boat}=KEEL,group=boat.group.parent,box=[9,-9,9,-9];
    camera.updateMatrixWorld();
    for(let c=0;c<8;c++){
      p.set((c&1?.5:-.5)*boat.beam,c&2?boat.height*1.2:.2,(c&4?.5:-.5)*boat.length).applyMatrix4(group.matrixWorld).project(camera);
      if(p.z>1||p.z<-1)continue;
      box[0]=Math.min(box[0],p.x);box[1]=Math.max(box[1],p.x);box[2]=Math.min(box[2],p.y);box[3]=Math.max(box[3],p.y);
    }
    e.setFromQuaternion(camera.quaternion,'YXZ');
    const water=sea.sample(camera.position.x,camera.position.z,{}).h;
    rows.push([KEEL.time,...camera.position.toArray(),camera.fov,e.x,e.y,e.z,camera.position.y-water,
      .5-Math.tan(-e.x)/(2*Math.tan(camera.fov*Math.PI/360)),...box.map((v,k)=>k<2?.5+v/2:.5-v/2),
      body.v.length(),camera.position.distanceTo(body.pos),group.position.y,body.stats.wetted??0,pilot.mode].map(v=>+v.toFixed(4)));
  }
  const gl=document.querySelector('#scene').getContext('webgl2');gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  return rows;
};
export const columns=['time','x','y','z','fov','pitch','yaw','roll','clearance','horizon','left','right','bottom','top','speed','distance','boatY','wet','mode'];

async function serve(name){
  const job=JSON.parse(await fs.readFile(path.join(dir,name+'.json'),'utf8')),answer={name,runs:[]},t0=Date.now(),out=path.join(dir,name);
  await fs.mkdir(out,{recursive:true});
  try{
    if(job.build||!existsSync(path.join(dir,'lab.html'))){for(const p of pages.values())await p.close();pages.clear();await buildPage()}
    const code=await hot(),release=await gpuSlot();
    try{for(const run of job.runs??[]){
      const row={name:run.name},size={width:run.width??1280,height:run.height??720};
      answer.runs.push(row);
      const page=await open(run.scene??'spray',size);
      page.problems.length=0;
      try{
        await page.evaluate(code=>{
          (0,eval)(code);const {pilot}=KEEL;
          Object.setPrototypeOf(pilot,window.__hot.Pilot.prototype);
          for(const k of ['track','arm','around','sight','shot','program','tv'])delete pilot[k];
          pilot.keys.clear();pilot.snap=true;KEEL.free=null;pilot.stage=null;
        },code);
        if(run.course)await page.evaluate(([c,b])=>KEEL.start(c,b,true),[run.course,run.boat]);
        else if(run.boat)await page.evaluate(id=>KEEL.boatOnly(id),run.boat);
        if(run.env)await page.evaluate(e=>KEEL.set(e),run.env);
        await page.evaluate(run=>{
          if(run.reset!==false)KEEL.action('reset');
          KEEL.pause(false);
          if(run.view!==undefined)KEEL.view(run.view);
          KEEL.pilot.distance=1;
          if(run.cam)Object.assign(KEEL.pilot,run.cam);
        },run);
        if(run.before)await page.evaluate(run.before);
        const hz=run.hz??60,shots=[...run.shots??[]].sort((a,b)=>a-b),end=run.end??shots.at(-1)??1,script=run.script??[[0,['KeyW']]];
        const stops=[...new Set([...shots,...script.map(s=>s[0]),...(run.acts??[]).map(a=>a[0]),end])].sort((a,b)=>a-b).filter(t=>t<=end);
        const rows=[];let at=0;
        const acts=[...run.acts??[]];
        const act=async t=>{while(acts.length&&acts[0][0]<=t+1e-6)await page.evaluate(acts.shift()[1])};
        await act(0);
        for(const stop of stops){
          const keys=[...script].reverse().find(s=>s[0]<=at+1e-6)?.[1]??[];
          const frames=Math.round((stop-at)*hz);
          for(let done=0;done<frames;){
            const n=Math.min(120,frames-done);rows.push(...await page.evaluate(drive,{frames:n,keys,hz}));done+=n;
          }
          at=stop;
          if(shots.includes(stop)){
            if(!frames)await page.evaluate(drive,{frames:1,keys,hz});
            await page.screenshot({path:path.join(out,run.name+'-'+stop.toFixed(2).padStart(5,'0')+(run.png?'.png':'.jpg')),...(run.png?{}:{type:'jpeg',quality:90})});
          }
          await act(stop);
        }
        if(run.eval)row.value=await page.evaluate(run.eval);
        await fs.writeFile(path.join(out,run.name+'.json'),JSON.stringify({columns,rows}));
      }catch(e){row.failed=String(e.message).slice(0,1500)}
      row.problems=[...new Set(page.problems)].slice(0,6);row.ms=Date.now()-t0;
      log(name,run.name,row.failed??'ok',row.problems.length?row.problems[0].slice(0,200):'');
    }}finally{release()}
  }catch(e){answer.error=String(e.message??e).slice(0,3000)}
  answer.ms=Date.now()-t0;
  await fs.writeFile(path.join(dir,name+'.done'),JSON.stringify(answer,null,1));
  log(name,answer.error??'done',answer.ms+' ms');
}

// A job is open until its answer is newer. A stop file counts from the start on.
const born=Date.now(),age=f=>existsSync(path.join(dir,f))?statSync(path.join(dir,f)).mtimeMs:0;
log('ready');
for(let quiet=0;;){
  if(age('stop')>born)break;
  const next=readdirSync(dir).filter(f=>f.endsWith('.json')&&age(f)>age(f.replace(/json$/,'done'))).sort()[0];
  if(next){quiet=0;await serve(next.slice(0,-5))}
  else{
    await new Promise(r=>setTimeout(r,300));
    if(++quiet*.3>+args.idle&&browser){await browser.close();browser=null;pages.clear()}
  }
}
await browser?.close();app?.dispose();
