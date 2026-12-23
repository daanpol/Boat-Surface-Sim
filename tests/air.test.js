import test from 'node:test';
import assert from 'node:assert/strict';
import {DataUtils} from 'three';
import {columns,solarTransmission,SkyRadiance} from '../src/atmosphere.js';
import {fogExtinction} from '../src/air-volume.js';

function near(actual,expected,tolerance){
  assert.ok(Math.abs(actual-expected)<=tolerance,actual+' differs from '+expected+' by more than '+tolerance);
}

test('Vertical columns integrate exponential air profiles and the triangular ozone layer',()=>{
  // Vertical distances are km. Ozone spans 10–40 km, peaking at 25 km.
  for(const [alt,ozone] of [[0,15],[25,7.5],[40,0],[100,0]]){
    const [ray,mie,oz]=columns(alt,1);
    const integral=h=>h*(Math.exp(-alt/h)-Math.exp(-100/h));
    near(ray,integral(8),.001*integral(8));
    near(mie,integral(1.2),.005*integral(1.2));
    near(oz,ozone,.003*ozone);
  }
});

test('Earth blocks direct sunlight below the horizon while high air remains illuminated',()=>{
  assert.deepEqual(columns(0,-.01),[Infinity,Infinity,Infinity]);
  assert.deepEqual(solarTransmission(-.01).toArray(),[0,0,0]);
  assert.ok(solarTransmission(0).x>0,'Half the disk is above the horizon');
  const overhead=columns(0,1);
  assert.ok(columns(0,0).every((v,i)=>Number.isFinite(v)&&v>overhead[i]));
  assert.ok(columns(10,-.01).every(Number.isFinite),'High air can still receive sunlight after sunset');
});

test('Zenith transmission agrees with the integrated RGB optical depths',()=>{
  const overhead=solarTransmission(1).toArray();
  const molecular=[.005802,.013558,.0331],ozone=[.000650,.001881,.000085];
  for(let i=0;i<3;i++){
    const depth=8*molecular[i]+1.2*.00444+15*ozone[i];
    near(overhead[i],Math.exp(-depth),.0002);
  }
});

test('Lower sun preferentially attenuates blue light and haze reduces every direct channel',()=>{
  const high=solarTransmission(1),low=solarTransmission(.08);
  assert.ok(low.x/low.z>high.x/high.z);
  const clean=solarTransmission(.08,0),hazy=solarTransmission(.08,3);
  for(const k of ['x','y','z']){
    assert.ok(high[k]>low[k]);
    assert.ok(1>clean[k]&&clean[k]>low[k]&&low[k]>hazy[k]&&hazy[k]>0);
  }
});

test('Fog density increases extinction and reduces transmission over a fixed path',()=>{
  assert.equal(fogExtinction(-1),0);
  assert.equal(fogExtinction(0),0);
  assert.equal(fogExtinction(2),fogExtinction(1));
  let transmission=1;
  for(const density of [.12,.2,.34,.78,1]){
    const next=Math.exp(-100*fogExtinction(density));
    assert.ok(next>0&&next<transmission);
    transmission=next;
  }
});

test('Sky tables remain finite through twilight and reproduce the same light after a full cycle',t=>{
  const sky=new SkyRadiance();
  t.after(()=>sky.dispose());
  function radiance(mu){
    sky.update(mu,1);
    const data=Array.from(sky.data,DataUtils.fromHalfFloat);
    assert.ok(data.every(v=>Number.isFinite(v)&&v>=0));
    return data.reduce((sum,v)=>sum+v,0);
  }
  const day=radiance(.75),copy=sky.data.slice(),version=sky.texture.version;
  sky.update(.75,1);
  assert.equal(sky.texture.version,version,'An unchanged sky should reuse the texture');
  const twilight=radiance(-.035),night=radiance(-.8);
  assert.ok(day>twilight&&twilight>0);
  assert.equal(night,0,'The solar component vanishes in deep night');
  assert.equal(radiance(.75),day);
  assert.deepEqual(sky.data,copy);
});

test('The diffuse sky bounce persists briefly after direct sea-level sunlight disappears',t=>{
  const sky=new SkyRadiance();
  t.after(()=>sky.dispose());
  sky.update(-.055,1);
  assert.equal(solarTransmission(-.055).length(),0);
  assert.ok(DataUtils.fromHalfFloat(sky.data[3])>0);
  sky.update(-.81,1);
  assert.equal(sky.data[3],0);
});

test('Light varies with solar azimuth near sunset and the aerosol contribution vanishes in clear air',t=>{
  const sky=new SkyRadiance();
  t.after(()=>sky.dispose());
  // First row samples the horizon from antisolar to sunward directions.
  const last=4*(sky.texture.image.width-1);
  sky.update(1,1);
  assert.equal(sky.data[0],sky.data[last]);
  sky.update(.04,1);
  assert.ok(DataUtils.fromHalfFloat(sky.data[last])>DataUtils.fromHalfFloat(sky.data[0]));
  const split=sky.data.length/2;
  assert.ok(sky.data.subarray(split).some(v=>v>0));
  sky.update(.04,0);
  assert.ok(sky.data.subarray(0,split).some(v=>v>0));
  assert.ok(sky.data.subarray(split).every(v=>v===0));
});
