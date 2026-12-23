import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Quaternion,Vector3,ZeroFactor,OneFactor} from 'three';
import {BowSpray} from '../src/spray.js';
import {advanceDrop,flight} from '../src/spray-motion.js';

const dt=1/60;
function impact(){
  const sea={sample(x,z,w){w.h=0},uniforms:{
    day:{value:1},dusk:{value:0},flash:{value:0},overcast:{value:0},
    keyRGB:{value:new Vector3(1,.7,.6)},keyDir:{value:new Vector3(.8,.6,0)}
  }};
  const boat={length:10,beam:3.5,mass:5600};
  const body={q:new Quaternion(),waterline:[.4,0,-5,1.2,0,-4],bowCount:1,
    bowContacts:[{offset:0,ax:.4,bx:1.2,az:-5,bz:-4,
      vx:0,vy:-2,vz:-11,wx:0,wy:.2,wz:1,
      normalX:.7,normalY:-.7,impact:3,deadrise:.8,slamImpulse:1000,entryArea:.36}],
    stats:{forwardContactZ:-5,bowImpulse:1000,bowImpactN:1000/dt,bowImpactPower:2000/dt}};
  const spray=new BowSpray(new Scene());
  function burst(){
    body.bowCount=1;
    spray.step(dt,body,sea,boat,{});
    body.bowCount=0;
  }
  burst();
  return {body,sea,boat,spray,burst};
}

test('Finer spray shares the launch point and follows a stronger wind response in world space',()=>{
  const a=impact(),b=impact();
  const i=a.spray.particles.findIndex(d=>d.sheet);
  assert.ok(i>=0&&i<a.spray.count);
  const p=a.spray.particles[i],s=b.spray.particles[i];
  const sideways=p.vx;
  assert.deepEqual([p.x,p.y,p.z],[p.fine.x,p.fine.y,p.fine.z]);
  assert.deepEqual([p.sourceX,p.sourceY,p.sourceZ],[0,-1.8,-10]);
  a.body.bowContacts[0].vz=12;
  for(let k=0;k<4;k++){
    a.spray.step(dt,a.body,a.sea,a.boat,{wind:20,windDirection:90});
    b.spray.step(dt,b.body,b.sea,b.boat,{wind:0});
  }
  assert.ok(p.x>s.x&&p.fine.x-s.fine.x>p.x-s.x);
  assert.ok(p.fine.vy<p.vy&&p.y>0);
  assert.equal(p.sourceZ,-10);
  // The slip magnitude controls resistance on all axes. When the wind
  // catches up with the outward jet it preserves more forward momentum.
  const reducedSlip=Math.abs(sideways-20)<Math.abs(sideways);
  assert.ok(reducedSlip?p.z<s.z:p.z>s.z);
  assert.ok(Math.abs(p.z-s.z)<.01);
  const x=p.fine.x;
  a.spray.step(dt,a.body,a.sea,a.boat,{wind:20,windDirection:270});
  assert.ok(p.fine.x>x&&p.fine.vx>0,'changing wind must not teleport spray');
});

test('Air-relative bow drag agrees with a fine integration through a gust and a wind reversal',()=>{
  const d=Object.assign(flight(),{vx:12,vy:9,vz:-43,drag:.42,aero:.055});
  const p=new Vector3(),v=new Vector3(d.vx,d.vy,d.vz);
  // Independent small-step reference for gravity + linear + square-law drag.
  const h=dt/512;
  for(let i=0;i<36;i++){
    const wx=i<18?16:-7,wz=i<12?4:-9;
    for(let j=0;j<512;j++){
      const x=v.x-wx,y=v.y,z=v.z-wz;
      const rate=d.drag+d.aero*Math.hypot(x,y,z);
      p.addScaledVector(v,h);
      v.x-=h*rate*x;v.y-=h*(rate*y+9.80665);v.z-=h*rate*z;
    }
    advanceDrop(d,dt,wx,wz);
    assert.ok(p.distanceTo(d)<.003);
    assert.ok(v.distanceTo(new Vector3(d.vx,d.vy,d.vz))<.004);
  }
});

test('Drag increases with speed through the air and cannot reverse horizontal slip',()=>{
  const run=(speed,wind)=>{
    const d=Object.assign(flight(),{vz:speed,drag:.4,aero:.07});
    for(let i=0;i<12;i++)advanceDrop(d,dt,0,wind);
    return d;
  };
  const slow=run(8,0),race=run(48,0),head=run(48,-18),tail=run(48,40);
  assert.ok(0<race.vz&&race.vz/48<slow.vz/8);
  assert.ok(head.vz<race.vz&&race.vz<tail.vz);
  assert.ok(Math.abs(tail.vz-slow.vz-40)<1e-10);
  assert.ok(Math.abs(tail.z-slow.z-40*12*dt)<1e-10);
  assert.ok(run(8,35).vz<35);
});

test('Spray breakup buffers replay on reset and share lighting and inspection state across layers',()=>{
  const {spray,sea,burst}=impact();
  const {mesh,fines,flight}=spray;
  const draw=(xray=false,gain=1)=>spray.draw(sea,1080,xray,gain);
  draw();
  const snapshot=flight.array.slice(0,8*spray.count);
  assert.ok(snapshot.every(Number.isFinite));
  assert.equal(fines.parent,mesh);
  assert.equal(fines.geometry.instanceCount,spray.count);
  const u=mesh.material.uniforms;
  assert.equal(fines.material.uniforms,u);
  assert.equal(fines.material.blendSrcAlpha,ZeroFactor);
  assert.equal(fines.material.blendDstAlpha,OneFactor);
  const beam=u.beam.value.x,tint=u.tint.value.x;
  sea.uniforms.overcast.value=1;sea.uniforms.flash.value=.8;
  draw();
  assert.ok(u.beam.value.x<beam&&u.tint.value.x>tint);
  assert.deepEqual(flight.array.slice(0,snapshot.length),snapshot);
  draw(true);assert.equal(fines.geometry.instanceCount,0);
  draw(false,0);assert.equal(fines.geometry.instanceCount,0);
  draw();spray.reset();assert.equal(fines.geometry.instanceCount,0);
  burst();draw();
  assert.deepEqual(flight.array.slice(0,snapshot.length),snapshot);
  spray.dispose();
});
