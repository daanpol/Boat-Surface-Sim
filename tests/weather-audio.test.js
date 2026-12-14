import test from 'node:test';
import assert from 'node:assert/strict';

// Render the complete weather mix in Chromium without a physical audio
// device. Use zero throttle and calm water for an ambient noise reference.
if(process.env.CHROME)test('Rain intensity, submerged drops, thunder, water bus, pause and mute',async()=>{
  const {chromium}=await import('playwright-core');
  const {build}=await import('esbuild');
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
    export { MarineSound } from './src/sound.js';
    export { Vector3, Quaternion } from 'three';
  `},bundle:true,format:'iife',globalName:'audio',write:false});
  const browser=await chromium.launch({executablePath:process.env.CHROME});
  try{
    const page=await browser.newPage();
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const levels=await page.evaluate(async()=>{
      const {MarineSound,Vector3,Quaternion}=window.audio;
      const rate=48000;
      window.AudioContext=class extends OfflineAudioContext {
        constructor(){super(2,rate*8,rate)}
      };
      const sound=new MarineSound();
      sound.unlock();
      const ctx=sound.ctx;
      const scene={
        body:{pos:new Vector3(),v:new Vector3(),q:new Quaternion(),cg:new Vector3(),mass:8500,stats:{}},
        boat:{length:12},dt:.05,pilot:{input:{},mode:0},
        camera:{position:new Vector3(0,3,14),quaternion:new Quaternion()},
        sea:{time:0,uniforms:{eyeDepth:{value:0}},weather:{thunder:0}},
        env:{wave:0,wind:0,period:4},drives:{items:[],telemetry:[]}
      };
      const updates=Array.from({length:160},(_,i)=>ctx.suspend(i/20).then(()=>{
        const s=Math.floor(i/20);
        scene.sea.time=i/20;
        scene.env.rain=[0,2,70,70,0,70,70,70][s];
        scene.sea.uniforms.eyeDepth.value=s===3?2:0;
        scene.sea.weather.thunder=s>=4?1:0;
        scene.env.waterVolume=s===5?0:1;
        scene.env.volume=s===7?0:.65;
        scene.paused=s===6;
        sound.update(scene);
        return ctx.resume();
      }));
      const b=await ctx.startRendering();await Promise.all(updates);
      const left=b.getChannelData(0),right=b.getChannelData(1);
      const rms=x=>Math.sqrt(x.reduce((s,n)=>s+n*n,0)/x.length);
      return Array.from({length:8},(_,s)=>{
        const k=(s+.5)*rate,x=left.slice(k,k+rate/2);
        return {level:rms(x),treble:rms(x.map((v,j)=>j?v-x[j-1]:0)),
          stereo:rms(x.map((v,j)=>v-right[k+j])),peak:x.reduce((p,n)=>Math.max(p,Math.abs(n)),0)};
      });
    });
    const [calm,drizzle,storm,under,thunder,busOff,paused,muted]=levels;
    assert.ok(levels.every(s=>s.peak<1));
    assert.ok(drizzle.treble>2*calm.treble);
    assert.ok(storm.level>2*drizzle.level&&storm.stereo>.005);
    assert.ok(under.treble<.25*storm.treble);
    assert.ok(thunder.level>storm.level&&thunder.treble<storm.treble);
    for(const segment of [busOff,paused,muted])assert.equal(segment.level,0);
  }finally{await browser.close()}
});
