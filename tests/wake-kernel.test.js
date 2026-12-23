import test from 'node:test';
import assert from 'node:assert/strict';
import {WakeKernel} from '../src/wake-kernel.js';
import {HullWaves} from '../src/interaction.js';
import {bankElevation} from '../src/sandbanks.js';

const dt=1/60,inputs=['height','potential','rise','pressure'],outputs=['height','potential','vertical','east','south'];
const same=(a,b,message)=>assert.ok(Buffer.from(a.buffer,a.byteOffset,a.byteLength).equals(Buffer.from(b.buffer,b.byteOffset,b.byteLength)),message);

// Two packets of waves with a deposit between them. The numbers are above and
// below every limit of the solver.
function stir(k,N){
  for(let z=0,i=0;z<N;z++)for(let x=0;x<N;x++,i++){
    const a=(x/N-.55)*128,b=(z/N-.48)*128,e=Math.exp(-(a*a+b*b)/420);
    k.height[i]=.11*e*Math.cos(.9*a+.4*b)+.02*e*Math.sin(2.2*a-1.7*b);
    k.potential[i]=.16*e*Math.sin(.9*a+.4*b)-.03*e*Math.cos(1.4*b);
    k.rise[i]=.3*Math.exp(-(a*a*.4+b*b*.02))*Math.cos(.3*b);
    k.pressure[i]=-.2*Math.exp(-(a*a*.4+b*b*.02));
    // A beach, a spit and an islet.
    k.limit[i]=b>30||(a<-20&&Math.abs(b)<2)||(a-9)**2+b*b<8?0:Math.min(.12,.01+.004*Math.abs(b-30));
  }
}

for(const N of [128,256,512,1024]){
  test(N+'² step gives the same bits in WebAssembly and in JavaScript, in open water and between islands',()=>{
    const fast=new WakeKernel(N),slow=new WakeKernel(N,{script:true});
    assert.ok(fast.wasm&&!slow.wasm);
    for(const bed of [false,true]){
      const [a,b]=[fast,slow].map(k=>{
        k.tune(dt,bed?1.4:Infinity,.21,.44,12.8);
        stir(k,N);
        return k.step({ceiling:.12,speed:1.7,bed,dry:bed});
      });
      assert.deepEqual(a,b);
      assert.ok(a.crest>.05&&a.trough<-.05&&a.energy>0);
      for(const name of outputs)same(fast[name],slow[name],`${name} at ${N}, bed ${bed}`);
      if(bed)for(let i=0;i<N*N;i++)if(!fast.limit[i])
        for(const name of outputs)assert.ok(fast[name][i]===0,'dry cell stays dry');
    }
  });
}

test('A mode of the patch returns after one period with its damping, and the mean level never moves',()=>{
  const N=128,k=new WakeKernel(N),cell=.4,scale=.4,length=12,a=5,b=-3;
  const wave=2*Math.PI*Math.hypot(a,b)/(N*cell),omega=Math.sqrt(9.80665*wave),period=2*Math.PI/omega,steps=40;
  k.tune(period/steps,Infinity,cell,scale,length);
  k.beach.fill(1); // no sponge at the edge
  const start=i=>.03*Math.cos(2*Math.PI*(a*(i%N)+b*Math.floor(i/N))/N);
  for(let i=0;i<N*N;i++){k.height[i]=start(i)+.01;k.potential[i]=0}
  k.rise.fill(0);k.pressure.fill(0);
  for(let n=0;n<steps;n++){
    k.step({ceiling:9,speed:99});
    k.rise.fill(0);k.pressure.fill(0);
  }
  const k0=wave*scale,decay=Math.exp(-period*(.155+.12*k0**2+.064*k0**4));
  let error=0;
  for(let i=0;i<N*N;i++)error=Math.max(error,Math.abs(k.height[i]-decay*start(i)));
  assert.ok(error<2e-6,'error '+error);
});

test('The next step depends on the fields and the place, never on the way the patch came there',()=>{
  // One solver follows the boat over a shoal. A second one only receives its
  // fields before the last step, as the worker does.
  const body=()=>({length:12,beam:3.5,designDraft:.54,pos:{x:36.13,z:-97.24},v:{x:3.2,z:-9.3}}); // an island ends 8 m to port
  const sea={conditions:{bankDepth:1.2,islands:true},waveDepth:2,bedHeight:(x,z)=>bankElevation(x,z,1.2,true)};
  const a=new HullWaves(256),b=new HullWaves(256),boat=body();
  const step=(field,hull,n)=>{
    field._splat(field.x0+.3*n%3,field.z0-2,.05,-.03);
    hull.pos.x+=hull.v.x*dt;hull.pos.z+=hull.v.z*dt;
    sea.waveDepth=2+.004*n;
    field.advance(dt,hull,sea);
  };
  a.advance(dt,boat,sea);
  for(let n=0;n<70;n++)step(a,boat,n);
  assert.ok(a.active&&a.bed.current===a.bed.wet,'the patch contains land');
  const other={...body(),pos:{...boat.pos},v:{...boat.v}};
  b.advance(dt,other,sea);
  Object.assign(b,{active:true,depth:a.depth,dt:a.dt,x0:a.x0,z0:a.z0});
  b.rect.copy(a.rect);
  for(const name of ['height','potential'])b[name].set(a[name]);
  step(a,boat,70);step(b,other,70);
  assert.deepEqual(b.stats,a.stats);
  assert.deepEqual(b.rect,a.rect);
  for(const name of outputs)same(b[name],a[name],name);
});
