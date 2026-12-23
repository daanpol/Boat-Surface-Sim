import test from 'node:test';
import assert from 'node:assert/strict';
import {solarPosition,sunPath} from '../src/world/sun-path.js';

const near=(a,b,e,what)=>assert.ok(Math.abs(a-b)<e,`${what}: ${a} instead of ${b}`);

test('matches the reference case of the NREL solar position algorithm',()=>{
  const s=solarPosition(Date.UTC(2003,9,17,19,30,30),39.742476,-105.1786);
  near(s.azimuth,194.3402,.03,'azimuth');
  near(90-s.elevation,50.1116,.03,'zenith');
});

test('gives the clock and the compass of a June evening at Bellagio',()=>{
  const at=sunPath({lat:45.9874,lon:9.2602,day:'2026-06-21',zone:2});
  // Published sunset 21:15, noon about 13:25 summer time, 67.4 degrees high.
  let set=20;
  while(at(set).elevation>-.25*Math.PI/180)set+=1/60;
  near(set,21.25,.05,'sunset');
  const noon=at(13.41);
  near(noon.azimuth*180/Math.PI,180,1.5,'noon azimuth');
  near(noon.elevation*180/Math.PI,67.45,.1,'noon height');
  const evening=at(20.5);
  near(evening.azimuth*180/Math.PI,298.4,1,'evening azimuth');
  assert.ok(evening.elevation>.09&&evening.elevation<.13);
});

test('turns with the grid of the map and refuses half a place',()=>{
  const place={lat:46,lon:9,day:'2026-06-21',zone:2};
  near(sunPath(place)(18).azimuth-sunPath({...place,north:1})(18).azimuth,Math.PI/180,1e-9,'turn');
  assert.throws(()=>sunPath({lat:46,day:'2026-06-21',zone:2}));
});
