// Trunks as obstacles: node tools/geo/solids.mjs <place> [reach]
// Reads trees.bin the way the page does and takes variant and scale from the
// plants kit, so that the race logic hits exactly the wood that is drawn. Run it
// after tools/geo/build.py and after every new build of the plants kit.
import fs from 'node:fs/promises';
import {openPack} from '../../src/world/pack.js';
import {chooseVariants} from '../../src/world/plant-layout.js';
import {readTrees} from '../../src/world/trees.js';

const [,,place,reach='60']=process.argv,wood=['bald_cypress','cypress_stump','cypress_snag','cypress_log'];
const chartFile=`src/world/${place}-chart.js`;
const {default:chart}=await import(`../../${chartFile}?`+Date.now());
const kit=JSON.parse(await fs.readFile('assets/plants/plants.json','utf8'));
const list=await readTrees(openPack(new Uint8Array(await fs.readFile(`assets/world/${place}/trees.bin`))));

let id=0;
const species=new Map(Object.entries(kit.species).map(([name,info])=>[name,{...info,
  variants:info.variants.map(v=>({...v,id:id++,crown:v.radius}))}]));
const trunk=[...species.values()].flatMap(s=>s.variants);
const p=chooseVariants({species},list),solids=[];
const away=(x,z)=>Math.min(...chart.line.map(([a,b])=>Math.hypot(a-x,b-z)));
let tight=Infinity,where='';
for(let i=0;i<p.count;i++){
  const name=list.species[list.kind[i]];
  if(!wood.includes(name)||p.y[i]>.6)continue;
  const d=away(p.x[i],p.z[i]);
  if(d>+reach)continue;
  const v=trunk[p.variant[i]],round=n=>Math.round(n*100)/100;
  if(name==='cypress_log'){
    solids.push([round(p.x[i]),round(p.z[i]),round(.3*p.scale[i]),round(p.height[i]*.9),round(p.yaw[i])]);
    continue;
  }
  // A little thinner than the wood: a touch of the bark is not a crash.
  const r=round(.92*p.scale[i]*(v.trunk??.055*v.height));
  solids.push([round(p.x[i]),round(p.z[i]),r]);
  if(d-r<tight){tight=d-r;where=`${name} at ${p.x[i].toFixed(1)}, ${p.z[i].toFixed(1)}`}
}
const text=await fs.readFile(chartFile,'utf8');
await fs.writeFile(chartFile,text.replace(/\n  solids:\[.*\],\n/,`\n  solids:${JSON.stringify(solids)},\n`));
const free=solids.reduce((m,s)=>Math.max(m,s[2]),0);
console.log(`${solids.length} solids within ${reach} m of the line, thickest ${free} m, least room beside the line ${tight.toFixed(2)} m (${where})`);
