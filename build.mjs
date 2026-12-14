import {build} from 'esbuild';
import fs from 'node:fs/promises';
const licenses=['three/LICENSE','lucide/LICENSE','@fontsource-variable/inter/LICENSE','@fontsource/ibm-plex-mono/LICENSE','occt-import-js/dist/license.occt-import-js.txt','occt-import-js/dist/license.occt.txt'];
const cloudPlugin={name:'panorama',setup(b){
  // Adapt Cloud Lab's perspective camera into a cached hemispherical layer.
  // sqrt(elevation sine) distributes extra pixels near the horizon.
  b.onLoad({filter:/cloud-lab[/\\]index\.mjs$/}, async ({path})=>{
    const code=(await fs.readFile(path,'utf8'))
      .replace(/async function source[\s\S]*?const shapeSize/,`
        import noise from './cells.dat'
        import fieldSrc from './volume.glsl'
        import bakeSrc from './bake.glsl'
        import traceSrc from './trace.glsl'
        function source(name){return {'cells.dat':noise,'volume.glsl':fieldSrc,'bake.glsl':bakeSrc,'trace.glsl':traceSrc}[name]}
        const shapeSize`)
      .replace('alpha:false','alpha:true,premultipliedAlpha:false')
      .replace('grain*.009,1.);','grain*.004,1.-textureLod(imageTex,uv,0.).a);');
    return {contents:code,loader:'js'};
  });
  b.onLoad({filter:/cloud-lab[/\\]trace\.glsl$/},async({path})=>{
    const code=(await fs.readFile(path,'utf8')).replace(/  vec3 rd=normalize\(front.*;/,`
      vec2 pano=(gl_FragCoord.xy+subpixel)/resolution;
      float longitude=(pano.x-.5)*6.28318530718;
      float sy=pano.y*pano.y;
      float sx=sqrt(max(0.,1.-sy*sy));
      vec3 rd=vec3(sx*sin(longitude),sy,sx*cos(longitude));`)
      .replace('film(rad*(1.-.47*dot(edge,edge)))','film(rad)');
    return {contents:code,loader:'text'};
  });
}};
const cache=process.argv.includes('--cloud-cache');
const out=await build({entryPoints:[cache?'src/bake.js':'src/app.js'],bundle:true,format:'iife',target:'es2022',minify:true,write:false,plugins:[cloudPlugin],external:['path','crypto','fs'],loader:{'.wasm':'binary','.dat':'binary','.glsl':'text','.png':'dataurl'},legalComments:'inline'});
const js=out.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
if(cache){
  await fs.writeFile('bake.html','<!doctype html><meta charset="utf-8"><script>'+js+'</script>');
}else{
  const license='Cloud Lab by Lovis Odin — https://github.com/lovisdotio/cloud-lab\n'+(await Promise.all(licenses.map(async path=>path+'\n'+await fs.readFile('node_modules/'+path,'utf8')))).join('\n\n');
  await fs.writeFile('NOTICES.txt',license);
  let css=await fs.readFile('src/ui.css','utf8');
  for(const [key,path] of [['INTER','@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'],['MONO','@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2']])
    css=css.replace(key,(await fs.readFile('node_modules/'+path)).toString('base64'));
  const html=(await fs.readFile('src/shell.html','utf8')).replace('/*STYLES*/',()=>css).replace('/*SIMULATOR*/',()=>js).replace('/*NOTICES*/',()=>license.replaceAll('&','&amp;').replaceAll('<','&lt;'));
  await fs.writeFile('Keel.html',html);
  console.log('Keel.html',Math.round(html.length/1024),'KiB');
}
