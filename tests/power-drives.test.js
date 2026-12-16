import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Group,Quaternion,Vector3 as Vector} from 'three';
import {makeDrive,Drives,HP_WATTS,ratedHorsepower,bollardThrust,workingArea,inducedVelocity} from '../src/drives.js';

const boat={length:12,beam:3.5,mass:8500,designDraft:.535};
function near(a,b,tol=1.e-7){
  assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);
}
function rig(t,type,hp=300){
  const drives=new Drives(new Group());
  t.after(()=>drives.dispose());
  const d={...makeDrive(type,boat),heading:0,hp};
  const body={
    mass:boat.mass,rho:1025,q:new Quaternion(),omega:new Vector(),v:new Vector(),
    cg:new Vector(0,.86,1.425),pos:new Vector(0,.86-boat.designDraft,0)
  };
  const sea={h:0,vz:0,bed:-10,
    sample(x,z,out){out.h=this.h;out.vx=out.vy=0;out.vz=this.vz},
    bedHeight(){return this.bed}
  };
  drives.rebuild([d],boat);
  const update=(input={})=>drives.update(1/60,body,sea,{throttle:1,...input});
  return {d,body,sea,drives,update,stat:drives.telemetry[0],unit:drives.units[0]};
}

test('power and mass flow balance for propeller discs and jet nozzles, including bollard pull',()=>{
  near(HP_WATTS,745.69987158227);
  for(const type of ['stern','jet','mercury','arneson','shaft','electric']){
    const jet=type==='jet',radius=jet?.153:type==='arneson'?.225:type==='electric'?.168:.194;
    const area=Math.PI*radius**2*(type==='arneson'?.5:1);
    near(workingArea(type,1),area);
    for(const power of [1,1000,1e6,50e6])for(const u of [0,.001,8,42,100]){
      const v=inducedVelocity(power,1025,area,u,jet?2:1);
      const exhaust=u+2*v;
      const massRate=1025*area*(jet?exhaust:u+v);
      // Kinetic-energy flux and axial momentum are separate checks.
      const thrust=massRate*(exhaust-u);
      near((massRate*(exhaust**2-u**2)/2)/power,1,1e-8);
      assert.ok(v>0&&thrust*u<power);
    }
  }
});

test('each hp-rated drive uses density, immersion and local water-relative velocity',t=>{
  for(const type of ['stern','jet','mercury','arneson','shaft','electric']){
    const {d,body,sea,stat,update}=rig(t,type);
    const base=bollardThrust(d,boat);
    update();
    near(stat.thrust,base);
    near(stat.bollardN,base);
    near(stat.shaftWatts,300*HP_WATTS);
    d.hp*=2;update();
    near(stat.thrust,base*2**(2/3));
    update({throttle:.5});near(stat.thrust,base);
    d.hp=300;
    body.v.z=-20;update();
    const thrust=stat.thrust;
    assert.ok(thrust>0 && thrust<base);
    assert.ok(thrust*20*Math.cos(stat.trim*Math.PI/180)<stat.shaftWatts);
    sea.vz=-20;update();near(stat.thrust,base);
    body.rho=990;update();near(stat.thrust,base*Math.cbrt(990/1025));
    sea.h=-4;update();near(stat.thrust,0);near(stat.streamThrust,0);
    sea.h=0;sea.bed=0;update();near(stat.thrust,0);
    sea.bed=-10;d.enabled=false;update();near(stat.shaftWatts,0);near(stat.thrust,0);
    d.enabled=true;d.hp=0;update();near(stat.thrust,0);near(stat.bollardN,0);
  }
});

test('waterjet keeps gross flow when a bucket cancels net thrust or engages reverse',t=>{
  const {update,stat}=rig(t,'jet');
  update({bucket:1/1.58});
  near(stat.thrust,0);
  near(stat.streamThrust,stat.bollardN);
  update({throttle:-1});
  near(stat.thrust,-.58*stat.bollardN);
  near(stat.streamThrust,stat.bollardN);
  near(stat.shaftWatts,300*HP_WATTS);
});

test('switching back to the original N rating restores its entire advance curve',t=>{
  const {d,stat,body,update}=rig(t,'stern');
  d.thrust=14000;
  body.v.z=-17;
  update();
  const powered=stat.thrust;
  delete d.hp;
  update();
  near(stat.thrust,14000/Math.hypot(1,17/9.5));
  near(stat.appendageDrag,0);
  near(ratedHorsepower(d)*HP_WATTS*.69,14000*9.5);
  assert.notEqual(stat.thrust,powered);
});

test('surface drive and outboard steer, trim and lift the lowest hardware point',t=>{
  for(const type of ['mercury','arneson']){
    const {unit,stat,body,update,sea}=rig(t,type);
    const {force,torque}=update({steer:.6});
    assert.ok(force.x<0&&torque.y<0);
    assert.equal(unit.rams.length,type==='arneson'?3:0);
    assert.equal(!!unit.hood,type==='mercury');
    const before=Math.min(...body.appendages.map(p=>p.y));
    update({trim:35});
    assert.ok(Math.min(...body.appendages.map(p=>p.y))>before);
    assert.equal(stat.trim,35);
    for(const {rod} of unit.rams)assert.ok(rod.scale.y>.1&&Number.isFinite(rod.quaternion.w));
    body.v.z=-12;
    update({throttle:0});
    assert.ok(force.z>0&&stat.appendageDrag>0&&force.dot(body.v)<0);
    sea.vz=-12;update({throttle:0});near(force.length(),0);
    update({throttle:-1});near(stat.thrust,-.72*stat.bollardN);
  }
});

test('inboard shaft angle stays fixed as the rudder deflects both wash and ambient flow',t=>{
  const {d,body,unit,update,stat}=rig(t,'shaft',220);
  const {force,torque}=update();
  const initial=unit.joint.quaternion.clone();
  const point=body.appendages.at(-1).clone();
  update({steer:1,trim:23});
  assert.ok(force.x<0&&torque.y<0&&stat.legSide<0);
  assert.ok(point.distanceTo(body.appendages.at(-1))>.02);
  near(unit.joint.quaternion.angleTo(initial),0);
  near(stat.trim,d.trim);near(stat.steer,30);
  body.v.z=-4;
  update({steer:-1,throttle:0});
  assert.ok(force.x>0&&torque.y>0&&force.dot(body.v)<0);
  d.enabled=false;update();
  assert.equal(body.appendages.length,0);
});

test('Steering pushes the stern out and banks the hull into the turn with the actual CG lever',t=>{
  for(const type of ['shaft','mercury','stern','arneson','jet']){
    const {body,sea,drives,update}=rig(t,type);
    sea.h=1;
    body.v.z=-10;
    for(const dir of [-1,1]){
      const {force,torque}=update({steer:.6*dir});
      const side=force.x,heel=drives.heelMoment;
      assert.ok(dir*side<0&&dir*torque.y<0&&dir*heel>0,type);
      near(heel,-torque.z);
      // Raise the CG while keeping the hull, waterline and drives fixed.
      body.cg.y+=.2;body.pos.y+=.2;
      update({steer:.6*dir});
      near(force.x,side);
      near(drives.heelMoment,heel-.2*side);
      body.cg.y-=.2;body.pos.y-=.2;
    }
    sea.h=-3;
    update({steer:1});
    near(drives.heelMoment,0);
  }
});

test('Rudder wash follows the wet part of the blade as the stern lifts',t=>{
  const {body,sea,drives,update,stat,d,unit}=rig(t,'shaft',220);
  const lever=()=>{
    const {force}=update({steer:.8});
    assert.ok(force.x<0);
    return -drives.heelMoment/force.x;
  };
  const full=lever();
  near(stat.legWet,1);
  const top=d.y+unit.rudder.position.y*unit.scale;
  sea.h=body.pos.y-body.cg.y+top-.45*d.legSpan;
  const partial=lever();
  assert.ok(stat.legWet>0&&stat.legWet<1);
  assert.ok(partial>full&&partial<body.cg.y-top+d.legSpan);
});
