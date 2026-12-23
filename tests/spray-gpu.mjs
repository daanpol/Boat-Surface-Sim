// The spray as it runs on the graphics card, read back from its state textures.
//   node tests/spray-gpu.mjs [Keel-dev.html]
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import {gpuSlot} from '../tools/gpu-slots.mjs';

const html=path.resolve(process.argv[2]??'Keel-dev.html');
const release=await gpuSlot();
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio']});
const done=name=>console.log('ok  '+name);
try{
  const page=await browser.newPage({viewport:{width:1280,height:720}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))});
  await page.addInitScript(()=>{
    window.KEEL_DEV=true;window.trialIndex=0;
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      const s=fn.toString();
      if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
      return request(fn);
    };
    window.run=async n=>{for(let i=0;i<n;i++){trialFrame(1000+trialIndex++*1000/60);if(i%2)await new Promise(r=>setTimeout(r,0))}};
    // Summary of all parcels: counts and extremes per kind, and a checksum.
    window.parcels=()=>{
      const {spray,renderer,sea,T}=KEEL,{parcels:p}=spray,t=p.read,n=t.width*t.height,get=i=>{
        const a=new Float32Array(4*n);renderer.readRenderTargetPixels(t,0,0,t.width,t.height,a,undefined,i);return a};
      const A=get(0),B=get(1),C=get(2),out={alive:0,finite:true,inside:0,kinds:[0,1,2,3].map(()=>({n:0,top:-99,oldest:0,low:99,old:0}))};
      const v=new T.Vector3();let sum=0;
      const word=new Uint32Array(A.buffer);
      for(let i=0;i<word.length;i++)sum=Math.imul(sum^word[i],16777619)>>>0;
      for(let i=0;i<4*n;i+=4){
        if(!(A[i+3]>=0)){if(Number.isNaN(A[i+3]))out.finite=false;continue}
        const kind=out.kinds[(C[i+3]|0)&3];
        for(let k=0;k<4;k++)if(!Number.isFinite(A[i+k]+B[i+k]+C[i+k]))out.finite=false;
        out.alive++;kind.n++;kind.top=Math.max(kind.top,A[i+1]);kind.low=Math.min(kind.low,A[i+1]);
        kind.oldest=Math.max(kind.oldest,A[i+3]);if(A[i+3]>=20&&A[i+1]>.1)kind.old++;
        if(((C[i+3]|0)&3)<2&&A[i+3]>.02&&sea.interior.contains(v.set(A[i],A[i+1],A[i+2])))out.inside++;
      }
      return {...out,sum};
    };
  });
  await page.goto(pathToFileURL(html).href+'#spray',{timeout:240000});
  await page.waitForFunction(()=>window.trialFrame,null,{timeout:240000});
  await page.keyboard.press('h');
  const run=n=>page.evaluate(n=>window.run(n),n),read=()=>page.evaluate(()=>window.parcels()),act=a=>page.evaluate(a=>KEEL.action(a),a);

  await page.keyboard.down('KeyW');
  await run(240);
  let s=await read();
  const [cluster,drop,mist]=s.kinds;
  assert.ok(s.finite,'every parcel has a finite state');
  assert.ok(cluster.n>9000&&drop.n>5000&&mist.n>300,JSON.stringify(s.kinds));
  assert.ok(cluster.top>1.5&&cluster.top<25,'height '+cluster.top);
  assert.ok(cluster.low>-3,'parcels end at the surface, lowest '+cluster.low);
  done(`${s.alive} parcels alive, clusters up to ${cluster.top.toFixed(1)} m`);
  assert.equal(s.inside,0,'liquid parcels inside the dry cabin');
  done('no liquid inside the cabin');

  await page.evaluate(()=>KEEL.pause(true));
  await run(2);
  const still=await read();
  await run(12);
  assert.equal((await read()).sum,still.sum,'a pause freezes every parcel');
  await act('step');await run(1);
  const stepped=await page.evaluate(()=>KEEL.spray.parcels.steps),after=await read();
  assert.notEqual(after.sum,still.sum);
  await run(5);
  assert.equal(await page.evaluate(()=>KEEL.spray.parcels.steps),stepped);
  assert.equal((await read()).sum,after.sum,'one step moves once');
  done('pause and single step');

  await act('reset');await page.evaluate(()=>KEEL.pause(true));await run(1);
  assert.equal((await read()).alive,0,'reset clears the air');
  const replay=async()=>{
    await act('reset');await page.evaluate(()=>{KEEL.pause(true);KEEL.pilot.held=1});
    for(let i=0;i<150;i++)await act('step');
    await run(20);
    return read();
  };
  const first=await replay(),again=await replay();
  assert.ok(first.alive>300);
  assert.equal(first.sum,again.sum,'the same trial gives the same parcels');
  done('reset and replay, '+first.alive+' parcels identical');

  await act('reset');await page.evaluate(()=>{KEEL.pilot.held=null;KEEL.pause(false)});
  await run(600);
  const before=(await read()).kinds[2].n;
  await page.keyboard.up('KeyW');
  await page.evaluate(()=>{for(const d of KEEL.drives.items)d.enabled=false;KEEL.body.v.set(0,0,0)});
  await run(20.5*60);
  const late=(await read()).kinds[2];
  assert.ok(late.old>20,`mist hangs for twenty seconds, ${late.old} of ${before} left above the water`);
  await run(12*60);
  assert.equal((await read()).kinds[2].n,0,'and is gone after thirty-two');
  done(`mist: ${late.old} parcels older than 20 s, all gone 12 s later`);
  assert.deepEqual(errors,[]);
  done('no page or GL errors');
}finally{await browser.close();release()}
