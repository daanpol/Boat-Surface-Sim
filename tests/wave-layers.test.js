import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene} from 'three';
import {Ocean} from '../src/ocean.js';
import {CrestHistory} from '../src/foam.js';
import {SpectralDetail} from '../src/spectral.js';
import {waveDefaults,readWavePreset,wavePreset} from '../src/wave-settings.js';

const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
function ocean(t,settings){
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({waveEnabled2:true,waveEnabled3:true,...settings});
  return sea;
}

test('Three spectra retain their individual energy, resolution and bearing',t=>{
  const sea=ocean(t,{waveResolution:4,waveResolution2:24,waveResolution3:8,swell2:1,spread3:0});
  assert.equal(sea.breakers,undefined);
  assert.equal(sea.uniforms.waveCount.value,40);
  for(const [i,n] of [4,28,8].entries()){
    const lines=sea.components.filter(c=>c.layer===i);
    assert.equal(lines.length,n);
    close(4*Math.sqrt(lines.reduce((sum,c)=>sum+.5*c.a**2,0)),[.42,.45,.12][i]);
  }
  close(sea.localHs,Math.hypot(.42,.45,.12));
  const baseline=sea.components.filter(c=>c.layer===0);
  sea.set({choppiness2:.06,wind2:25,waveSeed3:555});
  assert.deepEqual(sea.components.filter(c=>c.layer===0),baseline);
  for(const c of sea.components.filter(c=>c.layer===2))close(c.dx,Math.sin(248*Math.PI/180));
});

test('The boat follows layer 3 with both other layers off and can return to flat',t=>{
  const sea=ocean(t,{waveEnabled:false,waveEnabled2:false,wave3:1.75});
  const first=sea.sample(2,-3,{});
  close(sea.localHs,1.75);
  assert.ok(Math.abs(first.h)>.001);
  assert.equal(sea.state.direction,248);
  sea.set({waveEnabled3:false});
  assert.equal(sea.uniforms.waveCount.value,0);
  assert.deepEqual(sea.sample(2,-3,{}),{h:0,vx:0,vy:0,vz:0});
  sea.set({waveEnabled3:true});
  assert.deepEqual(sea.sample(2,-3,{}),first);
});

test('Full resolution stays invertible and the hull matches the shader surface and orbital velocities',t=>{
  const sea=ocean(t,{wave:3.2,wave2:2.1,wave3:.78,waveResolution:24,waveResolution2:24,waveResolution3:24,
    steepness:.75,steepness2:0,steepness3:1,waveDepth2:6,waveSpeed3:1.5,swell:1,swell2:1,swell3:1});
  assert.equal(sea.components.length,84);
  assert.ok(sea.components.reduce((v,c)=>v+c.k*c.a*c.orbit*sea.chop,0)<=.850001);
  sea.time=3.25;sea.sample(0,0,{});
  const {harmonics,orbital}=sea;
  for(let i=0;i<12;i++){
    const u=i*.29,v=i*-.39;
    let x=u,z=v,h=0,vx=0,vy=0,vz=0;
    for(let j=0;j<84;j++){
      const [kx,kz,a,phase]=harmonics.subarray(j*4,j*4+4);
      const q=sea.chop*orbital[2*j]/Math.hypot(kx,kz),rate=orbital[2*j+1];
      const th=u*kx+v*kz+phase,c=a*Math.cos(th),s=a*Math.sin(th);
      x-=q*kx*s;z-=q*kz*s;h+=c;
      vx+=q*kx*c*rate;vy+=s*rate;vz+=q*kz*c*rate;
    }
    const actual=sea.sample(x,z,{});
    for(const [k,val] of Object.entries({h,vx,vy,vz}))close(actual[k],val,2e-5);
  }
});

test('Looping and stopping a layer change its clock independently of finite-depth dispersion',t=>{
  const sea=ocean(t,{waveEnabled:false,waveEnabled3:false,waveDepth2:4,waveLoop2:11,waveOffset2:-3});
  const initial=sea.sample(0,1,{}),k=sea.components[0].k;
  sea.time=11;
  for(const [key,value] of Object.entries(sea.sample(0,1,{})))close(value,initial[key]);
  sea.set({waveSpeed2:0});
  const frozen=sea.sample(2,7,{});
  close(k,sea.components[0].k);
  close(frozen.vy,0);close(frozen.vx,0);
  sea.time=105;
  assert.deepEqual(sea.sample(2,7,{}),frozen);
});

test('Crest decay and threshold affect only persistent foam',t=>{
  const history=new CrestHistory(4);
  t.after(()=>history.dispose());
  const band={image:{data:new Uint8Array(64).fill(194)}};
  const field={large:band,medium:band};
  history.update(field,0,{crestLife:2});
  assert.equal(history.mask.image.data[0],255);
  band.image.data.fill(128);
  history.update(field,2,{crestLife:2});
  close(history.mask.image.data[0],255/Math.E,1);
  history.reset();
  band.image.data.fill(194);
  history.update(field,2,{crestThreshold:2});
  assert.equal(history.mask.image.data[0],0);
});

test('Fine normal animation can freeze without freezing the longer FFT bands',t=>{
  const maps=new SpectralDetail(128);
  t.after(()=>maps.dispose());
  const fine=maps.fine.image.data.slice(),large=maps.large.image.data.slice();
  maps.update(1,1,{normalSpeed:0});
  assert.deepEqual(maps.fine.image.data,fine);
  assert.notDeepEqual(maps.large.image.data,large);
  maps.update(1,1,{normalSpeed:1.6});
  assert.notDeepEqual(maps.fine.image.data,fine);
});

test('Portable wave files allow only wave settings, reject invalid values and include all layers',t=>{
  const sea=ocean(t,{...waveDefaults,windDirection:35,windLinked:false,crestSprayGain:1,
    waveEnabled2:true,normalSpeed:.75,crestLife:6,waveLoop3:77,waveFPS:240});
  const data=wavePreset(sea.conditions,'  West swell  ');
  assert.equal(data.name,'West swell');
  assert.equal(data.settings.waveLoop3,77);
  assert.equal(data.settings.crestLife,6);
  assert.equal(data.settings.normalSpeed,.75);
  assert.equal(readWavePreset(data).settings.waveFPS,240);
  assert.throws(()=>readWavePreset({...data,settings:{...data.settings,waveFPS:0}}),/waveFPS/);
  delete data.settings.waveFPS;
  assert.equal(readWavePreset(data).settings.waveFPS,30);
  assert.ok(!('waterColor' in data.settings));
  data.settings.hour=19;
  assert.ok(!('hour' in readWavePreset(data).settings));
  for(const [k,v] of Object.entries({waveResolution2:20,waveLoop:-4,waveSeed3:1.5,waveEnabled:'true',crestLife:Infinity}))
    assert.throws(()=>readWavePreset({...data,settings:{...data.settings,[k]:v}}),/Invalid/);
  assert.throws(()=>readWavePreset({...data,version:2}));
})


test('Wave top colour and foam exposure round-trip independently from whitecaps',t=>{
  const sea=ocean(t,{...waveDefaults,windLinked:true,windDirection:35,crestSprayGain:1});
  const u=sea.uniforms,original=u.crestTint.value.clone();
  const custom={waveTopColor:'#ff0000',waveTopGain:1.75,waveTopThreshold:.45,foamBlur:1.2,foamHeight:.8};
  sea.set(custom);
  assert.deepEqual(u.waveTopTint.value.toArray(),[1.75,0,0]);
  assert.ok(original.equals(u.crestTint.value));
  assert.equal(u.waveTopThreshold.value,.45);
  assert.equal(u.foamHeight.value,.8);
  const preset=wavePreset(sea.conditions,'Blue South');
  const current=readWavePreset(preset).settings;
  for(const [key,val] of Object.entries(custom)){
    assert.equal(current[key],val);
    delete preset.settings[key];
  }
  const legacy=readWavePreset(preset).settings;
  for(const key of Object.keys(custom))assert.equal(legacy[key],waveDefaults[key]);
  for(const [key,val] of Object.entries({waveTopColor:'red',waveTopThreshold:-.01,waveTopGain:5,foamBlur:2.1,foamHeight:-.1})){
    assert.throws(()=>readWavePreset({...preset,settings:{...current,[key]:val}}),/Invalid wave setting/);
  }
  sea.set(legacy);
  assert.deepEqual(original.toArray(),u.waveTopTint.value.toArray());
});

test('Individual water map overrides survive preset changes and leave the physical grid intact',t=>{
  const sea=ocean(t,{}),grid=sea.interaction;
  sea.setResolution({windResolution:256,crestResolution:128,foamResolution:256,detailResolution:128});
  const sizes=()=>sea.spectral.maps.map(tex=>tex.image.width);
  assert.deepEqual(sizes(),[128,256,128]);
  assert.equal(sea.uniforms.crestMap.value.image.width,128);
  assert.equal(sea.uniforms.foamMap.value.image.width,256);
  assert.equal(sea.uniforms.detailMap.value.image.width,128);
  sea.setResolution({spectralResolution:512});
  assert.deepEqual(sizes(),[512,256,512]);
  assert.equal(sea.uniforms.crestMap.value.image.width,128);
  assert.throws(()=>sea.setResolution({capillaryResolution:129}),/Invalid water map/);
  assert.deepEqual(sizes(),[512,256,512]);
  sea.setResolution({windResolution:0,crestResolution:0});
  assert.deepEqual(sizes(),[512,512,512]);
  assert.equal(sea.uniforms.crestMap.value.image.width,512);
  assert.equal(sea.interaction,grid);
});
