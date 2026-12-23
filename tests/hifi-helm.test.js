import test from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Vector3,Euler} from 'three';
import {CompassCard,Needle,follow,scaleFraction} from '../src/hifi/needle.js';
import {EngineSignals,HelmSignals,engineProfile,lampState,reading,shiftLights,steadyState} from '../src/hifi/signals.js';
import {Wetness,airOver,sprayOnBoard} from '../src/hifi/wetness.js';

const close=(a,b,e)=>assert.ok(Math.abs(a-b)<=e,a+' is not within '+e+' of '+b);
const run=(needle,seconds,value,fps=60,shake=0)=>{let peak=-Infinity;for(let i=0;i<seconds*fps;i++)peak=Math.max(peak,needle.step(1/fps,value,shake));return peak};

test('A needle starts on its value, lags, overshoots a little and settles',()=>{
  const n=new Needle({min:0,max:8000,start:-2.4,sweep:4.8},{frequency:2,damping:.6});
  n.step(1/60,0);
  close(n.angle,-2.4,1e-9);
  n.step(1/60,4000);
  assert.ok(n.angle<-2.2,'the needle does not jump');
  const peak=run(n,3,4000);
  assert.ok(peak>.02&&peak<.5,'overshoot '+peak);
  close(n.angle,0,.002);
});
test('A needle moves the same at 30 and at 144 frames per second and never passes its stops',()=>{
  const a=new Needle({min:0,max:100}),b=new Needle({min:0,max:100});
  a.step(0,0);b.step(0,0);
  run(a,.4,80,30);run(b,.4,80,144);
  close(a.angle,b.angle,.05);
  const c=new Needle({min:0,max:10,start:0,sweep:1},{damping:.1});
  c.step(0,0);
  assert.ok(run(c,2,1e6)<=1.0181);
  run(c,2,-50);
  assert.ok(c.angle>=-.0181);
});
test('Uneven scales follow their marks and bad values rest at zero',()=>{
  const marks=[[2,0],[4,.1],[10,1]];
  assert.equal(scaleFraction(3,{marks}),.05);
  assert.equal(scaleFraction(7,{marks}),.55);
  assert.equal(scaleFraction(99,{marks}),1);
  assert.equal(scaleFraction(NaN,{min:0,max:5}),0);
  assert.equal(scaleFraction(5,{min:-5,max:15}),.5);
});
test('A compass lags in a turn, takes the short way round and hangs within its gimbal',()=>{
  const c=new CompassCard();
  c.step(1/60,6.2,0,0);
  for(let i=0;i<30;i++)c.step(1/60,.1,0,0);
  assert.ok(c.card>-.09&&c.card<.05,'still behind after half a second, at '+c.card);
  for(let i=0;i<1500;i++)c.step(1/60,.1,2,-2);
  close(c.card,.1,.01);
  close(c.pitch,.44,1e-6);close(c.roll,-.44,1e-6);
});
test('The visible wheel turns at most nine radians per second',()=>{
  let at=0,frames=0;
  while(at<3.85){const next=follow(at,3.85,1/60);assert.ok(next-at<=.1501);at=next;frames++}
  assert.ok(frames>=25&&frames<=27);
});

test('Oil, temperature, boost and flow rise with work and stay plausible',()=>{
  const p=engineProfile('warpath'),idle=steadyState(p,.16,.05,0),full=steadyState(p,1,1,1);
  assert.ok(idle.oil>1.2&&idle.oil<3&&full.oil>4&&full.oil<=p.oil[1]);
  assert.ok(idle.boost<-.4&&full.boost>.5);
  assert.ok(full.oilT>idle.oilT&&full.coolT>idle.coolT&&full.flow>10*idle.flow);
  assert.equal(steadyState(p,0,0,0).oil,0);
  assert.ok(steadyState(engineProfile('f1'),1,1,1).egt<690);
  assert.equal(engineProfile('constructor').max,6000);
});
test('An engine starts warm, heats slowly and shows what the powertrain knows',()=>{
  const e=new EngineSignals(engineProfile('cat')),idle={rpm:700,load:.1,throttle:0},full={rpm:6300,load:1,throttle:1};
  e.step(1/60,idle);
  const cold=e.oilT,oil=e.oil;
  assert.ok(cold>50);
  for(let i=0;i<60;i++)e.step(1/60,full);
  assert.ok(e.oil>oil+1,'pressure answers at once');
  assert.ok(e.oilT-cold<3,'temperature does not');
  e.step(1/60,{...full,map:1.4,n1:97,egt:512});
  close(e.boost,.4,1e-9);assert.equal(e.n1,97);close(e.egt,512,8);
  e.step(1/60,{...full,on:false,rpm:0});
  for(let i=0;i<300;i++)e.step(1/60,{rpm:0,load:0,throttle:0,on:false});
  assert.ok(e.oil<.05&&e.volts<13);
});
const body=(speed,angles=[0,0,0])=>({q:new Quaternion().setFromEuler(new Euler(...angles,'YXZ')),v:new Vector3(0,0,-speed),omega:new Vector3(),pos:new Vector3(10,0,-20),mass:3000,stats:{}});
const sail=(s,b,extra={})=>s.step(1/60,{body:b,input:{throttle:.5,steer:0,trim:3},env:{hour:12},engineOf:()=>({rpm:4000,load:.6,throttle:.5,trim:3}),...extra});
test('Speed, heading and attitude agree with the trial readings',()=>{
  const s=new HelmSignals('cat',2);
  sail(s,body(20,[.1,-Math.PI/2,-.2]));
  close(s.knots,38.88,.01);close(s.mph,44.74,.02);close(s.kmh,72,.01);
  close(s.heading,90,1e-6);close(s.pitch,.1*180/Math.PI,1e-6);assert.ok(s.heel>0,'starboard down is positive');
  assert.equal(s.gear,'F');assert.notEqual(s.port.oil,s.starboard.oil);
  assert.ok(s.lat>24.5&&s.lon<-81.7);
});
test('Fuel burns and laps are counted from the trial',()=>{
  const s=new HelmSignals('cat',2),before=s.fuel;
  for(let i=0;i<600;i++)sail(s,body(20),{trial:{course:{id:'keys',laps:3},time:130,delta:-.4,splits:[60,115],target:{x:10,z:-120}}});
  assert.ok(s.fuel<before&&before-s.fuel<.01);
  assert.equal(s.lap,3);assert.equal(s.lastLap,55);assert.equal(s.bestLap,55);
  close(s.gateRange,100,1e-9);close(s.gateBearing,0,1e-9);
});
test('Dials convert to the unit printed on them',()=>{
  const s=new HelmSignals('cat',2);
  sail(s,body(20));
  close(reading('rpm','P','x1000')(s),s.port.rpm/1000,1e-9);
  close(reading('oil','S','psi')(s),s.starboard.oil*14.5038,1e-6);
  close(reading('water','P','F')(s),s.port.coolT*1.8+32,1e-9);
  close(reading('speed_mph')(s),s.mph,1e-9);close(reading('speed_kn','','')(s),s.knots,1e-9);
  assert.equal(reading('fuel','','gal')(s),s.litres*.264172);
  assert.equal(reading('nonsense'),null);assert.equal(reading('constructor'),null);
});
test('Lamps light for the self test, go out, and return with a fault',()=>{
  const s=new HelmSignals('cat',1);
  sail(s,body(0));
  assert.equal(lampState('oil',s),true);
  for(let i=0;i<120;i++)sail(s,body(0));
  assert.equal(lampState('oil',s),false);assert.equal(lampState('unknown',s),false);
  for(let i=0;i<120;i++)sail(s,body(0),{engineOf:()=>({rpm:20,load:0,throttle:0})});
  assert.equal(lampState('oil',s),true);
  assert.equal(shiftLights(.5),0);assert.equal(shiftLights(1),10);
  let last=0;for(let r=.7;r<1.05;r+=.01){const n=shiftLights(r);assert.ok(n>=last);last=n}
});

test('A boat gets wet in rain and spray, dries in sun and wind, and drops change direction with speed',()=>{
  const w=new Wetness(),wait=(s,o)=>{for(let i=0;i<s*60;i++)w.step(1/60,o)};
  wait(30,{});
  assert.equal(w.film,0);assert.equal(w.beads,0);
  wait(8,{rain:.6,air:1});
  assert.ok(w.film>.6&&w.beads>.6&&w.slide<0,'drops run down at rest');
  wait(1,{rain:.6,air:25});
  assert.ok(w.slide>0&&w.streak>.9,'and up at speed');
  wait(240,{air:15,sun:1});
  assert.ok(w.beads<.1&&w.film<.2);
});
test('Spray needs speed and waves or a slam, and the wind adds to the air over the screen',()=>{
  assert.equal(sprayOnBoard({speed:30,wave:0}),0);
  assert.ok(sprayOnBoard({speed:30,wave:1})>.1);
  assert.equal(sprayOnBoard({impact:1}),1);
  close(airOver(0,-20,5,180),25,1e-9);close(airOver(0,-20,5,0),15,1e-9);
});
