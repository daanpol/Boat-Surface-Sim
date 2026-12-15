import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Scene,Vector2,Vector3,Vector4} from 'three';
import {Spindrift} from '../src/spindrift.js';
import {MistField} from '../src/mist-field.js';

function setup(t){
  const spray=new Spindrift(new Scene()),mist=new MistField();
  t.after(()=>{spray.dispose();mist.dispose()});
  const camera=new PerspectiveCamera(38,1.68,.04,9000);
  camera.position.set(0,5,16);camera.lookAt(0,1,0);camera.updateMatrixWorld();
  const sites=Array.from({length:7},(_,i)=>({
    id:i,dx:0,dz:-1,speed:5,x:(i-3)*.65,z:0,y:.85,
    radius:.66,strength:1,age:.31,impact:false
  }));
  const sea={time:0,chop:.72,breakers:{sites},crestPoint:()=>false,uniforms:{
    windDir:{value:new Vector2(1,0)},day:{value:1},dusk:{value:0},
    hullZone:{value:new Vector4(0,0,6,10)},keyDir:{value:new Vector3(0,1,0)}
  }};
  function render(options={}){
    const env={wave:1.65,wind:12,choppiness:.67,crestSprayGain:1,...options};
    spray.update(sea,camera,env,720);
    assert.ok(spray.count<=spray.particles.length);
    assert.equal(spray.count,spray.mesh.geometry.instanceCount);
    const data=spray.buffer.array.slice(0,10*spray.count);
    assert.ok(data.every(Number.isFinite));
    return data;
  }
  return {sea,spray,mist,sites,render};
}

test('A turning crest sheds mist and heavy drops. Its impact launches a higher, denser burst',t=>{
  const {spray,mist,sites,render}=setup(t);
  const height=()=>Math.max(...spray.particles.slice(0,spray.count).map(d=>d.y))-.85;
  render();
  assert.ok(mist.update(spray,1));
  assert.ok(spray.breakingCount>sites.length);
  const tipArea=mist.area,tipHeight=height();
  assert.ok(tipHeight>0&&tipArea>0);
  for(const s of sites)s.impact=true;
  const first=render();
  assert.ok(mist.update(spray,1));
  const density=mist.texture.image.data.slice();
  assert.ok(density.some(x=>x>0));
  assert.ok(height()>2*tipHeight&&mist.area>2*tipArea);
  for(const s of sites)s.age=2;
  assert.equal(render().length,0,'Impact jets must expire');
  assert.equal(mist.update(spray,1),false);
  for(const s of sites)s.age=.31;
  assert.deepEqual(render(),first,'Seeking back must reproduce the burst');
  assert.ok(mist.update(spray,1));
  assert.deepEqual(mist.texture.image.data,density);
});

test('Breaker particle velocity matches the moving emitter trajectory and mist follows a reversing crosswind',t=>{
  const {sea,spray,sites,render}=setup(t);
  for(const s of sites)s.impact=true;
  const dt=.00001;
  const original=render();
  const at=delta=>{
    for(const s of sites){
      s.age=.31+delta;s.z=-s.speed*delta;
    }
    sea.time=.31+delta;
    render();
    return spray.particles.slice(0,spray.count).map(d=>({...d}));
  };
  const before=at(-dt),after=at(dt),middle=at(0);
  assert.ok(middle.length>0);
  for(const [i,d] of middle.entries()){
    for(const axis of ['x','y','z']){
      const speed=(after[i][axis]-before[i][axis])/(2*dt);
      assert.ok(Math.abs(speed-d['v'+axis])<1.e-6);
    }
  }
  const average=(drops,mist)=>{
    const selected=drops.filter(d=>d.mist===mist);
    return selected.reduce((sum,d)=>sum+d.vx,0)/selected.length;
  };
  assert.ok(average(middle,1)>2*average(middle,0));
  sea.uniforms.windDir.value.x=-1;
  const reversed=at(0);
  assert.ok(average(reversed,1)<0&&average(reversed,0)<0);
  sea.uniforms.windDir.value.x=1;
  render({wind:0});
  assert.ok(spray.breakingCount>0,'A plunging lip still ejects liquid in still air');
  for(const options of [{xray:true},{crestSprayGain:0},{wave:0}]){
    assert.equal(render(options).length,0);
    assert.equal(spray.breakingCount,0);
  }
  assert.deepEqual(render(),original);
});

test('Simultaneous breakers share a bounded pool with independent background spindrift',t=>{
  const {sea,spray,sites,render}=setup(t);
  sea.breakers.sites=Array.from({length:500},(_,id)=>({...sites[id%7],id,impact:true}));
  sea.crestPoint=(x,z,age,p)=>{
    Object.assign(p,{x,z,h:1,curvature:2,squeeze:.8,vx:0,vy:1,vz:0});
    return true;
  };
  const first=render({wind:28});
  assert.ok(spray.breakingCount>=sites.length&&spray.breakingCount<=4096);
  assert.ok(spray.count>spray.breakingCount);
  assert.deepEqual(render({wind:28}),first);
  spray.reset();
  assert.equal(spray.breakingCount,0);
});
