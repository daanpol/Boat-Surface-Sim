import test from 'node:test';
import assert from 'node:assert/strict';
import {HullWaves} from '../src/interaction.js';

const dt=1/60,g=9.80665;
const body=()=>({pos:{x:0,z:0},v:{x:0,z:0},length:12,beam:3.5,designDraft:.54});
const flat=()=>({h:0,vx:0,vy:0,vz:0});
function near(a,b,tolerance=1e-7){
  assert.ok(Math.abs(a-b)<tolerance,`${a} vs ${b} ± ${tolerance}`);
}

test('High resolution halves hull-wave spacing without shrinking the world patch',t=>{
  const h=body(),fine=new HullWaves(),coarse=new HullWaves(128);
  t.after(()=>{fine.dispose();coarse.dispose()});
  assert.equal(fine.size,256);
  assert.equal(fine.cellSize(h),.20);
  for(const f of [coarse,fine]){
    f.advance(dt,h);
    assert.equal(f.span,51.2);
    assert.equal(f.dx,f.cellSize(h));
    assert.equal(f.rect.w,f.size);
    assert.equal(f.map.image.width,f.size);
    assert.equal(f.map.image.height,f.size);
    assert.equal(f.map.image.data,f.height);
    assert.equal(f.height.length,f.size**2);
  }
  assert.equal(coarse.dx,2*fine.dx);
  assert.equal(fine.maxH,coarse.maxH);
  assert.equal(fine.maxV,coarse.maxV);
  assert.throws(()=>fine.setSize(192),RangeError);
  assert.equal(fine.size,256);
});

// The same physical mode must have the same attenuation and phase speed
// regardless of grid pitch. Compare the actual interpolated hull samples.
function mode(t,f,m,n){
  t.after(()=>f.dispose());
  const h=body();
  f.advance(dt,h);
  const xk=2*Math.PI*m/f.span,zk=2*Math.PI*n/f.span,k=Math.hypot(xk,zk);
  const initial=(x,z)=>.075*Math.cos(x*xk+z*zk+.27);
  const k0=k*.4;
  const gain=Math.cos(Math.sqrt(g*k)*dt)*Math.exp(-dt*(.155+.12*k0**2+.064*k0**4));
  for(let i=0;i<f.height.length;i++){
    const x=(i%f.size-f.size/2)*f.dx,z=(Math.floor(i/f.size)-f.size/2)*f.dx;
    f.height[i]=initial(x,z);
  }
  f.active=true;
  f.advance(dt,h);
  return (x,z)=>f.add(x,z,flat()).h-gain*initial(x,z);
}

test('Refined radiation resolves a 0.66 m oblique mode above the former Nyquist limit',t=>{
  const error=mode(t,new HullWaves(),-74,23);
  for(let i=-21;i<=21;i++)for(let j=-15;j<=15;j++){
    near(error(.2*i,.2*j),0);
  }
});

test('Higher resolution reduces off-grid error for the same physical wake',t=>{
  function rms(N){
    const error=mode(t,new HullWaves(N),16,-13);
    let sum=0,count=0;
    for(let i=-32;i<32;i++)for(let j=-32;j<32;j++){
      sum+=error(i*.05+.025,j*.05+.025)**2;count++;
    }
    return Math.sqrt(sum/count);
  }
  const low=rms(128),high=rms(256);
  t.diagnostic(`Off-grid RMS elevation error, 128 and 256 cells per side: ${low} m and ${high} m`);
  assert.ok(low>.001&&high<.30*low);
});

test('A live resize keeps the texture, world position, all velocities and pending source integrals',t=>{
  const f=new HullWaves(),h=body();
  t.after(()=>f.dispose());
  h.pos.x=3.4;h.pos.z=-2.2;
  f.advance(dt,h);
  // Odd grid indices require recentering by a fine cell when coarsening.
  const {map,rect}=f;
  const fields=['height','potential','vertical','east','south'];
  for(const [k,name] of fields.entries()){
    for(let j=110;j<=146;j++)for(let i=110;i<=146;i++){
      f[name][j*256+i]=.01*(k+1)+.0001*(i-128)+.0003*(j-128);
    }
  }
  f.active=true;f._splat(127.65,129.35,.03,-.01);
  const integral=name=>f[name].reduce((a,b)=>a+b,0)*f.dx**2;
  const prev=f.add(3.55,-2.16,flat());
  const q=integral('rise'),p=integral('pressure');
  for(const N of [128,256]){
    f.setSize(N);
    assert.equal(f.rect,rect);assert.equal(f.map,map);
    assert.equal(map.image.data,f.height);assert.equal(map.image.width,N);
    assert.equal(rect.w,N);assert.equal(rect.z,f.dx);
    assert.ok(f.active&&f.pending);
    near(integral('rise'),q,1e-9);near(integral('pressure'),p,1e-9);
    const sample=f.add(3.55,-2.16,flat());
    for(const key of Object.keys(prev))near(sample[key],prev[key]);
  }
  f.advance(dt,h);
  assert.ok(f.active&&!f.pending&&Number.isFinite(f.stats.crest));
  f.setEnabled(false);f.setSize(128);f.setEnabled(true);
  assert.equal(f.rect.z,0);
  assert.deepEqual(f.add(3.55,-2.16,flat()),flat());
});
