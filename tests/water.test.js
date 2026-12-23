import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3,PerspectiveCamera,Matrix4} from 'three';
import {Ocean} from '../src/ocean.js';
import {Wake} from '../src/wake.js';
import {breakingLimit,tailPoint,whiteShare} from '../src/whitecaps.js';

test('Whitecaps cover the share of the sea that ships have counted, and no more under a higher bar',()=>{
  assert.ok(Math.abs(tailPoint(.00135)-3)<.002&&Math.abs(tailPoint(.5))<.001);
  assert.ok(whiteShare(5)<.0011&&whiteShare(12)>.015&&whiteShare(12)<.022);
  const at=o=>breakingLimit({wind:9,spread:.12,...o});
  assert.ok(at({wind:15})<at({})&&at({strength:2})<at({})&&at({threshold:2})>at({}));
  assert.equal(at({wind:0}),1000);assert.equal(at({strength:0}),1000);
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
      const gain=ocean.uniforms.bandGain.value;
      assert.equal(gain.w,microWaves);assert.equal(gain.x,detail);
      assert.equal(ocean.uniforms.inspectMode.value,detail===0);
      colors.add(ocean.uniforms.seaBody.value.toArray().join(','));
      ocean.draw(null,new Vector3());
      for(let i=0;i<before.length;i++)assert.deepEqual(ocean.sample(27*Math.sin(i),i*.7,{}),before[i]);
      assert.deepEqual(ocean.harmonics,terms);
    }
  }
  assert.equal(colors.size,4);
  ocean.set({wind:0,wave:0});
  assert.deepEqual(ocean.sample(4,5,{}),{h:0,vx:0,vy:0,vz:0});
});

test('Flat keeps faint ripples for the picture and has no height at any resolution',t=>{
  const sea=new Ocean(new Scene()),u=sea.uniforms;
  t.after(()=>sea.dispose());
  sea.set({wave:0,wind:0,period:4,choppiness:0});
  for(const normalIntensity of [0,.45,1,2]){
    sea.set({normalIntensity});
    sea.setResolution({spectralResolution:normalIntensity===1?256:128});
    assert.equal(u.normalIntensity.value,normalIntensity);
    const steep=u.bandAlong.value.toArray().reduce((a,b)=>a+b,0);
    assert.ok(steep>0&&steep<.001);
    // The two tiles that move the mesh are off.
    assert.deepEqual(u.bandGain.value.toArray(),[0,0,1,1]);
    assert.deepEqual(sea.sample(3,5,{}),{h:0,vx:0,vy:0,vz:0});
  }
  sea.set({wave:1,wind:6});
  assert.ok(u.bandAlong.value.x>.001);
  const before=sea.sample(5,-7,{});
  sea.set({normalIntensity:0,normalScale:2,normalDirection:40});
  assert.deepEqual(sea.sample(5,-7,{}),before);
});

test('Mirror keeps detail beyond all four screen edges without changing the main camera',t=>{
  const sea=new Ocean(new Scene()),camera=new PerspectiveCamera(55,16/9,.05,8000);
  t.after(()=>sea.dispose());
  sea.hardware=true;
  let drawn=0;
  const renderer={shadowMap:{},getRenderTarget(){},setRenderTarget(){},getClearAlpha(){return 1},
    getClearColor(){},setClearColor(){},autoClear:true,render(){drawn++}};
  // Nothing to mirror from below or from a kilometre up.
  for(const [height,eyeDepth] of [[-2,2],[1000,0]]){
    camera.position.set(0,height,2);
    sea.uniforms.eyeDepth.value=eyeDepth;
    sea._reflect(camera,renderer);
    assert.equal(sea.uniforms.mirrorOn.value,false);assert.equal(drawn,0);
  }
  for(const height of [1,3,60])for(const pan of [-.6,0,.8]){
    camera.position.set(0,height,2);
    camera.lookAt(Math.sin(pan)*15,0,-Math.cos(pan)*15);
    camera.updateMatrixWorld();
    const main=camera.projectionMatrix.clone();
    sea.uniforms.eyeDepth.value=Math.max(0,-height);
    sea._reflect(camera,renderer);
    assert.equal(sea.uniforms.mirrorOn.value,true);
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
  assert.ok(mat.uniforms.trailMask===wake.mask);
  assert.match(mat.vertexShader,/texelFetch\(responseMap/);
  assert.equal(mat.uniforms.responseMap.value,ocean.interaction.map);
  assert.match(mat.fragmentShader,/trailMask/);
  assert.equal(mat.uniforms.seaWaves.value,ocean.waves.uniforms.seaWaves.value);
  assert.equal(mat.uniforms.foamField.value,ocean.crests.read.texture);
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
  assert.deepEqual(sea.sample(480,29,{}),{h:0,vx:0,vy:0,vz:0});
});

test('Live resolution switches with Auto spectra preserve the horizon, pressure field and shader bindings',t=>{
  const sea=new Ocean(new Scene()),wake=new Wake();
  const mat=sea.water.material,u=mat.uniforms;
  const response=sea.interaction.height;
  t.after(()=>{wake.dispose();sea.dispose()});
  for(const [waterResolution,triangles,spectrum,cut,trail] of [
    ['high',401408,256,640,528],
    ['standard',165888,128,384,352],
    ['ultra',663552,512,896,704],
    ['high',401408,256,640,528]
  ]){
    sea.setResolution({waterResolution,spectralResolution:0});
    wake.update(0,{},sea,{});
    const geo=sea.water.geometry;
    assert.equal(sea.seaGrid.triangles,triangles);
    assert.equal(sea.water.material,mat);
    assert.equal(sea.waves.size,spectrum);
    for(const id of ['seaWaves','swellMap','foamField','gridFocus'])assert.ok(u[id].value);
    assert.equal(u.hullMask.value.image.width,cut);
    assert.equal(sea.sizes.trailResolution,trail);
    assert.equal(u.responseMap.value.image.data,response);
    sea.setResolution({waterResolution});
    assert.equal(geo,sea.water.geometry);
  }
});
