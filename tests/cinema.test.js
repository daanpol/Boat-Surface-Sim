import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {Exposure,chooseFormat,candidateFormats,colourTarget} from '../src/cinema.js';

const available=(...names)=>({getExtension:name=>names.includes(name)?{}:null});
const full=available('EXT_color_buffer_float','EXT_float_blend','OES_texture_float_linear');
const camera=()=>{
  const cam=new T.PerspectiveCamera(42,1.77,.035,15000);
  cam.position.set(1,3,14);cam.lookAt(0,0,0);cam.updateMatrixWorld();
  return cam;
};
const input={time:1/60,delta:1/60,blur:1,mode:0,shot:null,cover:0,submerged:false,paused:false,inspect:false};
const projected=(p,m)=>p.clone().applyMatrix4(m);

test('Choose a blendable colour buffer, preferring full float and falling back when needed',()=>{
  const opts=gl=>candidateFormats(gl).map(f=>f.type);
  assert.deepEqual(opts(full),[T.FloatType,T.HalfFloatType,T.UnsignedByteType]);
  const noFilter=available('EXT_color_buffer_float','EXT_float_blend');
  assert.equal(candidateFormats(noFilter)[0].filter,T.NearestFilter);
  assert.deepEqual(opts(available('EXT_color_buffer_float')),[T.HalfFloatType,T.UnsignedByteType]);
  assert.deepEqual(opts(available('EXT_color_buffer_half_float')),[T.HalfFloatType,T.UnsignedByteType]);
  assert.deepEqual(opts(available()),[T.UnsignedByteType]);
});

test('Reject incomplete framebuffers, restore the renderer and dispose all probes',()=>{
  const original={},disposed=[];
  let active=original;
  const gl={...full,FRAMEBUFFER_COMPLETE:1,checkFramebufferStatus:()=>active.texture.type===T.FloatType?0:1};
  const r={getContext:()=>gl,getRenderTarget:()=>active,setRenderTarget:t=>{
    active=t;
    if(t!==original)t.addEventListener('dispose',()=>disposed.push(t.texture.type));
  }};
  assert.equal(chooseFormat(r).type,T.HalfFloatType);
  assert.equal(active,original);
  assert.deepEqual(disposed,[T.FloatType,T.HalfFloatType]);
});

test('Render targets preserve scene linear light and floating-point depth',()=>{
  const target=colourTarget(43,27,candidateFormats(full)[0],true);
  assert.equal(target.texture.type,T.FloatType);
  assert.equal(target.depthTexture.type,T.FloatType);
  assert.equal(target.texture.colorSpace,T.LinearSRGBColorSpace);
  assert.equal(target.texture.minFilter,T.LinearFilter);
  assert.equal(target.samples,0);
  target.dispose();
});

test('A tracking camera cancels rigid hull motion while the water moves across the view',()=>{
  const m=new Exposure(),cam=camera(),pose=new T.Matrix4(),point=new T.Vector3(1,.5,-2);
  assert.equal(m.measure(cam,pose,input),0);
  const old=point.clone().project(cam);
  pose.makeTranslation(.8,0,0);cam.position.x+=.8;cam.updateMatrixWorld();
  assert.ok(m.measure(cam,pose,{...input,time:2/60})>0);
  const current=projected(point,pose).project(cam);
  assert.ok(current.distanceTo(old)<1e-8);
  assert.ok(projected(current,m.boat).distanceTo(old)<1e-8);
  assert.ok(projected(current,m.world).distanceTo(old)>.025);
});

test('A fixed camera captures rotation and translation, with depth-correct vertical wave motion',()=>{
  const m=new Exposure(),cam=camera(),pose=new T.Matrix4();
  m.measure(cam,pose,input);
  pose.makeRotationY(.09).setPosition(.4,.1,.2);
  const x=new T.Vector3(1,.2,-4);
  m.measure(cam,pose,{...input,time:2/60});
  const clip=projected(x,pose).project(cam);
  assert.ok(projected(clip,m.world).distanceTo(clip)<1e-8);
  assert.ok(projected(clip,m.boat).distanceTo(x.clone().project(cam))<1e-8);
  for(const z of [-2,-300]){
    const p=new T.Vector3(.2,.3,z),q=p.clone().project(cam);
    const u=new T.Vector4(q.x,q.y,q.z,1);
    const prior=u.clone().applyMatrix4(m.world).addScaledVector(m.vertical,2*m.worldW.dot(u));
    const expected=p.clone().add(new T.Vector3(0,-2/60,0)).project(cam);
    assert.ok(new T.Vector3(prior.x,prior.y,prior.z).divideScalar(prior.w).distanceTo(expected)<1e-8);
  }
});

test('Shutter time is independent of frame rate. Cuts, resets and inspection never smear',()=>{
  const cam=camera(),pose=new T.Matrix4();
  for(const dt of [1/24,1/30,1/60,1/120]){
    const m=new Exposure();
    m.measure(cam,pose,input);
    assert.ok(Math.abs(m.measure(cam,pose,{...input,delta:dt,time:input.time+dt})*dt-.01)<1e-9);
  }
  for(const reason of [{paused:true},{inspect:true},{delta:.9},{mode:7},{cover:280},
    {shot:{}},{submerged:true},{blur:0},{time:0}]){
    const m=new Exposure();
    m.measure(cam,pose,input);
    assert.equal(m.measure(cam,pose,{...input,time:2/60,...reason}),0);
    m.reset();
    assert.equal(m.measure(cam,pose,input),0);
  }
});
