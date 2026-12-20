import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Quaternion,Vector3} from 'three';
import {Pilot,views} from '../src/pilot.js';

function setup(name,aspect=16/9){
  const pilot=Object.assign(Object.create(Pilot.prototype),{
    keys:new Set(),input:{},focus:new Vector3(),forward:new Vector3(),here:new Vector3()
  });
  const mode=views.indexOf(name);
  assert.ok(mode>=0);
  pilot.view(mode);
  const camera=new PerspectiveCamera(38,aspect,.05,15000);
  camera.viewportWidth=aspect*900;camera.viewportHeight=900;
  const boat={length:12,height:2,beam:3.5,helmOverride:[.2,2.1,1]};
  const group={position:new Vector3(0,-.5,0)};
  const body={q:new Quaternion(),v:new Vector3(0,0,-28)};
  const sea={time:0,wave:0,ground:-1,sample(x,z,out){out.h=this.wave;return out},
    bedHeight(){return this.ground}};
  function tick(dt=0){
    sea.time+=dt;
    group.position.addScaledVector(body.v,dt);
    pilot.aim(camera,1/60,group,body,boat,0,false,sea);
    const aim=camera.getWorldDirection(new Vector3());
    assert.ok(aim.dot(pilot.focus.clone().sub(camera.position).normalize())>.9999);
    assert.ok(camera.projectionMatrix.elements.every(Number.isFinite));
    return camera.position.clone();
  }
  return {pilot,camera,group,body,sea,tick,boat};
}

test('A pass holds a fixed station at the helm height and alternates sides after the crossing',()=>{
  const {tick,camera,group,sea,pilot}=setup('Eye-level flyby');
  const start=tick(),shot=pilot.shot;
  assert.equal(start.y,1.6);
  assert.ok(start.x>0&&start.z<0&&camera.fov>=65);
  for(let i=0;i<100;i++)assert.deepEqual(tick(1/60),start);
  assert.ok(group.position.z<start.z);
  assert.equal(pilot.shot,shot);
  for(let i=0;i<85;i++)tick(1/60);
  assert.ok(camera.position.x<0&&camera.position.z<group.position.z);
  assert.notEqual(pilot.shot,shot);
  sea.wave=3;assert.ok(tick(.1).y>3);
  sea.ground=6;assert.ok(tick(.1).y>6);
});

test('From rest in reverse, the station moves ahead of the actual course and avoids a direct hit',()=>{
  const {tick,body,group}=setup('Eye-level flyby');
  body.v.z=0;const still=tick();
  assert.deepEqual(tick(.3),still);
  body.v.z=12;const next=tick(.1);
  assert.ok(next.z>group.position.z);
  group.position.copy(next);
  assert.ok(tick(.01).distanceTo(group.position)>6);
});

test('Helicopter eases in once, matches the boat at close range and replays on reset',()=>{
  const {tick,body,camera,group,sea,pilot}=setup('Helicopter');
  const start=tick(),shot=pilot.shot;
  assert.ok(start.y>25&&camera.fov>=65);
  const halfway=tick(2.75);
  assert.ok(halfway.y<start.y&&halfway.y>9);
  for(let i=0;i<30;i++)assert.deepEqual(tick(),halfway);
  const end=tick(2.75).sub(group.position);
  assert.ok(end.y>4&&end.length()<12);
  assert.ok(tick(3).sub(group.position).distanceTo(end)<1e-8);
  body.v.set(28,0,0);
  const bank=tick(.1);
  assert.ok(bank.distanceTo(group.position)<12&&Math.abs(pilot.shot.bank)>.001);
  assert.equal(pilot.shot,shot);
  pilot.orbit(.7,.25);
  assert.ok(tick().y>bank.y);
  sea.time=0;
  assert.ok(tick().y>25);
  assert.notEqual(pilot.shot,shot);
});

test('Wide lenses keep a racing hull in the frame on portrait and landscape screens',()=>{
  for(const name of ['Helicopter','Eye-level flyby']){
    for(const aspect of [9/16,16/9]){
      const {tick,camera,group,boat}=setup(name,aspect);
      tick();tick(name==='Helicopter'?6:1.45);
      for(const x of [-.5,.5])for(const z of [-.5,.5]){
        const p=new Vector3(x*boat.beam,1,z*boat.length).add(group.position).project(camera);
        assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1&&Math.abs(p.z)<1);
      }
    }
  }
});

test('The helicopter pulls away, frames the wake and crosses ahead to the opposite side without a cut',()=>{
  const {tick,group,pilot,camera,boat}=setup('Helicopter');
  tick();
  const shot=pilot.shot,L=boat.length;
  const close=tick(7).sub(group.position);
  const wide=tick(7.5).sub(group.position);
  assert.ok(wide.length()>2*close.length()&&wide.y>2*close.y);
  assert.ok(pilot.focus.z-group.position.z>.35*L,'leave room for the wake');
  const crossing=tick(4.5).sub(group.position);
  assert.ok(crossing.z < -L&&Math.abs(crossing.x)<.45*L);
  const port=tick(5).sub(group.position);
  assert.ok(port.x<0&&close.x>0&&port.length()<1.25*L);
  assert.ok(pilot.focus.z<group.position.z,'room to run ahead of the bow');
  assert.equal(shot,pilot.shot);
  assert.ok(Math.abs(camera.fov-66)<.01,'return to the wide lens');
});

test('Helicopter zooms into the opening pass and banks back through level',()=>{
  const {tick,camera,group}=setup('Helicopter');
  const tilt=()=>{
    const m=camera.matrixWorld.elements;
    return Math.atan2(m[1],m[5])*180/Math.PI;
  };
  tick();
  assert.ok(camera.fov>=65);
  tick(2);
  assert.ok(camera.fov<35&&tilt()>12);
  const q=camera.quaternion.clone(),fov=camera.fov;
  tick();
  assert.equal(camera.fov,fov);
  assert.ok(q.equals(camera.quaternion));
  tick(2);
  assert.ok(camera.fov>65&&tilt()< -10);
  const position=tick(1.6).sub(group.position);
  let min=Infinity,max=-Infinity,variation=0,last=tilt(),lastRate=0;
  for(let i=0;i<165;i++){
    const p=tick(1/60).sub(group.position);
    assert.ok(p.distanceTo(position)<1e-8,'aircraft is holding its station');
    const x=group.position.clone().add(new Vector3(0,1.1,0)).project(camera).x;
    min=Math.min(min,x);max=Math.max(max,x);
    const rate=tilt()-last;
    variation=Math.max(variation,Math.abs(rate-lastRate));
    last=tilt();lastRate=rate;
  }
  assert.ok(max-min>.08,'operator lets framing drift while tracking');
  assert.ok(variation>.015&&variation<1,'small visible vibration during the hold');
});

test('Helicopter moves stay continuous over long runs and preserve the hull on narrow screens',()=>{
  for(const aspect of [9/16,1.35,16/9]){
    const {tick,camera,group,boat}=setup('Helicopter',aspect);
    tick();
    let last=tick(6).sub(group.position);
    let aft=false,overhead=false;
    for(let i=0;i<120*24;i++){
      const position=tick(1/24).sub(group.position);
      assert.ok(position.distanceTo(last)<boat.length*.11,'unexpected jump in flight');
      last=position;
      aft||=position.z>boat.length*.45;
      overhead||=position.y>Math.hypot(position.x,position.z)*1.6;
      for(const x of [-.5,.5])for(const z of [-.5,.5])for(const y of [0,2.4]){
        const p=new Vector3(x*boat.beam,y,z*boat.length).add(group.position).project(camera);
        assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<1);
      }
    }
    assert.ok(aft&&overhead);
  }
});

test('A moving shot freezes on pause, accepts manual input and follows the same route at 24 and 120 fps',()=>{
  const results=[];
  for(const fps of [24,120]){
    const {tick,camera,pilot,group}=setup('Helicopter');
    tick();
    const samples=[];
    for(let i=1;i<=90*fps;i++){
      const p=tick(1/fps);
      if(i%fps===0)samples.push({position:p.clone().sub(group.position),
        fov:camera.fov,orientation:camera.quaternion.clone()});
      if(i===11*fps){
        const q=camera.quaternion.clone();
        for(let j=0;j<20;j++)assert.deepEqual(tick(),p);
        assert.ok(camera.quaternion.equals(q));
        pilot.orbit(.23,.18);pilot.zoom(1.2);
        assert.ok(tick().y>p.y+1);
        pilot.orbit(-.23,-.18);pilot.zoom(1/1.2);
      }
    }
    results.push(samples);
  }
  results[0].forEach((p,i)=>{
    const other=results[1][i];
    assert.ok(p.position.distanceTo(other.position)<1e-6);
    assert.ok(Math.abs(p.fov-other.fov)<1e-6);
    assert.ok(p.orientation.angleTo(other.orientation)<1e-6);
  });
});
