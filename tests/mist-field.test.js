import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,LinearFilter,PerspectiveCamera,RedFormat,Scene,UnsignedByteType,Vector3} from 'three';
import {MistField} from '../src/mist-field.js';
import {Drives,makeDrive} from '../src/drives.js';
import {DriveSpray} from '../src/drive-spray.js';
import {BowSpray} from '../src/spray.js';
import {Spindrift} from '../src/spindrift.js';
import {Ocean} from '../src/ocean.js';
import {Hydro} from '../src/hydro.js';
import {makeVessel} from '../src/vessel.js';

function setup(t){
  const field=new MistField();
  t.after(()=>field.dispose());
  return field;
}

function parcel(mode=1){
  return {
    mesh:{visible:true},count:1,
    buffer:{array:new Float32Array([0,1,0,.4,0,1,16,mode,.3,.2])},
    flight:{array:new Float32Array([0,0,-4,.12,0,0,0,.4])}
  };
}

// Extinction integrated over volume is the represented optical area.
function area(f,data=f.texture.image.data){
  return data.reduce((sum,d)=>sum+d,0)*8/255*f.span.x*f.span.y*f.span.z/data.length;
}

test('A reused R8 texture has an empty border and deterministic world-space sampling',t=>{
  const f=setup(t),pool=parcel(),texture=f.texture;
  assert.ok(f.update(pool,1));
  assert.ok(texture.isData3DTexture);
  assert.equal(texture.type,UnsignedByteType);
  assert.equal(texture.format,RedFormat);
  assert.equal(texture.minFilter,LinearFilter);
  assert.equal(texture.magFilter,LinearFilter);
  assert.equal(texture.generateMipmaps,false);
  const {width:nx,height:ny,depth:nz,data}=texture.image;
  const copy=data.slice(),min=f.min.clone(),span=f.span.clone();
  const oldDensity=f.density,oldSites=f.sites;
  for(let z=0,i=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++,i++){
    if(!x||!y||!z||x===nx-1||y===ny-1||z===nz-1)assert.equal(data[i],0);
  }
  assert.ok(f.update(pool,1));
  assert.equal(texture.image.data,data);
  assert.equal(f.density,oldDensity);assert.equal(f.sites,oldSites);
  assert.deepEqual(data,copy);
  pool.buffer.array[0]=.001;
  f.update(pool,1);
  assert.deepEqual(f.min,min);
  pool.buffer.array[0]=span.x;
  f.update(pool,1);
  assert.ok(Math.abs(f.min.x-min.x-span.x)<1e-6);
  assert.deepEqual(data,copy);
  assert.deepEqual(f.span,span);
});

test('Hidden, fully faded and empty spray skip volume uploads',t=>{
  const f=setup(t),p=parcel();
  assert.ok(f.update(p,1));
  const version=f.texture.version;
  p.mesh.visible=false;
  assert.equal(f.update(p,1),false);
  p.mesh.visible=true;p.buffer.array[8]=0;
  assert.equal(f.update(p,1),false);
  p.buffer.array[8]=.7;p.count=0;
  assert.equal(f.update(p,1),false);
  assert.equal(f.texture.version,version);
});

test('Volume follows optical weight, diameter, sheet velocity and fine spray drift',t=>{
  const f=setup(t);
  for(const mode of [0,1,2]){
    const p=parcel(mode);
    if(mode===0)p.buffer.array[3]=.025;
    assert.ok(f.update(p,1));
    const full=area(f);
    p.buffer.array[8]*=.5;
    f.update(p,1);
    assert.ok(Math.abs(area(f)/full-.5)<.09);
    if(mode===1){
      // Check the physical area before 8-bit rounding of a faint,
      // isolated parcel. Doubling diameter quadruples cross section.
      const small=area(f,f.density);
      p.buffer.array[3]*=2;
      f.update(p,1);
      assert.ok(Math.abs(area(f,f.density)/small-4)<.00001);
      assert.ok(area(f)>full);
    }
    if(mode===2){
      p.buffer.array[6]=-4;
      f.update(p,1);
      assert.ok(area(f)<full*.4);
    }
  }
  const p=parcel();
  p.flight.array[4]=3;
  // Resolve a dispersed group of fine droplets above the R8 threshold.
  p.count=16;
  for(const buffer of [p.buffer,p.flight]){
    const source=buffer.array;
    buffer.array=new Float32Array(p.count*source.length);
    for(let i=0;i<p.count;i++)buffer.array.set(source,i*source.length);
  }
  function fraction(age){
    for(let i=0;i<p.count;i++)p.flight.array[8*i+7]=age;
    f.update(p,1);
    const {width:nx,data}=f.texture.image;
    let total=0,fine=0;
    for(let i=0;i<data.length;i++){
      total+=data[i];
      if(f.min.x+((i%nx)+.5)*f.span.x/nx>1.3)fine+=data[i];
    }
    return fine/total;
  }
  assert.ok(fraction(.8)>fraction(.05)+.2);
});

// Integrate through the field at the centres of parallel rays. Include
// only rays intersecting visible spray, excluding a faint quantised fringe.
function depthPercentile(f,across,p){
  const {width:nx,height:ny,depth:nz,data}=f.texture.image;
  const step=across?f.span.x/nx:f.span.z/nz;
  const tau=new Float32Array(ny*(across?nz:nx));
  for(let z=0,i=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++,i++){
    tau[across?z*ny+y:y*nx+x]+=data[i]*step*8/255;
  }
  const sorted=tau.filter(x=>x>.04).sort();
  return sorted[Math.floor((sorted.length-1)*p)];
}

test('Cruising bow spray stays translucent and a dense jet has an opaque core at all qualities',t=>{
  const f=setup(t),texture=f.texture,scene=new Group(),boat=makeVessel();
  const sea={sample(x,z,w){w.vx=w.vy=w.vz=w.h=0;return w},uniforms:{day:{value:1},dusk:{value:0}}};
  const body=new Hydro(boat.triangles,boat),drives=new Drives(scene);
  const bow=new BowSpray(scene),jet=new DriveSpray(scene);
  t.after(()=>{bow.dispose();jet.dispose()});
  drives.rebuild([{...makeDrive('jet',boat),x:-.6}],boat);
  const dt=1/60;
  body.v.z=-11;
  for(let i=0;i<80;i++){
    body.pos.z+=body.v.z*dt;
    body.inspect(sea);
    bow.step(dt,body,sea,boat,{});
    drives.update(dt,body,sea,{throttle:1,steer:0});
    jet.step(dt,body,sea,drives,{});
  }
  bow.draw(sea,720,false);
  jet.draw(sea,720,false);
  let previous=0;
  for(const quality of [0,1,2]){
    assert.ok(f.update(bow,quality));
    const cruise=depthPercentile(f,true,.5);
    assert.ok(cruise>=.3&&cruise<1,`bow depth ${cruise}`);
    const size=f.texture.image.data.length;
    assert.ok(size>previous&&size<=160000);
    previous=size;
    assert.equal(texture,f.texture);
    assert.ok(f.update(jet,quality));
    const core=depthPercentile(f,false,.95);
    assert.ok(core>2&&core<5,`jet depth ${core}`);
    t.diagnostic(`quality ${quality}, bow median ${cruise.toFixed(2)}, jet 95th percentile ${core.toFixed(2)}`);
  }
});

function gust(){
  const p=parcel();
  p.flight=null;
  p.eye=new Vector3(0,1,20);
  p.buffer.array.set([0,1,0,.8,20,0,0,1,.6,.2]);
  return p;
}

test('Crest volume ignores drops and fades smoothly with 3D eye distance over 20–36 m',t=>{
  const p=gust(),f=setup(t);
  assert.ok(f.update(p,1));
  const near=area(f,f.density);
  for(const distance of [10,20,24,28,32,35]){
    p.eye.set(.6*distance,1+.8*distance,0);
    f.update(p,1);
    const u=Math.max(0,(distance-20)/16);
    assert.ok(Math.abs(area(f,f.density)/near-(1-u*u*(3-2*u)))<1e-6);
  }
  p.eye.set(0,37,0);
  assert.equal(f.update(p,1),false);
  p.eye.set(0,1,1);
  p.buffer.array[7]=0;
  assert.equal(f.update(p,1),false);
});

test('Crest mist stretches along wind velocity and its optical area stops growing at the streak limit',t=>{
  const p=gust(),f=setup(t);
  const ratios=[];
  for(const v of [0,5,20,50,100]){
    p.buffer.array[4]=v;
    assert.ok(f.update(p,1));
    ratios.push(area(f,f.density)/(1+Math.min(6.7,.245*v/.8)));
  }
  assert.ok(Math.max(...ratios)-Math.min(...ratios)<1e-6);
  function spread(){
    const {width:nx,height:ny,depth:nz,data}=f.texture.image;
    let xx=0,zz=0;
    for(let i=0;i<data.length;i++){
      const x=f.min.x+(i%nx+.5)*f.span.x/nx;
      const z=f.min.z+(Math.floor(i/(nx*ny))+.5)*f.span.z/nz;
      xx+=x*x*data[i];zz+=z*z*data[i];
    }
    return xx/zz;
  }
  assert.ok(spread()>10);
  p.buffer.array[4]=0;p.buffer.array[6]=100;
  f.update(p,1);
  assert.ok(spread()<.1);
});

test('Windblown spray produces a repeatable translucent volume in a gale',t=>{
  const f=setup(t),scene=new Scene(),sea=new Ocean(scene),pool=new Spindrift(scene);
  t.after(()=>{pool.dispose();sea.dispose()});
  const env={wave:4.5,wind:23,period:9,choppiness:.9,steepness:.72,
    windDirection:90,direction:32,crestSprayGain:1};
  const camera=new PerspectiveCamera(38,1.68,.04,9000);
  camera.position.set(0,6,16);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  sea.set(env);sea.time=3;
  pool.update(sea,camera,env,720);
  assert.ok(f.update(pool,1));
  const opacity=1-Math.exp(-depthPercentile(f,false,.5));
  assert.ok(opacity>.18&&opacity<.48,`median absorbed fraction ${opacity}`);
  const copy=f.texture.image.data.slice();
  pool.update(sea,camera,env,720);
  f.update(pool,1);
  assert.deepEqual(f.texture.image.data,copy);
});
