import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Group,Scene,Vector3} from 'three';
import {Hydro} from '../src/hydro.js';
import {HullWaves} from '../src/interaction.js';
import {Ocean} from '../src/ocean.js';
import {makeVessel} from '../src/vessel.js';
import {Drives,makeDrive} from '../src/drives.js';
import {readings} from '../src/instruments.js';

const dt=1/60,g=9.80665;
const near=(x,y,tol=1e-7)=>assert.ok(Math.abs(x-y)<tol,`${x} expected ${y} ± ${tol}`);
const flat=()=>({h:0,vx:0,vy:0,vz:0});
function box(){
  const shell=new BoxGeometry(3,2,12).translate(0,1,0).toNonIndexed().attributes.position.array;
  return new Hydro(shell,{length:12,beam:3,height:2,mass:18000,rho:1000,cg:[0,.6,0]});
}
function basin(t){
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({wave:0,wind:0,choppiness:0});
  return sea;
}
test('An equilibrated pontoon keeps its Archimedes draft. A dry moving shell never generates waves',t=>{
  const h=box(),sea=basin(t),f=sea.interaction;
  for(let i=0;i<120;i++)h.step(dt,sea);
  near(h.stats.draft,.5);near(h.stats.buoyancy,18000*g,1e-4);
  near(h.v.length(),0);near(h.omega.length(),0);
  assert.ok(!f.active&&!f.pending);
  h.pos.y+=5; h.v.z=-12;
  for(let i=0;i<20;i++)h.step(dt,sea);
  assert.ok(!f.active&&!f.pending);
  assert.deepEqual(sea.sample(h.pos.x,h.pos.z,{}),flat());
});

test('Two oblique gravity modes advance with the analytical deep-water phase and damping',t=>{
  const h=box(),f=new HullWaves(128);
  t.after(()=>f.dispose());
  for(const [a,b] of [[4,3],[-9,7]]){
    f.reset();f.advance(dt,h);f.active=true;
    const N=f.rect.w,k0=Math.hypot(a,b)*2*Math.PI/N,k=k0/f.dx,w=Math.sqrt(g*k);
    const decay=Math.exp(-dt*(.155+.12*k0**2+.064*k0**4)),phase=w*dt;
    for(let i=0;i<N*N;i++){
      const arg=2*Math.PI*(a*(i%N)+b*Math.floor(i/N))/N;
      f.height[i]=.018*Math.cos(arg); f.potential[i]=.026*Math.sin(arg);
    }
    const before=f.height.slice(),p=f.potential.slice();
    f.advance(dt,h);
    for(const i of [59*N+62,65*N+66,73*N+69]){
      near(f.height[i],decay*(before[i]*Math.cos(phase)+p[i]*k*Math.sin(phase)/w));
      near(f.potential[i],decay*(p[i]*Math.cos(phase)-before[i]*g*Math.sin(phase)/w));
    }
  }
});

test('Recentering preserves world coordinates in all directions and never repeats a wake at the opposite edge',t=>{
  const h=box(),f=new HullWaves();
  t.after(()=>f.dispose());
  f.advance(dt,h);f.active=f.pending=true;
  const n=f.rect.w,i=n*n/2+n/2;
  for(const a of [f.height,f.potential,f.pressure,f.rise])a[i]=.25;
  for(const [x,z] of [[4,-5],[-5,4],[-1,-1],[7,15],[0,0]]){
    f._move(x*f.dx,z*f.dx);
    for(const a of [f.height,f.potential,f.pressure,f.rise]){
      near(a[i-x-z*n],.25);near(a.reduce((sum,v)=>sum+Math.abs(v),0),.25);
    }
  }
  f._move(3*f.span,0);
  assert.ok(!f.height.some(Boolean)&&!f.potential.some(Boolean));
  assert.deepEqual(f.add(0,0,flat()),flat());
});

test('Vertical entry radiates waves without a motor. Waves travel away and decay after the hull is clear',t=>{
  const h=box(),sea=basin(t),f=sea.interaction;
  h.v.y=-1.25;
  for(let i=0;i<8;i++)h.step(dt,sea);
  assert.ok(f.stats.crest>.01);
  h.pos.y=10;
  const at=()=>Math.abs(sea.sample(3,0,{}).h);
  const initial=at();
  let far=0,peak=0;
  for(let i=0;i<410;i++){
    h.pos.y=10;h.v.set(0,0,0);h.omega.set(0,0,0);h.step(dt,sea);
    assert.equal(h.stats.wetted,0);
    far=Math.max(far,at());peak=Math.max(peak,f.stats.crest-f.stats.trough);
  }
  assert.ok(far>.001&&far>initial*2,`far field ${initial} then ${far}`);
  assert.ok(f.stats.crest-f.stats.trough<peak*.28);
});

test('Hull forcing changes sign with lateral velocity and reacts to rotation of a coarse shell',t=>{
  const h=box(),sea=basin(t),f=sea.interaction;
  for(const velocity of [-2,2]){
    h.reset();h.v.x=velocity;
    for(let i=0;i<3;i++)h.step(dt,sea);
    const a=sea.sample(h.pos.x+1.5,h.pos.z,{}),b=sea.sample(h.pos.x-1.5,h.pos.z,{});
    assert.ok(velocity*(a.h-b.h)>.01);
  }
  h.reset();h.omega.set(.27,0,0);
  for(let i=0;i<3;i++)h.step(dt,sea);
  assert.ok(f.stats.crest>.001&&f.stats.trough<-.001);
  h.reset();
  assert.ok(!f.pending&&!f.active&&f.rect.z===0);
});

test('The pressure sampler uses the rendering texture, adds water velocity and preserves the wake on pause or X-ray',t=>{
  const sea=basin(t),h=box(),f=sea.interaction;
  h.v.z=-5;
  for(let i=0;i<40;i++)h.step(dt,sea);
  const {responseRect,responseMap}=sea.water.material.uniforms;
  const {x,y,z:cell,w:n}=responseRect.value;
  const data=responseMap.value.image.data;
  assert.equal(data,f.height);
  const i=data.indexOf(f.stats.crest);
  const u=.29,v=.66;
  const east=x+cell*(i%n+u-n/2),south=y+cell*(Math.floor(i/n)+v-n/2);
  const expected=(1-u)*((1-v)*data[i]+v*data[i+n])+u*((1-v)*data[i+1]+v*data[i+n+1]);
  const m=sea.sample(east,south,{});
  near(m.h,expected);assert.ok(Math.hypot(m.vx,m.vy,m.vz)>.001);
  const saved=[f.height.slice(),f.potential.slice(),f.rise.slice(),f.pressure.slice()];
  sea.set({xray:true});h.inspect(sea);h.step(0,sea);
  assert.deepEqual(sea.sample(east,south,{}),m);
  assert.deepEqual([f.height,f.potential,f.rise,f.pressure],saved);
  sea.set({interaction:false});h.inspect(sea);
  assert.deepEqual(sea.sample(east,south,{}),flat());
  assert.equal(h.stats.wakeCrest,0);assert.equal(h.stats.wakeTrough,0);
  sea.set({interaction:true});
  assert.deepEqual(sea.sample(east,south,{}),flat());
});

test('Twin-drive Aster generates a shoulder crest and a stern hollow, changes loads and trim, and stays finite in a turn',t=>{
  const boat=makeVessel(),sea=basin(t);
  const h=new Hydro(boat.triangles,boat),drives=new Drives(new Group());
  const f=sea.interaction;
  const cmd={throttle:1,steer:0,trim:0,lateral:0,bucket:0};
  let updates=0;
  const loads=()=>{updates++;return drives.update(dt,h,sea,cmd)};
  function trial(on){
    sea.set({interaction:on});
    h.reset();drives.rebuild([-.61,.61].map(x=>({...makeDrive('stern',boat),x})),boat);
    for(let i=0;i<600;i++){
      sea.time=(i+1)*dt;
      h.step(dt,sea,loads);
    }
    return readings(h,cmd,10,drives,sea.conditions);
  }
  const off=trial(false),on=trial(true);
  assert.equal(updates,1200);
  assert.equal(off.wake_crest_m,0);assert.equal(off.wake_trough_m,0);
  assert.equal(off.bow_wave_m,0);
  assert.ok(on.bow_wave_m>.1&&on.bow_wave_m<=on.wake_crest_m);
  assert.ok(on.wake_crest_m>.05&&on.wake_trough_m<-.05);
  assert.ok(Math.abs(on.pitch_deg-off.pitch_deg)>.1);
  assert.ok(Math.abs(on.speed_kn-off.speed_kn)>.1);
  assert.ok(Math.abs(on.roll_deg)<.1);
  const local=(x,z)=>{
    const p=new Vector3(x,0,z).sub(h.cg).applyQuaternion(h.q).add(h.pos);
    return sea.sample(p.x,p.z,{}).h;
  };
  assert.ok(local(1.9,1)>.03&&local(0,7)<-.06);
  h.inspect(sea);
  const reaction=h.force.clone(),moment=h.torque.clone();
  h.inspect();
  assert.ok(h.force.distanceTo(reaction)>100&&h.torque.distanceTo(moment)>100);
  t.diagnostic('Aster trial at 10 s, knots / pitch / bow / crest / trough, off then on '+[off,on].map(r=>
    [r.speed_kn,r.pitch_deg,r.bow_wave_m,r.wake_crest_m,r.wake_trough_m].map(x=>x.toFixed(3)).join(' / ')).join(' and '));
  cmd.steer=.64;
  for(let i=0;i<300;i++){
    sea.time+=dt;h.step(dt,sea,loads);
    assert.ok(Number.isFinite(h.v.lengthSq()+h.omega.lengthSq()));
    assert.ok(f.stats.crest<=f.maxH+.00001&&f.stats.trough>=-f.maxH-.00001);
  }
  assert.ok(Math.abs(h.q.y)>.05&&Math.abs(h.q.z)<.4);
});

test('A reversing hull adds the same outgoing field to Gerstner waves and to a supplied incident grid',t=>{
  const sea=basin(t),h=box(),f=sea.interaction;
  sea.set({wave:.32,period:4,wind:4,direction:130});
  h.v.z=4;
  for(let i=0;i<36;i++){sea.time+=dt;h.step(dt,sea)}
  assert.ok(h.v.z>0&&f.stats.crest>0&&f.stats.trough<0);
  const x=h.pos.x+.38,z=h.pos.z+5.9;
  const displacement=f.add(x,z,flat()),total=sea.sample(x,z,{});
  assert.ok(Math.abs(displacement.h)>.01);
  const host={size:8,x,z,span:12,data:new Float32Array(64).fill(.25),vy:new Float32Array(64).fill(.125)};
  sea.setGrid(host);
  const grid=sea.sample(x,z,{});
  near(grid.h,.25+displacement.h);
  near(grid.vy,.125+displacement.vy);
  sea.setGrid(null);
  sea.set({interaction:false});
  const ambient=sea.sample(x,z,{});
  for(const key of ['h','vx','vy','vz'])near(total[key],ambient[key]+displacement[key]);
});
