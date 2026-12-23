import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene} from 'three';
import {graphicsDefaults,legacyGraphics,checkGraphics} from '../src/graphics.js';
import {Ocean} from '../src/ocean.js';
import {applyWaterFilter,waterFilterLimit,filterSteps} from '../src/water-filter.js';

const renderer=max=>({capabilities:{getMaxAnisotropy:()=>max}});

test('Water filtering uses supported levels, preserves 1× legacy projects and validates preferences',()=>{
  assert.equal(graphicsDefaults.anisotropy,16);
  for(const reflectionRoughness of [-.01,1.1,NaN,'0'])assert.throws(
    ()=>checkGraphics({...graphicsDefaults,reflectionRoughness}),/roughness/);
  assert.equal(legacyGraphics.anisotropy,1);
  assert.deepEqual(filterSteps,[1,2,4,8,16]);
  for(const anisotropy of filterSteps)checkGraphics({...graphicsDefaults,anisotropy});
  for(const anisotropy of [0,3,-1,32,1.5,'16',NaN,null]){
    assert.throws(()=>checkGraphics({...graphicsDefaults,anisotropy}),/mipmap/);
  }
  assert.equal(waterFilterLimit({}),1);
  for(const [max,expected] of [[0,1],[1,1],[3,2],[4,4],[12,8],[16,16],[32,16]]){
    assert.equal(waterFilterLimit(renderer(max)),expected);
  }
});

test('Water samplers follow the filter level and a new wave transform without touching physics',t=>{
  const sea=new Ocean(new Scene()),u=sea.uniforms;
  t.after(()=>sea.dispose());
  sea.set({spectralResolution:256,anisotropy:16});
  const sample=sea.sample(3,29,{});
  function verify(device,level){
    applyWaterFilter(sea,device);
    assert.equal(u.waterAnisotropy.value,level);
    assert.equal(u.foamMap.value.anisotropy,level);
    assert.equal(sea.swellField.target.texture.anisotropy,level);
    for(const {value} of [u.hullMask,u.bedMap,u.responseMap])if(value)assert.equal(value.anisotropy,1);
    assert.deepEqual(sea.sample(3,29,{}),sample);
  }
  verify(renderer(8),8);
  assert.equal(sea.conditions.anisotropy,16);
  const version=u.foamMap.value.version;
  verify(renderer(8),8);
  assert.equal(u.foamMap.value.version,version);
  sea.setResolution({spectralResolution:128,crestResolution:256});
  verify(renderer(8),8);
  verify({},1);
  for(const anisotropy of filterSteps){
    sea.set({anisotropy});
    verify(renderer(16),anisotropy);
  }
});
