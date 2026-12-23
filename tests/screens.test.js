import test from 'node:test';
import assert from 'node:assert/strict';
import {fixed,compact,bearing,clockText,lapText,deltaText,countdown,position,distance,fraction,unitsOf,scaleBar} from '../src/hifi/screens/format.js';

const none=[NaN,Infinity,-Infinity,undefined,null];

test('Numbers round like a person does and never print a minus zero',()=>{
  assert.equal(fixed(0),'0');
  assert.equal(fixed(-.04,1),'0.0');
  assert.equal(fixed(-.06,1),'-0.1');
  assert.equal(fixed(9.95,1),'10.0');
  assert.equal(fixed(-9.95,1),'-10.0');
  assert.equal(fixed(6399.6),'6400');
  for(const x of none)assert.equal(fixed(x,1),null);
});

test('A compact number keeps its width when it passes ten and a hundred',()=>{
  const cases=[[0,'0.00'],[8.3,'8.30'],[9.994,'9.99'],[9.996,'10.0'],[40.63,'40.6'],[99.94,'99.9'],[99.96,'100'],[121.4,'121'],[-8.3,'-8.30']];
  for(const [x,text] of cases)assert.equal(compact(x),text);
  assert.equal(compact(9.95,1),'10');
  assert.equal(compact(9.94,1),'9.9');
  for(const x of none)assert.equal(compact(x),null);
});

test('Bearings have three digits and stay below 360',()=>{
  assert.equal(bearing(0),'000');
  assert.equal(bearing(359.6),'000');
  assert.equal(bearing(9.4),'009');
  assert.equal(bearing(-1),'359');
  assert.equal(bearing(NaN),null);
});

test('Clock, lap time, gap and countdown carry into the next unit',()=>{
  assert.deepEqual(clockText(10+32/60),['10:32','AM']);
  assert.deepEqual(clockText(0),['12:00','AM']);
  assert.deepEqual(clockText(12.999),['12:59','PM']);
  assert.deepEqual(clockText(23.9999),['11:59','PM']);
  assert.deepEqual(clockText(15+8/60,true),['15:08','']);
  assert.deepEqual(clockText(24.25,true),['00:15','']);
  assert.equal(lapText(0),'0:00.00');
  assert.equal(lapText(59.996),'1:00.00');
  assert.equal(lapText(83.554),'1:23.55');
  assert.equal(lapText(83.554,1),'1:23.6');
  assert.equal(lapText(null),null);
  assert.equal(deltaText(1.014),'+1.01');
  assert.equal(deltaText(-.004),'+0.00');
  assert.equal(deltaText(-.35),'-0.35');
  assert.equal(deltaText(NaN),null);
  // The watch counts down from five minutes and then shows the race time.
  assert.equal(countdown(0,0),'5:00');
  assert.equal(countdown(.4,0),'5:00');
  assert.equal(countdown(1.2,0),'4:59');
  assert.equal(countdown(299.5,0),'0:01');
  assert.equal(countdown(400,0),'0:00');
  assert.equal(countdown(12,75.9),'1:15');
});

test('A position is written in degrees and decimal minutes with a carry',()=>{
  assert.equal(position(24.55,'N','S',2),"N 24°33.000'");
  assert.equal(position(-81.8,'E','W',3),"W081°48.000'");
  assert.equal(position(26.999999,'N','S',2),"N 27°00.000'");
  assert.equal(position(0,'N','S',2),"N 00°00.000'");
  assert.equal(position(NaN,'N','S',2),null);
});

test('Distances change unit where a skipper would',()=>{
  assert.deepEqual(distance(0,'mi'),['0','ft']);
  assert.deepEqual(distance(100,'mi'),['330','ft']);
  assert.deepEqual(distance(1609.344,'mi'),['1.00','mi']);
  assert.deepEqual(distance(120.4,'nm'),['120','m']);
  assert.deepEqual(distance(1852*12.34,'nm'),['12.3','nm']);
  assert.deepEqual(distance(999.7,'km'),['1.00','km']);
  assert.deepEqual(distance(340.2,'km'),['340','m']);
  assert.equal(distance(NaN,'km'),null);
});

test('Bar fractions stay between nothing and full',()=>{
  assert.equal(fraction(5,0,10),.5);
  assert.equal(fraction(-5,0,10),0);
  assert.equal(fraction(15,0,10),1);
  assert.equal(fraction(NaN,0,10),0);
  assert.equal(fraction(80,40,120),.5);
});

test('Units follow the boat',()=>{
  for(const id of ['cat','offshore','sport','warpath','unlimited'])assert.equal(unitsOf(id).speed,'mph',id);
  for(const id of ['aster','aquarama','b24'])assert.equal(unitsOf(id).speed,'kn',id);
  for(const id of ['pwc','f1'])assert.equal(unitsOf(id).speed,'km/h',id);
  assert.equal(unitsOf('cat').depth,'ft');
  assert.equal(unitsOf('aster').depth,'m');
  assert.equal(unitsOf('constructor').speed,'kn');
});

test('The scale bar is a round distance that fits the space',()=>{
  for(const unit of ['mi','nm','km'])for(const scale of [.05,.25,.6,2.5,9]){
    const bar=scaleBar(scale,unit,120);
    assert.ok(bar.px<=120&&bar.px>=40,`${unit} at ${scale} px/m: ${bar.px} px`);
    assert.ok(Math.abs(bar.metres*scale-bar.px)<1e-6);
    assert.match(bar.label,/^[\d.]+ ?(ft|mi|nm|m|km)$/);
  }
});
