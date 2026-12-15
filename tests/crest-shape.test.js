import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene} from 'three';
import {Ocean} from '../src/ocean.js';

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
    function at(offset){
      let h=0,laplace=0;
      for(const c of sea.components){
        const theta=c.kx*x+c.kz*z+c.phase-c.omega*offset;
        let a=c.a*Math.sqrt(1-sea.crestBias**2);
        for(let j=1;j<=40;j++,a*=sea.crestBias){
          const y=a*Math.cos(j*theta);
          h+=y; laplace-=y*(j*c.k)**2;
        }
      }
      return {h,laplace};
    }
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
