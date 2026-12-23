import test from 'node:test';
import assert from 'node:assert/strict';
import {Group,Quaternion,Vector3} from 'three';
import {Drives,makeDrive} from '../src/drives.js';
import {DriveSpray,streamSpeed} from '../src/drive-spray.js';
import {Wake} from '../src/wake.js';
import {recorder,parcelsOf,flight,total,waterOf} from './spray-reference.js';

const dt=1/60,boat={length:12,beam:3.5,mass:8500,designDraft:.535};
function rig(...types){
  const scene=new Group(),drives=new Drives(scene),{list,take}=recorder(),spray=new DriveSpray(list);
  const items=types.map(type=>makeDrive(type,boat));
  drives.rebuild(items,boat);
  const body={pos:new Vector3(0,.325,0),v:new Vector3(),omega:new Vector3(),
    cg:new Vector3(0,.86,1.425),q:new Quaternion(),rho:1025};
  const sea={sample(x,z,w){w.vx=w.vy=w.vz=w.h=0;return w},uniforms:{day:{value:1},dusk:{value:0}}};
  // Rows of all steps, in order.
  const run=(steps,throttle,extra={})=>{
    const rows=[];
    for(let i=0;i<steps;i++){
      drives.update(dt,body,sea,{throttle,...extra});
      spray.step(dt,body,sea,drives);
      rows.push(...take());
    }
    return rows;
  };
  return {body,sea,items,drives,spray,list,run};
}
const blades=rows=>rows.filter(r=>r.beat>0),wash=rows=>rows.filter(r=>!r.beat);
const top=rows=>Math.max(0,...parcelsOf(rows).map(p=>flight(p).top));
const mean=(rows,key)=>{const p=parcelsOf(rows);return p.reduce((s,x)=>s+x[key],0)/p.length};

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
  const high=top(rig('jet').run(8,1)),stern=top(rig('stern').run(8,1)),low=top(rig('jet').run(8,.24));
  assert.ok(stern>.24&&high>stern*1.3&&high>1.3,`${stern} ${high}`);
  assert.ok(high>low*2);
});

test('The bucket splits the discharge even at zero net thrust and reverses the plume',()=>{
  const {drives,run,spray}=rig('jet');
  const mixed=parcelsOf(run(4,1,{bucket:1/1.58}));
  assert.ok(Math.abs(drives.output.force.z)<1e-8&&drives.telemetry[0].streamThrust>15000);
  assert.ok(mixed.some(d=>d.vz>3)&&mixed.some(d=>d.vz<0));
  spray.reset();
  const back=parcelsOf(run(6,-1));
  assert.ok(back.length>60&&back.every(d=>d.vz<0));
  assert.ok(back.some(d=>d.vx>2)&&back.some(d=>d.vx< -2));
});

test('Steering and trim turn the stream of every unit where it is mounted',()=>{
  const {items,run,spray,body}=rig('jet','stern');
  items[0].x=-1;items[1].x=1;
  const rows=run(1,1,{steer:1,trim:12}),j=spray.sources[0],s=spray.sources[1];
  assert.ok(j.point.x<-.8&&s.point.x>1&&s.axis.y>.19);
  assert.ok(j.axis.x>.49&&s.axis.x>.4);
  assert.ok(mean(rows.filter(r=>r.originX<0),'vx')>3&&mean(rows.filter(r=>r.originX>0),'vx')>2);
  body.pos.x+=10;
  const next=run(1,1,{steer:-1});
  assert.ok(next.every(r=>r.originX>7)&&mean(next,'vx')<-2);
  assert.ok(j.axis.x<-.49&&s.axis.x<-.4);
});

test('A running pump agitates the wake around the outlet and stops with it',t=>{
  const {run,sea,body,spray}=rig('jet'),wake=new Wake();
  t.after(()=>wake.dispose());
  run(5,1);
  wake.update(dt,body,sea,boat,spray);
  const {data,count}=wake.foam.wash;
  assert.ok(count>5&&data.array[3]>.3,'froth at the outlet');
  assert.ok(Math.hypot(data.array[0]-spray.sources[0].point.x,data.array[1]-spray.sources[0].point.z)<1);
  run(1,0);
  assert.equal(spray.intensity,0);assert.equal(spray.active,false);
  wake.update(dt,body,sea,boat,spray);
  assert.equal(wake.foam.wash.count,0);
});

test('The same run gives the same emitters after a reset. A pause gives none',()=>{
  const {spray,list,body,sea,drives,run,items}=rig('jet');
  const first=run(30,1);
  spray.step(0,body,sea,drives);
  assert.equal(list.count,0);
  spray.reset();
  assert.equal(spray.intensity,0);
  assert.deepEqual(run(30,1),first);
  assert.ok(first.every(r=>Object.values(r).every(Number.isFinite)));
});

test('Many units share the air without starving the outer outlets',()=>{
  const {items,run}=rig('jet','jet','stern','jet','jet','jet');
  items.forEach((d,i)=>d.x=i-2.5);
  const rows=run(60,1),last=rows.slice(-12);
  assert.ok(last.some(r=>r.originX< -2)&&last.some(r=>r.originX>2));
  // What is up at the same time fits its ring at High quality.
  const flying=total(rows)/60*2.2;
  assert.ok(total(rows)>1000&&flying<237000);
});

test('Increasing delivered horsepower lifts the full spray envelope at fixed vessel speed',t=>{
  for(const type of ['jet','stern','mercury','arneson']){
    const {body,items,drives,spray,run}=rig(type);
    t.after(()=>drives.dispose());
    body.v.z=-14;
    let previous=0,width=0,water=0;
    for(const hp of [0,150,300,600,1200]){
      spray.reset();
      items[0].hp=hp;
      const rows=run(20,1);
      if(hp===0){assert.equal(rows.length,0);continue}
      const heights=parcelsOf(rows).map(p=>flight(p).top).sort((a,b)=>a-b);
      const crest=heights[Math.floor(.95*heights.length)],{size}=spray.sources[0];
      assert.ok(crest>previous*1.08,`${type} at ${hp} hp, heights ${previous} → ${crest}`);
      assert.ok(size>width&&waterOf(rows)>water);
      previous=crest;width=size;water=waterOf(rows);
    }
  }
});

test('Surface blades lift a concentrated rooster tail while a submerged shaft stays low',()=>{
  const highWater=type=>{
    const {items,run}=rig(type);
    items[0].hp=400;
    return top(run(12,1));
  };
  const inboard=highWater('shaft'),stern=highWater('stern'),surface=highWater('arneson');
  assert.ok(inboard<.25&&stern>.50&&surface>stern*1.5,`${inboard} ${stern} ${surface}`);
});

test('Pump core accelerates and fills out with thrust, without blade passes',()=>{
  const {spray,run}=rig('jet');
  const low=run(4,.25),slow=mean(low,'vz');
  spray.reset();
  const full=run(4,1);
  assert.ok(waterOf(full)>1.5*waterOf(low)&&mean(full,'vz')>1.65*slow);
  assert.equal(blades(full).length,0);
  assert.ok(parcelsOf(full).every(d=>d.vz>0));
});

test('Exposed blades throw from the rising side in step with their passes while the wash flows aft',()=>{
  const {drives,spray,run,body}=rig('arneson');
  body.pos.y+=.107;
  const rows=run(4,1),s=spray.sources[0],fan=blades(rows),low=wash(rows);
  assert.ok(total(fan)>20&&total(low)>10);
  assert.ok(parcelsOf(low).every(d=>d.vz>0));
  assert.ok(fan.every(r=>r.originX+.5*r.edgeX>s.point.x+.12));
  assert.ok(Math.max(...parcelsOf(fan).map(d=>d.vy))>1.25*Math.max(...parcelsOf(low).map(d=>d.vy)));
  // The beat is the time between two tips, the phase the time since the last.
  const {rotor,spin}=drives.units[0],row=fan.at(-1);
  assert.ok(Math.abs(row.beat-2*Math.PI/rotor.userData.blades/spin)<1e-5);
  assert.ok(row.phase>=0&&row.phase<row.beat);
  spray.reset();
  body.pos.y-=.32;
  const buried=run(12,1);
  assert.ok(buried.length>0&&blades(buried).length===0);
  body.pos.y+=.32;
  spray.reset();
  const reverse=run(8,-1);
  assert.ok(blades(reverse).length===0&&parcelsOf(reverse).every(d=>d.vz<0));
});

test('The surface drive of a hydroplane throws a tail of 14 to 23 m over a low wash',t=>{
  const {body,items,run}=rig('arneson');
  body.v.z=-53;
  body.pos.y+=.157;
  items[0].hp=2700;
  const rows=run(30,1),height=top(blades(rows)),low=top(wash(rows));
  t.diagnostic('tail '+height.toFixed(1)+' m, wash '+low.toFixed(1)+' m, '+(2*total(rows)).toFixed(0)+' clusters/s');
  assert.ok(height>14&&height<23,'height '+height);
  assert.ok(low<.45*height);
  // Water leaves the blades faster aft than the boat runs ahead, so the tail
  // drifts astern in the world as well.
  assert.ok(mean(blades(rows),'vz')>-6);
  // Mist for at least twenty seconds of hanging trail.
  assert.ok(total(rows,'mists')>30);
});
