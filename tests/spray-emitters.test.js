import test from 'node:test';
import assert from 'node:assert/strict';
import {EmitterList,Tally,source,emitterGLSL,rowTexels,totalsRow,maxEmitters} from '../src/spray/emitters.js';
import {Rings,Parcels,budgets} from '../src/spray/parcels.js';
import {kinds} from '../src/spray/kernel.js';

test('A row reads back by name and keeps running totals for the shader to search',()=>{
  const list=new EmitterList(),s=source();
  Object.assign(s,{originX:3,edgeZ:-2,sideX:4,area:.5,lane:-47.25});
  assert.ok(list.add(s,10,4,1));
  assert.ok(list.add(s,0,3,0));
  assert.ok(list.add(s,7));
  assert.deepEqual(list.rows().map(r=>[r.clusters,r.firstCluster,r.drops,r.firstDrop,r.firstMist]),
    [[10,0,4,0,0],[0,10,3,4,1],[7,10,0,7,1]]);
  assert.deepEqual([list.clusters,list.drops,list.mists],[17,7,1]);
  const row=list.row(0);
  assert.equal(row.originX,3);assert.equal(row.edgeZ,-2);assert.equal(row.lane,-47.25);
  list.clear();
  assert.deepEqual([list.count,list.clusters,list.drops,list.mists,list.crown],[0,0,0,0,0]);
});

test('Empty emitters are refused and a full list drops the rest without breaking its totals',()=>{
  const list=new EmitterList(),s=source();
  assert.equal(list.add(s,0,0,0),false);
  for(let i=0;i<maxEmitters+20;i++)list.add(s,2);
  assert.equal(list.count,maxEmitters);
  assert.equal(list.clusters,2*maxEmitters);
});

test('Every name of the table has one address in the shader',()=>{
  const names=[...emitterGLSL.matchAll(/#define row_(\w+) row\[(\d+)\]\.([xyzw])$/gm)];
  assert.equal(names.length,4*rowTexels);
  assert.equal(new Set(names.map(([,,r,c])=>r+c)).size,names.length);
  assert.equal(new Set(names.map(([,n])=>n)).size,names.length);
  assert.ok(names.every(([,n])=>n in source()||/^(clusters|drops|mists|first\w+)$/.test(n)));
  assert.equal(+names.find(([,n])=>n==='firstMist')[2],totalsRow);
});

test('A tally hands out whole parcels and loses none',()=>{
  const t=new Tally();
  let n=0;
  for(let i=0;i<1000;i++)n+=t.take(.37);
  assert.ok(Math.abs(n-370)<=1);
  t.reset();assert.equal(t.rest,0);
});

test('Rings give every birth its own place, wrap around and repeat after a reset',()=>{
  const rows={cluster:2,drop:1,mist:1,crest:1},rings=new Rings(rows),counts=[700,90,3,40];
  const run=()=>Array.from({length:9},()=>rings.take(counts));
  const first=run();
  assert.equal(rings.height,5);
  assert.deepEqual(first[0],{births:counts,head:[0,0,0,0],serial:[0,0,0,0]});
  // Contiguous places and numbers from step to step, modulo the ring.
  for(let i=1;i<first.length;i++)for(let k=0;k<4;k++){
    assert.equal(first[i].head[k],(first[i-1].head[k]+first[i-1].births[k])%rings.size[k]);
    assert.equal(first[i].serial[k],first[i-1].serial[k]+first[i-1].births[k]);
  }
  rings.reset();
  assert.deepEqual(run(),first);
  assert.equal(rings.take([5000,0,0,0]).births[0],rings.size[0],'never more than the ring holds');
});

test('Steps queue in order, survive until the next picture and vanish on reset',()=>{
  const parcels=new Parcels({}),s=source(),vector={wind:{x:1,y:2},place:{x:0,y:0,z:0,w:1},course:{x:0,y:-1,z:30,w:10}};
  const step=n=>{parcels.list.add(s,n,2,1);parcels.commit({dt:1/60,clock:n,...vector})};
  step(5);step(8);
  assert.deepEqual(parcels.queue.map(q=>[q.clock,q.count,q.births[0],q.head[0],q.tick]),[[5,1,5,0,1],[8,1,8,5,2]]);
  assert.equal(parcels.list.count,0,'the list is free for the next step');
  assert.equal(parcels.born,5+8+2*3);
  parcels.reset();
  assert.deepEqual([parcels.queue.length,parcels.steps,parcels.born,parcels.blank],[0,0,0,true]);
  step(4);
  assert.equal(parcels.queue[0].head[0],0);
  for(let i=0;i<60&&!parcels.full;i++)step(1);
  assert.ok(parcels.full,'a long run without pictures asks to be drawn');
  parcels.dispose();
});

test('Quality scales parcels and leaves mist room for its long life',()=>{
  for(const [name,{density,rows}] of Object.entries(budgets)){
    const rings=new Rings(rows);
    assert.ok(rings.height<=4096);
    // At most 900 births per second and unit of density for 31 s.
    assert.ok(rings.size[kinds.mist]>=28*500*density,name);
  }
  assert.ok(new Rings(budgets.high.rows).size.reduce((a,b)=>a+b)>=260000);
});
