import test from 'node:test';
import assert from 'node:assert/strict';
import {adventures,onLand} from '../src/courses.js';
import {chartData,traceRings,Track,chartView,project,chartRange,nextGate,contourDepths} from '../src/hifi/chart.js';

const course=id=>adventures.find(c=>c.id===id);
const land=c=>(x,z)=>onLand(c,x,z);
const area=ring=>{let a=0;for(let i=0;i<ring.length;i+=2){const j=(i+2)%ring.length;a+=ring[i]*ring[j+1]-ring[j]*ring[i+1]}return a/2};

test('A chart without any source is open water around the origin',()=>{
  const d=chartData();
  assert.ok(d.bounds.x0<0&&d.bounds.x1>0&&d.bounds.z0<0&&d.bounds.z1>0);
  assert.equal(d.depth.length,d.size[0]*d.size[1]);
  assert.equal(d.land.length,d.depth.length);
  assert.ok(d.land.every(v=>v===0));
  assert.equal(d.coast.length,0);
  assert.equal(d.soundings.length,0);
  assert.equal(d.gates.length,0);
});

test('The Keys chart covers every gate and draws the coast within a metre and a half',()=>{
  const c=course('keys'),d=chartData({course:c,onLand:land(c)}),{x0,z0,x1,z1}=d.bounds;
  assert.ok(Math.max(...d.size)>=500&&Math.max(...d.size)<=520,d.size.join(' x '));
  assert.equal(d.gates.length,c.gates.length);
  c.gates.forEach((g,i)=>{
    assert.equal(d.gates[i].n,i);
    assert.ok(g.x-150>x0&&g.x+150<x1&&g.z-150>z0&&g.z+150<z1,'gate '+i+' lies inside the chart');
  });
  // One ring per island. The causeway joins the four islands that it crosses.
  const solo=[[508,-275,123,238],[765,-536,112,89],[265,1405,313,107]];
  for(const [cx,cz,rx,rz] of solo){
    const ring=d.coast.find(r=>Math.abs(r[0]-cx)<rx*1.1&&Math.abs(r[1]-cz)<rz*1.1);
    assert.ok(ring,`island at ${cx}, ${cz}`);
    for(let i=0;i<ring.length;i+=2){
      const miss=Math.abs(Math.hypot((ring[i]-cx)/rx,(ring[i+1]-cz)/rz)-1)*Math.min(rx,rz);
      assert.ok(miss<1.5,`${miss.toFixed(2)} m off the shore`);
    }
    assert.ok(Math.abs(Math.abs(area(ring))/(Math.PI*rx*rz)-1)<.01);
  }
});

test('Rings close, keep the region on one side and separate touching corners',()=>{
  // Two cells that touch at a corner, one hole and a region at the border.
  const grid=['..........','.##....##.','.##....##.','...##.....','...##.....','..........','.#####....','.#...#...#','.#####...#','.........#'];
  const field=Float32Array.from(grid.join(''),ch=>ch==='#'?1:0);
  const found=traceRings(field,10,10,.5);
  assert.equal(found.length,6);
  const left=found.filter(r=>area(r)>0).length;
  assert.equal(Math.min(left,6-left),1,'only the hole turns the other way');
});

test('Depth contours follow the bed and soundings repeat it',()=>{
  const bed=(x,z)=>-Math.hypot(x,z)*.05,c={id:'cone',gates:[{x:0,z:0,dx:0,dz:-1,half:20}],shore:[0,0,400,400]};
  const d=chartData({course:c,depthAt:bed,onLand:()=>false});
  assert.deepEqual(d.contours.map(l=>l.depth),contourDepths);
  for(const {depth,rings} of d.contours){
    if(depth/.05>150)continue;
    assert.equal(rings.length,1,'one ring at '+depth);
    for(let i=0;i<rings[0].length;i+=2)
      assert.ok(Math.abs(Math.hypot(rings[0][i],rings[0][i+1])-depth/.05)<1.2,'radius of '+depth);
  }
  assert.ok(d.soundings.length>40);
  for(const s of d.soundings)assert.ok(Math.abs(s.depth+bed(s.x,s.z))<1e-3);
  // No two figures of the chart may touch: they keep half a mesh apart.
  const gap=(d.bounds.x1-d.bounds.x0)/64;
  let near=Infinity;
  for(let i=0;i<d.soundings.length;i++)for(let j=0;j<i;j++){
    const x=d.soundings[i].x-d.soundings[j].x,z=d.soundings[i].z-d.soundings[j].z;
    near=Math.min(near,x*x+z*z);
  }
  assert.ok(Math.sqrt(near)>.5*gap);
  // Coarse soundings are fewer than fine ones, so a small scale stays readable.
  const rank=r=>d.soundings.filter(s=>s.rank===r).length;
  assert.ok(rank(0)>0&&rank(1)>rank(0)&&rank(2)>rank(1));
});

test('Deep water without a bed has no soundings, land has none either',()=>{
  const c=course('keys');
  const d=chartData({course:c,depthAt:(x,z)=>onLand(c,x,z)?2:x>500?-Infinity:-6,onLand:land(c)});
  assert.ok(d.soundings.length>0);
  for(const s of d.soundings){assert.ok(s.x<=500);assert.ok(!onLand(c,s.x,s.z));assert.equal(s.depth,6)}
});

test('A surveyed course brings its depths, names, bridge and racing line',()=>{
  const line=[[0,0],[40,-300],[0,-900]],c={id:'real',laps:2,gates:[{x:0,z:0,dx:0,dz:-1,half:40},{x:0,z:-900,dx:0,dz:-1,half:40}],
    chart:{depth:x=>x>300?-1:4,line,names:[[500,-400,'Pigeon Key','island']],lines:[{kind:'bridge',points:[[-900,-450],[900,-450]]}]}};
  const d=chartData({course:c});
  assert.deepEqual([...d.route],line.flat());
  assert.deepEqual(d.names,[{x:500,z:-400,text:'Pigeon Key',kind:'island'}]);
  assert.deepEqual([...d.lines[0].points],[-900,-450,900,-450]);
  assert.ok(d.soundings.length&&d.soundings.every(s=>s.depth===4&&s.x<=300));
  assert.ok(d.coast.length===1,'dry ground east of 300 m');
});
test('A lone shoal gets a danger mark, an island and a wide bank do not',()=>{
  const c={gates:[[0,0],[300,-300],[600,0]].map(([x,z])=>({x,z,dx:0,dz:-1,half:20}))},within=(x,z,cx,cz,r)=>Math.hypot(x-cx,z-cz)<r;
  const d=chartData({course:c,depthAt:(x,z)=>within(x,z,200,-300,15)?-.6:within(x,z,600,-200,25)?1:within(x,z,500,500,180)?-1:-12});
  assert.equal(d.dangers.length,1,JSON.stringify(d.dangers));
  assert.ok(Math.hypot(d.dangers[0].x-200,d.dangers[0].z+300)<d.cell);
});

test('The track keeps the newest points in order and starts again after a jump',()=>{
  const t=new Track(8,5);
  assert.equal(t.length,0);
  for(let i=0;i<=40;i++)t.add(i,0);
  assert.equal(t.length,8);
  const xs=Array.from({length:t.length},(_,i)=>t.x(i));
  assert.deepEqual(xs,[5,10,15,20,25,30,35,40]);
  t.add(41,0);assert.equal(t.length,8,'a step below the spacing adds nothing');
  t.add(500,0);assert.equal(t.length,1,'a reset moves the boat, the line must not follow');
  assert.equal(t.x(0),500);
  t.clear();assert.equal(t.length,0);
});

test('Course up puts the way ahead at the top, north up leaves the map alone',()=>{
  const box=[100,50,400,300],p=[0,0];
  const up=chartView({x:10,z:20,heading:90,range:1000,rotate:true,box,anchor:[.5,.75]});
  project(up,10,20,p);
  assert.deepEqual(p.map(Math.round),[300,275]);
  // 1000 m ahead (east) is the top edge.
  project(up,1010,20,p);assert.deepEqual(p.map(Math.round),[300,50]);
  // North is to the left of a boat that heads east.
  project(up,10,-980,p);assert.deepEqual(p.map(Math.round),[75,275]);
  const north=chartView({x:10,z:20,heading:90,range:1000,rotate:false,box,anchor:[.5,.75]});
  project(north,10,-980,p);assert.deepEqual(p.map(Math.round),[300,50]);
  project(north,1010,20,p);assert.deepEqual(p.map(Math.round),[525,275]);
});

test('The chart finds the active gate and a range that fits the course',()=>{
  const c=course('keys'),d=chartData({course:c,onLand:land(c)}),g=c.gates[3];
  const s={x:300,z:-900,gateRange:Math.hypot(g.x-300,g.z+900),gateBearing:(Math.atan2(g.x-300,-(g.z+900))*180/Math.PI+360)%360};
  assert.equal(nextGate(d,s),3);
  assert.equal(nextGate(d,{x:0,z:0,gateRange:0,gateBearing:0}),-1);
  assert.equal(nextGate(chartData(),s),-1);
  const ranges=['jam','f1','keys'].map(id=>chartRange(chartData({course:course(id),onLand:land(course(id))})));
  assert.ok(ranges[0]<ranges[1]&&ranges[1]<ranges[2],ranges.join(' < '));
});
