// Find out where two runs of the same trial part ways: physics, emitters or
// the parcels on the card.
//   node tools/spray/replay.mjs [Keel-dev.html] [steps]
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import {gpuSlot} from '../gpu-slots.mjs';

const html=path.resolve(process.argv[2]??'Keel-dev.html'),steps=+(process.argv[3]??150);
const release=await gpuSlot();
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--mute-audio']});
try{
  const page=await browser.newPage({viewport:{width:960,height:540}});
  page.on('pageerror',e=>console.log('page error',e.message));
  await page.addInitScript(()=>{
    // 1000/64 ms has an exact binary value. With 1000/60 the time between two
    // pictures rounds differently in each run, and the throttle follows it.
    window.KEEL_DEV=true;window.trialIndex=0;
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      const s=fn.toString();
      if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
      return request(fn);
    };
    const mix=(sum,array)=>{
      const word=new Uint32Array(array.buffer,array.byteOffset,array.byteLength>>2);
      for(let i=0;i<word.length;i++)sum=Math.imul(sum^word[i],16777619)>>>0;
      return sum;
    };
    window.trace=steps=>{
      const {spray,renderer,body}=KEEL,p=spray.parcels,rows=[],hull=[],commit=p?.commit,move=body.step;
      // Every step: what the hull did and what the sources asked for. Builds
      // before 42 have no parcels on the card and only show the hull.
      body.step=function(...args){
        const out=move.apply(this,args);
        hull.push([...this.pos.toArray(),...this.v.toArray(),...this.q.toArray(),...this.omega.toArray()]);
        return out;
      };
      if(p)p.commit=function(s){
        const l=this.list;
        rows.push([mix(7,new Float32Array(l.rows().flatMap(r=>Object.values(r)))),s.crestCount??0]);
        return commit.call(this,s);
      };
      KEEL.action('reset');KEEL.pause(true);KEEL.pilot.held=1;
      for(let i=0;i<steps;i++)KEEL.action('step');
      const states=[];
      for(let k=0;k<24;k++){
        trialFrame(1000+trialIndex++*15.625);
        if(!p)continue;
        const t=p.read,a=new Float32Array(4*t.width*t.height);
        renderer.readRenderTargetPixels(t,0,0,t.width,t.height,a,undefined,0);
        states.push([rows.length,p.steps,mix(7,a)]);
      }
      delete body.step;if(p)delete p.commit;
      return {rows,states,hull};
    };
  });
  await page.goto(pathToFileURL(html).href+'#spray',{timeout:240000});
  await page.waitForFunction(()=>window.trialFrame,null,{timeout:240000});
  await page.keyboard.press('h');
  await page.evaluate(()=>{for(let i=0;i<120;i++)trialFrame(1000+trialIndex++*15.625)});
  const [a,b]=[await page.evaluate(n=>trace(n),steps),await page.evaluate(n=>trace(n),steps)];
  const first=(x,y,k)=>{const i=x.findIndex((r,i)=>r[k]!==y[i]?.[k]);return i<0?'same':'differs from '+i};
  const gap=a.hull.map((r,i)=>Math.max(...r.map((x,k)=>Math.abs(x-(b.hull[i]?.[k]??NaN)))));
  console.log({steps:[a.hull.length,b.hull.length],hull:gap.findIndex(x=>x!==0)<0?'same':'differs from '+gap.findIndex(x=>x!==0),
    gapAt:Object.fromEntries([0,1,10,50,90,gap.length-1].map(i=>[i,gap[i]])),
    emitters:first(a.rows,b.rows,0),crestParcels:first(a.rows,b.rows,1),
    stepsPerPicture:first(a.states,b.states,1),parcels:first(a.states,b.states,2)});
  const names=['x','y','z','vx','vy','vz','qx','qy','qz','qw','wx','wy','wz'];
  console.log('step 0, first run minus second',Object.fromEntries(names.map((n,k)=>[n,a.hull[0][k]-b.hull[0][k]]).filter(([,d])=>d)));
}finally{await browser.close();release()}
