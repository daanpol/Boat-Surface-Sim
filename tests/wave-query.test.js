import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene} from 'three';
import {Ocean} from '../src/ocean.js';
import {WaveQuery,WaterPoints,sampleSea} from '../src/wave-query.js';

const rough={wave:2.35,period:9.6,swell:1.75,spread:.58,wind:9,direction:152,choppiness:.36,crestShape:1,seabed:'deep'};
const seas={
  offshore:rough,
  'linear profile':{wave:.6,swell:0,crestShape:0,seabed:'deep'},
  'three layers':{...rough,waveEnabled2:true,waveEnabled3:true,waveResolution:24,waveResolution2:24,waveResolution3:24,swell2:1,swell3:1,crestShape:2},
  'over a shoal':{wave:.5,period:5,swell:1,seabed:'sand',bankDepth:2.2,islands:true,waterColor:'lagoon',crestShape:1},
  calm:{wave:0,wind:0,seabed:'deep'}
};
function basin(t,settings,time=7.3){
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set(settings);sea.time=time;
  return sea;
}
// A scattered cloud with an odd count, larger than one round of the kernel.
function cloud(n=1025){
  const p=new WaterPoints(n);
  for(let i=0;i<n;i++){p.x[i]=700*Math.sin(1.7*i)+.013*i;p.z[i]=-900*Math.cos(.31*i)}
  return p;
}
const columns=['h','vx','vy','vz'];
const same=(a,b,message)=>{for(const k of columns)assert.deepEqual(a[k],b[k],message+' · '+k)};

test('The WebAssembly kernel and its JavaScript version give the same bits',t=>{
  for(const [name,settings] of Object.entries(seas)){
    const sea=basin(t,settings),fast=sea.query,slow=new WaveQuery({script:true});
    assert.ok(fast.kernel,'this runtime has WebAssembly SIMD');
    assert.equal(slow.kernel,null);
    sea.sample(0,0,{});
    sea.query=slow;sea.lastTime=NaN;sea.sample(0,0,{});sea.query=fast;
    same(fast.solve(cloud()),slow.solve(cloud()),name);
  }
});

test('Many points in one call match single samples, over a shoal and in the wake too',t=>{
  for(const [name,settings] of Object.entries(seas)){
    const sea=basin(t,settings),field=sea.interaction,points=cloud(301);
    // A made-up wake under the first points.
    field.advance(1/60,{length:12,beam:3.5,designDraft:.5,pos:{x:points.x[0],z:points.z[0]},v:{x:0,z:0}});
    field.active=true;
    for(const [i,key] of ['height','east','south','vertical'].entries())field[key].forEach((_,j,a)=>{a[j]=.1*Math.sin(j*(.1+.03*i))});
    for(const weight of [1,.08,0]){
      const all=sea.sampleMany(points,301,weight),one={};
      for(let i=0;i<301;i++){
        sea.sample(points.x[i],points.z[i],one,weight);
        for(const k of columns)assert.equal(all[k][i],one[k],name+' '+k+' at '+i);
      }
    }
  }
});

test('The water found at a point belongs to a particle that really arrives there',t=>{
  // Follow the linear Gerstner sum forward from known particles with exact
  // sines and look them up again by their displaced position.
  const sea=basin(t,seas['linear profile']);
  sea.sample(0,0,{});
  const n=200,points=new WaterPoints(n),height=[];
  for(let i=0;i<n;i++){
    const qx=40*Math.sin(i),qz=60*Math.cos(2.1*i);
    let x=qx,z=qz,h=0;
    for(const c of sea.components){
      const a=c.kx*qx+c.kz*qz+c.phase;
      h+=c.a*Math.cos(a);
      x-=sea.chop*c.orbit*c.a*c.dx*Math.sin(a);z-=sea.chop*c.orbit*c.a*c.dz*Math.sin(a);
    }
    points.x[i]=x;points.z[i]=z;height.push(h);
  }
  sea.sampleMany(points);
  for(let i=0;i<n;i++)assert.ok(Math.abs(points.h[i]-height[i])<2e-6,`particle ${i}`);
});

test('Editing the crest profile of a paused sea shows in the next query',t=>{
  const sea=basin(t,rough),before=sea.sample(3,-8,{}).h;
  sea.set({crestShape:0});
  const linear=sea.sample(3,-8,{}).h;
  assert.notEqual(linear,before);
  sea.set({crestShape:1});
  assert.equal(sea.sample(3,-8,{}).h,before);
});

test('A sea that only offers single samples serves the same columns',()=>{
  const simple={sample(x,z,out,weight){out.h=x+weight;out.vx=z;out.vy=1;out.vz=-x}};
  const p=cloud(3);
  sampleSea(simple,p,2,.5);
  assert.deepEqual([...p.h],[p.x[0]+.5,p.x[1]+.5,0]);
  assert.deepEqual([...p.vz],[-p.x[0],-p.x[1],0]);
});
