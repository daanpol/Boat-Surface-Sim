import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Group,Vector3,Scene} from 'three';
import {makeDesign} from '../src/fleet.js';
import {WindLoad} from '../src/aero.js';
import {Hydro} from '../src/hydro.js';
import {Drives} from '../src/drives.js';
import {Ocean} from '../src/ocean.js';
const {boat,items}=makeDesign('unlimited'),air=new WindLoad(boat);
const axis=new Vector3(1,0,0);

test('Exposed wing and hull loads persist after tunnel pressure vents, scale with airspeed and release underwater',()=>{
  const b=new Hydro(boat.triangles,boat);
  b.pos.y=30;b.v.z=-40;
  const run=(env={})=>({...air.apply(null,b,env)});
  const full=run();
  assert.equal(full.tunnelLift,0);
  assert.ok(full.deckLift>0&&full.deckPitch>0&&full.tailLift<0&&full.tailPitch>0);
  const half=run({wind:20,windDirection:0,groundEffect:false});
  for(const field of ['deckLift','deckPitch','tailLift','tailPitch']){
    assert.ok(Math.abs(half[field]*4-full[field])<1e-7);
  }
  run({windage:false});assert.equal(air.force.length(),0);assert.equal(air.torque.length(),0);
  b.pos.y=-12;
  const wet=run();
  assert.equal(wet.deckLift,0);assert.equal(wet.tailLift,0);
});

test('Free-flight pressure and induced drag dissipate energy through a full revolution',()=>{
  const b=new Hydro(boat.triangles,boat);
  b.pos.y=40;b.v.set(0,6,-59);b.omega.set(1.7,.1,.4);
  for(let i=0;i<=360;i+=3){
    b.q.setFromAxisAngle(axis,i*Math.PI/180);
    const F=new Vector3(),T=new Vector3();
    air.flight.apply(b,{},null,new Vector3(0,0,59),F,T);
    assert.ok(F.dot(b.v)+T.dot(b.omega)<0);
  }
});

test('Same running start with raised and neutral flap separates a blowover from a stable pass',t=>{
  const drives=new Drives(new Group()),sea=new Ocean(new Scene());
  t.after(()=>{drives.dispose();sea.dispose()});
  drives.rebuild(items,boat);
  const env={wave:.065,wind:5,direction:180,period:4.7,steepness:.6,swell:1,crestShape:1,
    interaction:true,seabed:'deep',islands:false};
  const dt=1/60;
  function run(flap){
    const b=new Hydro(boat.triangles,boat);
    sea.time=0;sea.interaction.reset();sea.set(env);
    b.pos.y=b.cg.y-.096;b.v.z=-62;b.foils.angle=flap;b.prime(sea);
    const side=new Vector3(),up=new Vector3(),control={throttle:1,steer:0};
    let height=0,inverted=false,pitch=0;
    for(let i=0;i<270;i++){
      sea.time=(i+1)*dt;
      b.step(dt,sea,()=>{
        const out=drives.update(dt,b,sea,control);
        air.apply(out,b,env,sea);return out;
      });
      pitch+=dt*b.omega.dot(side.copy(axis).applyQuaternion(b.q))*180/Math.PI;
      height=Math.max(height,b.pos.y);
      if(up.set(0,1,0).applyQuaternion(b.q).y<-.9)inverted=true;
    }
    return {height,inverted,pitch,upright:up.y};
  }
  const up=run(15),neutral=run(0);
  t.diagnostic(JSON.stringify({up,neutral}));
  assert.ok(up.height>6&&up.inverted&&up.pitch>350&&up.upright>.9);
  assert.ok(neutral.height<2&&!neutral.inverted&&Math.abs(neutral.pitch)<12);
});
