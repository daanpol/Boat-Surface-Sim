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
const done=name=>console.log('ok  '+name),second=64;
try{
  const page=await browser.newPage({viewport:{width:1280,height:720}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500))});
  await page.addInitScript(()=>{
    // 1000/64 ms has an exact binary value, so equal runs see equal times.
    window.KEEL_DEV=true;window.trialIndex=0;
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      const s=fn.toString();
      if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
      return request(fn);
    };
    window.run=async n=>{for(let i=0;i<n;i++){trialFrame(1000+trialIndex++*15.625);if(i%2)await new Promise(r=>setTimeout(r,0))}};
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
  await run(4*second);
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
  await run(10*second);
  const before=(await read()).kinds[2].n;
  await page.keyboard.up('KeyW');
  await page.evaluate(()=>{for(const d of KEEL.drives.items)d.enabled=false;KEEL.body.v.set(0,0,0)});
  await run(20.5*second);
  const late=(await read()).kinds[2];
  assert.ok(late.old>20,`mist hangs for twenty seconds, ${late.old} of ${before} left above the water`);
  await run(12*second);
  assert.equal((await read()).kinds[2].n,0,'and is gone after thirty-two');
  done(`mist: ${late.old} parcels older than 20 s, all gone 12 s later`);
  // Which sources feed the air, and what the settings switch off. The picture
  // is compared with one without any spray, pixel by pixel.
  await page.evaluate(()=>{
    for(const d of KEEL.drives.items)d.enabled=true;
    window.view=()=>{
      const gl=KEEL.renderer.getContext(),w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,p=new Uint8Array(4*w*h);
      trialFrame(1000+trialIndex++*15.625);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,p);
      return p;
    };
    window.differs=(a,b,by=6)=>{
      let n=0;
      for(let i=0;i<a.length;i+=4)if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>by)n++;
      return n/(a.length/4);
    };
  });
  await act('reset');await page.evaluate(()=>KEEL.pause(false));
  await page.keyboard.down('KeyW');await run(6*second);
  const shares=await page.evaluate(()=>{
    const {env}=KEEL,out={},set=(bow,drive)=>KEEL.set({sprayGain:bow,driveSprayGain:drive,crestSprayGain:0});
    KEEL.set({antiAliasing:'off',autoExposure:false,wave:.2,wind:4});
    KEEL.pause(true);
    set(1,1);view();const all=view();
    out.drift=differs(all,view(),2);
    set(0,0);view();const none=view();
    set(1,0);view();out.bow=differs(view(),none);
    set(0,1);view();out.drive=differs(view(),none);
    set(1,1);view();out.all=differs(view(),none);out.restored=differs(view(),all,2);
    for(const mode of ['off','performance','ultra','high']){env.sprayVolume=mode;view();out[mode]=[differs(view(),none),KEEL.spray.parcels.quality]}
    env.xray=true;view();out.xray=KEEL.spray.visible;env.xray=false;view();
    out.glError=KEEL.renderer.getContext().getError();
    return out;
  });
  console.log(shares);
  assert.equal(shares.drift,0,'a paused picture stands still');
  assert.equal(shares.restored,0,'gains come back without a new trial');
  assert.ok(shares.bow>.004&&shares.drive>.004);
  assert.ok(shares.all>Math.max(shares.bow,shares.drive));
  for(const mode of ['off','performance','ultra','high'])assert.ok(shares[mode][0]>.6*shares.all,mode+' keeps the spray');
  assert.deepEqual(['off','performance','ultra','high'].map(m=>shares[m][1]),['performance','performance','ultra','high']);
  assert.equal(shares.xray,false,'X-ray hides the spray');
  done('bow and drive gains, four qualities, X-ray');

  // Fog that closes the horizon must not swallow spray next to the lens.
  const fog=await page.evaluate(()=>{
    KEEL.set({fog:.78,sprayGain:1,driveSprayGain:1});view();const thick=view();
    KEEL.set({sprayGain:0,driveSprayGain:0});view();const out=differs(thick,view(),3);
    KEEL.set({fog:0,sprayGain:1,driveSprayGain:1});
    return out;
  });
  assert.ok(fog>.004,'spray in fog '+fog);
  done('near spray stays in fog');
  assert.equal(shares.glError,0);
  assert.deepEqual(errors,[]);
  done('no page or GL errors');
}finally{await browser.close();release()}
