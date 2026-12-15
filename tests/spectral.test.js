import test from 'node:test';
import assert from 'node:assert/strict';
import {RepeatWrapping,LinearMipmapLinearFilter} from 'three';
import {SpectralDetail,reversal,inverse} from '../src/spectral.js';
import {getFFT} from '../src/fft.js';

const bands=[['large',41],['medium',8.3],['fine',1.57]];
function setup(t,size){
  const sea=new SpectralDetail(size);
  t.after(()=>sea.dispose());
  return sea;
}

for(const size of [128,256]){
  test(size+' spectral tiles are periodic, slope-normalised and aligned to the wind',t=>{
    const sea=setup(t,size);
    for(const time of [0,.82,43.72]){
      sea.update(time);
      for(const [name] of bands){
        const texture=sea[name];
        assert.equal(texture.wrapS,RepeatWrapping);
        assert.equal(texture.wrapT,RepeatWrapping);
        assert.equal(texture.minFilter,LinearMipmapLinearFilter);
        assert.ok(texture.generateMipmaps);
        const {width:n,height,data}=texture.image;
        assert.equal(n,size);assert.equal(height,n);
        let xx=0,yy=0,hh=0,aa=0,ha=0,hSum=0,err=0;
        const h=(x,y)=>data[4*(((y+n)%n)*n+(x+n)%n)+2]-128;
        for(let y=0;y<n;y++)for(let x=0;x<n;x++){
          const i=4*(y*n+x),u=data[i]-128,v=data[i+1]-128,b=h(x,y),a=data[i+3]-128;
          xx+=u*u;yy+=v*v;hh+=b*b;aa+=a*a;ha+=b*a;hSum+=b;
          // Reconstruct slopes from the independently quantised height field,
          // checking both wrap seams. B stores elevation in units of span / 80.
          err+=(u-(h(x+1,y)-h(x-1,y))*n/160)**2;
          err+=(v-(h(x,y+1)-h(x,y-1))*n/160)**2;
        }
        assert.ok(Math.abs(hSum)<.04*n*n);
        assert.ok(Math.abs(Math.sqrt(xx+yy)/n-23)<.1);
        assert.ok(xx>yy&&yy>.22*xx);
        assert.ok(Math.sqrt(err)/n<1.6);
        // Both sizes carry the same slope variance. More energy in the
        // new short modes leaves slightly less in long-wave elevation.
        const rms=Math.sqrt(hh)/n;
        assert.ok(size===128 ? rms>31&&rms<37 : rms>30&&rms<32);
        assert.ok(Math.sqrt(aa)/n>23&&Math.sqrt(aa)/n<27);
        assert.ok(ha/Math.sqrt(hh*aa)>.6);
      }
    }
  });

  test(size+' cascades disperse gravity and capillary modes and compress the crests',t=>{
    const sea=setup(t,size);
    for(const [name,span] of bands)for(const [x,y] of [[4,1],[6,2]]){
      const map=sea[name],dt=.10,k=2*Math.PI*Math.hypot(x,y)/span;
      sea.update(0);
      const [a,b]=coefficient(map,x,y,2);
      const [c,d]=coefficient(map,x,y,3);
      const compression=k*span/80;
      assert.ok(Math.hypot(a,b)>.5);
      assert.ok(Math.hypot(a*compression-c,b*compression-d)<.04);
      sea.update(dt);
      const [e,f]=coefficient(map,x,y,2);
      const phase=Math.atan2(a*f-b*e,a*e+b*f);
      assert.ok(Math.abs(phase+dt*Math.sqrt(9.80665*k+7.25e-5*k**3))<.005);
    }
  });

  test(size+' spectral animation is deterministic on reset, seek and pause',t=>{
    const sea=setup(t,size),second=setup(t,size);
    sea.update(.125);
    const bytes=bands.map(([name])=>sea[name].image.data.slice());
    const versions=bands.map(([name])=>sea[name].version);
    sea.update(.125);
    assert.deepEqual(bands.map(([name])=>sea[name].version),versions);
    sea.update(.126);
    for(const [i,[name]] of bands.entries()){
      const current=sea[name].image.data;
      let err=0;
      for(let j=0;j<current.length;j++)err+=(bytes[i][j]-current[j])**2;
      assert.ok(err>0&&Math.sqrt(err/current.length)<2);
    }
    sea.update(1750.875);
    sea.update(0);
    for(const [name] of bands)assert.deepEqual(sea[name].image.data,second[name].image.data);
    sea.update(.125);
    for(const [i,[name]] of bands.entries())assert.deepEqual(sea[name].image.data,bytes[i]);
  });
}

// Project the actual texture onto a single spatial mode to check dispersion,
// propagation sign and the compression transfer, independently of the FFT.
function coefficient(texture,kx,ky,channel){
  const {width:n,data}=texture.image;
  let real=0,imag=0;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const a=2*Math.PI*(x*kx+y*ky)/n,b=data[4*(y*n+x)+channel]-128;
    real+=b*Math.cos(a);
    imag-=b*Math.sin(a);
  }
  return [real/(n*n),imag/(n*n)];
}

test('256² adds a resolved octave while retaining the phases of the default 128² grid',t=>{
  const low=setup(t),high=setup(t,256);
  assert.equal(low.size,128);
  assert.equal(high.size,256);
  low.update(.137);high.update(.137);
  for(const [name] of bands){
    const [a,b]=coefficient(low[name],4,1,0);
    const [c,d]=coefficient(high[name],4,1,0);
    assert.ok(Math.abs(Math.atan2(a*d-b*c,a*c+b*d))<.01);
    // Inspect the actual slope textures. The high grid contains waves
    // above the previous cutoff, including above its Nyquist frequency.
    for(const k of [49,66]){
      assert.ok(Math.hypot(...coefficient(high[name],k,4,0))>.009);
      assert.ok(Math.hypot(...coefficient(low[name],k,4,0))<.008);
    }
    assert.ok(Math.hypot(...coefficient(high[name],97,11,0))<.004);
  }
});

test('Both FFT plans reconstruct complex fields with the correct phase and stride',()=>{
  assert.equal(getFFT(128).inverse,inverse);
  assert.equal(getFFT(128).reversal,reversal);
  assert.throws(()=>getFFT(192),RangeError);
  for(const n of [128,256]){
    const plan=getFFT(n),data=new Float32Array(2*n*n);
    const modes=[[0,0,.7,-.3],[1,4,-.23,-.17],[n-5,n-3,.07,.63],[n/2,1,.04,.05]];
    for(const [x,y,a,b] of modes){
      const offset=2*(plan.reversal[y]*n+plan.reversal[x]);
      data[offset]=a;data[offset+1]=b;
    }
    plan.inverse(data);
    let error=0;
    for(let i=0;i<n*n;i++){
      const x=i%n,y=Math.floor(i/n);
      let re=0,im=0;
      for(const [kx,ky,a,b] of modes){
        const angle=2*Math.PI*(x*kx+y*ky)/n;
        re+=a*Math.cos(angle)-b*Math.sin(angle);
        im+=a*Math.sin(angle)+b*Math.cos(angle);
      }
      error=Math.max(error,Math.abs(re-data[2*i]),Math.abs(im-data[2*i+1]));
    }
    assert.ok(error<.000002,String(error));
  }
});
