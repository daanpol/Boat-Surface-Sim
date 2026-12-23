import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {Listener} from '../src/listener.js';

function setup(mode){
  return {pilot:{mode,shot:{}},camera:{position:new Vector3(0,0,-18)},
    body:{pos:new Vector3(),v:new Vector3(0,0,-40)},boat:{fleetId:'b24'},
    env:{wind:3,windDirection:90},sea:{time:0,uniforms:{eyeDepth:{value:0}}}};
}
const right=new Vector3(1,0,0);
test('The two flyby cameras hear the pass, with no Doppler impulse on cuts or orbit drags',()=>{
  for(const mode of [6,10]){
    const mic=new Listener(), args=setup(mode);
    const sample=()=>mic.sample(args,right);
    assert.equal(sample().doppler,1);
    args.sea.time+=.1;
    const inbound=sample();
    assert.ok(inbound.doppler>1.12);
    assert.equal(inbound.airspeed,3);
    assert.equal(inbound.cross,-1);
    args.body.pos.z=-32;args.sea.time+=.1;
    assert.ok(sample().doppler<.9);
    args.pilot.shot={};args.camera.position.z=-200;args.sea.time+=.1;
    assert.equal(sample().doppler,1);
    args.pilot.mode=0;args.sea.time+=.1;args.camera.position.x=400;
    assert.equal(sample().doppler,1);
  }
});
test('Helicopter wind follows its own airspeed, while the rider and the enclosed pilot have different shelter',()=>{
  const mic=new Listener(), args=setup(11);
  const sample=()=>mic.sample(args,right);
  sample();
  args.sea.time+=.1;args.camera.position.z-=4;args.pilot.shot.bank=-.08;
  const follow=sample();
  assert.ok(follow.airspeed>40);
  assert.equal(follow.doppler,1);
  assert.equal(follow.bank,-.8);
  args.sea.time+=.1;
  assert.equal(sample().airspeed,3);
  args.pilot.mode=3;
  const sheltered=sample();
  args.boat.fleetId='aquarama';
  const open=sample();
  args.boat.fleetId='pwc';
  const rider=sample();
  assert.ok(sheltered.exposure<open.exposure&&open.exposure<rider.exposure);
  assert.ok(sheltered.structure>open.structure&&open.structure>rider.structure);
});

if(process.env.CHROME)test('Offline camera mix separates hull resonance, slipstream and local rotor audio',async()=>{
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
    const result=await page.evaluate(async()=>{
      const {MarineSound,Vector3,Quaternion}=window.audio;
      const rate=32000, modes=[1,3,1,1,3,10,11,11,1,11,11,11,11];
      window.AudioContext=class extends OfflineAudioContext {
        constructor(){super(2,rate*modes.length,rate)}
      };
      const sound=new MarineSound();sound.unlock();
      const ctx=sound.ctx;
      const scene={
        body:{pos:new Vector3(),v:new Vector3(),q:new Quaternion(),cg:new Vector3(),mass:1900,stats:{}},
        boat:{length:7.3,fleetId:'b24'},dt:.05,pilot:{input:{throttle:1},mode:1,shot:{}},
        camera:{position:new Vector3(0,2,6),quaternion:new Quaternion()},
        sea:{time:0,uniforms:{eyeDepth:{value:0}}},
        env:{wave:.4,wind:0,period:4,waterVolume:0,volume:.7},
        drives:{items:[{type:'stern',x:0,y:0,z:3,hp:350,enabled:true}],telemetry:[{immersion:1,shaftWatts:261000}]}
      };
      const updates=Array.from({length:20*modes.length},(_,i)=>ctx.suspend(i/20).then(()=>{
        const n=Math.floor(i/20);
        scene.sea.time=i/20;
        scene.pilot.mode=modes[n];
        scene.env.engineVolume=n<2?.8:0;
        scene.env.windVolume=n>=2&&n<=5?1:0;
        scene.env.heliVolume=n>=6&&n!==7?.85:0;
        scene.body.v.z=n===2?0:-38;
        scene.sea.uniforms.eyeDepth.value=n===9?1:0;
        scene.paused=n===10;
        scene.env.volume=n===12?0:.7;
        sound.update(scene);
        return ctx.resume();
      }));
      const b=await ctx.startRendering();await Promise.all(updates);
      const x=b.getChannelData(0),y=b.getChannelData(1);
      const rms=x=>Math.sqrt(x.reduce((s,n)=>s+n*n,0)/x.length);
      return modes.map((_,n)=>{
        const start=(n+.5)*rate,z=x.slice(start,start+rate/2);
        return {level:rms(z),treble:rms(z.map((v,i)=>i?v-z[i-1]:0))/Math.max(rms(z),1e-8),
          stereo:rms(z.map((v,i)=>v-y[start+i])),peak:z.reduce((p,v)=>Math.max(p,Math.abs(v)),0)};
      });
    });
    assert.ok(result.every(v=>Number.isFinite(v.peak)&&v.peak<1));
    assert.ok(result[0].level>.025&&result[1].level>.025);
    assert.ok(result[1].treble<result[0].treble*.6,'Closed canopy filters airborne exhaust');
    assert.ok(result[3].level>.01&&result[4].level<result[3].level*.4,'Wind follows speed and shelter');
    for(const n of [6,11])assert.ok(result[n].level>.02&&result[n].stereo>.004,'Aircraft must sound local and stereo');
    for(const n of [2,5,7,8,9,10,12])assert.ok(result[n].level<1e-6,'Expected silence at second '+n);
  }finally{await browser.close();}
});
