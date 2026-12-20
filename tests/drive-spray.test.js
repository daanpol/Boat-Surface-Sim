import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Quaternion,Vector3} from 'three';
import {Drives,makeDrive} from '../src/drives.js';
import {DriveSpray,streamSpeed} from '../src/drive-spray.js';
import {Wake} from '../src/wake.js';

const dt=1/60,boat={length:12,beam:3.5,mass:8500,designDraft:.535};
function rig(...types){
  const scene=new Group(),drives=new Drives(scene),spray=new DriveSpray(scene);
  const items=types.map(type=>makeDrive(type,boat));
  drives.rebuild(items,boat);
  const body={pos:new Vector3(0,.325,0),v:new Vector3(),omega:new Vector3(),
    cg:new Vector3(0,.86,1.425),q:new Quaternion(),rho:1025};
  const sea={sample(x,z,w){w.vx=w.vy=w.vz=w.h=0;return w},uniforms:{day:{value:1},dusk:{value:0}}};
  const run=(steps,throttle,extra={},env={})=>{
    for(let i=0;i<steps;i++){
      drives.update(dt,body,sea,{throttle,...extra});
      spray.step(dt,body,sea,drives,env);
    }
    return spray.particles.slice(0,spray.count);
  };
  return {body,sea,items,drives,spray,run};
}

test('Spray geometry uploads follow physics and gain while display uniforms stay live',t=>{
  const {spray,drives,body,run,sea}=rig('arneson');
  t.after(()=>{drives.dispose();spray.dispose()});
  body.v.z=-26;
  assert.ok(run(48,1).length);
  spray.draw(sea,720,false);
  const version=spray.buffer.version;
  spray.draw(sea,1080,false);
  assert.equal(spray.buffer.version,version);
  assert.equal(spray.mesh.material.uniforms.bufferHeight.value,1080);
  spray.draw(sea,1080,false,.5);
  assert.equal(spray.buffer.version,version+1);
  run(1,1);
  spray.draw(sea,1080,false,.5);
  assert.equal(spray.buffer.version,version+2);
});

test('Nozzle and ideal disk velocities recover the applied momentum flux',()=>{
  for(const jet of [true,false])for(const u of [0,6,14]){
    const T=14120,rho=1025,A=Math.PI*(jet?.153:.194)**2,V=streamSpeed(jet,T,u,rho,1);
    assert.ok(V>u&&Math.abs(T-rho*A*(jet?V:(V+u)/2)*(V-u))<1e-8);
  }
});

test('Idle, dry, disabled and deeply buried drives emit no spray. Electric tunnels stay submerged',()=>{
  const {items,body,run}=rig('jet','stern','electric','ducktail');
  body.v.z=-10;
  assert.equal(run(12,0,{lateral:1}).length,0);
  body.pos.y+=5;
  assert.equal(run(12,1).length,0);
  body.pos.y-=10;
  assert.equal(run(12,1).length,0);
  body.pos.y+=5;
  items[0].enabled=items[1].enabled=false;
  assert.equal(run(12,1,{lateral:1}).length,0);
});

test('Rooster tails rise above the propeller fan and low pump settings',()=>{
  const height=d=>Math.max(...d.map(p=>p.y));
  const high=height(rig('jet').run(80,1)),stern=height(rig('stern').run(80,1));
  assert.ok(stern>.24&&high>stern*1.6&&high>1.3);
  assert.ok(high>height(rig('jet').run(80,.24))*2);
});

test('The bucket splits the discharge even at zero net thrust and reverses the plume',()=>{
  const {drives,run,spray}=rig('jet');
  const mixed=run(4,1,{bucket:1/1.58});
  assert.ok(Math.abs(drives.output.force.z)<1e-8&&drives.telemetry[0].streamThrust>15000);
  assert.ok(mixed.some(d=>d.vz>3)&&mixed.some(d=>d.vz<0));
  spray.reset();
  const back=run(6,-1);
  assert.ok(back.length>60&&back.every(d=>d.vz<0));
  assert.ok(back.some(d=>d.vx>2)&&back.some(d=>d.vx< -2));
});

test('Steering and trim follow edited joints. Old drops keep their world trajectories',()=>{
  const {items,run,spray,body}=rig('jet','stern');
  items[0].x=-1;items[1].x=1;
  const first=run(1,1,{steer:1,trim:12});
  const j=spray.sources[0],s=spray.sources[1];
  assert.ok(j.point.x<-.8&&s.point.x>1&&s.axis.y>.19);
  // A wide fan can send individual droplets across the centreline.
  const meanX=drops=>drops.reduce((total,d)=>total+d.vx,0)/drops.length;
  assert.ok(j.axis.x>.49&&s.axis.x>.4);
  assert.ok(meanX(first.filter(d=>d.x<0))>3&&meanX(first.filter(d=>d.x>0))>2);
  const d=first[0],before=d.x;
  body.pos.x+=10;
  const next=run(1,1,{steer:-1});
  assert.ok(meanX(next.filter(d=>d.x>5))< -2);
  assert.ok(d.x>before&&d.x<0&&j.point.x>8&&s.point.x>10);
  assert.ok(j.axis.x<-.49&&s.axis.x<-.4);
});

test('Idle hull with running pumps agitates the wake, leaving bounded re-entry foam that decays',()=>{
  const {run,sea,body,spray}=rig('jet'),wake=new Wake();
  run(95,1);
  assert.ok(spray.used>0&&spray.used<=spray.foam.length);
  wake.update(dt,body,sea,boat,spray);
  assert.ok(wake.rect.z>0&&wake.field.some(v=>v>100));
  run(1,0);
  assert.equal(spray.intensity,0);
  assert.ok(spray.active);
  run(260,0);
  wake.update(dt,body,sea,boat,spray);
  assert.equal(spray.count,0);
  assert.equal(wake.rect.z,0);
  wake.dispose();
});

test('Separate display gain, X-ray, pause and reset preserve deterministic trajectories',()=>{
  const {spray,run,sea}=rig('jet');
  run(60,1);
  const draw=(xray,gain)=>spray.draw(sea,720,xray,gain);
  draw(false,1);
  const snapshot=spray.buffer.array.slice(0,10*spray.count);
  draw(true,1);assert.equal(spray.mesh.visible,false);
  draw(false,0);assert.equal(spray.mesh.geometry.instanceCount,0);
  draw(false,2);assert.ok(spray.buffer.array[3]>snapshot[3]);
  spray.step(0);draw(false,1);
  assert.deepEqual(spray.buffer.array.slice(0,10*spray.count),snapshot);
  spray.reset();assert.equal(spray.active,false);assert.equal(spray.count,0);
  run(60,1);draw(false,1);
  assert.deepEqual(spray.buffer.array.slice(0,10*spray.count),snapshot);
  spray.dispose();
});

test('Multiple units share a finite budget without starving the outer outlets',()=>{
  const {items,spray,run}=rig('jet','jet','stern','jet','jet','jet');
  items.forEach((d,i)=>d.x=i-2.5);
  const live=run(200,1);
  assert.ok(live.length>1000&&live.length<=3072);
  assert.ok(live.some(d=>d.age<dt&&d.x< -2)&&live.some(d=>d.age<dt&&d.x>2));
  assert.ok(live.every(d=>Number.isFinite(d.x+d.y+d.z+d.vx+d.vy+d.vz)));
});

test('Increasing delivered horsepower lifts the full spray envelope at fixed vessel speed',t=>{
  for(const type of ['jet','stern','mercury','arneson']){
    const {body,items,drives,spray,run}=rig(type);
    t.after(()=>{drives.dispose();spray.dispose()});
    // Isolate horsepower from boat acceleration, trim, waves and throttle.
    body.v.z=-14;
    let previous=0,width=0;
    for(const hp of [0,150,300,600,1200]){
      spray.reset();
      items[0].hp=hp;
      const drops=run(140,1);
      if(hp===0){assert.equal(drops.length,0);continue}
      const heights=drops.map(d=>d.y).sort((a,b)=>a-b);
      // A percentile cannot pass because of a single stray droplet.
      const crest=heights[Math.floor(.95*heights.length)];
      const size=spray.sources[0].size;
      assert.ok(crest>previous*1.1,`${type} at ${hp} hp, heights ${previous} → ${crest}`);
      assert.ok(size>width);
      assert.ok(drops.length<=3072);
      previous=crest;width=size;
    }
  }
});

test('Surface blades lift a concentrated rooster tail while a submerged shaft stays low',t=>{
  function highWater(type){
    const {items,drives,spray,run}=rig(type);
    t.after(()=>{drives.dispose();spray.dispose()});
    items[0].hp=400;
    const drops=run(100,1);
    return Math.max(0,...drops.map(d=>d.y));
  }
  const inboard=highWater('shaft'),stern=highWater('stern'),surface=highWater('arneson');
  assert.ok(inboard<.20 && stern>.50 && surface>stern*1.5);
});

test('Pump core accelerates and fills out with thrust, without blade packets',t=>{
  const {drives,spray,run}=rig('jet');
  t.after(()=>{drives.dispose();spray.dispose()});
  const mean=drops=>drops.reduce((total,d)=>total+d.vz,0)/drops.length;
  const low=run(4,.25),slow=mean(low);
  spray.reset();
  const full=run(4,1);
  assert.ok(full.length>1.5*low.length&&mean(full)>1.65*slow);
  assert.ok(full.every(d=>!d.blade&&d.vz>0));
  assert.ok(full.filter(d=>d.vz>4*d.vy).length>.65*full.length);
});

test('Exposed blades release packets on the rising side while the wash flows aft',t=>{
  const {drives,spray,run,body}=rig('arneson');
  t.after(()=>{drives.dispose();spray.dispose()});
  body.pos.y+=.107;
  const live=run(4,1),s=spray.sources[0];
  const blades=live.filter(d=>d.blade),wash=live.filter(d=>!d.blade);
  assert.ok(blades.length>20&&wash.length>10);
  assert.ok(wash.every(d=>d.vz>0));
  assert.ok(blades.every(d=>d.x-d.vx*d.age>s.point.x+.12));
  assert.ok(Math.max(...blades.map(d=>d.vy))>1.25*Math.max(...wash.map(d=>d.vy)));
  // More than one blade can cross per tick. Resolve the individual
  // crossings to within a fifth of the interval between tips.
  const rotor=drives.units[0].rotor;
  const spacing=2*Math.PI/rotor.userData.blades;
  const packets=new Set();
  for(const d of blades){
    const phase=(rotor.rotation.z+rotor.userData.tipSweep-drives.units[0].spin*d.age)/spacing;
    packets.add(Math.round(phase));
    assert.ok(Math.abs(phase-Math.round(phase))<.2);
  }
  assert.ok(packets.size>=6);
  spray.reset();
  body.pos.y-=.32;
  const buried=run(12,1);
  assert.ok(buried.length>0&&buried.every(d=>!d.blade));
  body.pos.y+=.32;
  spray.reset();
  assert.ok(run(8,-1).every(d=>!d.blade&&d.vz<0));
});

test('Running surface drive throws a high plume with a lower wash at its base',t=>{
  const {body,drives,items,spray,run}=rig('arneson');
  t.after(()=>{drives.dispose();spray.dispose()});
  body.v.z=-53;
  body.pos.y+=.157;
  items[0].hp=2700;
  let live;
  for(let i=0;i<180;i++){
    body.pos.z+=body.v.z*dt;
    live=run(1,1);
  }
  const tall=live.filter(d=>d.y>10);
  assert.ok(tall.length>80&&tall.every(d=>d.blade));
  assert.ok(tall.filter(d=>d.mist&&d.diameter>.6&&d.z-body.pos.z>50).length>30);
  assert.ok(live.filter(d=>!d.blade&&d.y<1).length>50);
  const height=Math.max(...live.map(d=>d.y));
  assert.ok(height>14&&height<23);
  assert.ok(live.length<=3072);
});

test('Surface drive mist stays airborne for twenty seconds after cut-off, then clears',()=>{
  const {items,body,run,sea,spray}=rig('arneson');
  body.v.z=-26;
  run(150,1);
  const trail=spray.mist;
  assert.ok(trail.count>10);
  items[0].enabled=false;
  run(1200,0,{},{wind:5,windDirection:90});
  spray.draw(sea,720,false,1);
  assert.equal(spray.count,0);
  assert.ok(spray.mesh.visible&&trail.mesh.geometry.instanceCount>10);
  assert.ok(trail.particles.slice(0,trail.count).some((p,i)=>
    p.age>=20&&trail.buffer.array[12*i+1]>.2&&trail.buffer.array[12*i+4]>.008));
  run(780,0);
  spray.draw(sea,720,false,1);
  assert.equal(trail.count,0);
  assert.equal(spray.mesh.visible,false);
});
