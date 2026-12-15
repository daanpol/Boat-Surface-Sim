import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3} from 'three';
import {Ocean} from '../src/ocean.js';
import {bankElevation} from '../src/sandbanks.js';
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
  assert.ok(sea.uniforms.extinction.value.equals(extinction.multiplyScalar(.5)));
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
  assert.equal(sea.uniforms.bankMap.value,null);
  sea.set({seabed:'sand'});
  const texture=sea.uniforms.bankMap.value;
  let disposed=0;
  texture.addEventListener('dispose',()=>disposed++);
  sea.set({seabed:'deep'});
  sea.set(tropicalPreset);
  assert.equal(texture,sea.uniforms.bankMap.value);
  assert.equal(disposed,0);
  sea.dispose();
  assert.equal(disposed,1);
});
