import test from 'node:test';
import assert from 'node:assert/strict';
import {Wake} from '../src/wake.js';
import {Hydro} from '../src/hydro.js';
import {makeVessel} from '../src/vessel.js';
import {Vector3} from 'three';
const hull=makeVessel();
function setup(t){
  const material={uniforms:{},fragmentShader:'// Wake bends the local normal\n// Distant waves lose contrast'};
  const sea={water:{material}},wake=new Wake(),body=new Hydro(hull.triangles,hull);
  const advance=(dt=1/60)=>{
    body.inspect();
    wake.update(dt,body,sea,hull);
  };
  t.after(()=>wake.dispose());
  return {advance,wake,body,material};
}
function at(wake,x,z){
  const {rect,field}=wake;
  const n=wake.mask.image.width;
  const i=Math.floor(((x-rect.x)*rect.z+.5)*n),j=Math.floor(((z-rect.y)*rect.z+.5)*n);
  return field.subarray((i+j*n)*4,(i+j*n)*4+4);
}

test('Hull entry produces local foam from clipped forward edges at zero throttle',t=>{
  const {advance,wake,body}=setup(t);
  advance();assert.equal(wake.rect.z,0);
  body.v.y=3;advance();assert.equal(wake.rect.z,0);
  body.v.y=-3;advance();
  assert.ok(wake.rect.z>0);
  const line=body.waterline;
  let struck=0;
  for(let k=0;k<body.bowCount;k++){
    const c=body.bowContacts[k],i=c.offset;
    if(c.impact>1&&Math.min(c.az,c.bz)<body.stats.forwardContactZ+2){
      const foam=at(wake,(line[i]+line[i+3])*.5,(line[i+2]+line[i+5])*.5);
      if(foam[0]>80&&foam[2]>50)struck++;
    }
  }
  assert.ok(struck>0);
  assert.equal(wake.used,0);
  body.pos.y=10;advance();assert.equal(wake.rect.z,0);
});

test('The wake retains old turn headings, fades at rest and does not advance on pause',t=>{
  const {advance,wake,body,material}=setup(t);
  body.v.set(0,0,-10);
  for(let i=0;i<36;i++){body.pos.addScaledVector(body.v,.05);advance(.05)}
  const stern=body.cg.clone().negate().add(body.pos);stern.z+=hull.length*.46;
  const aft=at(wake,stern.x,stern.z+4);
  assert.ok(aft[1]>90&&aft[3]>80);
  const angle=new Vector3(0,1,0);
  for(let i=0;i<26;i++){
    body.q.setFromAxisAngle(angle,-1.2*i/25);
    body.v.set(0,0,-10).applyQuaternion(body.q);
    body.pos.addScaledVector(body.v,.05);
    advance(.05);
  }
  assert.ok(at(wake,stern.x,stern.z+4)[1]>45);
  assert.ok(wake.history.some(h=>h.dx===0)&&wake.history.some(h=>h.dx>.8));
  assert.match(material.fragmentShader,/wakeCell/);
  const rev=wake.mask.version;
  wake.visible=false;advance(0);assert.equal(wake.rect.z,0);
  wake.visible=true;advance(0);assert.ok(wake.rect.z>0);
  assert.equal(wake.mask.version,rev);
  body.v.set(0,0,0);advance(10);assert.equal(wake.rect.z,0);
  wake.dispose();assert.equal(material.uniforms.trailMask,undefined);
  assert.doesNotMatch(material.fragmentShader,/wakeCell/);
});
