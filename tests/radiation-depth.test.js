import test from 'node:test';
import assert from 'node:assert/strict';
import {HullWaves} from '../src/interaction.js';

const dt=1/60,g=9.80665;
function setup(t,sea){
  const body={pos:{x:0,z:0},v:{x:0,z:0},length:12,beam:3,designDraft:.65};
  const waves=new HullWaves(128);
  t.after(()=>waves.dispose());
  waves.advance(dt,body,sea);
  const n=waves.rect.w;
  return {body,waves,n,center:n/2*(n+1)};
}
const near=(x,y,tol=1e-7)=>assert.ok(Math.abs(x-y)<tol,`${x} expected ${y} ± ${tol}`);

test('Finite-depth radiation advances both fields and velocity with D = k tanh(kh)',t=>{
  const {body,waves:f,n,center}=setup(t);
  // Change depth at fixed dt and recover the same deep-water operator.
  for(const h of [.3,1.2,5,Infinity]){
    const sea={waveDepth:h,bedHeight:()=>-h};
    const a=2,b=-1,k0=Math.hypot(a,b)*2*Math.PI/n,k=k0/f.dx;
    const D=k*Math.tanh(k*h),w=Math.sqrt(g*D);
    const decay=Math.exp(-dt*(.155+.12*k0**2+.064*k0**4));
    const co=decay*Math.cos(w*dt),s=decay*Math.sin(w*dt)/w;
    f.active=true;
    for(let i=0;i<n*n;i++){
      const phase=2*Math.PI*(a*(i%n)+b*Math.floor(i/n))/n;
      f.height[i]=.018*Math.cos(phase);
      f.potential[i]=.036*Math.sin(phase);
    }
    const eta=f.height.slice(),phi=f.potential.slice();
    const P=i=>co*phi[i]-s*g*eta[i];
    f.advance(dt,body,sea);
    for(const i of [center,center-5*n+6,center+2*n-8]){
      const H=co*eta[i]+s*D*phi[i];
      near(f.height[i],H);
      near(f.potential[i],P(i));
      near(f.vertical[i],(H-eta[i])/dt,1e-6);
      near(f.east[i],(P(i+1)-P(i-1))/(2*f.dx));
      near(f.south[i],(P(i+n)-P(i-n))/(2*f.dx));
    }
  }
});

test('A disabled shallow bed leaves the deep wake byte-identical and skips terrain sampling',t=>{
  const a=setup(t),b=setup(t),off={waveDepth:Infinity,bedHeight:()=>assert.fail('read inactive bed')};
  for(let i=0;i<8;i++){
    for(const {body,waves:f,n} of [a,b]){
      body.pos.z-=.31;
      f._splat(n/2-.16,n/2-.45,.04,-.03);
      f.advance(dt,body,f===b.waves?off:undefined);
    }
  }
  for(const field of ['height','potential','vertical','east','south','rotation']){
    assert.deepEqual(a.waves[field],b.waves[field]);
  }
});

test('Dry shore and an isolated basin receive no hull radiation. Shallows limit both troughs and crests',t=>{
  const sea={waveDepth:1,conditions:{islands:true},bedHeight:x=>x>1&&x<2?0:-.02};
  const {body,waves:f,n,center}=setup(t,sea);
  for(const direction of [1,-1]){
    for(let j=0;j<10;j++){
      f._splat(n/2,n/2,direction*.8,-.4);
      f.advance(dt,body,sea);
    }
    near(f.height[center],direction*.007);
    assert.ok(f.stats.crest<=.0070001&&f.stats.trough>=-.0070001);
    for(const field of [f.height,f.potential,f.vertical,f.east,f.south]){
      for(let i=0;i<field.length;i++)if(i%n>=n/2+3)assert.equal(field[i],0);
    }
    assert.equal(f.east[center+2],0);
  }
  sea.conditions.islands=false;
  sea.bedHeight=()=>-1;
  f._splat(n/2+4,n/2,.08,.04);
  f.advance(dt,body,sea);
  assert.ok(f.height[center+4]>.008);
});

test('Terrain cache samples only exposed strips and invalidates on settings changes',t=>{
  let samples=0;
  const sea={waveDepth:1,conditions:{bankDepth:2,islands:true},bedHeight(x,z){
    samples++;
    return this.conditions.islands&&x>=0&&z>=0?1:-this.conditions.bankDepth;
  }};
  const {body,waves:f,n,center}=setup(t,sea);
  const step=(x,z,expected)=>{
    samples=0;
    body.pos.x=x*f.dx;body.pos.z=z*f.dx;
    f._splat(n/2-5,n/2-5,.05,-.05);
    f.advance(dt,body,sea);
    assert.equal(samples,expected);
    if(sea.conditions.islands){
      for(const field of [f.height,f.potential,f.east,f.south,f.vertical])
        assert.equal(field[center-x-n*z],0);
    }
  };
  step(0,0,n*n);
  step(0,0,0);
  step(-1,0,n);
  step(0,-2,n*3-2);
  step(-4,-1,n*5-4);
  sea.conditions.bankDepth=3;
  step(-4,-1,n*n);
  sea.conditions.islands=false;
  step(-4,-1,n*n);
  sea.waveDepth=Infinity;
  step(-4,-1,0);
  sea.waveDepth=3;
  step(-4,-1,n*n);
});

test('Exposing the whole patch clears an existing wake and rejects pressure from dry panels',t=>{
  const sea={waveDepth:3,conditions:{islands:false},bedHeight(){return this.conditions.islands ? .2 : -3}};
  const {body,waves:f,n}=setup(t,sea);
  f._splat(n/2,n/2,.08,-.04);
  f.advance(dt,body,sea);
  assert.ok(f.active);
  sea.conditions.islands=true;
  sea.waveDepth=.1;
  f._splat(n/2,n/2,.08,-.04);
  f.advance(dt,body,sea);
  assert.equal(f.active,false);
  assert.equal(f.rect.z,0);
  for(const field of [f.height,f.potential,f.vertical,f.east,f.south])assert.ok(!field.some(Boolean));
  sea.waveDepth=Infinity;
  f.advance(dt,body,sea);
  assert.deepEqual(f.rotation,setup(t).waves.rotation);
});
