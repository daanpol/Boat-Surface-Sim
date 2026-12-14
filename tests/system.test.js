import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Group,Scene} from 'three';
import {makeVessel} from '../src/vessel.js';
import {Hydro} from '../src/hydro.js';
import {makeDrive,Drives} from '../src/drives.js';
import {Ocean} from '../src/ocean.js';
import {levelProperties,weigh} from '../src/mass-ui.js';
import {solidProperties} from '../src/import.js';
const near=(x,y,tol=1e-6)=>assert.ok(Math.abs(x-y)<tol,'Expected '+y+', got '+x);
test('Load-centre calculation preserves first moments in all axes',()=>{
  const result=weigh([{mass:8500,x:0,y:.86,z:1.425},{mass:1500,x:.5,y:2,z:-2}]);
  near(result.mass,10000);
  [.075,1.031,.91125].forEach((v,i)=>near(result.cg[i],v));
  assert.equal(weigh([{mass:-2,x:0,y:0,z:0}]),null);
});
test('Waterplane, displaced mass and transverse KM match a rectangular barge',()=>{
  const tris=new BoxGeometry(4,3,10).translate(0,1.5,0).toNonIndexed().attributes.position.array;
  const level=levelProperties(tris,1.2);
  near(level.volume,48);near(level.area,40);near(level.cb[1],.6);
  near(level.KM,.6+4**2/(12*1.2));
  near(level.cb[0],0);near(level.cb[2],0);
});
test('Demonstrator waterplane and independently integrated volume agree',()=>{
  const demo=makeVessel(), body=new Hydro(demo.triangles,demo);
  const wp=levelProperties(demo.triangles,body.designDraft);
  near(body.designDraft,.535399,1e-5);
  near(body.capacity,solidProperties(demo.triangles).volume,1e-4);
  near(wp.volume*1025,8500,.01);
  near(wp.area,30.4201,.001);near(wp.KM,3.1059,.001);
  near(body.stats.buoyancy,8500*9.80665,.01);
});
test('A phased six-axis trial supports twin drives, reverse, coast, roll and waterline extraction',()=>{
  const boat=makeVessel(),body=new Hydro(boat.triangles,boat);
  const sea=new Ocean(new Scene()),drives=new Drives(new Group());
  sea.set({wave:.3,wind:4,period:4.7,steepness:.72,direction:32});
  drives.rebuild([-.61,.61].map(x=>({...makeDrive('stern',boat),x})),boat);
  const peak={roll:0,speed:0},dt=1/60;
  for(let i=0;i<600;i++){
    sea.time=(i+1)*dt;
    const cmd={throttle:i<360?.85:i<460?0:-.5,steer:i>100&&i<190?.65:0};
    body.step(dt,sea,drives.update(dt,body,sea,cmd));
    peak.roll=Math.max(peak.roll,Math.abs(body.q.z));
    peak.speed=Math.max(peak.speed,body.v.length());
    assert.ok(Number.isFinite(body.pos.lengthSq()));
    near(body.q.length(),1);
    assert.ok(body.stats.wetted>0);
    assert.ok(body.waterline.length>0&&body.waterline.length%6===0);
  }
  assert.ok(peak.speed>5&&body.v.length()<peak.speed);
  assert.ok(peak.roll>.001&&peak.roll<.7);
  drives.dispose();sea.dispose();
});
