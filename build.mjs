import {build} from 'esbuild';
import fs from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import path from 'node:path';
const licenses=['three/LICENSE','lucide/LICENSE','@fontsource-variable/inter/LICENSE','@fontsource/ibm-plex-mono/LICENSE','occt-import-js/dist/license.occt-import-js.txt','occt-import-js/dist/license.occt.txt'];
// Retain Cloud Lab's field construction, light volume and ray integration.
// Store three linear transport terms plus opacity instead of applying the
// standalone viewer's sky, bloom, film curve and gamma inside the volume.
const cloudPlugin={name:'cloud-transport',setup(b){
  // Keep the CAD engine embedded for file:// use and inflate it on first import.
  b.onLoad({filter:/occt-import-js\.wasm$/},async({path})=>({
    contents:gzipSync(await fs.readFile(path),{level:9}),loader:'binary'
  }));
  // Keep the vessel plume's erosion and scattering equations in sync
  // with the vendored renderer. Fail the build if its GLSL contract changes.
  b.onLoad({filter:/spray-volume\.glsl$/},async({path})=>{
    const [shader,field,trace]=await Promise.all([path,'vendor/cloud-lab/volume.glsl',
      'vendor/cloud-lab/trace.glsl'].map(f=>fs.readFile(f,'utf8')));
    function snippet(source,from,to){
      const start=source.indexOf(from),end=source.indexOf(to,start+1);
      if(start<0||end<0)throw Error('Missing Cloud Lab shader block '+from);
      return source.slice(start,end);
    }
    const common=[
      snippet(field,'float textureStrength()', 'const vec3 UP'),
      snippet(field,'vec4 noise3(', 'vec3 coord('),
      snippet(field,'float cell(', 'float macro('),
      snippet(trace,'float boundary(', 'vec3 scatter(')
    ].join('\n');
    return {contents:shader.replace('#include <cloudlab_mist>',common)
      .replace('#include <cloudlab_phase>',snippet(trace,'float phase=.22','\n'))
      .replace('#include <cloudlab_multiple>',snippet(trace,'float multiple=','\n')),loader:'text'};
  });
  b.onLoad({filter:/cloud-lab[/\\]index\.mjs$/}, async ({path})=>{
    const code=(await fs.readFile(path,'utf8'))
      .replace(/const finish=header\+[\s\S]*?const shapeSize/,`
        const finish=header+\`
          precision highp float;
          uniform highp sampler2D imageTex;
          uniform vec2 resolution;
          out vec4 frag;
          void main(){
            vec4 value=textureLod(imageTex,gl_FragCoord.xy/resolution,0.);
            // Unassociate for a straight-alpha PNG or canvas. The texture
            // upload restores the premultiplied terms before mip filtering.
            frag=vec4(value.rgb/max(value.a,1./255.),value.a);
          }\`;
        import noise from './cells.dat'
        import fieldSrc from './volume.glsl'
        import bakeSrc from './bake.glsl'
        import traceSrc from './trace.glsl'
        function source(name){return {'cells.dat':noise,'volume.glsl':fieldSrc,'bake.glsl':bakeSrc,'trace.glsl':traceSrc}[name]}
        const shapeSize`)
      .replace('alpha:false','alpha:true,premultipliedAlpha:false');
    return {contents:code,loader:'js'};
  });
  b.onLoad({filter:/cloud-lab[/\\]trace\.glsl$/},async({path})=>{
    const trace=await fs.readFile(path,'utf8');
    const end=trace.indexOf('  float travel=first+T*limit;');
    if(end<0||!trace.includes('vec3 fill=sky*'))throw Error('Cloud Lab trace layout changed');
    const transport=trace.slice(0,end)
      .replace('uniform vec3 eye,','vec3 eye; uniform vec3 ')
      .replace(/  vec3 fill=sky\*[\s\S]*?\n\}/,`
        // Direct visibility, multi-scatter and the sky + ground fill.
        float baseLight=kind==4?1.06:kind==6?.73:.24;
        float diffuse=.038+.095*h+(.16+.34*h)*openSky+
          .24*(.245+.19*(1.-h))+aperture.a*baseLight*.28;
        return vec3(exp(-tau),multiple+indirect+.041*aperture.a*baseLight,diffuse);
      }`);
    return {contents:transport+'  return sum;\n}\n'+await fs.readFile('src/cloud-volume.glsl','utf8'),loader:'text'};
  });
}};
// Models, textures, maps and sound live in assets/. They travel in the page
// as inert text and are decoded on demand by src/assets.js.
async function assetFiles(dir='assets',prefix=''){
  const found=[];
  for(const e of await fs.readdir(dir,{withFileTypes:true}).catch(()=>[])){
    if(e.name.startsWith('.'))continue;
    if(e.isDirectory())found.push(...await assetFiles(path.join(dir,e.name),prefix+e.name+'/'));
    else if(/\.(glb|webp|avif|png|jpg|bin|json|opus|ogg|m4a|wasm)$/.test(e.name))found.push([prefix+e.name,path.join(dir,e.name)]);
  }
  return found.sort(([a],[b])=>a<b?-1:1);
}
// The driver's place of every boat is written beside its Blender script.
async function stationFiles(root='tools/blender/fleet'){
  const found=[];
  for(const e of await fs.readdir(root,{withFileTypes:true}).catch(()=>[])){
    const file=path.join(root,e.name,'station.json');
    if(e.isDirectory()&&await fs.stat(file).catch(()=>null))found.push(['fleet/'+e.name+'-station.json',file]);
  }
  return found;
}
// --assets dirA,dirB lays other checkouts over this one: a builder sees his
// model in the simulator before it is merged.
async function allAssets(){
  const files=new Map([...await stationFiles(),...await assetFiles()]);
  const at=process.argv.indexOf('--assets'),extra=at<0?[]:process.argv[at+1].split(',');
  for(const dir of extra){
    for(const [name,file] of [...await stationFiles(path.join(dir,'../tools/blender/fleet')),...await assetFiles(dir)])files.set(name,file);
  }
  return files;
}
async function embedAssets(){
  const parts=[];
  for(const [name,file] of await allAssets())
    parts.push(`<script type="application/octet-stream" id="asset:${name}">${(await fs.readFile(file)).toString('base64')}</script>`);
  return parts.join('\n');
}
const cache=process.argv.includes('--cloud-cache');
const ww=process.argv.includes('--waveworks');
// A readable build for profiling and automated captures. Never published.
const dev=process.argv.includes('--dev');
if(ww&&cache)throw Error('Choose a simulator or the cloud cache.');
async function workerSource(path,entry){
  const source="import {"+entry+"} from './src/"+path+".js';"+entry+"()";
  // Numerical workers need only core math and textures. Omit the renderer and GLSL.
  const worker=await build({alias:{three:'./node_modules/three/build/three.core.js'},
    stdin:{contents:source,resolveDir:process.cwd()},bundle:true,
    format:'iife',target:'es2022',minify:true,write:false});
  return JSON.stringify(worker.outputFiles[0].text);
}
const define={
  __KEEL_SPECTRAL_WORKER__:await workerSource('spectral','startSpectralWorker'),
  __KEEL_WAKE_WORKER__:await workerSource('wake-worker','startWakeWorker')
};
if(!ww)define.__KEEL_WAVEWORKS__='undefined';
const inject=ww?['./waveworks/browser.js']:[];
const out=await build({define,inject,entryPoints:[cache?'src/bake.js':'src/app.js'],bundle:true,format:'iife',target:'es2022',minify:!dev,write:false,plugins:[cloudPlugin],external:['path','crypto','fs','node:fs/promises'],loader:{'.wasm':'binary','.dat':'binary','.gz':'binary','.glsl':'text','.png':'dataurl','.jpg':'dataurl'},legalComments:'inline'});
const js=out.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
if(cache){
  await fs.writeFile('bake.html','<!doctype html><meta charset="utf-8"><script>'+js+'</script>');
}else{
  // Keep the embedded simulator stable across Windows and Unix checkouts.
  const source=async path=>(await fs.readFile(path,'utf8')).replaceAll('\r\n','\n');
  const notices=ww?await Promise.all([
    'LICENSE.txt','LLVM-LICENSE.txt','WASI-LICENSE.txt','WASI-LICENSE-MIT.txt',
    'WASI-LICENSE-APACHE-LLVM.txt','WASI-COPYRIGHT.txt','WASI-cloudlibc.txt'
  ].map(name=>source('vendor/waveworks/'+name))):[];
  const extra=ww?'\n\nNVIDIA WaveWorks 2.2 · CPU wind waves, compiled for WebAssembly\nhttps://github.com/NVIDIA-RTX/WaveWorks-Library/tree/1b2ea624758041c86ff15d2d0da172288aee9a56\n'+notices.join('\n\n'):'';
  const license=await source('src/engine-credits.txt')+'\n\n'+await source('vendor/cdmx-eagle/CREDITS.txt')+'\n'+await source('vendor/cdmx-eagle/LICENSE')+'\n\nCloud Lab by Lovis Odin — https://github.com/lovisdotio/cloud-lab\n'+(await Promise.all(licenses.map(async path=>path+'\n'+await fs.readFile('node_modules/'+path,'utf8')))).join('\n\n');
  if(!ww)await fs.writeFile('NOTICES.txt',license);
  let css=await source('src/ui.css');
  for(const [key,path] of [['INTER','@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'],['MONO','@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2']])
    css=css.replace(key,(await fs.readFile('node_modules/'+path)).toString('base64'));
  let shell=await source('src/shell.html');
  if(ww)shell=shell.replace('Keel 41 · Boat simulator','KEEL · WaveWorks 2.2 test').replace('id="buildNo">41','id="buildNo" title="WaveWorks 2.2 test">WW 2.2');
  const assets=ww?'':await embedAssets();
  const html=shell.replace('/*STYLES*/',()=>css).replace('<!--ASSETS-->',()=>assets).replace('/*SIMULATOR*/',()=>js).replace('/*NOTICES*/',()=>(license+extra).replaceAll('&','&amp;').replaceAll('<','&lt;'));
  const pilot=process.argv.includes('--pilot'),hydro=process.argv.includes('--hydroplane');
  const wind=process.argv.includes('--windsea'),banks=process.argv.includes('--sandbanks');
  const scene=ww?'windsea':pilot?'pilot':hydro?'hydroplane':wind?'windsea':banks?'sandbanks':'';
  const file=dev?'Keel-dev.html':ww?'Keel-WaveWorks-2.2.html':pilot?'Keel-29-Pilot.html':hydro?'Keel-29-Hydroplane.html':wind?'Keel-29-Wind-Sea.html':banks?'Keel-29-Islands.html':'Keel.html';
  await fs.writeFile(file,scene?html.replace('<body>',`<body data-scene="${scene}">`):html);
  console.log(file,Math.round(html.length/1024),'KiB');
}
