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

test('Shadow pass preserves HDR format, skips inspection/night and releases replaced caster data',()=>{
  const ray=new RayShadows(),root=new T.Group().add(box()),camera=new T.PerspectiveCamera();
  const sea={conditions:{},uniforms:{eyeDepth:{value:0},sun:{value:new T.Vector3(1,.7,0)},
    keyDir:{value:new T.Vector3(1,.7,0).normalize()},overcast:{value:0}}};
  const input=new T.Texture(),size=new T.Vector2(80,40);
  input.type=T.FloatType;
  const renderer={target:null,render(){},setRenderTarget(t){this.target=t},getRenderTarget(){return this.target}};
  const run=q=>ray.render(renderer,sea,camera,root,input,{},size,q);
  assert.equal(run('off'),input);assert.equal(ray.tree,null);
  assert.equal(run('high').type,T.FloatType);
  assert.equal(renderer.target,null);assert.equal(ray.depthOnly,false);
  let disposed=0;
  ray.tree.map.addEventListener('dispose',()=>disposed++);
  sea.conditions.xray=true;assert.equal(run('medium'),input);
  sea.conditions.xray=false;sea.uniforms.sun.value.y=-.3;
  assert.equal(run('medium'),input);
  sea.uniforms.sun.value.y=.6;
  input.type=T.UnsignedByteType;
  assert.equal(ray.render(renderer,sea,camera,new T.Group(),input,{},size,'medium').type,input.type);
  assert.equal(disposed,1);assert.equal(ray.depthOnly,true);
  ray.dispose();
});

// The blocker is beyond the edge of the camera frustum. A depth-only
// technique would leave the white plane untouched. Exercise the real GPU
// shader on an 8-bit target without installing an optional native GL shim.
test('WebGL traces a true off-camera shadow and follows sun and hull motion',{skip:!process.env.CHROME},async()=>{
  const {chromium}=await import('playwright-core');
  const {build}=await import('esbuild');
  const js=await build({stdin:{resolveDir:process.cwd(),contents:`
    export * as T from 'three';
    export {RayShadows} from './src/ray-shadows.js';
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
      const {T,RayShadows}=KEEL;
      const renderer=new T.WebGLRenderer(),scene=new T.Scene(),size=new T.Vector2(128,128);
      const camera=new T.PerspectiveCamera(30,1,.05,15000);
      camera.position.set(1e6,5,-1e6);camera.up.set(0,0,-1);camera.lookAt(1e6,0,-1e6);
      const water=new T.Mesh(new T.PlaneGeometry(10,10),new T.MeshBasicMaterial());
      const tag={value:1};
      water.material.onBeforeCompile=shader=>{
        shader.uniforms.surfaceTag=tag;
        shader.fragmentShader='uniform float surfaceTag;\n'+shader.fragmentShader.replace(
          '#include <opaque_fragment>','#include <opaque_fragment>\ngl_FragColor.a=surfaceTag;');
      };
      water.rotation.x=-Math.PI*.5;water.position.set(1e6,0,-1e6);
      const boat=new T.Group(),deck=new T.Mesh(new T.BoxGeometry(.78,.2,.6),new T.MeshBasicMaterial());
      deck.castShadow=true;boat.add(deck);boat.position.set(1e6+2,2,-1e6);
      scene.add(water,boat);
      const frame=new T.WebGLRenderTarget(size.x,size.y,{depthTexture:new T.DepthTexture(128,128,T.FloatType)});
      const ray=new RayShadows();
      const direction=new T.Vector3(1,1,0).normalize();
      const sea={conditions:{},uniforms:{sun:{value:direction},keyDir:{value:direction},eyeDepth:{value:0},overcast:{value:0}}};
      function render(quality){
        renderer.setRenderTarget(frame);
        renderer.render(scene,camera);
        renderer.setRenderTarget(null);
        ray.render(renderer,sea,camera,boat,frame.texture,frame.depthTexture,size,quality);
        const pixel=new Uint8Array(4);
        renderer.readRenderTargetPixels(ray.target,64,64,1,1,pixel);
        return pixel[0];
      }
      const medium=render('medium'),high=render('high');
      tag.value=.5;
      const island=render('medium');
      tag.value=.25;
      const waterOff=render('high');
      sea.conditions.waterShadows=true;
      const waterOn=render('high');
      boat.position.z+=1;
      const moved=render('high');
      boat.position.z-=1;
      direction.x*=-1;
      const turned=render('medium');
      // Like a drive leg or nearby palm, this object is outside the static
      // hull tree. It only casts via the visible buffer in this scene.
      direction.set(.25,1,0).normalize();
      const prop=new T.Mesh(new T.BoxGeometry(.14,.20,.25),new T.MeshBasicMaterial());
      prop.position.set(1e6+.225,.83,-1e6);
      scene.add(prop);
      const contact=render('medium');
      sea.conditions.waterShadows=false;
      const noContact=render('medium');
      tag.value=1;
      const hullContact=render('medium');
      prop.visible=false;
      const clear=render('medium');
      ray.dispose();renderer.dispose();
      return {medium,high,island,waterOff,waterOn,moved,turned,contact,noContact,hullContact,clear};
    });
    assert.deepEqual(errors,[]);
    assert.ok(result.medium<190&&result.high<190,JSON.stringify(result));
    assert.equal(result.island,result.medium);
    assert.equal(result.waterOff,result.clear);
    assert.equal(result.waterOn,result.high);
    assert.equal(result.noContact,result.clear);
    assert.equal(result.hullContact,result.contact);
    assert.ok(result.moved>245&&result.turned>245,JSON.stringify(result));
    assert.ok(result.contact<215&&result.clear>245,JSON.stringify(result));
  }finally{await browser.close()}
});
