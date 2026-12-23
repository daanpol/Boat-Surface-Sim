import test from 'node:test';
import assert from 'node:assert/strict';
import {Group} from 'three';
import {Powertrain,powertrain} from '../src/powertrain.js';
import {boats,engines,installation} from '../src/audio/engine/engines.js';
import {Drives,makeDrive} from '../src/drives.js';

const dt=1/60;
// Two engines of one boat with a hand on every condition the hull would set.
function bench(id,count=2){
  const fit=boats[id],spec=engines[fit.engine],boat=id==='aster'?{isAster:true}:{fleetId:id};
  const items=Array.from({length:count},(_,i)=>({type:fit.drive,x:i-.5,y:.4,z:5,enabled:true}));
  const telemetry=items.map(()=>({immersion:1,ratedHp:spec.watts/745.6998715822702}));
  const train=new Powertrain({items,telemetry,boat});
  const body={stats:{surge:0}};
  const run=(seconds,throttle,share,wet=1)=>{
    const rpm=[];
    body.stats.surge=share*fit.speed;
    for(const t of telemetry)t.immersion=wet;
    for(let i=0;i<Math.round(seconds*60);i++){train.step(dt,{throttle},body);rpm.push(train.engines[0].rpm)}
    return rpm;
  };
  return {fit,spec,train,run,engine:train.engines[0],body,telemetry};
}
const ids=Object.keys(boats);

test('Full lever at the matched speed gives rated speed and power on every boat, idle returns afterwards',()=>{
  for(const id of ids){
    const {spec,run,engine}=bench(id);
    run(12,1,1);
    assert.ok(Math.abs(engine.rpm/spec.rated-1)<.015,id+' runs at '+engine.rpm);
    assert.ok(Math.abs(engine.power/spec.watts-1)<.04,id+' gives '+engine.power);
    assert.equal(engine.limiter,0);
    run(14,0,0);
    const idle=run(4,0,0);
    assert.ok(Math.max(...idle)<spec.idle*1.06&&Math.min(...idle)>spec.idle*.9,id+' idles at '+idle.at(-1));
  }
});

test('Half lever settles near half power, so gauges agree with the hull solver',()=>{
  for(const id of ids){
    const {spec,run,engine}=bench(id);
    run(12,.5,.79);
    assert.ok(Math.abs(engine.power/spec.watts-.5)<.08,id+' '+engine.power/spec.watts);
  }
});

test('A propeller in the air lets the engine flare to its limiter, the water catches it again',()=>{
  for(const id of ids){
    const {spec,run,engine}=bench(id);
    const before=run(10,1,1).at(-1),air=run(.4,1,1,0);
    assert.ok(Math.max(...air.slice(0,10))>before*1.025,id+' does not flare');
    assert.ok(Math.max(...air)<spec.limit*1.07,id+' overspeeds to '+Math.max(...air));
    if(!['governor'].includes(spec.cut))assert.ok(engine.limiter>.2,id+' never reaches the limiter');
    const back=run(spec.kind==='turbine'?3:.8,1,1,1);
    assert.ok(Math.abs(back.at(-1)/before-1)<(spec.boost?.kind==='turbo'?.06:.03),id+' is not caught: '+back.at(-1));
    assert.ok(back[2]>before,id+' drops at once');
  }
});

test('The engine lugs while the boat is slow and gains speed as the hull lets go',()=>{
  for(const id of ids.filter(id=>id!=='pwc')){
    const {spec,run}=bench(id);
    run(3,0,0);
    const speeds=[0,.3,.6,1].map(v=>run(6,1,v).at(-1)/spec.rated);
    assert.ok(speeds[0]<.84,id+' '+speeds);
    for(let i=1;i<4;i++)assert.ok(speeds[i]>speeds[i-1],id+' '+speeds);
  }
});

test('Turbo and gas producer lag behind the lever, a carburetted V8 does not',()=>{
  const share=id=>{const b=bench(id);b.run(3,0,0);b.run(.3,1,.2);const early=b.engine.load;b.run(8,1,.6);return early/b.engine.load};
  assert.ok(share('warpath')>.95);
  assert.ok(share('aster')<.75);
  assert.ok(share('unlimited')<.5);
});

test('Two engines drift apart by less than one and a half percent, and a run repeats exactly',()=>{
  const a=bench('warpath'),b=bench('warpath'),gap=[];
  for(let i=0;i<40;i++){
    a.run(.5,1,1);b.run(.5,1,1);
    const [p,s]=a.train.engines;
    gap.push(p.rpm/s.rpm-1);
    assert.equal(p.rpm,b.train.engines[0].rpm);
    assert.equal(s.rpm,b.train.engines[1].rpm);
  }
  assert.ok(Math.max(...gap.map(Math.abs))<.015);
  assert.ok(Math.max(...gap.slice(10))-Math.min(...gap.slice(10))>.001);
});

test('A cold engine turns on the starter, catches, overshoots a little and idles',()=>{
  for(const id of ids){
    const {spec,train,run,engine}=bench(id);
    run(1,0,0);
    train.reset(true);
    assert.equal(engine.rpm<.03*spec.rated,true);
    const early=run(.5,0,0);
    if(spec.kind!=='turbine')assert.ok(!engine.running&&early.at(-1)>120&&early.at(-1)<300,id+' '+early.at(-1));
    run(spec.kind==='turbine'?14:3.5,0,0);
    assert.ok(engine.running&&!engine.starting&&Math.abs(engine.rpm/spec.idle-1)<.12,id+' '+engine.rpm);
  }
});

test('The powertrain reads the drives and leaves them and the hull untouched',()=>{
  const {train,run,body,telemetry}=bench('cat');
  run(2,1,.5);
  const before=JSON.stringify([body,telemetry,train.drives.items]);
  train.step(dt,{throttle:1},body);
  assert.equal(JSON.stringify([body,telemetry,train.drives.items]),before);
});

test('One powertrain per set of drives, renewed when the drives are rebuilt. Openings mirror from side to side',t=>{
  const boat={fleetId:'warpath',length:12.5,beam:2.49,mass:5216};
  const drives=new Drives(new Group());
  t.after(()=>drives.dispose());
  const pair=[-.55,.55].map(x=>({...makeDrive('stern',boat),x,hp:1000}));
  drives.rebuild(pair,boat);
  const first=powertrain(drives);
  assert.equal(powertrain(drives),first);
  assert.deepEqual(first.engines.map(e=>e.id),['big572','big572']);
  const [p,s]=first.engines.map(e=>e.places.exhaust.at);
  p.forEach(([x,y,z],i)=>assert.deepEqual([-x,y,z].map(v=>+v.toFixed(6)),s[i].map(v=>+v.toFixed(6))));
  drives.rebuild([{...makeDrive('jet',boat)},{...makeDrive('ducktail',boat)}],boat);
  assert.notEqual(powertrain(drives),first);
  assert.equal(powertrain(drives).engines.length,1);
  assert.equal(installation('ducktail',boat),null);
});

test('The MTI takes the supercharged V8 500R by power or by name, air under the propeller lets it flare',()=>{
  const boat={fleetId:'cat'},item={type:'mercury',x:-1,y:.5,z:5,hp:500,enabled:true};
  const telemetry=[{immersion:1,ratedHp:500}];
  const train=new Powertrain({items:[item],telemetry,boat}),[engine]=train.engines,body={stats:{surge:boats.cat.speed}};
  assert.equal(engine.id,'merc500r');
  assert.equal(installation('mercury',boat,400).engine,'v10r');
  assert.equal(installation('mercury',boat,400,'merc500r').engine,'merc500r');
  for(let i=0;i<600;i++)train.step(dt,{throttle:1},body);
  const before=engine.rpm;
  assert.ok(before>6000&&before<6600&&engine.boost>.5,before+' rpm');
  telemetry[0].ventilation=.9;
  for(let i=0;i<12;i++)train.step(dt,{throttle:1},body);
  assert.ok(engine.rpm>before+100&&engine.flare>.5);
});
