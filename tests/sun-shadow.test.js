import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {SunShadows,packWindow,lightExtent,casterBounds} from '../src/sun-shadow.js';
import {tags,tagSurface,mainView} from '../src/surface-tag.js';
import {depthPlanes} from '../src/scene-depth.js';

const caster=(w,h,d)=>{const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial());m.castShadow=true;return m};
function world(){
  const scene=new T.Scene(),boat=new T.Group(),sun=new T.DirectionalLight();
  boat.add(caster(2.6,1.4,12));
  scene.add(sun,sun.target,boat);
  return {scene,boat,sun};
}

test('The helm window survives its trip through one float of the light',()=>{
  for(const [x,y] of [[0,0],[1,1],[.123,.877],[.5,.0004883]]){
    const code=Math.fround(packWindow(x,y))-16;
    assert.ok(Math.abs(code%2048/2047-x)<3e-4&&Math.abs(Math.floor(code/2048)/2047-y)<3e-4);
  }
});

test('Shadow bounds follow every caster in boat coordinates and ignore the rest',()=>{
  const {boat}=world(),flag=caster(.1,3,.1),glass=new T.Mesh(new T.BoxGeometry(50,50,50));
  flag.position.set(0,2,4);boat.add(flag,glass);
  boat.position.set(900,0,-4000);boat.rotation.y=1.1;
  const box=casterBounds(boat);
  assert.ok(box.min.distanceTo(new T.Vector3(-1.3,-.7,-6))<1e-3&&box.max.distanceTo(new T.Vector3(1.3,3.5,6))<1e-3);
  assert.ok(!casterBounds(new T.Group()).isEmpty(),'An empty boat still gets a usable box');
});

test('The boat map is aligned with the heading, holds its texel size in a turn and contains the hull',()=>{
  const {scene,boat,sun}=world(),shadows=new SunShadows(scene,sun,null),direction=new T.Vector3(.5,.6,.3).normalize();
  const camera=new T.PerspectiveCamera();
  const sizes=new Set();
  for(let i=0;i<24;i++){
    boat.position.set(40*i,.3*Math.sin(i),-60*i);boat.rotation.set(.04*Math.sin(i),0,.05*Math.cos(i));
    boat.updateMatrixWorld(true);
    shadows.fit({boat,root:boat,direction,camera});
    sizes.add(shadows.w+'/'+shadows.h);
    scene.updateMatrixWorld(true);
    sun.shadow.updateMatrices(sun,0);shadows.restore();
    for(let k=0;k<8;k++){
      const p=new T.Vector3(k&1?1.3:-1.3,k&2?.7:-.7,k&4?6:-6).applyMatrix4(boat.matrixWorld).applyMatrix4(sun.shadow.matrix);
      assert.ok([p.x,p.y,p.z].every(v=>v>0&&v<1),'corner '+p.toArray());
    }
  }
  assert.ok(sizes.size<=3,'The extent changes in steps, not every frame: '+[...sizes]);
  shadows.dispose();
});

test('The helm window adds a second view only while the close cockpit is visible',()=>{
  const {scene,boat,sun}=world(),shadows=new SunShadows(scene,sun,null),direction=new T.Vector3(.3,.8,.2).normalize();
  boat.updateMatrixWorld(true);
  const camera=new T.PerspectiveCamera();
  shadows.fit({boat,root:boat,direction,camera,helm:[.4,1.5,1]});
  assert.equal(sun.shadow.getViewportCount(),2);
  const code=sun.shadow.radius-16,zoom=sun.shadow.intensity-16;
  const centre=[code%2048/2047,Math.floor(code/2048)/2047],scale=[zoom%2048*32/2047,Math.floor(zoom/2048)*32/2047];
  scene.updateMatrixWorld(true);sun.shadow.updateMatrices(sun,0);
  const wheel=new T.Vector3(.4,1.05,.6).applyMatrix4(boat.matrixWorld).applyMatrix4(sun.shadow.matrix);
  const near=[(wheel.x-centre[0])*scale[0]+.5,(wheel.y-centre[1])*scale[1]+.5];
  assert.ok(near.every(v=>v>.1&&v<.9),'The wheel lies inside the window '+near);
  const whole=sun.shadow.matrix.clone();
  sun.shadow.updateMatrices(sun,1);
  assert.deepEqual(sun.shadow.matrix,whole,'Materials keep the matrix of the whole boat');
  shadows.restore();
  shadows.fit({boat,root:boat,direction,camera,helm:null});
  assert.equal(sun.shadow.getViewportCount(),1);assert.equal(sun.shadow.intensity,1);
  shadows.dispose();
});

test('The coast map is drawn again only after a real move, and hides the boat from itself',()=>{
  const {scene,boat,sun}=world(),shadows=new SunShadows(scene,sun,null),camera=new T.PerspectiveCamera();
  const tree=caster(1,9,1),direction=new T.Vector3(.5,.5,.1).normalize();
  scene.add(tree);
  shadows.fit({boat,root:boat,direction,camera});
  assert.equal(shadows.fitCoast(camera,direction,false),false);assert.equal(shadows.coast.shadow.intensity,0);
  assert.equal(shadows.fitCoast(camera,direction,true),true);
  assert.equal(shadows.coast.shadow.needsUpdate,true);
  camera.position.x+=30;assert.equal(shadows.fitCoast(camera,direction,true),false);
  camera.position.x+=400;assert.equal(shadows.fitCoast(camera,direction,true),true);
  direction.set(.5,.52,.1).normalize();assert.equal(shadows.fitCoast(camera,direction,true),true,'The sun has moved');
  scene.updateMatrixWorld(true);
  shadows.coast.shadow.updateMatrices(shadows.coast);
  assert.equal(boat.visible,false);assert.equal(tree.visible,true);
  sun.shadow.updateMatrices(sun,0);
  assert.equal(boat.visible,true);assert.equal(tree.visible,false);
  shadows.restore();assert.ok(boat.visible&&tree.visible);
  shadows.dispose();
});

test('A surface carries one tag, only in the main view, with its share of direct light when lit',()=>{
  const shader=()=>({uniforms:{},fragmentShader:'void main(){\n#include <opaque_fragment>\n}'});
  const hull=tagSurface(new T.MeshStandardMaterial(),tags.hull),s=shader();
  hull.onBeforeCompile(s);
  assert.equal(s.uniforms.mainView,mainView);assert.match(s.fragmentShader,/gl_FragColor\.a=0\.800\+0\.190\*straightShare/);
  const screen=tagSurface(new T.MeshBasicMaterial(),tags.live),b=shader();
  screen.onBeforeCompile(b);assert.match(b.fragmentShader,/gl_FragColor\.a=0\.750;/);
  assert.equal(tagSurface(hull,tags.hull),hull);
  assert.throws(()=>tagSurface(hull,tags.land),/already tagged/);
  assert.notEqual(hull.customProgramCacheKey(),new T.MeshStandardMaterial().customProgramCacheKey());
});

test('Both depth conventions share one formula for the distance',()=>{
  const v=new T.Vector2();
  for(const reversed of [false,true]){
    const camera=new T.PerspectiveCamera(40,1.6,.05,200000);
    camera._reversedDepth=reversed;camera.updateProjectionMatrix();depthPlanes(camera,v);
    for(const distance of [.06,3,900,90000]){
      const p=new T.Vector4(0,0,-distance,1).applyMatrix4(camera.projectionMatrix),ndc=p.z/p.w;
      const near=reversed?ndc:.5-.5*ndc;
      assert.ok(Math.abs(v.x/(near+v.y)/distance-1)<1e-6);
    }
  }
});
