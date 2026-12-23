import test from 'node:test';
import assert from 'node:assert/strict';
import {Way,placesAlong,nextPlace} from '../src/world/como/guide.js';
import {openChart} from '../src/world/chart.js';
import {existsSync} from 'node:fs';

const bend=[[0,0],[1000,0],[1000,1000],[0,1000]];

test('follows the boat along the line and tells how far beside it is',()=>{
  const way=new Way(bend);
  assert.equal(way.length,3000);
  way.follow(400,30);
  assert.equal(way.s,400);assert.equal(way.off,30);
  way.follow(980,500);
  assert.equal(way.s,1500);assert.equal(way.off,20);
  const [x,z,dx,dz]=way.point(2250);
  assert.deepEqual([x,z],[750,1000]);
  assert.ok(Math.abs(dx+1)<1e-9&&Math.abs(dz)<1e-9);
});

test('finds the line again after a jump across the lake',()=>{
  const way=new Way(bend);
  way.follow(10,0);way.follow(20,990);
  assert.equal(way.s,2980);
});

test('names the places in the order of the cruise and moves on once one is passed',()=>{
  const places=placesAlong(bend,[[100,1100,'Last'],[500,-80,'First'],[1100,300,'Second']]);
  assert.deepEqual(places.map(p=>p.name),['First','Second','Last']);
  assert.equal(nextPlace(places,0).name,'First');
  assert.equal(nextPlace(places,700).name,'Second');
  assert.equal(nextPlace(places,2999),null);
});

const file=new URL('../src/world/como-chart.js',import.meta.url);
test('the cruise on Lake Como stays in deep water and passes the famous villas',{skip:!existsSync(file)},async()=>{
  const chart=openChart((await import(file)).default);
  const way=new Way(chart.line);
  assert.ok(way.length>8000&&way.length<13000);
  for(let s=0;s<way.length;s+=20){const [x,z]=way.point(s);assert.ok(chart.depth(x,z)>4,`shallow at ${s} m`)}
  const places=placesAlong(chart.line,chart.names).map(p=>p.name);
  const order=['Varenna','Punta Spartivento','Bellagio','Villa Melzi','Villa Carlotta','Villa del Balbianello','Isola Comacina'];
  assert.deepEqual(places.filter(n=>order.includes(n)),order);
});
