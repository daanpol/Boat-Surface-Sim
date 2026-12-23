import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3,PerspectiveCamera,Matrix4} from 'three';
import {Ocean} from '../src/ocean.js';
import {Wake} from '../src/wake.js';
import {farSize} from '../src/spray/foam-map.js';
import {CrestHistory} from '../src/foam.js';

test('Breaking crests retain foam over time, pause without fading, then release on reset',t=>{
  const c=new CrestHistory();
  t.after(()=>c.dispose());
  const spectral={large:{image:{data:new Uint8Array(4*128**2)}},medium:{image:{data:new Uint8Array(4*128**2)}}};
  spectral.large.image.data[3]=221;
  spectral.medium.image.data[7]=222;
  c.update(spectral,0);
  assert.equal(c.mask.image.data[0],255);
  assert.equal(c.mask.image.data[5],255);
  spectral.large.image.data.fill(128);
  spectral.medium.image.data.fill(128);
  const old=c.mask.version;c.update(spectral,0);
  assert.equal(c.mask.version,old);
  c.update(spectral,.2);
  assert.ok(c.mask.image.data[0]<255&&c.mask.image.data[0]>130);
  assert.ok(c.mask.image.data[5]>0&&c.mask.image.data[5]<c.mask.image.data[0]);
  c.update(spectral,.6);
  const first=c.mask.image.data[0];
  c.update(spectral,0);
  assert.ok(c.mask.image.data.every(v=>v===0));
  spectral.large.image.data[3]=221;c.update(spectral,.3);
  spectral.large.image.data[3]=128;c.update(spectral,.9);
  assert.equal(c.mask.image.data[0],first);
  c.reset();c.update(spectral,.9);
  assert.ok(c.mask.image.data.every(v=>v===0));
});

test('All colour and texture controls preserve Gerstner elevations, particle velocities and X-ray waterline settings',t=>{
  const ocean=new Ocean(new Scene());
  t.after(()=>ocean.dispose());
  ocean.set({seabed:'deep'});
  ocean.time=2.7;
  const before=Array.from({length:50},(_,i)=>ocean.sample(27*Math.sin(i),i*.7,{}));
  const terms=ocean.harmonics.slice();
  const colors=new Set();
  for(const waterColor of ['atlantic','nordic','tropical','coastal']){
    for(const detail of [0,.5,1.5]){
      const microWaves=detail===0?0:detail===.5?1:2;
      ocean.set({waterColor,detail,microWaves,whitecaps:detail*.9,xray:detail===0});
      assert.equal(ocean.uniforms.microGain.value===0,microWaves===0);
      assert.equal(ocean.uniforms.capStrength.value,detail*.9);
      assert.equal(ocean.uniforms.inspectMode.value,detail===0);
      assert.equal(ocean.uniforms.spectrumGain.value.length()===0,detail===0);
      colors.add(ocean.uniforms.seaTint.value.toArray().join(','));
      ocean.draw(null,new Vector3());
      for(let i=0;i<before.length;i++)assert.deepEqual(ocean.sample(27*Math.sin(i),i*.7,{}),before[i]);
      assert.deepEqual(ocean.harmonics,terms);
    }
  }
  assert.equal(colors.size,4);
  ocean.set({wind:0,wave:0});
  assert.equal(ocean.uniforms.spectrumGain.value.length(),0);
  assert.equal(ocean.uniforms.microGain.value,0);
  assert.deepEqual(ocean.sample(4,5,{}),{h:0,vx:0,vy:0,vz:0});
});

test('Flat uses animated normal detail with zero displacement across resolution changes',t=>{
  const sea=new Ocean(new Scene()),u=sea.uniforms;
  t.after(()=>sea.dispose());
  sea.set({wave:0,wind:0,period:4,choppiness:0});
  assert.equal(u.normalIntensity.value,1);
  for(const normalIntensity of [0,.45,1,2]){
    sea.set({normalIntensity});
    sea.setResolution({spectralResolution:normalIntensity===1?256:128});
    assert.equal(u.normalIntensity.value,normalIntensity);
    assert.equal(u.capillaryMap.value,u.detailMap.value);
    assert.equal(u.spectrumGain.value.length(),0);
    assert.deepEqual(sea.sample(3,5,{}),{h:0,vx:0,vy:0,vz:0});
  }
  sea.set({wave:1,wind:6});
  assert.equal(u.capillaryMap.value,sea.spectral.fine);
  const before=sea.sample(5,-7,{});
  sea.set({normalIntensity:0});
  assert.deepEqual(sea.sample(5,-7,{}),before);
});

test('Mirror keeps detail beyond all four screen edges without changing the main camera',t=>{
  const sea=new Ocean(new Scene()),camera=new PerspectiveCamera(55,16/9,.05,8000);
  t.after(()=>sea.dispose());
  sea.hardware=true;
  const renderer={shadowMap:{},getRenderTarget(){},setRenderTarget(){},getClearAlpha(){return 1},
    getClearColor(){},setClearColor(){},autoClear:true,render(){}};
  for(const height of [-2,3])for(const pan of [-.6,0,.8]){
    camera.position.set(0,height,2);
    camera.lookAt(Math.sin(pan)*15,0,-Math.cos(pan)*15);
    camera.updateMatrixWorld();
    const main=camera.projectionMatrix.clone();
    sea.uniforms.eyeDepth.value=Math.max(0,-height);
    sea._reflect(camera,renderer);
    const w=sea.profile.reflection[0],mirror=sea.reflectionCam;
    assert.equal(sea.target.width,Math.ceil(w*1.1));
    assert.equal(sea.target.height,Math.ceil(w*.625*1.1));
    assert.deepEqual(camera.projectionMatrix,main);
    const original=new Matrix4().multiplyMatrices(main,mirror.matrixWorldInverse).invert();
    for(const x of [-1.04,1.04])for(const y of [-1.04,1.04]){
      const sample=new Vector3(x,y,0).applyMatrix4(original).applyMatrix4(sea.uniforms.mirrorVP.value);
      assert.ok(Math.abs(sample.x-x/1.1)<1e-10&&Math.abs(sample.y-y/1.1)<1e-10);
    }
  }
});

test('The actual ocean receives wake displacement, normals and foam and releases the wake on disposal',t=>{
  const ocean=new Ocean(new Scene());
  t.after(()=>ocean.dispose());
  const mat=ocean.water.material;
  const {vertexShader,fragmentShader}=mat;
  const wake=new Wake();
  wake.update(0,{},ocean,{});
  assert.equal(mat.uniforms.trailMask,wake.mask);
  assert.match(mat.vertexShader,/texelFetch\(responseMap/);
  assert.equal(mat.uniforms.responseMap.value,ocean.interaction.map);
  assert.match(mat.fragmentShader,/wakeFroth/);
  assert.match(mat.fragmentShader,/wakeAge/);
  assert.equal(mat.uniforms.swellMap.value,ocean.spectral.large);
  assert.equal(mat.uniforms.crestMap.value,ocean.crests.mask);
  wake.dispose();
  assert.equal(mat.vertexShader,vertexShader);
  assert.equal(mat.fragmentShader,fragmentShader);
});

test('Distant wave visibility and lagoon colour leave the physical surface and mesh unchanged',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({wave:1.5,wind:7,period:8,seabed:'sand',waterColor:'atlantic',reach:0});
  sea.time=4.2;
  const surface=()=>Array.from({length:101},(_,i)=>sea.sample(i*7.7,-i*.23,{}));
  const before=surface(),base=sea.harmonics.slice();
  const geometry=sea.water.geometry,points=geometry.attributes.position.array.slice();
  assert.equal(geometry.index.count/3,2*448**2);
  for(const reach of [0,1,2]){
    sea.set({waterColor:'lagoon',reach});
    assert.equal(sea.uniforms.shallows.value,1);
    assert.equal(sea.uniforms.waveReach.value,reach);
    assert.deepEqual(surface(),before);
    assert.deepEqual(sea.harmonics,base);
    assert.equal(sea.water.geometry,geometry);
    assert.deepEqual(geometry.attributes.position.array,points);
  }
  sea.set({wave:0,wind:0});
  assert.equal(sea.uniforms.spectrumGain.value.length(),0);
  assert.deepEqual(sea.sample(480,29,{}),{h:0,vx:0,vy:0,vz:0});
});

test('Live resolution switches with Auto spectra preserve the horizon, pressure field and shader bindings',t=>{
  const sea=new Ocean(new Scene()),wake=new Wake();
  const mat=sea.water.material,u=mat.uniforms;
  const response=sea.interaction.height;
  t.after(()=>{wake.dispose();sea.dispose()});
  for(const [waterResolution,triangles,pitch,spectrum,cut,trail] of [
    ['high',401408,.08,256,640,528],
    ['standard',165888,.16,128,384,352],
    ['ultra',663552,.05,256,896,704],
    ['high',401408,.08,256,640,528]
  ]){
    sea.setResolution({waterResolution,spectralResolution:0});
    wake.update(0,{},sea,{});
    const geo=sea.water.geometry,pos=geo.attributes.position;
    const side=2*sea.profile.inner,centre=side*(side+2)/2;
    assert.equal(geo.index.count,3*triangles);
    assert.ok(Math.abs(pos.getX(centre+1)-pitch)<1e-6);
    assert.ok(Math.abs(pos.getZ(centre+side+1)-pitch)<1e-6);
    geo.computeBoundingBox();
    assert.ok(geo.boundingBox.max.x>7000&&geo.boundingBox.min.z< -7000);
    assert.equal(sea.water.material,mat);
    for(const id of ['swellMap','windMap','capillaryMap','crestMap']){
      assert.equal(u[id].value.image.width,spectrum);
    }
    assert.equal(u.hullMask.value.image.width,cut);
    assert.equal(wake.size,trail);
    assert.equal(u.trailMask.value.image.width,trail+farSize);
    assert.equal(u.responseMap.value.image.data,response);
    sea.setResolution({waterResolution});
    assert.equal(geo,sea.water.geometry);
  }
});
