// Build an offline side-by-side review. Keep source photographs local.
import fs from 'node:fs';
import path from 'node:path';
const root='References/KEEL35';
const read=(file)=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const items=JSON.parse(fs.readFileSync('models/reference-photos.json','utf8')),poses=read('poses.json');
const names={
  "aquarama": "Riva Aquarama Special",
  "warpath": "Apache 41 Warpath",
  "b24": "Mannerfelt B24 V-13",
  "pwc": "Sea-Doo RXP-X 325 RS",
  "sport": "Sea Ray SPX 190 OB",
  "f1": "DAC Team Vietnam No. 1",
  "unlimited": "U-11 Miss FLAV-R-PAC",
  "cat": "MTI 340X",
  "offshore": "Cigarette 42X",
  "aster": "Windy 39 Camira"
};
const angles=['Port side','Bow quarter','Stern','Plan','Racing profile','Starboard','Race profile','Race profile','Starboard','Plan · cropped','Starboard','Bow quarter'];
const out=process.argv[2]||root;
const gallery=fs.readFileSync('tools/gallery.html','utf8')
  .replace('/*DATA*/',()=>JSON.stringify(items).replaceAll('<','\\u003c'))
  .replace('/*NAMES*/',()=>JSON.stringify(names));
fs.writeFileSync(path.join(root,'index.html'),gallery);
const occurrences={};
for(const [i,p] of poses.entries()){
  const m=items.find(a=>a.boat===p.boat&&a.src.includes('/'+p.photo+'.'));
  if(!m)throw Error('Missing photograph '+p.photo);
  if(!fs.existsSync(path.join(root,m.src)))throw Error('Missing local photo '+m.src);
  const slot=occurrences[p.boat]||0;
  occurrences[p.boat]=slot+1;
  p.title=names[p.boat];
  p.angle=angles[i];
  p.photoSrc=m.src;
  p.source=m.source;
  p.count=items.filter(a=>a.boat===p.boat).length;
  p.model='KEEL-35-fit'+(slot||'')+'-'+p.boat+'.png';
  for(const key of ['bow','aft','helm','above','side','fore','fore-plan','fore-quarter','model']){
    const file=key==='model'?p.model:'KEEL-35-'+key+'-'+p.boat+'.png';
    if(path.resolve(out)!==path.resolve(root))fs.copyFileSync(path.join(out,file),path.join(root,file));
  }
}
fs.writeFileSync(path.join(root,'compare.html'),fs.readFileSync('tools/review.html','utf8').replace('/*DATA*/',()=>JSON.stringify(poses).replaceAll('<','\\u003c')));
