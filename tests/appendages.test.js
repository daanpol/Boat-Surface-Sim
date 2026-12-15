import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Group} from 'three';
import {Hydro} from '../src/hydro.js';
import {Drives,makeDrive} from '../src/drives.js';
import {islands} from '../src/atoll.js';
import {bankElevation,islandHeight} from '../src/sandbanks.js';

const spec={length:10,beam:3.5,height:2,mass:17500,rho:1000,cg:[0,.8,0]};
const water={bedHeight:()=>-.6,sample(x,z,p){p.h=p.vx=p.vy=p.vz=0;return p}};
function rig(types){
  const mesh=new BoxGeometry(3.5,2,10).translate(0,1,0).toNonIndexed().attributes.position.array;
  const h=new Hydro(mesh,spec),drives=new Drives(new Group());
  const units=types.map(id=>makeDrive(id,spec));
  drives.rebuild(units,spec);
  function inspect(input={}){
    drives.update(0,h,water,input);
    return h.inspect(water);
  }
  return {h,drives,units,inspect};
}

test('Sterndrive skeg grounds before the keel, trimming the unit clears the shelf',()=>{
  const {h,drives,units,inspect}=rig(['stern']);
  assert.ok(inspect().grounded);
  assert.equal(h.appendages.length,3);
  assert.ok(inspect({trim:40}).clearance>.09);
  h.step(1/60,water,()=>drives.update(1/60,h,water,{}));
  assert.ok(h.stats.groundN>0);
  assert.ok(h.omega.x<0,'stern reaction lifts the transom');
  units[0].enabled=false;
  assert.ok(inspect().clearance>.09);
  assert.equal(h.appendages.length,0);
});

test('Moving buckets and trim plates update their footprints and a blocked intake loses thrust',()=>{
  const {h,units,drives,inspect}=rig(['jet','ducktail','electric']);
  inspect({throttle:1});
  assert.equal(h.appendages.length,10);
  assert.ok(drives.telemetry[0].thrust>0);
  const lip=h.appendages[2].clone(),tip=h.appendages[5].clone();
  units[1].trim=30;
  inspect({throttle:1,bucket:1});
  assert.ok(h.appendages[2].y<lip.y-.2);
  assert.ok(h.appendages[5].y<tip.y-.15);
  units[0].y=-.3;
  inspect({throttle:1});
  assert.equal(drives.telemetry[0].streamThrust,0);
  assert.equal(drives.telemetry[0].thrust,0);
  drives.rebuild([],spec);inspect();
  assert.equal(h.appendages.length,0);
});

test('All seven island centres and the landing shelf use the same repeating height field',()=>{
  assert.equal(islands.length,7);
  for(const {x,z} of islands){
    assert.ok(islandHeight(x,z)>1);
    assert.equal(bankElevation(x+512,z-512,2.2,true),islandHeight(x,z));
    assert.ok(bankElevation(x,z,2.2,false)<=-2.2);
  }
  assert.ok(bankElevation(0,-63,2.2,true)<-6);
  assert.ok(bankElevation(0,-94,2.2,true)<0);
  assert.ok(bankElevation(0,-97,2.2,true)>0);
});
