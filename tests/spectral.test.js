import test from 'node:test';
import assert from 'node:assert/strict';
import {RepeatWrapping,LinearMipmapLinearFilter} from 'three';
import {SpectralDetail} from '../src/spectral.js';

const bands=[['large',41],['medium',8.3],['fine',1.57]];
function setup(t){
  const sea=new SpectralDetail();
  t.after(()=>sea.dispose());
  return sea;
}

test('Spectral tiles are periodic, slope-normalised and aligned to the wind',t=>{
  const sea=setup(t);
  for(const time of [0,.82,43.72]){
    sea.update(time);
    for(const [name] of bands){
      const texture=sea[name];
      assert.equal(texture.wrapS,RepeatWrapping);
      assert.equal(texture.wrapT,RepeatWrapping);
      assert.equal(texture.minFilter,LinearMipmapLinearFilter);
      assert.ok(texture.generateMipmaps);
      const {width:n,height,data}=texture.image;
      assert.equal(n,128);assert.equal(height,n);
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
      assert.ok(Math.sqrt(hh)/n>31&&Math.sqrt(hh)/n<37);
      assert.ok(Math.sqrt(aa)/n>23&&Math.sqrt(aa)/n<27);
      assert.ok(ha/Math.sqrt(hh*aa)>.6);
    }
  }
});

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

test('Every cascade disperses gravity and capillary modes and compresses the crests',t=>{
  const sea=setup(t);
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

test('Spectral animation is deterministic on reset, seek and pause',t=>{
  const sea=setup(t),second=setup(t);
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
