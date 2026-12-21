import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Group,Vector3} from 'three';
import {designs,makeDesign} from '../src/fleet.js';
import {Hydro} from '../src/hydro.js';
import {WindLoad} from '../src/aero.js';
import {Drives,HP_WATTS} from '../src/drives.js';
import {propulsionTotals} from '../src/instruments.js';

const flat={sample(x,z,out){out.h=out.vx=out.vy=out.vz=0;return out}};
const options={wave:0,wind:0,direction:0,windDirection:0,windage:true,airCdFront:.55,airCdAft:.6,airCdSide:.9};
const expected={
  warpath:['stern',2000],b24:['stern',350],aquarama:['shaft',440],sport:['mercury',115],offshore:['stern',1720],
  cat:['mercury',800],unlimited:['arneson',2700],pwc:['jet',325],f1:['mercury',360]
};
test('The boat picker only loads known hulls and constructs independent hardware and mass properties',()=>{
  assert.deepEqual(designs.map(([id])=>id).sort(),Object.keys(expected).sort());
  for(const id of ['__proto__','toString',{},'aster-unknown'])assert.throws(()=>makeDesign(id));
  const a=makeDesign('aquarama');
  a.boat.cg[0]=1;a.items[0].hp=70;
  const b=makeDesign('aquarama');
  assert.equal(b.boat.cg[0],0);
  assert.equal(b.items[0].hp,220);
});

for(const [id,[type,hp]] of Object.entries(expected)){
  test(id+' floats, accelerates and turns under its own power',()=>{
    const {boat,items}=makeDesign(id);
    assert.equal(boat.fleetId,id);
    assert.ok(items.every(d=>d.type===type&&d.enabled&&d.hp>0));
    const body=new Hydro(boat.triangles,{...boat,rho:1025});
    assert.ok(body.designDraft>0&&body.designDraft<boat.height);
    assert.ok(!body.stats.overloaded);
    const air=new WindLoad(boat);
    const drives=new Drives(new Group());
    drives.rebuild(items,boat);
    const input={throttle:0,steer:0,lateral:0,bucket:0,trim:0};
    const dt=1/60;
    const loads=()=>{
      const out=drives.update(dt,body,flat,input);
      air.apply(out,body,options,flat);
      return out;
    };
    const fwd=new Vector3(),up=new Vector3();
    for(let i=0;i<1200;i++){
      input.throttle=Math.min(1,Math.max(0,i/60-1));
      input.steer=i>900?.38:0;
      body.step(dt,flat,loads);
      up.set(0,1,0).applyQuaternion(body.q);
      if(!(up.y>.65&&body.v.length()<150&&Number.isFinite(body.pos.y)))assert.fail('Unstable at step '+i);
      if(i===90||i===900){
        const values=propulsionTotals(drives,body.rho);
        assert.equal(values.rated_hp,hp);
        assert.ok(Math.abs(values.shaft_kW-hp*input.throttle*HP_WATTS/1000)<.00001);
        assert.ok(values.thrust_N>0&&values.static_thrust_N>=values.thrust_N);
        if(i===900)assert.ok(body.v.length()>5);
      }
    }
    fwd.set(0,0,-1).applyQuaternion(body.q);
    assert.ok(fwd.x>.04,'No starboard response');
    items.forEach(item=>item.enabled=false);
    loads();
    const off=propulsionTotals(drives,body.rho);
    assert.equal(off.rated_hp+off.shaft_kW+off.static_thrust_N+off.thrust_N,0);
    drives.dispose();
  });
}
