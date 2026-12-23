import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {build} from 'esbuild';
import {boats,engines,installation,voiceDef} from '../src/audio/engine/engines.js';
import {makeKit,engineSource,FIELDS} from '../src/audio/engine/processor.js';
import {message} from '../src/audio/engine/index.js';
import {octaves,orders,likeness} from '../tools/audio/engine/measure.mjs';
import {STEMS,RATE,play,scene} from '../tools/audio/engine/render.mjs';

const kit=makeKit(),ids=Object.keys(boats);
const fitOf=id=>installation(boats[id].drive,id==='aster'?{isAster:true}:{fleetId:id},300);
const full=(fit,more={})=>({rpm:fit.spec.rated,load:1,throttle:1,boost:fit.spec.boost?.bar??0,belt:0,cut:0,wet:1,way:1,
  map:fit.spec.kind==='petrol2'?1:1+(fit.spec.boost?.bar??0),running:true,cranking:false,catching:0,cold:0,outlet:.2,glide:.02,slip:.1,gear:1,n1:100,n2:100,pace:1,...more});
const idle=(fit,more={})=>full(fit,{rpm:fit.spec.idle,load:.12,throttle:0,boost:0,way:0,map:.33,outlet:.03,gear:0,n1:60,n2:25,...more});
function hear(def,state,seconds=.8,rate=RATE){
  const voice=new kit.Voice({...def,rate}),n=Math.round(rate*seconds),out=Object.fromEntries(STEMS.map(k=>[k,new Float32Array(n)]));
  voice.set(state,true);voice.render(n,out);
  for(const k of STEMS)out[k]=out[k].subarray(Math.round(rate*.2));
  return out;
}
const level=x=>octaves(x).level;

test('Every engine sounds at its level at full power, much softer at idle, and stays finite',()=>{
  for(const id of ids){
    const fit=fitOf(id),def=voiceDef(fit),a=hear(def,full(fit)),b=hear(def,idle(fit));
    for(const k of STEMS){
      assert.ok(Math.abs(level(a[k])-fit.level[k])<2.5,`${id} ${k} ${level(a[k])} instead of ${fit.level[k]}`);
      assert.ok([a,b].every(o=>o[k].every(Number.isFinite)),id+' '+k);
    }
    assert.ok(level(a.exhaust)-level(b.exhaust)>9,id+' idle '+level(b.exhaust));
  }
});

test('The firing order leads the exhaust note where all cylinders fire evenly',()=>{
  const lead=(id,orders_)=>{
    const fit=fitOf(id),h=orders(hear(voiceDef(fit),full(fit),1.4).exhaust,fit.spec.rated/60).half;
    const at=o=>h[2*o-1];
    return Math.max(...orders_.map(at));
  };
  assert.ok(lead('sport',[2,4])>-1.5);        // four cylinders, two fires a turn
  assert.ok(lead('pwc',[1.5,3])>-1.5);        // triple
  assert.ok(lead('aster',[3,6])>-1.5);        // six
  assert.ok(lead('f1',[3,6])>-1.5);           // two-stroke V6, both banks and each bank
  // The uneven beat of each bank of a cross-plane V8.
  assert.ok(lead('warpath',[1.5,2.5,3.5,4.5])>-9);
});

test('No voice is a loop: neighbouring cycles differ, more so at idle and in the top end',()=>{
  for(const id of ['warpath','aquarama','cat','aster','f1']){
    const fit=fitOf(id),def=voiceDef(fit),turns=fit.spec.kind==='petrol2'?1:2;
    const loud=likeness(hear(def,full(fit),1.2).exhaust,fit.spec.rated/60,turns),soft=likeness(hear(def,idle(fit),2.2).exhaust,fit.spec.idle/60,turns);
    assert.ok(loud[2]<.85&&loud[1]<.995,id+' full '+loud);
    assert.ok(soft[2]<.35&&soft[0]<.985,id+' idle '+soft);
  }
});

test('Load makes an open exhaust bright: shocks form in the pipes',()=>{
  const fit=fitOf('warpath'),def=voiceDef(fit);
  const high=s=>{const b=octaves(hear(def,s).exhaust).bands;return b[7]-b[3]};
  assert.ok(high(full(fit))>high(full(fit,{load:.25,map:.45,throttle:.2,boost:0}))+4);
});

test('A drowned outlet swallows the top end, a dry leg opens the exhaust',()=>{
  const riva=fitOf('aquarama'),d=voiceDef(riva);
  const free=octaves(hear(d,idle(riva,{outlet:.12})).exhaust),under=octaves(hear(d,idle(riva,{outlet:-.12})).exhaust);
  assert.ok(under.level<free.level-3,under.level+' '+free.level);
  const cat=fitOf('cat'),c=voiceDef(cat);
  assert.ok(level(hear(c,full(cat,{wet:0,gear:1})).exhaust)>level(hear(c,full(cat)).exhaust)+4);
});

test('No clicks when a voice starts, sleeps, wakes or jumps to another state',()=>{
  for(const id of ['warpath','cat','unlimited']){
    const fit=fitOf(id),voice=new kit.Voice(voiceDef(fit)),n=RATE*.3|0,out=Object.fromEntries(STEMS.map(k=>[k,new Float32Array(n)]));
    const step=x=>{let m=0;for(let i=1;i<x.length;i++)m=Math.max(m,Math.abs(x[i]-x[i-1]));return m};
    voice.set(full(fit),true);voice.render(n,out);
    assert.ok(Math.abs(out.exhaust[0])<1e-3&&step(out.exhaust.subarray(0,400))<step(out.exhaust.subarray(6000)),id);
    voice.render(n,out);
    const usual=step(out.exhaust);
    voice.sleep(true);voice.render(n,out);
    assert.ok(step(out.exhaust)<=usual*1.2);
    assert.ok(out.exhaust.subarray(RATE*.06|0).every(v=>v===0));
    assert.equal(voice.render(128,out),false);
    voice.sleep(false);voice.set(idle(fit),true);voice.render(n,out);
    assert.ok(step(out.exhaust)<=usual,id);
  }
});

test('Pitch and level do not depend on the sample rate, slow motion lowers both the note and the pipes',()=>{
  const fit=fitOf('offshore'),def=voiceDef(fit),ref=hear(def,full(fit),1.5).exhaust;
  for(const rate of [44100,96000]){
    const x=hear(def,full(fit),1.5,rate).exhaust,rms=a=>Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length);
    assert.ok(Math.abs(20*Math.log10(rms(x)/rms(ref)))<1.2,String(rate));
  }
  const slow=orders(hear(def,full(fit,{pace:.5}),2.5).exhaust,fit.spec.rated/120).half;
  assert.ok(Math.max(slow[7],slow[2],slow[4])>-4);
});

test('The powertrain drives a voice over three leaps: the note rises in the air and comes back',()=>{
  const rows=scene('offshore','jumps'),{out,rpm}=play('offshore',rows);
  assert.ok(Math.max(...rpm)>Math.min(...rpm.slice(0,60))*1.02);
  assert.ok(STEMS.every(k=>out[k].every(Number.isFinite)));
});

test('The processor is complete as text, also when the build has minified it',async()=>{
  const bundle=await build({stdin:{contents:"import {engineSource} from './src/audio/engine/processor.js';globalThis.text=engineSource()",resolveDir:process.cwd()},
    bundle:true,write:false,minify:true,format:'iife',target:'es2022'});
  const box={};vm.runInNewContext(bundle.outputFiles[0].text,box);
  for(const source of [engineSource(),box.text]){
    let made;
    const world={sampleRate:48000,AudioWorkletProcessor:class{constructor(){this.port={}}},registerProcessor:(name,type)=>{assert.equal(name,'keel-engine');made=type}};
    vm.runInNewContext(source,world);
    const fit=fitOf('aquarama'),p=new made({processorOptions:structuredClone(voiceDef(fit))}),state=full(fit);
    const row=message(state,.02,1,true);
    assert.equal(row.length,FIELDS.length+1);
    assert.ok(row.every(Number.isFinite));
    p.port.onmessage({data:row});
    const outputs=STEMS.map(()=>[new Float32Array(128)]);
    let energy=0;
    for(let i=0;i<200;i++){assert.equal(p.process([],outputs),true);energy+=outputs[0][0].reduce((s,v)=>s+v*v,0)}
    assert.ok(energy>1&&Number.isFinite(energy));
    p.port.onmessage({data:'end'});
    assert.equal(p.process([],outputs),false);
  }
});
