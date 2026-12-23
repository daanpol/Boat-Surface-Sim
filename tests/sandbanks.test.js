import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3} from 'three';
import {Ocean} from '../src/ocean.js';
import {bankElevation,bedElevation,bedShelter,regionalDepth} from '../src/sandbanks.js';
import {tropicalPreset} from '../src/water-settings.js';

test('The stationary bed has ridges, deep channels and continuous tile seams',()=>{
  let low=Infinity,high=-Infinity;
  for(let z=-512;z<=512;z+=7.75)for(let x=-512;x<=512;x+=8.125){
    const y=bankElevation(x,z,2.2);
    low=Math.min(low,y);high=Math.max(high,y);
    assert.ok(y<=-2.2&&y>=-15.2);
    assert.equal(y,bankElevation(x+512,z-512,2.2));
    assert.ok(Math.abs(y-4-bankElevation(x,z,6.2))<1e-10);
  }
  assert.ok(high-low>11);
  for(const z of [-512,-38.7,0,85,512]){
    assert.ok(Math.abs(bankElevation(-.001,z,2.2)-bankElevation(.001,z,2.2))<.002);
  }
});

test('Optical changes preserve the surface, velocity and spectrum for the same physical bed',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set(tropicalPreset);
  sea.time=4.75;
  const read=()=>({
    samples:Array.from({length:32},(_,i)=>sea.sample(4*Math.sin(i),i/2-8,{})),
    spectrum:sea.harmonics.slice(),orbital:sea.orbital.slice()
  });
  const sand=read();
  const extinction=sea.uniforms.extinction.value.clone();
  const elevation=sea.bedHeight(0,0);
  assert.ok(Number.isFinite(elevation));
  sea.set({clarity:2,ior:1.333});
  sea.draw(null,new Vector3(150,0,-98));
  assert.equal(sea.uniforms.waterIOR.value,1.333);
  const clear=sea.uniforms.extinction.value;
  assert.ok(clear.x<extinction.x&&clear.y<extinction.y&&clear.z<extinction.z);
  assert.equal(sea.bedHeight(0,0),elevation);
  assert.deepEqual(read(),sand);
  sea.set({seabed:'deep'});
  const deep=read();
  assert.notDeepEqual(sand.samples,deep.samples);
  assert.notDeepEqual(sand.spectrum,deep.spectrum);
  for(const seabed of ['auto','deep','sand']){
    for(const waterColor of ['atlantic','lagoon','coastal','nordic','tropical']){
      sea.set({seabed,waterColor});
      const finite=seabed==='sand'||(seabed==='auto'&&['lagoon','tropical'].includes(waterColor));
      assert.equal(sea.bedHeight(0,0),finite?elevation:-Infinity);
      assert.equal(sea.uniforms.islandsOn.value,finite);
      assert.deepEqual(read(),finite?sand:deep);
    }
  }
});

test('Lowering the bank changes the local dispersion and restoring it recovers the original wave',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({...tropicalPreset,islands:false,bankDepth:2.2});
  sea.time=4.75;
  const elevation=sea.bedHeight(0,0),wavelength=sea.peakWavelength;
  const baseline=sea.sample(0,0,{});
  sea.set({bankDepth:5.2});
  assert.ok(Math.abs(sea.bedHeight(0,0)-elevation+3)<1e-10);
  assert.ok(sea.peakWavelength>wavelength);
  assert.notDeepEqual(sea.sample(0,0,{}),baseline);
  sea.set({bankDepth:2.2});
  assert.deepEqual(sea.sample(0,0,{}),baseline);
});

test('Sandbank texture is shared across views and released on disposal',()=>{
  const sea=new Ocean(new Scene());
  assert.equal(sea.uniforms.bedMap.value,null);
  sea.set({seabed:'sand'});
  const texture=sea.uniforms.bedMap.value;
  let disposed=0;
  texture.addEventListener('dispose',()=>disposed++);
  sea.set({seabed:'deep'});
  sea.set(tropicalPreset);
  assert.equal(texture,sea.uniforms.bedMap.value);
  assert.equal(disposed,0);
  sea.dispose();
  assert.equal(disposed,1);
});

const bed=()=>{
  const n=64,heights=new Float32Array(n*n),shelter=new Uint8Array(n*n).fill(255);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){heights[j*n+i]=-2-.1*i;if(i<20)shelter[j*n+i]=51}
  return {size:n,span:640,x:100,z:-50,heights,shelter};
};
test('A surveyed bed gives depth and shelter at any place, continues at its edge and can be taken away',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({wave:.6,period:4,seabed:'deep'});
  sea.time=3;
  const open=sea.sample(250,-50,{}).h;
  assert.equal(sea.bedHeight(0,0),-Infinity);
  const b=bed();
  sea.setBed(b);
  // Column 40 lies at x = 100 - 320 + 40.5 * 10.
  assert.ok(Math.abs(sea.bedHeight(185,-50)+6)<1e-5);
  assert.ok(Math.abs(sea.bedHeight(190,-50)+6.05)<1e-5);
  assert.ok(Math.abs(sea.bedHeight(-9999,0)+2)<1e-6);
  assert.equal(bedShelter(b,-150,0),.2);assert.equal(bedShelter(b,300,0),1);
  assert.equal(sea.uniforms.islandsOn.value,false);
  // Behind the shoal the same sea arrives with a fifth of its height.
  const high=[],low=[];
  for(let i=0;i<400;i++){high.push(sea.sample(260+i*.13,-300+i*1.3,{}).h);low.push(sea.sample(-180+i*.13,-300+i*1.3,{}).h)}
  const rms=a=>Math.sqrt(a.reduce((s,v)=>s+v*v,0)/a.length);
  assert.ok(rms(low)<.33*rms(high)&&rms(low)>.1*rms(high),`${rms(low)} ${rms(high)}`);
  // A place brings its own mud and a map of floating weed, and takes both away.
  const plain=sea.uniforms.bedMud.value.toArray();
  sea.setBed({...b,mud:[.04,.03,.02],weed:new Uint8Array(64*64).fill(255)});
  assert.deepEqual(sea.uniforms.bedMud.value.toArray(),[.04,.03,.02]);
  assert.equal(sea.uniforms.weedOn.value,true);
  assert.equal(sea.uniforms.bedMap.value.image.data.length,4*64*64);
  assert.throws(()=>sea.setBed({...b,weed:new Uint8Array(7)}),/Invalid sea bed/);
  sea.setBed(null);
  assert.deepEqual(sea.uniforms.bedMud.value.toArray(),plain);
  assert.equal(sea.uniforms.weedOn.value,false);
  assert.equal(sea.bedHeight(0,0),-Infinity);
  assert.equal(sea.sample(250,-50,{}).h,open);
  assert.throws(()=>sea.setBed({...b,heights:new Float32Array(3)}),/Invalid sea bed/);
});

test('Long waves feel the depth of the region, and land does not count',()=>{
  const b=bed();
  for(let i=0;i<b.heights.length;i+=3)b.heights[i]=12;
  const region=regionalDepth(b,100);
  assert.ok(Math.abs(bedElevation(region,185,-50)-6)<.4);
  assert.ok(bedElevation(region,-9999,0)<4);
});
