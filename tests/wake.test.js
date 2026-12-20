import test from 'node:test';
import assert from 'node:assert/strict';
import {Wake} from '../src/wake.js';
import {Hydro} from '../src/hydro.js';
import {makeVessel} from '../src/vessel.js';
import {Vector3} from 'three';
const hull=makeVessel();
function setup(t){
  const material={uniforms:{},fragmentShader:'/* KEEL_WAKE_NORMAL */\n/* KEEL_WAKE_COLOUR */'};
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

test('Clipped scanlines match the full circular and rotated foam kernels byte for byte',t=>{
  const N=64,wake=new Wake(N),atlas=new Uint8Array(wake.mask.image.data.length);
  t.after(()=>wake.dispose());
  wake.span=16;
  const dx=wake.cellX=.137,dz=wake.cellZ=.34,s=N/wake.span;
  const field=atlas.subarray(0,N*N*4),fallout=atlas.subarray(N*N*4);
  for(let n=0;n<48;n++){
    const angle=n*Math.PI/12,fx=Math.cos(angle),fz=Math.sin(angle),stretch=1+n%9;
    const x=5*Math.sin(2.3*n),z=8*Math.cos(1.3*n),radius=.07+(n%8)*.16;
    const foam=(n*43)%252,air=(n*17)%90,channels=[foam,air,n*.8,n*.4];
    wake._stamp(x,z,radius,...channels);
    wake.deposit(x,z,radius,foam,air,{fx,fz,stretch});
    const px=x*s+N*.5-.5,pz=z*s+N*.5-.5,r=Math.max(1.85,radius*s),scale=1/(r*r);
    const cx=x/dx+N*.5-.5,cz=z/dz+N*.5-.5;
    const cross=Math.max(radius,1.35*(Math.abs(fz)*dx+Math.abs(fx)*dz));
    const along=Math.max(cross,radius*stretch,1.35*(Math.abs(fx)*dx+Math.abs(fz)*dz));
    for(let j=1;j<N-1;j++)for(let i=1;i<N-1;i++){
      const k=4*(j*N+i),d=1-(j-pz)*(j-pz)*scale-(i-px)*(i-px)*scale;
      if(d>0){
        const w=d*d*(3-2*d);
        for(let l=0;l<4;l++)if(field[k+l]<w*channels[l])field[k+l]=w*channels[l];
      }
      const u=(i-cx)*dx,v=(j-cz)*dz;
      const a=(u*fx+v*fz)/along,c=(u*fz-v*fx)/cross,h=1-a*a-c*c;
      if(h<=0)continue;
      const w=h*h*(3-2*h);
      fallout[k]+=w*foam*(1-fallout[k]/255);
      fallout[k+1]+=w*air*(1-fallout[k+1]/255);
    }
    const mismatch=atlas.findIndex((value,i)=>value!==wake.mask.image.data[i]);
    assert.equal(mismatch,-1,'First differing byte on stamp '+n);
  }
});
