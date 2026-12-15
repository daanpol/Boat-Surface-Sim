import test from 'node:test';
import assert from 'node:assert/strict';
import {HullWaves} from '../src/interaction.js';

const hull=()=>({length:12,beam:3.5,designDraft:.54,pos:{x:1.13,z:-3.24},v:{x:0,z:0}});
const dt=1/60;
function close(a,b,tol=1e-6){
  assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
}

test('Aster 12 grid limits and original spacing at both legacy sizes',t=>{
  const f=new HullWaves(),b=hull();t.after(()=>f.dispose());
  for(const [size,expected] of [[128,.4],[256,.2],[512,.1],[1024,.05],[2048,.025],[4096,.02]]){
    close(f.cellSize(b,size,0),expected);
    close(f.cellSize(b,size,.02),Math.max(.02,28.8/size));
  }
  close(f.cellSize(b,4096,.02)*4096,81.92);
  for(const spacing of [-1,.01,NaN,Infinity,.8])assert.throws(()=>f.setSize(512,spacing));
  assert.equal(f.size,256);assert.equal(f.spacing,0);
});

test('Changing extent keeps the source in world coordinates and preserves pressure and volume',t=>{
  const f=new HullWaves(),b=hull();t.after(()=>f.dispose());
  f.advance(dt,b);
  f._splat(127.21,126.93,.035,-.006);
  const moment=name=>{
    const v=f[name];let sum=0,x=0,z=0;
    for(let i=0;i<v.length;i++){
      sum+=v[i];
      x+=v[i]*(i%f.size-f.size/2);
      z+=v[i]*(Math.floor(i/f.size)-f.size/2);
    }
    return [sum*f.dx*f.dx,x*f.dx/sum+f.rect.x,z*f.dx/sum+f.rect.y];
  };
  const expected=moment('rise');
  for(const [size,spacing] of [[512,.08],[1024,.04],[512,.1],[256,0]]){
    f.setSize(size,spacing);
    const [sum,x,z]=moment('rise');
    close(sum,expected[0],1e-8);
    close(moment('pressure')[0],-.006*.2*.2,1e-8);
    close(x,expected[1],f.dx*.51);close(z,expected[2],f.dx*.51);
    close(f.sourceScale,.4);close(f.span,size*f.dx);
  }
  f.advance(dt,b);assert.ok(f.active&&f.stats.crest>0);
});

test('Large grid keeps physically disconnected water dry beyond 16-bit indices',t=>{
  const f=new HullWaves(512,.1),b=hull();t.after(()=>f.dispose());
  const sea={waveDepth:4,bedHeight:x=>Math.abs(x-6)<.15?1:-4};
  f.advance(dt,b,sea);
  const wet=f._limits(sea);
  assert.ok(wet[360*512+270]>0);
  assert.equal(wet[360*512+350],0);
  f._splat(270,360,.02,.1);f.advance(dt,b,sea);
  assert.ok(f.height[360*512+270]>0);
  assert.equal(f.height[360*512+350],0);
});

for(const n of [512,1024,2048,4096]){
  test(n+'² propagates an oblique wave at the expected frequency and damping',
    {skip:n>1024&&process.env.KEEL_LARGE_GRID!=='1'},t=>{
      const f=new HullWaves(n,.02),b=hull();t.after(()=>f.dispose());
      f.advance(dt,b);const span=f.span;
      const mx=24,mz=19,k=2*Math.PI*Math.hypot(mx,mz)/span;
      const wave=(x,z)=>.055*Math.cos(2*Math.PI*(mx*x+mz*z)/n+.35);
      for(let z=0,i=0;z<n;z++)for(let x=0;x<n;x++)f.height[i++]=wave(x,z);
      f.active=true;
      const start=performance.now();
      f.advance(dt,b);
      const q=k*.4,gain=Math.cos(Math.sqrt(9.80665*k)*dt)*Math.exp(-dt*(.155+.12*q*q+.064*q**4));
      for(let z=n/4;z<3*n/4;z+=43)for(let x=n/4;x<3*n/4;x+=31)
        close(f.height[z*n+x],gain*wave(x,z));
      t.diagnostic(n+'² wake step '+Math.round(performance.now()-start)+' ms');
    });
}
