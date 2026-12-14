import test from 'node:test';
import assert from 'node:assert/strict';
import { driveMix, impactLevel, MarineSound } from '../src/sound.js';

const unit=(type,x=0)=>({type,x,y:.5,z:6,enabled:true,thrust:14000});
function single(type,throttle,telemetry={}) {
  const d=unit(type);
  return driveMix({items:[d],telemetry:[{immersion:1,thrust:d.thrust*throttle,...telemetry}]},{throttle})[type];
}

test('Engine speed follows throttle, load and immersion, with a bounded unloaded rev flare',()=>{
  const idle=single('stern',0), cruise=single('stern',.5), wot=single('stern',1);
  const ventilated=single('stern',1,{immersion:0,thrust:0});
  assert.ok(idle.rpm>0 && idle.rpm<cruise.rpm && cruise.rpm<wot.rpm);
  assert.ok(ventilated.rpm>wot.rpm && ventilated.rpm<1.15*wot.rpm);
  assert.equal(ventilated.load,0);
  assert.equal(ventilated.churn,0);
  assert.equal(single('stern',-.5).rpm,cruise.rpm);
});

test('A reversing jet bucket redirects the discharge without shutting down the pump',()=>{
  const ahead=single('jet',.8);
  const neutral=single('jet',.8,{thrust:0,bucket:1/1.58});
  const astern=single('jet',-.8,{thrust:-6496,bucket:1});
  assert.equal(neutral.load,ahead.load);
  assert.equal(astern.rpm,ahead.rpm);
  assert.ok(astern.bucket>neutral.bucket && neutral.bucket>ahead.bucket);
});

test('Only powered, enabled units contribute. Transverse electric drives respond to lateral command',()=>{
  const items=[unit('stern',-.7),unit('stern',.7),unit('ducktail'),{...unit('electric'),heading:90}];
  const telemetry=items.map(()=>({immersion:1,thrust:2800}));
  const mix=input=>driveMix({items,telemetry},input);
  assert.equal(mix({throttle:.6}).stern.position.x,0);
  assert.equal(mix({throttle:.6}).electric,undefined);
  assert.ok(mix({lateral:-.7}).electric.rpm>0);
  items[0].enabled=false;
  assert.equal(mix({throttle:.6}).stern.position.x,.7);
  items[1].enabled=false;
  assert.deepEqual(mix({throttle:.6}),{});
});

test('A substep impact is retained through the next physics step and cleared on reset',()=>{
  const body={mass:8500,stats:{bowImpactN:0}};
  const sound=new MarineSound();
  assert.equal(impactLevel(body),0);
  body.stats.bowImpactN=30000;
  const medium=impactLevel(body);
  sound.capture(body);
  body.stats.bowImpactPower=550000;
  sound.capture(body);
  const peak=impactLevel(body);
  assert.ok(peak>medium && peak<=1);
  body.stats={}; sound.capture(body);
  assert.equal(sound.peak,peak);
  sound.reset();
  assert.equal(sound.peak,0);
});

// With CHROME set, exercise real AudioParams, buffers and mixer automation.
// Offline rendering needs neither an audio device nor real-time playback.
if (process.env.CHROME) test('Stereo engine, impact, underwater low-pass, disabled drive, mute and pause',async()=>{
  const { chromium }=await import('playwright-core');
  const { build }=await import('esbuild');
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
    export { MarineSound } from './src/sound.js';
    export { Vector3, Quaternion } from 'three';
  `},bundle:true,format:'iife',globalName:'audio',write:false});
  const browser=await chromium.launch({executablePath:process.env.CHROME});
  try {
    const page=await browser.newPage();
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const result=await page.evaluate(async()=>{
      const {MarineSound,Vector3,Quaternion}=window.audio;
      const rate=48000;
      window.AudioContext=class extends OfflineAudioContext {
        constructor(){super(2,rate*8,rate)}
      };
      const sound=new MarineSound();
      sound.unlock();
      const ctx=sound.ctx;
      const body={pos:new Vector3(),v:new Vector3(),q:new Quaternion(),cg:new Vector3(),mass:8500,stats:{}};
      const d={type:'jet',x:0,y:0,z:6,thrust:14000,enabled:true};
      const args={body,boat:{length:12},dt:.05,pilot:{input:{throttle:1},mode:0},
        camera:{position:new Vector3(0,3,14),quaternion:new Quaternion()},
        sea:{time:0,uniforms:{eyeDepth:{value:0}}},env:{wave:.4,wind:8,period:4},
        drives:{items:[d],telemetry:[{immersion:1,thrust:14000}]}};
      const updates=Array.from({length:160},(_,i)=>ctx.suspend(i/20).then(()=>{
        const second=Math.floor(i/20);
        args.sea.time=i/20;
        args.sea.uniforms.eyeDepth.value=second===1?2:0;
        d.enabled=second!==2 && second!==3;
        args.env.waterVolume=[0,1,2].includes(second)?0:1;
        args.env.volume=second===4?0:.65;
        args.paused=second===6;
        body.stats.bowImpactN=i===70?160000:0;
        sound.update(args);
        return ctx.resume();
      }));
      const b=await ctx.startRendering();await Promise.all(updates);
      const x=b.getChannelData(0), y=b.getChannelData(1);
      const rms=z=>Math.sqrt(z.reduce((s,n)=>s+n*n,0)/z.length);
      return Array.from({length:8},(_,k)=>{
        const start=(k+.5)*rate;
        const z=x.slice(start,start+rate/2);
        return {level:rms(z),treble:rms(z.map((n,j)=>j?n-z[j-1]:0)),
          stereo:rms(z.map((n,j)=>n-y[start+j])),peak:z.reduce((p,n)=>Math.max(p,Math.abs(n)),0)};
      });
    });
    for(const segment of result) assert.ok(segment.peak<1);
    assert.ok(result[0].level>.025 && result[0].stereo>.005);
    assert.ok(result[1].treble<result[0].treble*.5);
    assert.ok(result[2].level<1e-6);
    assert.ok(result[3].peak>.15);
    assert.equal(result[4].level,0);
    assert.ok(result[5].level>.025);
    assert.equal(result[6].level,0);
    assert.ok(result[7].level>.025);
  } finally {await browser.close();}
});
