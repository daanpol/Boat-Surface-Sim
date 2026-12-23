// Turn the rendered maps of the plant kit into the files that ship.
//   node tools/plants/pack.mjs [--from "C:/.../hz/tmp/plants"]
// Reads atlas-color.png, atlas-normal.png, atlas.json, barks-color.png, barks-height.png, barks.json
// (tools/blender/plants) and writes WebP and one small JSON into assets/plants.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const args={from:path.join(process.env.HZ_TMP||'C:/Claude Scratch/BoatSim/hz/tmp','plants')};
for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
const out='assets/plants';
await fs.mkdir(out,{recursive:true});
const read=name=>sharp(path.join(args.from,name));
const sizes={};
async function save(name,image,options){
  const info=await image.webp({effort:6,smartSubsample:true,...options}).toFile(path.join(out,name));
  sizes[name]=info.size;
}
// Alpha stays lossless: it decides every silhouette.
await save('leaf-color.webp',read('atlas-color.png'),{quality:84,alphaQuality:100});
// Half the size is enough for slopes, light passing through and contact shadow.
const {width}=await read('atlas-normal.png').metadata();
await save('leaf-normal.webp',sharp(await read('atlas-normal.png').resize(width/2,null,{kernel:'mitchell'}).toBuffer()),{quality:88,alphaQuality:70});
await save('bark-color.webp',read('barks-color.png').removeAlpha(),{quality:80});
await save('bark-height.webp',read('barks-height.png').greyscale(),{quality:78});
const layout=JSON.parse(await fs.readFile(path.join(args.from,'atlas.json'),'utf8'));
const barks=JSON.parse(await fs.readFile(path.join(args.from,'barks.json'),'utf8'));
await fs.writeFile(path.join(out,'maps.json'),JSON.stringify({leaf:layout,bark:barks}));
for(const name of ['plants.bin','plants.json','maps.json'])sizes[name]=(await fs.stat(path.join(out,name)).catch(()=>({size:0}))).size;
let total=0;
for(const [name,size] of Object.entries(sizes)){total+=size;console.log(name.padEnd(18),(size/1024).toFixed(0).padStart(6),'KiB')}
console.log('total'.padEnd(18),(total/1024).toFixed(0).padStart(6),'KiB');
