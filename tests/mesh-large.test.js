import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3} from 'three';
import {Ocean} from '../src/ocean.js';
import {oceanPatch} from '../src/water-mesh.js';
import {resolutionDefaults,waterProfile,waterTriangleCounts} from '../src/water-resolution.js';

test('All water meshes have exact budgets, consistent winding and continuous coverage',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  const spectral=sea.spectral,mask=sea.cutout,wake=sea.interaction.height;
  assert.deepEqual(waterTriangleCounts,[165888,401408,663552,1000000,1500000,2000000]);
  const pitches=[.16,.08,.05,.04,.03,.02];
  for(const [index,triangles] of waterTriangleCounts.entries()){
    const previous=sea.water.geometry;
    let disposed=0;
    previous.addEventListener('dispose',()=>disposed++);
    sea.setResolution({waterTriangles:triangles});
    const geo=sea.water.geometry,pos=geo.attributes.position.array,indices=geo.index.array;
    assert.equal(disposed,1);
    assert.equal(geo.index.count,3*triangles);
    assert.equal(spectral,sea.spectral);
    assert.equal(mask,sea.cutout);
    assert.equal(wake,sea.interaction.height);
    const {inner,pitch}=sea.profile,n=2*inner;
    assert.equal(pitch,pitches[index]);
    const middle=3*(n/2*(n+1)+n/2);
    assert.ok(Math.abs(pos[middle+3]-pitch)<1e-7);
    assert.ok(Math.abs(pos[middle+(n+1)*3+2]-pitch)<1e-7);
    geo.computeBoundingBox();
    const {min,max}=geo.boundingBox,horizon=max.x;
    assert.ok(horizon>7000&&horizon<9000);
    assert.deepEqual([min.x,min.z,max.z],[-horizon,-horizon,horizon]);
    // A bad index, reversed face or missed cell fails this area check.
    let area=0;
    for(let j=0;j<indices.length;j+=3){
      const a=indices[j]*3,b=indices[j+1]*3,c=indices[j+2]*3;
      const twice=(pos[b+2]-pos[a+2])*(pos[c]-pos[a])-(pos[b]-pos[a])*(pos[c+2]-pos[a+2]);
      if(!(twice>0))assert.fail('Invalid face '+j/3+' in '+triangles);
      area+=.5*twice;
    }
    assert.ok(Math.abs(area/(4*horizon*horizon)-1)<1e-8);
  }
  sea.draw(null,new Vector3(.123,0,-.153));
  assert.equal(sea.water.position.x,.12);
  assert.equal(sea.water.position.z,-.16);
});

test('Adjacent water rings share every edge, including corners and the hull grid',t=>{
  const geo=oceanPatch(waterProfile('standard'));
  t.after(()=>geo.dispose());
  const p=geo.attributes.position,indices=geo.index.array;
  const boundary=new Set();
  for(let i=0;i<indices.length;i+=3){
    for(let j=0;j<3;j++){
      const a=indices[i+j],b=indices[i+(j+1)%3];
      if(!boundary.delete(b*p.count+a)){
        const key=a*p.count+b;
        if(boundary.has(key))assert.fail('Duplicate directed edge');
        boundary.add(key);
      }
    }
  }
  let length=0;
  for(const key of boundary){
    const a=Math.floor(key/p.count),b=key%p.count;
    const dx=p.getX(a)-p.getX(b),dz=p.getZ(a)-p.getZ(b);
    assert.ok((dx===0&&Math.abs(p.getX(a))===8000)||(dz===0&&Math.abs(p.getZ(a))===8000));
    length+=Math.hypot(dx,dz);
  }
  assert.equal(length,64000);
});

test('New trials and resets use 128² spectra independently of the 256² hull grid and High optics',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  const wake=sea.interaction.height;
  function check(){
    assert.equal(sea.conditions.spectralResolution,128);
    assert.equal(sea.profile,waterProfile('high',0,128));
    assert.equal(sea.profile.triangles,401408);
    assert.equal(sea.profile.reflection,waterProfile('high').reflection);
    assert.equal(sea.interaction.size,256);
    assert.equal(sea.interaction.height,wake);
    for(const id of ['swellMap','windMap','capillaryMap','crestMap']){
      const {width,height}=sea.uniforms[id].value.image;
      assert.deepEqual([width,height],[128,128]);
    }
  }
  check();
  const spectrum=sea.spectral;
  sea.setResolution({waterResolution:'ultra'});
  assert.equal(sea.spectral,spectrum);
  sea.setResolution({spectralResolution:0});
  assert.equal(sea.spectral.size,256);
  sea.setResolution(resolutionDefaults);
  check();
});

test('Independent choices survive preset changes, including choices matching the current preset',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.setResolution({spectralResolution:0});
  const base=sea.profile,geometry=sea.water.geometry,spectral=sea.spectral;
  assert.equal(base,waterProfile('high'));
  assert.equal(base.triangles,401408);
  assert.equal(base.spectrum,256);
  sea.setResolution({waterTriangles:401408,spectralResolution:256});
  assert.equal(sea.profile,base);
  sea.set({waterResolution:'standard'});
  assert.equal(sea.water.geometry,geometry);
  assert.equal(sea.spectral,spectral);
  assert.equal(sea.profile.cutout,waterProfile('standard').cutout);
  sea.setResolution({spectralResolution:0});
  assert.equal(sea.water.geometry,geometry);
  assert.equal(sea.spectral.size,128);
  const old=sea.spectral;
  sea.setResolution({waterTriangles:0});
  assert.equal(sea.profile,waterProfile('standard'));
  assert.equal(sea.spectral,old);
  assert.equal(sea.water.geometry.index.count,3*165888);
  for(const spectralResolution of [128,256,512,1024,2048,4096]){
    const p=waterProfile('high',2000000,spectralResolution);
    assert.equal(p.triangles,2000000);
    assert.equal(p.spectrum,spectralResolution);
    assert.equal(p,waterProfile('high',2000000,spectralResolution));
  }
  assert.throws(()=>sea.setResolution({waterTriangles:2010000}),RangeError);
  assert.throws(()=>sea.setResolution({spectralResolution:5000}),RangeError);
  assert.equal(sea.profile,waterProfile('standard'));
});

test('A rejected grid change leaves rendering resources and explicit choices intact',t=>{
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  const {profile,cutout,spectral,crests}=sea,geometry=sea.water.geometry;
  const settings={...sea.conditions};
  sea.interaction.setSize=()=>{throw new RangeError('Grid allocation failed')};
  assert.throws(()=>sea.setResolution({waterResolution:'standard',wakeResolution:512}),/Grid allocation/);
  assert.deepEqual(sea.conditions,settings);
  assert.equal(sea.profile,profile);
  assert.equal(sea.cutout,cutout);
  assert.equal(sea.spectral,spectral);
  assert.equal(sea.crests,crests);
  assert.equal(sea.water.geometry,geometry);
  assert.equal(sea.uniforms.swellMap.value,spectral.large);
});
