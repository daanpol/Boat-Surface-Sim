import test from 'node:test';
import assert from 'node:assert/strict';
import * as U from '../src/ui/units.js';
import {readPrefs,prefDefaults,Prefs,stepped,shape} from '../src/ui/prefs.js';
import {boats,rankOf,scales} from '../src/ui/boats.js';
import {silhouettes} from '../src/ui/silhouettes.js';
import {events,eventFacts,turning,seaWords,waters} from '../src/ui/events.js';
import {designs} from '../src/fleet.js';

test('times are cut and never show 60 seconds',()=>{
  assert.equal(U.clockTime(59.999),'00:59.99');
  assert.equal(U.clockTime(281.2),'04:41.20');
  assert.equal(U.clockTime(-3),'00:00.00');
  assert.equal(U.benchTime(9.56),'00:00:09.5');
  assert.equal(U.hourTime(17.5),'17:30');
});
test('signs, ranks and distances',()=>{
  assert.equal(U.gapTime(-.42),'−0.42');assert.equal(U.gapTime(.001),'0.00');assert.equal(U.gapTime(1.5),'+1.50');
  assert.deepEqual([1,2,3,4,11,12,21,22].map(U.ordinal),['1st','2nd','3rd','4th','11th','12th','21st','22nd']);
  assert.deepEqual([12.4,63,308,1996,2040].map(U.range),['12 m','65 m','310 m','2000 m','2.0 km']);
  assert.equal(U.compass(152),'SSE');assert.equal(U.compass(-10),'N');
});
test('speed units',()=>{
  assert.equal(Math.round(U.speedIn(100,'kmh')),185);
  assert.equal(Math.round(U.speedIn(100,'mph')),115);
});
test('damaged preferences fall back, good ones survive',()=>{
  assert.deepEqual(readPrefs(null),prefDefaults);
  assert.deepEqual(readPrefs({text:9,speed:'warp',solid:.8,boat:'<b>'}),{...prefDefaults,solid:.8});
});
test('a preference steps through its values and tells who listens',()=>{
  const p=new Prefs(readPrefs()),heard=[];
  p.onChange((k,v)=>heard.push([k,v]));
  p.set('text',stepped('text',p.get('text'),1));
  p.set('text',7);
  assert.deepEqual(heard,[['text',1.1]]);
  assert.equal(stepped('text',2,1),2);
  assert.equal(stepped('speed','boat',1),'kn');
  for(const k in shape)if(shape[k][1].values)assert.ok(shape[k][1].values.length>1);
});
test('every boat of the fleet has words, a silhouette and a speed',()=>{
  assert.deepEqual(boats.map(b=>b.id).sort(),['aster',...designs.map(d=>d[0])].sort());
  for(const b of boats){
    assert.ok(silhouettes[b.id].bow>silhouettes[b.id].aft);
    assert.ok(b.fact.length<130&&!/[!—]/.test(b.fact),b.id);
    assert.ok(b.top>20);
  }
  assert.equal(rankOf(boats,scales[0][1],boats.find(b=>b.id==='unlimited')),1);
});
test('five events in the order of the season, with honest facts',()=>{
  assert.deepEqual(events.map(e=>e.id),['keys','hydro','f1','jam','como']);
  for(const e of events){
    assert.equal(eventFacts(e).length,5);
    for(const [,v] of eventFacts(e))assert.ok(v&&!/undefined|NaN/.test(v),e.id+' '+v);
  }
  assert.equal(turning([{x:0,z:0},{x:0,z:-10},{x:10,z:-10}]),'clockwise');
  assert.equal(seaWords({wave:.5,period:4,wind:9}),'0.5 m chop, wind 9 m/s');
  assert.equal(waters.length,7);
});
