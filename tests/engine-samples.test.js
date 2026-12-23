import test from 'node:test';
import assert from 'node:assert/strict';
import {driveMix} from '../src/sound.js';
import {engineProfile,decodeRecording} from '../src/engine-voices.js';
import {makeLoop,readEngineSamples,writeEngineSamples,sampleGains} from '../src/engine-samples.js';

const fleet={
  aster:'stern',b24:'stern',warpath:'stern',aquarama:'shaft',offshore:'stern',sport:'mercury',
  cat:'mercury',f1:'mercury',unlimited:'arneson',pwc:'jet'
};

test('Each vessel has its own RPM range. Engine load follows shaft kW at speed',()=>{
  const models=new Set();
  for(const [fleetId,type] of Object.entries(fleet)){
    const profile=engineProfile(type,{fleetId});
    models.add(profile);
    const drives={items:[{type,x:0,y:0,z:0,hp:500,thrust:19000,enabled:true}],telemetry:[
      {shaftWatts:500*745.7,immersion:1,thrust:3300}
    ]};
    const g=driveMix(drives,{throttle:1},{fleetId})[type];
    assert.equal(g.rpm,profile.max);
    assert.equal(g.load,1);
    assert.equal(g.profile,profile);
    drives.items[0].hp=0;
    assert.deepEqual(driveMix(drives,{throttle:1},{fleetId}),{});
  }
  assert.equal(models.size,10);
});

test('All eleven field recording loops decode with finite samples and joined boundaries',()=>{
  const names=new Set(['cabin','blades']);
  for(const [fleetId,type] of Object.entries(fleet))
    for(const [name] of engineProfile(type,{fleetId}).anchors)names.add(name);
  assert.equal(names.size,11);
  for(const name of names){
    const y=decodeRecording(name);
    assert.ok(y.length>=18000);
    assert.ok(y.every(v=>Number.isFinite(v)&&Math.abs(v)<1));
    const energy=y.reduce((s,v)=>s+v*v,0)/y.length;
    const derivative=y.reduce((s,v,i)=>i?s+(v-y[i-1])**2:s,0)/y.length;
    assert.ok(energy>.001);
    assert.ok(Math.abs(y[0]-y.at(-1))<5*Math.sqrt(derivative),name);
  }
});

test('Steady RPM anchors blend with constant power and clamp outside the recorded range',()=>{
  const anchors=[{rpm:750},{rpm:2500},{rpm:5000}];
  for(let rpm=440;rpm<=6100;rpm+=20){
    const gains=sampleGains(anchors,rpm);
    assert.ok(Math.abs(gains.reduce((sum,g)=>sum+g*g,0)-1)<1e-8);
  }
  assert.deepEqual(sampleGains(anchors,6200),[0,0,1]);
  assert.deepEqual(sampleGains(anchors,510),[1,0,0]);
  assert.deepEqual(sampleGains([anchors[0]],2500),[1]);
});

test('Loop preparation and project transfer preserve stereo, reject invalid audio and bound size',()=>{
  const sampleRate=24000;
  const clip={numberOfChannels:2,sampleRate,length:sampleRate,duration:1,
    getChannelData:c=>Float32Array.from({length:sampleRate},(_,i)=>.1+.5*Math.sin(i*(c?.73:.51)))};
  const channels=makeLoop(clip);
  const a={name:'full.wav',rpm:5400,channels};
  const b={name:'idle.wav',rpm:740,channels};
  const meta={},files={},boat={};
  writeEngineSamples({engineSamples:[b,null,a]},meta,files);
  assert.deepEqual(Object.keys(files),['engine/0','engine/2']);
  readEngineSamples(boat,meta,files);
  assert.equal(boat.engineSamples[2].name,a.name);
  assert.equal(boat.engineSamples[0].rpm,b.rpm);
  assert.equal(boat.engineSamples[1],undefined);
  for(const [i,y] of channels.entries()){
    assert.ok(y.every((v,j)=>Math.abs(v-boat.engineSamples[2].channels[i][j])<.00002));
    assert.ok(Math.abs(y.reduce((s,v)=>s+v,0)/y.length)<.00001);
  }
  const bad=changes=>readEngineSamples({},{
    engineSamples:[meta.engineSamples[0],null,{...meta.engineSamples[2],...changes}]
  },files);
  assert.throws(()=>bad({rpm:740}));
  assert.throws(()=>bad({channels:4}));
  assert.throws(()=>readEngineSamples({},meta,{...files,'engine/2':new Uint8Array(12000)}));
  assert.throws(()=>readEngineSamples({},meta,{...files,'engine/2':new Uint8Array(5)}));
  assert.throws(()=>makeLoop({...clip,duration:25}));
  assert.throws(()=>makeLoop({...clip,getChannelData:()=>new Float32Array(sampleRate)}));
});

if(process.env.CHROME)test('Offline playback switches all ten boat voices and tracks calibration of custom samples',async()=>{
  const {chromium}=await import('playwright-core');
  const {build}=await import('esbuild');
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
    export { MarineSound } from './src/sound.js';
    export { Vector3, Quaternion } from 'three';
  `},bundle:true,format:'iife',globalName:'audio',write:false});
  const browser=await chromium.launch({executablePath:process.env.CHROME});
  try {
    const page=await browser.newPage();
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const result=await page.evaluate(async list=>{
      const {MarineSound,Vector3,Quaternion}=window.audio;
      const rate=48000;
      window.AudioContext=class extends OfflineAudioContext {
        constructor(){super(2,rate*14,rate)}
      };
      const sound=new MarineSound();
      sound.unlock();
      const ctx=sound.ctx;
      const body={pos:new Vector3(),v:new Vector3(),q:new Quaternion(),cg:new Vector3(),mass:5400,stats:{}};
      const d={type:'stern',x:0,y:0,z:4,thrust:14000,enabled:true};
      const args={body,boat:{length:14},dt:.05,pilot:{input:{throttle:1},mode:0},
        camera:{position:new Vector3(0,3,14),quaternion:new Quaternion()},
        sea:{time:0,uniforms:{eyeDepth:{value:0}}},env:{wave:.4,wind:8,period:4,volume:.7,waterVolume:0},
        drives:{items:[d],telemetry:[{immersion:1,thrust:14000}]}};
      const omega=2*Math.PI*320/24000;
      const recording={rpm:5050,channels:[Float32Array.from({length:24000},(_,i)=>.2*Math.sin(i*omega))]};
      const updates=Array.from({length:280},(_,i)=>ctx.suspend(i/20).then(()=>{
        const n=Math.floor(i/20);
        args.sea.time=i/20;
        if(n<10){
          [args.boat.fleetId,d.type]=Object.entries(list)[n];
        }else{
          d.type='stern';
          args.boat={length:10,engineSamples:[recording]};
          if(n===12)recording.rpm=2525;
        }
        sound.update(args);
        return ctx.resume();
      }));
      const b=await ctx.startRendering();await Promise.all(updates);
      const x=b.getChannelData(0);
      return Array.from({length:14},(_,k)=>{
        const start=(k+.5)*rate,z=x.slice(start,start+rate/2);
        // The separate, broadband propeller wake is audible at the
        // engine bus. Project the output on each expected engine tone.
        const tone=hz=>{
          let x=0,y=0;
          for(let i=0;i<z.length;i++){
            const phase=2*Math.PI*hz*i/rate;
            x+=z[i]*Math.cos(phase);
            y+=z[i]*Math.sin(phase);
          }
          return Math.hypot(x,y)/z.length;
        };
        return {level:Math.sqrt(z.reduce((s,v)=>s+v*v,0)/z.length),
          low:tone(320),high:tone(640),peak:z.reduce((p,n)=>Math.max(p,Math.abs(n)),0)};
      });
    },fleet);
    assert.ok(result.every(segment=>segment.peak<1&&segment.level>.01));
    assert.ok(result[11].low>.03 && result[11].low>10*result[11].high);
    assert.ok(result[13].high>.03 && result[13].high>10*result[13].low);
  } finally {await browser.close();}
});
