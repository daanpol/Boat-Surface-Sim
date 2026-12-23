import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {driveMix,MarineSound} from '../src/sound.js';
import {makeWorld,worldSource} from '../src/audio/dsp/index.js';
import {slots} from '../src/audio/slots.js';
import {Blows,slamEvent} from '../src/audio/blows.js';
import {airCorner,mirror,volumes,windLevel} from '../src/audio/scene.js';
import {helmOf,hullSound,panelModes} from '../src/audio/boats.js';
import {Places} from '../src/audio/places.js';
import {adventures} from '../src/courses.js';

const RATE=48000,N=128;
const quiet={rush:0,bow:0,hiss:0,churn:0,plume:0,wake:0,vent:0,lap:0,skin:0,sea:0,under:0,flutter:.5,pitch:1,bright:6000,sprayHz:3000,boilHz:200,gulp:1,lapPitch:1,skinPitch:1,seaHz:500,swellRate:1};
// A frame in which nothing sounds but what a test switches on.
function frame(over={}){
  return {at:0,on:1,cut:0,c:343,emitters:new Float32Array(slots.count*slots.width),range:1,helmet:0,lid:20000,mounts:[0,0,0,0],echoSend:0,echo:{},room:0,events:[],
    volume:{master:1,engines:1,water:1,blow:1,wind:1,heli:1,places:1},water:{...quiet},
    hull:{inside:0,feel:0,chop:0,chopIn:0,chopRate:10,chopHz:1000,up:1,shake:0,rattle:0},
    wind:{gain:0,side:0,hz:300,rush:.4,soft:.2,hiss:.05,pitch:1,beat:.3,beatHz:8,cloth:0,flapHz:8,clothPitch:1,cut:16000,rails:[]},
    heli:{inside:0,outside:0,blades:3,bladeHz:19.7,tailHz:69.5,load:.8,slap:.2,whine:1,turn:1},
    weather:{shell:0,sea:0,thunder:0,drops:0,dropGain:0,dropHz:2000,pitch:1,cut:16000},places:{cut:12000},...over};
}
const place=(f,slot,[gain,dist,speed=0,x=0,y=0,z=-1,cut=20000])=>{f.emitters.set([gain,dist,speed,x,y,z,cut,0,0,0],slot*slots.width);return f};
function play(world,seconds,{input,each}={}){
  const n=Math.round(seconds*RATE/N),L=new Float32Array(n*N),R=new Float32Array(n*N);
  for(let k=0;k<n;k++){
    each?.(k*N/RATE,k);
    world.render(input?[input(k)]:[],L.subarray(k*N,(k+1)*N),R.subarray(k*N,(k+1)*N),k*N/RATE);
  }
  return [L,R];
}
const rms=(x,a=0,b=x.length)=>{a=Math.round(a);b=Math.round(b);let s=0;for(let i=a;i<b;i++)s+=x[i]*x[i];return Math.sqrt(s/(b-a))};
const tone=(hz,g=.1)=>{const x=new Float32Array(N);return k=>{for(let i=0;i<N;i++)x[i]=g*Math.sin(2*Math.PI*hz*(k*N+i)/RATE);return x}};
const crossings=(x,a,b)=>{let c=0;for(let i=a+1;i<b;i++)if(x[i-1]<0&&x[i]>=0)c++;return c/((b-a)/RATE)};

test('driveMix is still exported for the gauges',()=>{
  const d={type:'stern',x:0,y:.5,z:6,enabled:true,thrust:14000};
  const mix=driveMix({items:[d],telemetry:[{immersion:1,thrust:7000}]},{throttle:.5});
  assert.ok(mix.stern.rpm>1000);
});

test('Sound needs its travel time, and a source that comes closer sounds higher',()=>{
  const {world}=makeWorld(RATE);
  world.message({frame:place(frame(),0,[1,171.5])});
  const [L]=play(world,1,{input:tone(500)});
  assert.ok(rms(L,0,.48*RATE)<1e-6,'nothing before half a second');
  assert.ok(rms(L,.6*RATE,RATE)>1e-4);
  const {world:moving}=makeWorld(RATE);
  const [M]=play(moving,2,{input:tone(500),each:(t,k)=>{if(k%6===0)moving.message({frame:{...place(frame(),0,[1,120-34.3*t,-34.3]),at:t}})}});
  const hz=crossings(M,RATE,2*RATE);
  // The scene hands over the way at the time of emission, so this is 1 + v/c.
  assert.ok(Math.abs(hz-550)<3,'expected 550 Hz, heard '+hz.toFixed(1));
});

test('A camera cut cross-fades without a click, and the ear nearer to the source is louder and earlier',()=>{
  const {world}=makeWorld(RATE);
  const [L,R]=play(world,1.2,{input:tone(300),each:(t,k)=>{
    if(k===0)world.message({frame:place(frame(),0,[1,10,0,1,0,0])});
    if(k===225)world.message({frame:{...place(frame({cut:1}),0,[1,30,0,-1,0,0]),at:t}});
  }});
  const slope=(x,a,b)=>{a=Math.round(a);b=Math.round(b);let m=0;for(let i=a+1;i<b;i++)m=Math.max(m,Math.abs(x[i]-x[i-1]));return m};
  const steady=slope(R,.3*RATE,.55*RATE);
  const across=[slope(L,.55*RATE,.8*RATE),slope(R,.55*RATE,.8*RATE)];
  assert.ok(Math.max(...across)<1.6*steady,'no click at the cut '+[steady,...across]);
  assert.ok(rms(R,.3*RATE,.55*RATE)>1.1*rms(L,.3*RATE,.55*RATE));
  assert.ok(rms(L,.9*RATE,1.2*RATE)>1.1*rms(R,.9*RATE,1.2*RATE));
});

test('The slow ear brings 60 dB of the scene into about 20 dB, the limiter keeps every peak below -1 dBFS',()=>{
  const level=g=>{const {world}=makeWorld(RATE);world.message({frame:place(frame(),0,[1,1])});const [L]=play(world,9,{input:tone(700,g)});return 20*Math.log10(rms(L,8*RATE,9*RATE))};
  const soft=level(.0006),loud=level(.6);
  assert.ok(loud-soft>12&&loud-soft<26,'range '+(loud-soft).toFixed(1));
  const {world}=makeWorld(RATE);
  world.message({frame:place(frame(),0,[1,1])});
  let s=1;const x=new Float32Array(N);
  const [L,R]=play(world,2,{input:()=>{for(let i=0;i<N;i++){s=(Math.imul(s,1664525)+1013904223)|0;x[i]=(s%4096===0?40:.4)*s*4.7e-10}return x}});
  let peak=0;for(const y of [L,R])for(const v of y)peak=Math.max(peak,Math.abs(v));
  assert.ok(peak<.892&&peak>.1);
});

test('A blow is loud at the helm, travels to the shore, and leaves no silence behind',()=>{
  const hull=hullSound({fleetId:'cat',length:10.4}),e=slamEvent({strength:1.5,edge:.6,flight:.2,speed:25,mass:3550,x:0,z:-2},hull.blow,0);
  const peak=(inside,dist)=>{
    const {world}=makeWorld(RATE);
    world.message({boat:hull});
    const f=place(frame({events:[e],hull:{...frame().hull,inside}}),slots.blow,[1/dist,dist]);
    world.message({frame:f});
    let top=0,first=0;
    play(world,.8,{each:()=>{const b=world.bus.blow;for(const x of b)for(const v of x)if(Math.abs(v)>top)top=Math.abs(v)}});
    return top;
  };
  const near=peak(.72,3),far=peak(0,40);
  assert.ok(near>.25&&near<8,'helm peak '+near);
  assert.ok(far<.25*near);
});

test('Blows come from the motion of the hull: flight and landing, ripples, no blow at rest',()=>{
  const body={mass:3000,v:{x:0,y:0,z:-25},stats:{wetted:8},bowContacts:[{ax:.4,bx:.6,az:-2,bz:-2,impact:4,slamN:9000}],bowCount:1};
  const b=new Blows(),dt=1/60,g=9.80665;
  for(let i=0;i<60;i++)b.step(body,dt);
  assert.equal(b.take().length,0);
  body.stats.wetted=0;for(let i=0;i<30;i++){body.v.y-=g*dt;b.step(body,dt)}
  body.stats.wetted=4;
  for(const f of [.8,2.4,3.6,3.2,2,1.2,1])body.v.y+=(f-1)*g*dt,b.step(body,dt);
  const hits=b.take();
  assert.equal(hits.length,1);
  assert.ok(hits[0].strength>2.4&&Math.abs(hits[0].flight-.5)<.03);
  assert.ok(Math.abs(hits[0].x-.5)<1e-9&&hits[0].z===-2);
  const soft=slamEvent({...hits[0],strength:.2,edge:.06,flight:0},{hz:50,length:1,sharp:1},0),hard=slamEvent(hits[0],{hz:50,length:1,sharp:1},0);
  assert.ok(hard.crack>8*soft.crack&&hard.bright>soft.bright&&soft.splash===0&&hard.splash>0);
});

test('Every hull rings in its own way: carbon higher than glass, wood shorter than both',()=>{
  const first=id=>panelModes(helmOf({fleetId:id}))[0];
  assert.ok(first('cat').hz>1.6*first('offshore').hz);
  assert.ok(first('aquarama').t60<.5*first('cat').t60);
  const riva=hullSound({fleetId:'aquarama',length:8.78}).blow,apache=hullSound({fleetId:'warpath',length:12.5}).blow;
  assert.ok(riva.hz>1.5*apache.hz&&riva.length<.7*apache.length);
});

test('Laws of the air: absorption, wind at the ear, water mirror',()=>{
  assert.ok(airCorner(5)===20000&&airCorner(100)>4000&&airCorner(100)<6000&&airCorner(1000)<700);
  assert.ok(Math.abs(windLevel(28)-102.5)<1&&Math.abs(windLevel(56)-windLevel(28)-17.2)<.2);
  const calm=mirror(40,.5,1.7,0),rough=mirror(40,.5,1.7,3);
  assert.ok(calm.gain>.9&&rough.gain<calm.gain&&Math.abs(calm.extra-2*.5*1.7/40)<.005);
});

test('Default volumes are the designed balance, zero is silence, night narrows the range',()=>{
  const v=volumes({});
  for(const k in v)assert.equal(v[k],1);
  assert.equal(volumes({waterVolume:0}).blow,0);
  assert.equal(volumes({volume:0}).master,0);
  const world=makeWorld(RATE).world;
  world.message({frame:{...place(frame(),0,[1,1]),volume:{...frame().volume,engines:0}}});
  assert.ok(rms(play(world,1,{input:tone(500)})[0],RATE/2)<1e-6);
});

test('One bad number from a voice does not silence the game',()=>{
  const {world}=makeWorld(RATE);
  world.message({frame:place(frame(),0,[1,1])});
  const bad=new Float32Array(N).fill(NaN),good=tone(400);
  const [L]=play(world,1.5,{input:k=>k===100?bad:good(k),each:(t,k)=>{if(k===110)world.message({frame:{...place(frame(),0,[1,1]),at:t}})}});
  assert.ok(L.every(Number.isFinite)&&rms(L,RATE,1.5*RATE)>.01);
});

test('Pause fades to digital silence, the interface still answers',()=>{
  const {world}=makeWorld(RATE);
  world.message({frame:place(frame(),0,[1,1])});
  const [L]=play(world,2.4,{input:tone(400),each:(t,k)=>{if(k===375)world.message({silence:true});if(k===700)world.message({cue:'select',gain:1})}});
  assert.ok(rms(L,.5*RATE,.99*RATE)>.01);
  assert.equal(rms(L,1.3*RATE,1.85*RATE),0);
  assert.ok(rms(L,1.86*RATE,1.95*RATE)>1e-3);
});

test('Places are quiet, sparse and repeatable, each course has its own',()=>{
  const listen=id=>{
    const p=new Places(),course=adventures.find(c=>c.id===id),log=[],beds=new Set();
    for(let i=0;i<180*10;i++){
      const s=p.step({course,env:course.env,eye:{x:0,y:2,z:0},right:{x:1,y:0,z:0},dt:.1});
      log.push(...s.events.filter(e=>e.type==='call').map(e=>e.clip));Object.keys(s.beds).forEach(k=>beds.add(k));
      for(const k in s.beds)assert.ok(s.beds[k]<.01);
    }
    return {log,beds};
  };
  const keys=listen('keys'),swamp=listen('jam'),como=listen('como');
  assert.ok(keys.log.length>8&&keys.log.length<60&&keys.log.some(c=>c.startsWith('gull')));
  assert.deepEqual(keys.log,listen('keys').log);
  assert.ok(swamp.beds.has('frogs')&&swamp.log.some(c=>c.startsWith('redwing')));
  assert.ok(como.log.length>4&&como.log.every(c=>c==='bell'));
});

test('A place with map data gives its own shore and bell towers',()=>{
  const p=new Places(),course=adventures.find(c=>c.id==='como'),bells=[[500,40,0,'near'],[600,40,100,'next'],[700,40,0,'third'],[-9000,40,0,'far']];
  const place={height:(x)=>x>300?20:-50,lists:{bells}},heard=new Set();let echo;
  for(let i=0;i<4000;i++){
    const s=p.step({course,place,env:course.env,eye:{x:0,y:2,z:0},right:{x:1,y:0,z:0},dt:.2});
    if(s.events.some(e=>e.clip==='bell'))heard.add(s.calls.find(c=>c.slot==='call2').x);
    echo=s.echo;
  }
  assert.ok(heard.size>1&&!heard.has(-9000));
  assert.ok(Math.abs(echo.walls[0][0]-806)<1&&echo.walls[0][3]>.5,'400 m to the east '+echo.walls[0]);
});

test('The recordings of the build are there, and the audio thread code stands on its own',async()=>{
  const table=JSON.parse(await readFile('assets/audio/world.json','utf8')),names=Object.values(table).flatMap(Object.keys);
  for(const n of ['rush','slap-3','plunge-0','wind','cloth','turbine-a','canopy','bolt-0','gull-0','frogs','crowd','bell','breath-3'])assert.ok(names.includes(n),n);
  let bytes=0;
  for(const g of Object.keys(table))bytes+=(await readFile('assets/audio/world-'+g+'.opus')).length;
  assert.ok(bytes<3e6,'world recordings '+bytes);
  let name;
  new Function('registerProcessor','AudioWorkletProcessor','sampleRate','currentTime',worldSource())(n=>{name=n},class{},48000,0);
  assert.equal(name,'keel-world');
});

test('Without a browser the public class stays silent and harmless',()=>{
  const s=new MarineSound();
  assert.equal(s.state,'unavailable');
  s.unlock();s.cue('move');s.capture({mass:1,v:{y:0},stats:{}});s.reset();s.dispose();
});
