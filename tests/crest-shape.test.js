import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene} from 'three';
import {Ocean} from '../src/ocean.js';
import {reference} from './crest-reference.js';

function setup(t,conditions){
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set(conditions);
  return sea;
}

function near(value,expected,tolerance){
  assert.ok(Math.abs(value-expected)<tolerance,`${value} vs ${expected}`);
}

test('sharpening a single wave narrows its crest at constant mean and variance',t=>{
  const sea=setup(t,{wave:1,steepness:0,spread:0,direction:90});
  const [first,...rest]=sea.components;
  for(const c of rest)c.a=0;
  first.a=1;
  first.initial=0;
  let width=Infinity,top=0;
  const n=1024;
  for(const crestShape of [0,.5,1,1.5,1.95,2]){
    sea.set({crestShape});
    const h=Array.from({length:n},(_,i)=>sea.sample(2*Math.PI*i/(first.k*n),0,{}).h);
    near(h.reduce((sum,y)=>sum+y,0)/n,0,1e-6);
    near(h.reduce((sum,y)=>sum+y*y,0)/n,.5,1e-6);
    // No false secondary peak between the true trough and crest.
    for(let i=1;i<=n/2;i++)assert.ok(h[i-1]>h[i]);
    const halfWidth=h.findIndex(y=>y<=h[0]/2);
    assert.ok(halfWidth<width && h[0]>top);
    if(crestShape===0)near(h[0],1,1e-6);
    if(crestShape===1)assert.ok(halfWidth<n/8);
    width=halfWidth; top=h[0];
  }
});

test('the hull and spray use the same sharpened crests, material velocity and curvature',t=>{
  const sea=setup(t,{wave:2,period:4.7,steepness:.75,swell:1,crestShape:2});
  sea.time=4.5;
  const dt=.0005;
  let count=0;
  for(let i=-48;i<=48;i++){
    const x=i*.76,z=Math.sin(i)*10,p={};
    if(!sea.crestPoint(x,z,0,p))continue;
    const sampled=sea.sample(p.x,p.z,{});
    near(p.h,sampled.h,.00004);
    near(p.vy,sampled.vy,.00025);
    // Evaluate the Fourier series directly instead of using the rational
    // profile or its derivative from the production code.
    const at=dt=>reference(sea,x,z,dt);
    const centre=at(0);
    near(p.x,centre.x,.00001);
    near(p.z,centre.z,.00001);
    near(p.vx,(at(dt).x-at(-dt).x)/(2*dt),.00004);
    near(p.vz,(at(dt).z-at(-dt).z)/(2*dt),.00004);
    near(p.squeeze,1-centre.J,.00001);
    near(p.curvature,-at(0).laplace,.00003);
    near(p.vy,(at(dt).h-at(-dt).h)/(2*dt),.00004);
    count++;
  }
  assert.ok(count>10);
});

test('distant waves and water filtering cannot change the measured sea',t=>{
  const sea=setup(t,{wave:1.5,period:6,crestShape:1,reach:0,anisotropy:1});
  const read=()=>[0,-5,50,360,1490,2100].map(x=>({...sea.sample(x,3,{})}));
  const reference=read();
  sea.set({reach:2,anisotropy:16});
  assert.deepEqual(read(),reference);
  sea.set({crestShape:0});
  assert.notDeepEqual(read(),reference);
});

test('intersecting crests steepen without folding or changing the target variance',t=>{
  const sea=setup(t,{swell:1,wind:12,steepness:1,spread:0,direction:90});
  for(const [wave,period] of [[.16,5.2],[1.65,5.2],[4.5,9],[8,1.5]]){
    sea.set({wave,period});
    for(const depth of [Infinity,1.2]){
      sea._fitSpectrum(depth);
      for(const crestShape of [0,.5,1,1.5,2]){
        sea.set({crestShape});
        let target=0,pairs=0;
        for(const [i,c] of sea.components.entries()){
          target+=.5*c.a*c.a;
          for(const d of sea.components.slice(0,i))pairs+=c.a*c.a*d.a*d.a;
          c.phase=0;
        }
        const {crestCoupling:gain,crestNorm:norm}=sea;
        near(norm**2*(target+gain*gain*pairs),target,1.e-10);
        // Worst case for horizontal compression, all the bearings and
        // all the phase maxima coincide. Read the independent Fourier sum.
        const top=reference(sea,0,0);
        assert.ok(top.J>=.10999&&top.J<1);
        if(crestShape>0){
          const separate=sea.components.reduce((h,c)=>h+c.a*sea.crestScale/(1-sea.crestBias),0);
          assert.ok(top.h>separate);
        }else near(gain,0,1.e-12);
      }
    }
  }
});

test('near-field shape is continuous and gives way to the old offshore profile',t=>{
  const sea=setup(t,{swell:1,wave:1.65,period:5.2,wind:12,choppiness:.67,crestShape:1});
  sea.sample(0,0,{});
  const far=reference(sea,6,9,0,0,160);
  const old=sea.uniforms.crestBias.value;
  let y=0,x=6,z=9;
  for(const c of sea.components){
    const theta=c.kx*6+c.kz*9+c.phase;
    const orbit=sea.chop*c.orbit*c.a*Math.sin(theta);
    x-=c.dx*orbit;z-=c.dz*orbit;
    y+=c.a*Math.sqrt(1-old*old)*(Math.cos(theta)-old)/(1+old*old-2*old*Math.cos(theta));
  }
  near(far.h,y,1.e-9);near(far.x,x,1.e-9);near(far.z,z,1.e-9);
  for(const d of [48,160])for(const field of ['x','z','h','vy','sx','sz'])
    near(reference(sea,6,9,0,0,d-.001)[field],reference(sea,6,9,0,0,d+.001)[field],1.e-7);
});
