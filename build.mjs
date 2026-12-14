import {build} from 'esbuild';
import fs from 'node:fs/promises';
const licenses=['three/LICENSE','lucide/LICENSE','@fontsource-variable/inter/LICENSE','@fontsource/ibm-plex-mono/LICENSE','occt-import-js/dist/license.occt-import-js.txt','occt-import-js/dist/license.occt.txt'];
// Retain Cloud Lab's field construction, light volume and ray integration.
// Store three linear transport terms plus opacity instead of applying the
// standalone viewer's sky, bloom, film curve and gamma inside the volume.
const cloudPlugin={name:'cloud-transport',setup(b){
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
