import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3} from 'three';
import {Ocean} from '../src/ocean.js';

const G=9.80665,TAU=2*Math.PI;
function near(actual,expected,tol=1.e-10){
  assert.ok(Math.abs(actual-expected)<tol,`${actual} vs ${expected} (tolerance ${tol})`);
}
function setup(t,settings={}){
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({seabed:'sand',...settings});
  return sea;
}

test('Each incident frequency disperses and conserves energy flux before breaking',t=>{
  const sea=setup(t,{period:6,wave:.01});
  const body={pos:new Vector3(),length:10};
  for(const h of [100,12,4,1,.1]){
    sea.bedHeight=()=>-h;
    sea.prepareStep(body);
    near(sea.waveDepth,h);
    const peak=TAU/sea.peakWavelength;
    near(G*peak*Math.tanh(peak*h),(TAU/6)**2);
    for(const {k,a,omega,deepA,orbit} of sea.components){
      near(G*k*Math.tanh(k*h),omega*omega);
      near(orbit,1/Math.tanh(k*h));
      // Numerical dω/dk independent of the analytic group-speed expression.
      const frequency=q=>Math.sqrt(G*q*Math.tanh(q*h));
      const dk=k*1.e-5,cg=(frequency(k+dk)-frequency(k-dk))/(2*dk);
      near((a/deepA)**2*cg,G/(2*omega),1.e-8);
    }
  }
  assert.ok(sea.localHs>.01);
  assert.ok(sea.peakWavelength/6<Math.sqrt(.1*G));
});

// Forward shader path from the uploaded finite-depth uniforms, at a
// fixed material point. Differentiate it to check the inverse velocity.
function position(sea,qx,qz,dt){
  const u=sea.water.material.uniforms;
  const h=u.harmonics.value,r=u.orbital.value,p=new Vector3(qx,0,qz);
  for(let i=0;i<h.length;i+=4){
    const kx=h[i],kz=h[i+1],a=h[i+2];
    const theta=kx*qx+kz*qz+h[i+3]-dt*r[i/2+1];
    const shift=-a*u.chop.value*r[i/2]*Math.sin(theta)/Math.hypot(kx,kz);
    p.x+=kx*shift;
    p.y+=a*Math.cos(theta);
    p.z+=kz*shift;
  }
  return p;
}

test('Depth-limited spectra stay invertible with consistent height and particle velocity',t=>{
  const sea=setup(t,{wind:19,wave:4,steepness:1,direction:111});
  for(const [h,period] of [[.1,11],[.65,5],[2,2.4],[8,6]]){
    sea.bedHeight=()=>-h;
    sea.set({period});
    const bound=sea.components.reduce((s,c)=>s+sea.chop*c.k*c.a*c.orbit,0);
    const hs=4*Math.sqrt(sea.components.reduce((s,c)=>s+.5*c.a**2,0));
    assert.ok(bound<=.8500001);
    near(hs,sea.localHs);
    if(h<=2)near(hs,.60*h);
    for(let i=0;i<60;i++){
      sea.time=i*.37;
      sea.draw(null,new Vector3());
      const x=Math.sin(i)*17,z=13*Math.cos(i*.5),dt=1.e-5;
      const p=position(sea,x,z,0);
      const v=position(sea,x,z,dt).sub(position(sea,x,z,-dt)).divideScalar(2*dt);
      const sample=sea.sample(p.x,p.z,{});
      near(sample.h,p.y,.0001);
      near(sample.vx,v.x,.0005);
      near(sample.vy,v.y,.0005);
      near(sample.vz,v.z,.0005);
      const crest={};
      if(sea.crestPoint(x,z,0,crest)){
        for(const key of ['h','vx','vy','vz'])near(crest[key],sample[key],.0005);
      }
    }
  }
});

test('Moving far from the origin does not induce a phase jump over a shoal',t=>{
  const sea=setup(t,{bankDepth:.1});
  const body={pos:new Vector3(7007,0,-9284),length:9};
  const start=body.pos.clone();
  sea.prepareStep(body);
  const initial=sea.sample(start.x,start.z,{});
  let previous=sea.components.map(c=>({...c})),lastDepth=sea.waveDepth;
  const dt=1/120;
  for(let i=1;i<=200;i++){
    const x=body.pos.x+.06,z=body.pos.z-.025;
    body.pos.x+=.12;body.pos.z-=.05;sea.time=i*dt;
    sea.prepareStep(body,dt);
    sea.sample(body.pos.x,body.pos.z,{});
    sea.components.forEach((c,j)=>{
      const old=previous[j];
      // The midpoint sees the phase advance of a stationary observer,
      // regardless of the wavenumber change across this time step.
      const expected=old.kx*x+old.kz*z+old.phase-c.omega*dt;
      near(Math.cos(c.kx*x+c.kz*z+c.phase),Math.cos(expected));
      previous[j]={...c};
    });
  }
  assert.ok(Math.abs(lastDepth-sea.waveDepth)>.1);
  body.pos.copy(start);
  sea.time=0;sea.prepareStep(body);
  assert.deepEqual(sea.sample(start.x,start.z,{}),initial);
});

test('Local breaking and hull waves respect the bed, host readback stays authoritative',t=>{
  const sea=setup(t,{wave:3.5,bankDepth:.1});
  sea.bedHeight=x=>x<1?-4:x<2?-.1:2;
  sea.prepareStep({pos:new Vector3()});
  const u=sea.uniforms;
  assert.equal(u.bankDepth.value,.1);
  for(let i=0;i<40;i++){
    sea.time=i*.7;
    const shallow=sea.sample(1.5,0,{});
    assert.ok(shallow.h>=-.095&&shallow.h<=.1);
    assert.deepEqual(sea.sample(2.5,0,{}),{h:0,vx:0,vy:0,vz:0});
  }
  for(const sign of [-1,1]){
    sea.interaction.add=(_x,_z,out)=>{out.h+=sign;return out;};
    near(sea.sample(1.5,0,{}).h,sign===1?.1:-.095);
    assert.equal(sea.sample(2.5,0,{}).h,0);
  }
  delete sea.interaction.add;
  const data=new Float32Array(4).fill(.25);
  sea.setGrid({span:10,size:2,x:1.5,z:0,data,vx:data,vy:data,vz:data});
  assert.deepEqual(sea.sample(1.5,0,{}),{h:.25,vx:.25,vy:.25,vz:.25});
});
