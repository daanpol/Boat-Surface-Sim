import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {buildShadowTree,RayShadows} from '../src/ray-shadows.js';
import {makeVessel} from '../src/vessel.js';

function box(){
  const m=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial());
  m.castShadow=true;
  return m;
}

test('Shadow triangles respect visible opaque drawing ranges, instances and hull coordinates',()=>{
  const root=new T.Group(),cube=box(),glass=box(),hidden=box(),cutout=box();
  cube.geometry.setDrawRange(3,6);
  hidden.visible=false;glass.material.transparent=true;cutout.material.alphaTest=.5;
  const copies=new T.InstancedMesh(cube.geometry,cube.material,2);
  copies.castShadow=true;
  copies.setMatrixAt(1,new T.Matrix4().makeTranslation(3,0,0));
  const child=new T.Group();
  child.add(copies,glass,hidden,cutout);child.position.z=2;
  root.add(child);root.position.set(1e6,0,-1e6);root.rotation.y=.94;
  const tree=buildShadowTree(root);
  assert.equal(tree.faces,4);
  assert.ok(Math.abs(tree.span-4)<1e-4);
  const a=tree.map.image.data;
  assert.ok(a[2]>=1.5-1e-4&&a[6]<=2.5+1e-4);
  tree.map.dispose();
  copies.count=90000;
  assert.equal(buildShadowTree(root),null,'over-budget instances use depth rays instead of a partial hull');
  root.visible=false;
  assert.equal(buildShadowTree(root),null);
});

test('Aster shadow tree has complete leaf coverage and forward escape addresses',()=>{
  const vessel=makeVessel(),tree=buildShadowTree(vessel.group),a=tree.map.image.data;
  let faces=0;
  function verify(i){
    const j=i*4,skip=a[j+7],count=a[j+3];
    assert.ok(skip>i&&skip<=tree.texels&&count>=0&&count<=4);
    if(count){
      faces+=count;
      assert.equal(skip,i+2+3*count);
      for(let f=0;f<count;f++){
        const start=j+8+12*f;
        for(let vertex=0;vertex<3;vertex++)for(let axis=0;axis<3;axis++){
          const v=a[start+axis]+(vertex?a[start+4*vertex+axis]:0);
          assert.ok(v>=a[j+axis]-1e-5&&v<=a[j+4+axis]+1e-5);
        }
      }
    }else{
      const next=verify(i+2);
      assert.equal(verify(next),skip);
    }
    return skip;
  }
  assert.equal(verify(0),tree.texels);
  assert.equal(faces,tree.faces);assert.ok(faces>1000);
  tree.map.dispose();
});

test('Proxies replace the visible skin in the tree and in the planar mirror',()=>{
  const root=new T.Group(),skin=box(),glass=box(),proxy=box();
  skin.userData.trace=glass.userData.trace=false;glass.material.transparent=true;
  proxy.userData.trace=true;proxy.visible=false;proxy.castShadow=false;
  proxy.geometry=new T.BoxGeometry(4,1,1);
  root.add(skin,glass,proxy);
  const tree=buildShadowTree(root);
  assert.equal(tree.faces,12);assert.equal(tree.proxies,true);
  assert.ok(Math.abs(tree.span-4)<1e-6,'Only the proxy is traced');
  assert.deepEqual([...tree.reflectedMeshes.keys()],[skin],'Glass stays in the mirror');
  tree.map.dispose();
  proxy.removeFromParent();
  assert.equal(buildShadowTree(root),null,'A skin that asks not to be traced is left to the shadow map');
});

test('Sun rays rest at night, under water and in the inspection view, and release replaced casters',()=>{
  const ray=new RayShadows(),root=new T.Group().add(box()),camera=new T.PerspectiveCamera();
  const sea={conditions:{},uniforms:{eyeDepth:{value:0},sun:{value:new T.Vector3(1,.7,0)},
    keyDir:{value:new T.Vector3(1,.7,0).normalize()},overcast:{value:0}}};
  const run=q=>ray.prepare(sea,camera,root,q);
  assert.equal(run('off'),0);assert.equal(ray.tree,null);
  assert.equal(run('high'),1);assert.equal(ray.depthOnly,false);
  assert.equal(ray.uniforms.nodeEnd.value,ray.tree.texels);
  let disposed=0;
  ray.tree.map.addEventListener('dispose',()=>disposed++);
  sea.conditions.xray=true;assert.equal(run('medium'),0);
  sea.conditions.xray=false;sea.uniforms.sun.value.y=-.3;
  assert.equal(run('medium'),0);
  sea.uniforms.sun.value.y=.6;sea.uniforms.eyeDepth.value=1;
  assert.equal(run('medium'),0);
  sea.uniforms.eyeDepth.value=0;sea.uniforms.overcast.value=1;
  assert.ok(run('medium')<.2,'A closed layer has no beam to block');
  assert.ok(ray.prepare(sea,camera,new T.Group(),'high')<.2);
  assert.equal(disposed,1);assert.equal(ray.depthOnly,true);
  // Medium leaves a detailed hull to the shadow map, High traces it.
  sea.uniforms.overcast.value=0;
  const detailed=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshStandardMaterial(),900);
  detailed.castShadow=true;
  assert.equal(ray.prepare(sea,camera,detailed,'medium'),1);
  assert.equal(ray.uniforms.nodeEnd.value,0);assert.equal(ray.depthOnly,false);
  ray.prepare(sea,camera,detailed,'high');assert.ok(ray.uniforms.nodeEnd.value>0);
  ray.dispose();
});

// The blocker is beyond the edge of the camera frustum. A depth-only
// technique would leave the white plane untouched. Exercise the real GPU
// shaders on an 8-bit target without installing an optional native GL shim.
test('WebGL dims solid pixels by a true off-camera shadow and follows sun and hull',{skip:!process.env.CHROME},async()=>{
  const {chromium}=await import('playwright-core');
  const {build}=await import('esbuild');
  const js=await build({stdin:{resolveDir:process.cwd(),contents:`
    export * as T from 'three';
    export {RayShadows} from './src/ray-shadows.js';
    export {SolidLight} from './src/solid-light.js';
    export {colourTarget,copyTarget} from './src/targets.js';
  `},bundle:true,format:'iife',globalName:'KEEL',write:false});
  const browser=await chromium.launch({executablePath:process.env.CHROME,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    await page.addScriptTag({content:js.outputFiles[0].text});
    const result=await page.evaluate(()=>{
      const {T,RayShadows,SolidLight,colourTarget,copyTarget}=KEEL,out={};
      for(const reversed of [false,true]){
      const renderer=new T.WebGLRenderer({reversedDepthBuffer:reversed}),scene=new T.Scene();
      const camera=new T.PerspectiveCamera(30,1,.05,15000);
      camera.position.set(1e4,5,-1e4);camera.up.set(0,0,-1);camera.lookAt(1e4,0,-1e4);
      const floor=new T.Mesh(new T.PlaneGeometry(10,10),new T.MeshBasicMaterial());
      const tag={value:.505+.035};
      floor.material.onBeforeCompile=shader=>{
        shader.uniforms.surfaceTag=tag;
        shader.fragmentShader='uniform float surfaceTag;\n'+shader.fragmentShader.replace(
          '#include <opaque_fragment>','#include <opaque_fragment>\ngl_FragColor.a=surfaceTag;');
      };
      floor.rotation.x=-Math.PI*.5;floor.position.set(1e4,0,-1e4);
      const boat=new T.Group(),deck=new T.Mesh(new T.BoxGeometry(.78,.2,.6),new T.MeshBasicMaterial());
      deck.castShadow=true;boat.add(deck);boat.position.set(1e4+2,2,-1e4);
      scene.add(floor,boat);
      const format={type:T.HalfFloatType,filter:T.LinearFilter};
      const frame=colourTarget(128,128,format,true),copy=colourTarget(128,128,format,true);
      const ray=new RayShadows(),solid=new SolidLight(ray);
      const direction=new T.Vector3(1,1,0).normalize();
      const sea={conditions:{},uniforms:{sun:{value:direction},keyDir:{value:direction},eyeDepth:{value:0},overcast:{value:0}}};
      function render(quality,ambient=0){
        renderer.setRenderTarget(frame);
        renderer.render(scene,camera);
        const rays=ray.prepare(sea,camera,boat,quality);
        copyTarget(renderer,frame,copy);
        renderer.setRenderTarget(frame);
        solid.render(renderer,camera,copy,frame,{ambient,rays,turn:0,planes:ray.uniforms.planes.value});
        renderer.setRenderTarget(null);
        // The march starts at another phase in each pixel: take a small patch.
        const n=6,pixels=new Uint16Array(4*n*n);
        renderer.readRenderTargetPixels(frame,62,62,n,n,pixels);
        const mean=k=>{let sum=0;for(let i=0;i<n*n;i++)sum+=T.DataUtils.fromHalfFloat(pixels[4*i+k]);return +(sum/(n*n)).toFixed(3)};
        return [mean(0),mean(3)];
      }
      const r=out[reversed?'reversed':'standard']={off:render('off'),medium:render('medium'),high:render('high')};
      tag.value=.505;r.shade=render('high');tag.value=.54;
      boat.position.z+=1;r.moved=render('high');boat.position.z-=1;
      direction.x*=-1;r.turned=render('medium');
      // Like a drive leg or a nearby palm, this object is outside the hull
      // tree. It only casts through the visible buffer.
      direction.set(.25,1,0).normalize();
      const prop=new T.Mesh(new T.BoxGeometry(.14,.20,.25),new T.MeshBasicMaterial());
      prop.position.set(1e4+.225,.83,-1e4);
      scene.add(prop);
      r.contact=render('medium');
      prop.visible=false;r.clear=render('medium');
      // A tight corner loses sky light, not sunlight.
      const wall=new T.Mesh(new T.BoxGeometry(.4,1.6,4),new T.MeshBasicMaterial());
      wall.position.set(1e4-.28,.8,-1e4);scene.add(wall);
      tag.value=.505;r.corner=render('off',1);tag.value=.54;r.sunny=render('off',1);
      ray.dispose();solid.dispose();renderer.dispose();
      }
      return out;
    });
    assert.deepEqual(errors,[]);
    for(const [name,r] of Object.entries(result)){
      const text=name+' '+JSON.stringify(r);
      assert.deepEqual(r.off,[1,.54],text);
      assert.ok(r.medium[0]<.2&&r.high[0]<.2,text);
      assert.equal(r.medium[1],.54,'The tag survives '+text);
      assert.equal(r.shade[0],1,'Without direct light there is nothing to block '+text);
      assert.ok(r.moved[0]>.97&&r.turned[0]>.97&&r.clear[0]>.97,text);
      assert.ok(r.contact[0]<.9,text);
      assert.ok(r.corner[0]<.93&&r.sunny[0]>.99,text);
    }
  }finally{await browser.close()}
});
