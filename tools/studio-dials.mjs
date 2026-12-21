import fs from 'node:fs';
import {chromium} from 'playwright-core';
const browser=await chromium.launch({executablePath:process.env.CHROME});
try{
  const page=await browser.newPage();
  const source=fs.readFileSync('src/cockpit.js','utf8').split('const tau=')[1].split('export function makeGauge')[0];
  const frames=await page.evaluate('(()=>{const T={MathUtils:{clamp:(v,a,b)=>Math.max(a,Math.min(v,b))}};const tau='+source+`
    const frames={},s={heading:314,speed:44.2,rpm:4300,max:6600,pitch:4,roll:2,throttle:66,trim:4};
    for(const k in dials)s[k]??=k.startsWith('rpm')?4300:k.startsWith('power')?655:k.startsWith('wet')?98:k.startsWith('trim')?3:48;
    for(const style of ['sport','ivory']){
      for(const k of [...Object.keys(dials),'race','nav','motor','card']){
        const c=document.createElement('canvas'),ctx=c.getContext('2d');
        c.width=560;c.height=268;
        if(dials[k]||k==='card'){
          c.width=c.height=256;
          if(k==='card')compassCard(ctx,s);
          else dial(ctx,k,s,style==='ivory',false);
        }else panel(ctx,k,s,c.width,c.height,false);
        frames[style+'-'+k]=c.toDataURL().split(',')[1];
      }
    }
    return frames;
  })()`);
  fs.mkdirSync('node_modules/studio-dials',{recursive:true});
  for(const [k,v] of Object.entries(frames))fs.writeFileSync('node_modules/studio-dials/'+k+'.png',Buffer.from(v,'base64'));
}finally{await browser.close()}
