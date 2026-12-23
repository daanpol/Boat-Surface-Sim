import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Store} from '../src/world/structures/batch.js';
import {buildHouses,cleanRing,boxAround,wings,triangulate} from '../src/world/structures/houses.js';
import {spans,quaternion,newBridge,along,nearestOn} from '../src/world/structures/bridges.js';
import {Track,trafficOn,drive,crowd} from '../src/world/structures/life.js';
import {decodeKit,encodeNormal,decodeNormal} from '../src/world/structures/kit-file.js';

const L=[[0,0],[12,0],[12,6],[6,6],[6,14],[0,14]];
const area=r=>Math.abs(r.reduce((s,[x,z],i)=>{const [a,b]=r[(i+1)%r.length];return s+x*b-a*z},0)/2);

test('an L shaped house gets two wings that cover it',()=>{
  const ring=cleanRing(L),box=boxAround(ring),list=wings(ring,box);
  assert.equal(list.length,2);
  const cover=list.reduce((s,[a,b,c,d])=>s+(c-a)*(d-b),0);
  assert.ok(cover>=area(L)-.5,'covers the plan');
  assert.ok(list.every(([a,b,c,d])=>c>a&&d>b));
});
test('flat roofs are cut into triangles of the same area',()=>{
  const ring=cleanRing([[0,0],[20,0],[20,12],[9,12],[9,5],[0,5]]);
  const sum=triangulate(ring).reduce((s,t)=>s+area(t.map(i=>ring[i])),0);
  assert.ok(Math.abs(sum-area(ring))<1e-6);
});
test('houses are closed: walls look outwards and every level has geometry',()=>{
  const store=new Store(),rows=[{ring:L,base:1,eave:7,ridge:9,use:'house',roof:'gable'},{ring:[[40,0],[70,0],[70,18],[40,18]],base:1,eave:12,ridge:12,use:'hotel',roof:'flat'}];
  const [tile]=buildHouses(store,rows,'keys');
  assert.ok(tile.levels[0].count>4*tile.levels[1].count*.5&&tile.levels[1].count>tile.levels[2].count&&tile.levels[2].count>0);
  assert.ok(tile.radius>20&&Number.isFinite(tile.radius));
  for(const v of store.position.subarray(0,3*store.vertices))assert.ok(Number.isFinite(v));
  // Volume by the divergence theorem over the far level: positive when faces look out.
  const {start,count}=tile.levels[2],p=store.position,at=i=>[p[3*i],p[3*i+1],p[3*i+2]];
  let six=0;
  for(let i=start;i<start+count;i+=3){
    const [a,b,c]=[0,1,2].map(k=>at(store.index[i+k]));
    six+=a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0]);
  }
  assert.ok(six/6>30*18*8*.6,'volume '+six/6);
});
test('spans of a bridge meet end to end on a curve and a slope',()=>{
  const pts=Array.from({length:12},(_,i)=>{const a=i*.03;return [1370*Math.sin(a),9+8*Math.sin(a*2),-1370*(1-Math.cos(a))*0-1370*(1-Math.cos(a))]});
  const rows=spans(pts,'smb_span',41.148);
  assert.equal(rows.length,11);
  const turned=([x,y,z,w],v)=>{const t=[2*(y*v[2]-z*v[1]),2*(z*v[0]-x*v[2]),2*(x*v[1]-y*v[0])];return [v[0]+w*t[0]+y*t[2]-z*t[1],v[1]+w*t[1]+z*t[0]-x*t[2],v[2]+w*t[2]+x*t[1]-y*t[0]]};
  rows.forEach((r,i)=>{
    // The end of the bent centre line, as the shader computes it.
    const s=41.148,[k,v]=r.shape,end=turned(r.q,[.5*k*s*s,.5*v*s*s,-s].map(c=>c*r.scale)),q=pts[i+1];
    assert.ok(Math.hypot(r.x+end[0]-q[0],r.y+end[1]-q[1],r.z+end[2]-q[2])<.12,'gap '+i);
  });
});
test('a pier under a high deck becomes the box pier and blocks the way',()=>{
  const line=[[0,8.85,0],[0,8.85,-100],[0,22,-400]],piers=[0,1,2,3,4,5,6,7,8].map(i=>({x:0,z:-41.148*i,heading:0}));
  const {rows,blocks}=newBridge({line,piers});
  assert.equal(blocks.length,9);
  assert.equal(rows.filter(r=>r.part==='smb_span').length,8);
  assert.ok(rows.some(r=>r.part==='smb_pier_high')&&rows.some(r=>r.part==='smb_pier'));
  assert.ok(Math.abs(nearestOn(line,3,-50).d-3)<1e-9);
});
test('pieces along a line keep their step around corners',()=>{
  const n=along([[0,0],[0,-30],[30,-30]],6,(x,z,h)=>[x,z,h]);
  assert.equal(n.length,10);
});
test('heading and slope point the bow up and to the right side',()=>{
  const [x,y,z,w]=quaternion(Math.PI/2,.1),v=[0,0,-1],t=[2*(y*v[2]-z*v[1]),2*(z*v[0]-x*v[2]),2*(x*v[1]-y*v[0])];
  const d=[v[0]+w*t[0]+y*t[2]-z*t[1],v[1]+w*t[1]+z*t[0]-x*t[2],v[2]+w*t[2]+x*t[1]-y*t[0]];
  assert.ok(d[0]>.99&&Math.abs(d[1]-.0995)<1e-3&&Math.abs(d[2])<1e-6);
});
test('packed normals and packages survive the file',async()=>{
  const o=[0,0],n=[0,0,0];
  encodeNormal(.3,-.5,-.81,o);decodeNormal(...o,n);
  assert.ok(Math.abs(n[1]+.5/Math.hypot(.3,.5,.81))<1e-3);
  for(const f of fs.readdirSync('assets/structures')){
    const kit=await decodeKit(fs.readFileSync('assets/structures/'+f));
    assert.ok(kit.parts.length&&kit.index.every(i=>i<kit.vertexCount),f);
    for(const p of kit.parts)for(const l of p.levels)assert.ok(l.count%3===0,p.name);
  }
});
test('cars keep to their lane and to the road',()=>{
  const line=[[0,8,0],[0,8,-1000],[700,20,-1700]],road=trafficOn(line,{perKm:10});
  assert.ok(road.cars.length>15);
  for(const time of [0,13,500])drive(road,time,(c,x,y,z)=>{
    const p=nearestOn(line,x,z);
    assert.ok(p.d<c.lane+.6&&Math.abs(y-p.y)<.2,`car ${p.d}`);
  });
  assert.ok(Math.abs(new Track(line).length-1000-700*Math.SQRT2)<1e-9);
});
test('a crowd stays inside its ring and has the wanted size',()=>{
  const ring=[[0,0],[40,0],[40,20],[0,20]],rows=crowd({ring,count:120});
  assert.equal(rows.length,120);
  assert.ok(rows.every(([,x,,z])=>x>=0&&x<=40&&z>=0&&z<=20));
});
