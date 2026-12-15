import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BreakerFoam} from '../src/breaker-foam.js';

const hit={id:1,group:1,index:0,x:0,z:0,dx:0,dz:1,speed:5,radius:.35,strength:1,impact:true};

function setup(t){
  const foam=new BreakerFoam(),camera={position:{x:0,z:0}};
  t.after(()=>foam.dispose());
  const sea={
    conditions:{wave:1,wind:0,foamLife:5,breaking:1},
    uniforms:{windDir:{value:{x:1,y:0}}}
  };
  function draw(time,...sites){
    sea.time=time;
    foam.update(sea,camera,sites);
  }
  return {foam,camera,sea,draw};
}

// Inspect the uploaded RG8 field in world space. Red is the surviving
// surface film, green is the brief pulse of entrained air at impact.
function measure(foam){
  const {data,width}=foam.map.image;
  const step=1/(width*foam.rect.z);
  let mass=0,fresh=0,x=0,z=0,xx=0,peak=0;
  for(let i=0;i<data.length;i+=2){
    const w=data[i];
    if(!w)continue;
    const px=foam.rect.x+(i/2%width+.5-width/2)*step;
    const pz=foam.rect.y+(Math.floor(i/2/width)+.5-width/2)*step;
    mass+=w;fresh+=data[i+1];peak=Math.max(peak,w);
    x+=w*px;z+=w*pz;xx+=w*px*px;
  }
  return {mass,fresh,peak,x:x/mass,z:z/mass,variance:xx/mass-(x/mass)**2};
}

test('Only water contact leaves a film. The burst of bubbles fades before the film',t=>{
  const {foam,draw,sea}=setup(t);
  draw(0,{...hit,impact:false});
  assert.equal(foam.rect.z,0);
  draw(.1,hit);
  const start=measure(foam);
  assert.ok(start.peak>160&&start.fresh===start.mass);
  draw(1);
  const drift=measure(foam);
  assert.ok(drift.fresh===0&&drift.peak>0&&drift.peak<start.peak);
  assert.ok(drift.z>0&&drift.z<.5);
  sea.conditions.foamLife=.5;
  draw(1);
  assert.equal(foam.rect.z,0);
  assert.ok(!foam.map.image.data.some(Boolean));
});

test('Reversing the wind reverses the drift and stretches the film across the wave',t=>{
  const {foam,draw,sea}=setup(t);
  function sample(wind){
    foam.reset();
    sea.conditions.wind=Math.abs(wind);
    sea.uniforms.windDir.value.x=Math.sign(wind);
    draw(0,hit);
    draw(2);
    return measure(foam);
  }
  const a=sample(16),b=sample(-16),calm=sample(0);
  assert.ok(a.x>.45&&b.x<-.45&&Math.abs(a.x+b.x)<.01);
  assert.ok(Math.abs(a.z-b.z)<.01);
  assert.ok(a.variance>calm.variance*1.3);
});

test('A paused film survives cuts at its world position without redundant uploads',t=>{
  const {foam,draw,camera,sea}=setup(t);
  draw(1,{...hit,x:2,z:5});
  const start=measure(foam),version=foam.map.version;
  draw(1,hit);
  assert.equal(foam.map.version,version);
  camera.position.x=500;
  draw(1);
  assert.equal(foam.rect.z,0);
  camera.position.x=-12;
  draw(1);
  assert.deepEqual(measure(foam),start);
  sea.conditions.xray=true;
  draw(1);
  assert.equal(foam.rect.z,0);
  sea.conditions.xray=false;
  draw(1);
  assert.deepEqual(measure(foam),start);
});

test('Flat water, external grids, disabled breaking and a rewind clear old impacts',t=>{
  const {foam,draw,sea}=setup(t);
  for(const key of ['wave','breaking','grid','rewind']){
    draw(2,hit);
    assert.ok(foam.rect.z>0);
    if(key==='grid')sea.grid={};
    else if(key!=='rewind')sea.conditions[key]=0;
    draw(key==='rewind'?0:2.1);
    sea.grid=null;
    sea.conditions.breaking=sea.conditions.wave=1;
    draw(2.2);
    assert.equal(foam.rect.z,0);
    assert.ok(!foam.map.image.data.some(Boolean));
    foam.reset();
  }
});

test('A moving impact line leaves the same trail at uneven and high frame rates',t=>{
  const {foam,draw,sea}=setup(t);
  sea.conditions.wind=8;
  function trace(times){
    foam.reset();
    for(const time of times)draw(time,{...hit,z:time*7,strength:1-time*.5});
    draw(1.4);
    return foam.map.image.data.slice();
  }
  const a=trace([0,.27,.39,.62,.75,1]);
  const b=trace(Array.from({length:61},(_,i)=>i/60));
  assert.ok(a.some(Boolean));
  assert.ok(a.every((v,i)=>Math.abs(v-b[i])<=1));
});

test('A reused id after a sea state change cannot bridge distant impacts',t=>{
  const {foam,draw}=setup(t);
  draw(0,{...hit,x:-16});
  draw(.2,{...hit,x:16});
  const {data,width}=foam.map.image;
  assert.ok(measure(foam).mass>0);
  assert.ok(!data.some((v,i)=>v&&Math.abs(i/2%width-width/2)<20));
});
