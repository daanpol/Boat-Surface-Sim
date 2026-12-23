// The interface without the simulator: real modules, a stand-in app and a still
// picture behind it. Needs no graphics card, so layouts can be checked while
// the slots are busy.  node tools/ui/lab.mjs --out dir [--sizes 1920x1080,1280x720] [--only race,events] [--prefs '{"text":2}'] [--back picture.jpg]
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {workSlot} from '../gpu-slots.mjs';

const args={out:'shots',sizes:'1920x1080',back:'',device:'keys',only:'',prefs:'{}'};
for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
const release=await workSlot();
const code=await build({stdin:{contents:await fs.readFile('tools/ui/lab-page.js','utf8'),resolveDir:process.cwd()},bundle:true,write:false,format:'iife',target:'es2022',
  loader:{'.png':'dataurl','.jpg':'dataurl','.gz':'binary','.dat':'binary','.glsl':'text','.wasm':'binary'},external:['path','crypto','fs','node:fs/promises'],
  define:{__KEEL_SPECTRAL_WORKER__:'""',__KEEL_WAKE_WORKER__:'""',__KEEL_WAVEWORKS__:'undefined'},logLevel:'error'});
let css=await fs.readFile('src/ui.css','utf8');
for(const [key,file] of [['INTER','@fontsource-variable/inter/files/inter-latin-standard-normal.woff2'],['MONO','@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2']])
  css=css.replace(key,(await fs.readFile('node_modules/'+file)).toString('base64'));
const html=(await fs.readFile('src/shell.html','utf8')).replace('/*STYLES*/',()=>css+'#scene{display:none}#stage{background:#26343a center 37%/cover}').replace('<!--ASSETS-->','')
  .replace('/*NOTICES*/','').replace('/*SIMULATOR*/',()=>code.outputFiles[0].text.replace(/<\/script/gi,'<\\/script'));
const out=path.resolve(args.out);
await fs.mkdir(out,{recursive:true});
const page_=path.join(out,'lab.html');
await fs.writeFile(page_,html);
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--headless=new','--disable-gpu','--mute-audio','--allow-file-access-from-files']});
try{
  for(const size of args.sizes.split(',')){
    const [width,height]=size.split('x').map(Number),page=await browser.newPage({viewport:{width,height}}),errors=[];
    page.on('pageerror',e=>errors.push(e.stack?.slice(0,400)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    await page.addInitScript(p=>localStorage.setItem('keel.ui.v1',p),args.prefs);
    await page.goto(pathToFileURL(page_).href);
    const names=await page.evaluate(()=>Object.keys(LAB.scenes));
    for(const name of names){
      if(args.only&&!args.only.split(',').includes(name))continue;
      await page.evaluate(({name,back,device})=>LAB.show(name,back,device),{name,back:args.back&&pathToFileURL(path.resolve(args.back)).href,device:args.device});
      await page.waitForTimeout(420);
      await page.screenshot({path:path.join(out,name+(args.sizes.includes(',')?'-'+width:'')+'.jpg'),type:'jpeg',quality:90});
    }
    if(errors.length)console.log(size,'ERRORS',[...new Set(errors)].join('\n'));
    else console.log(size,'fine');
    await page.close();
  }
}finally{await browser.close();release()}
