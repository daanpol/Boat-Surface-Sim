import test from 'node:test';
import assert from 'node:assert/strict';
import {RedFormat,LinearFilter,Vector3} from 'three';
import {WaterCutout} from '../src/cutout.js';
import {Hydro} from '../src/hydro.js';
import {makeVessel} from '../src/vessel.js';
import {levelProperties} from '../src/mass-ui.js';

function setup(t){
  const cut=new WaterCutout();
  t.after(()=>cut.dispose());
  return cut;
}
function loop(points){
  return points.flatMap(([x,z],i)=>{
    const [u,v]=points[(i+1)%points.length];
    return [x,0,z,u,0,v];
  });
}
const box=(x,z,w,l)=>loop([[x,z],[x+w,z],[x+w,z+l],[x,z+l]]);
function area(cut){
  return cut.pixels.reduce((a,b)=>a+b,0)/255/cut.pixels.length/cut.rect.z**2;
}
// Match the Three.js linear sampler at texel centres and the fragment cutoff.
function dry(cut,x,z){
  const {rect,texture}=cut,n=texture.image.width;
  if(!rect.z)return false;
  const px=((x-rect.x)*rect.z+.5)*n-.5,pz=((z-rect.y)*rect.z+.5)*n-.5;
  const i=Math.floor(px),j=Math.floor(pz);
  if(i<0||j<0||i>=n-1||j>=n-1)return false;
  const a=j*n+i,u=px-i,v=pz-j,d=texture.image.data;
  return ((1-u)*((1-v)*d[a]+v*d[a+n])+u*((1-v)*d[a+1]+v*d[a+n+1]))>255*.65;
}

test('A rotating clipped Aster pressure shell preserves independently integrated waterplane area',t=>{
  const c=setup(t),boat=makeVessel(),body=new Hydro(boat.triangles,boat);
  const wp=levelProperties(boat.triangles,body.designDraft);
  const boatAxis=new Vector3(0,1,0);
  assert.equal(c.texture.format,RedFormat);
  assert.equal(c.texture.magFilter,LinearFilter);
  assert.equal(c.texture.minFilter,LinearFilter);
  for(const angle of [0,.16,.53,1.22,Math.PI/2,2.4,-1.9]){
    body.q.setFromAxisAngle(boatAxis,angle);
    body.pos.set(370.232,body.pos.y,-210.13);
    body.inspect();
    const before=body.waterline.slice();
    c.update(body,boat);
    assert.deepEqual(body.waterline,before);
    assert.ok(Math.abs(area(c)-wp.area)<.035);
    const inside=new Vector3().sub(body.cg).applyQuaternion(body.q).add(body.pos);
    assert.ok(dry(c,inside.x,inside.z));
    assert.ok(!dry(c,inside.x+100,inside.z));
    assert.ok(c.pixels.some(p=>p>0&&p<255));
  }
});
test('Disjoint hulls, nested loops and concave stern openings leave visible channels',t=>{
  const c=setup(t);
  const port=loop([[-4,0],[-1,0],[-1,10],[-2,10],[-2,8],[-3,8],[-3,10],[-4,10]]);
  const starboard=box(1,0,3,10),pool=box(2,2,1,2);
  const waterline=[...starboard,...pool,...port];
  c.update({waterline});
  assert.ok(dry(c,-2,4)&&dry(c,3.5,4));
  assert.ok(!dry(c,0,5)&&!dry(c,-2.5,9)&&!dry(c,2.5,3));
  assert.ok(Math.abs(area(c)-56)<.12);
  for(const n of [0,383])for(let i=0;i<384;i++){
    assert.equal(c.pixels[n*384+i],0);assert.equal(c.pixels[i*384+n],0);
  }
  const pixels=c.pixels.slice();
  c.update({waterline:[...port,...starboard,...pool]});
  assert.deepEqual(c.pixels,pixels);
});
test('Open and dry footprints, reset and disposal disable the previous mask',t=>{
  const c=setup(t);
  const waterline=box(-1,-1,2,2);
  c.update({waterline});
  assert.ok(dry(c,0,0));
  for(const line of [[],waterline.slice(6),[...waterline,0],waterline.map((v,i)=>i===3?NaN:v)]){
    c.update({waterline:line});
    assert.equal(c.rect.z,0);
  }
  c.update({waterline});c.reset();
  assert.equal(c.rect.z,0);
  c.update({waterline});
  assert.ok(dry(c,0,0));
  let disposed=false;
  c.texture.addEventListener('dispose',()=>disposed=true);
  c.dispose();assert.ok(disposed);assert.equal(c.rect.z,0);
});
