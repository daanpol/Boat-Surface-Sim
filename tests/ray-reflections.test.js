import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {RayShadows,buildShadowTree} from '../src/ray-shadows.js';
import {prepareReflections,renderPlanar} from '../src/ray-reflections.js';

test('Hull triangle texels carry linear material, instance and averaged vertex colours',()=>{
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,0, 0,1,0, 0,0,1],3));
  geometry.setAttribute('color',new T.Float32BufferAttribute([1,0,0, 0,1,0, 0,0,1],3));
  const paint=new T.MeshStandardMaterial({color:new T.Color(.75,.375,.5),vertexColors:true});
  const hull=new T.InstancedMesh(geometry,paint,2);
  hull.castShadow=true;
  hull.setColorAt(0,new T.Color(.5,1,0));hull.setColorAt(1,new T.Color(0,.5,.75));
  const tree=buildShadowTree(hull),t=tree.map.image.data;
  assert.deepEqual([t[11],t[15],t[19]],[.125,.125,0]);
  assert.deepEqual([t[23],t[27],t[31]],[0,.0625,.125]);
  tree.map.dispose();
});

test('Planar capture excludes only traced groups and restores refraction, even after errors',()=>{
  const sea={conditions:{waterReflections:'medium'},water:{material:new T.ShaderMaterial()}};
  const shadows=new RayShadows(),root=new T.Group();
  const paint=new T.MeshStandardMaterial(),glass=new T.MeshStandardMaterial({transparent:true});
  const parts=[paint,glass];
  const body=new T.Mesh(new T.BoxGeometry(),paint),cabin=new T.Mesh(new T.BoxGeometry(),parts);
  body.castShadow=cabin.castShadow=true;
  body.layers.enable(2);
  body.add(cabin);
  root.add(body);
  prepareReflections(sea,root,shadows);
  const u=sea.water.material.uniforms,tree=shadows.tree;
  assert.equal(u.hullNodes.value,tree.map);
  assert.equal(u.hullRayCount.value,1);
  assert.throws(()=>renderPlanar(root,{render(){
    assert.equal(body.layers.mask,0);
    assert.deepEqual(cabin.material,[null,glass]);
    throw Error('capture aborted');
  }},null,sea.planarParts),/capture aborted/);
  assert.equal(body.layers.mask,5);assert.equal(cabin.material,parts);
  const camera=new T.PerspectiveCamera(),still={conditions:sea.conditions,uniforms:{}};
  shadows.prepare(still,camera,root,'off');
  assert.equal(shadows.tree,tree,'Disabling sun tracing must not destroy the reflection tree');
  sea.conditions.waterReflections='high';
  prepareReflections(sea,root,shadows);
  assert.equal(u.hullRayCount.value,3);assert.equal(shadows.tree,tree);
  sea.conditions.waterReflections='off';
  prepareReflections(sea,root,shadows);
  assert.equal(u.hullNodes.value,null);assert.equal(sea.planarParts,null);
  assert.equal(sea.water.material.defines.KEEL_WATER_RAYS,undefined);
  shadows.prepare(still,camera,root,'off');
  assert.equal(shadows.tree,null);
  // A detailed hull is mirrored at Medium and traced at High.
  const detailed=new T.InstancedMesh(body.geometry,paint,900);
  detailed.castShadow=true;
  sea.conditions.waterReflections='medium';prepareReflections(sea,detailed,shadows);
  assert.equal(sea.planarParts,null);assert.equal(sea.water.material.defines.KEEL_WATER_RAYS,undefined);
  sea.conditions.waterReflections='high';prepareReflections(sea,detailed,shadows);
  assert.equal(u.hullNodes.value,shadows.tree.map);
  sea.conditions.waterReflections='medium';
  const big=new T.InstancedMesh(body.geometry,paint,14000);
  big.castShadow=true;
  prepareReflections(sea,big,shadows);
  assert.equal(shadows.depthOnly,true);
  assert.equal(sea.planarParts,null);
  assert.equal(sea.water.material.defines.KEEL_WATER_RAYS,undefined);
  shadows.dispose();
});

test('WebGL reflects the nearest offscreen hull face above and below water',{skip:!process.env.CHROME},async()=>{
  const {chromium}=await import('playwright-core');
  const {build}=await import('esbuild');
  const js=await build({stdin:{resolveDir:process.cwd(),contents:`
    export * as T from 'three';
    export {RayShadows} from './src/ray-shadows.js';
    export {prepareReflections,hullReflectionGLSL} from './src/ray-reflections.js';
  `},bundle:true,format:'iife',globalName:'KEEL',write:false});
  const browser=await chromium.launch({executablePath:process.env.CHROME,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    await page.addScriptTag({content:js.outputFiles[0].text});
    const result=await page.evaluate(()=>{
      const {T,RayShadows,prepareReflections,hullReflectionGLSL}=KEEL;
      const renderer=new T.WebGLRenderer(),scene=new T.Scene(),camera=new T.PerspectiveCamera(12,1,.05,30);
      const frame=new T.WebGLRenderTarget(65,65);
      renderer.setRenderTarget(frame);
      const U=(...v)=>({value:new T.Vector3(...v)});
      const mat=new T.ShaderMaterial({side:T.DoubleSide,
        uniforms:{airSun:U(3,3,3),airSky:U(1,1,1),airBody:U(.05,.05,.05)},
        vertexShader:`
          varying vec3 point;
          void main(){
            point=(modelMatrix*vec4(position,1.)).xyz;
            gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
          }`,
        fragmentShader:`
          varying vec3 point;
          const vec3 keyDir=vec3(1.,0.,0.), extinction=vec3(.01);
          ${hullReflectionGLSL}
          void main(){
            vec3 ray=reflect(normalize(point-cameraPosition),vec3(0.,1.,0.));
            vec4 hit=vec4(0.);
            #ifdef KEEL_WATER_RAYS
              hit=reflectHull(point,ray,.012,cameraPosition.y<0.);
            #endif
            gl_FragColor=vec4(hit.rgb+vec3(0.,0.,1.-hit.a),1.);
          }`
      });
      const sea={water:new T.Mesh(new T.PlaneGeometry(8,8),mat),conditions:{}};
      sea.water.rotation.x=-Math.PI*.5;
      const root=new T.Group(),shadows=new RayShadows();
      // The tree visits the green box first. From the positive X side,
      // both boxes are entirely outside the direct camera frustum.
      for(const [x,colour] of [[-4,0x00ff00],[-2,0xff0000]]){
        const part=new T.Mesh(new T.BoxGeometry(.4,.4,.4),new T.MeshBasicMaterial({color:colour}));
        part.castShadow=true;
        part.position.set(x,-.5*x,0);
        root.add(part);
      }
      scene.add(sea.water,root);
      function render(quality,submerged=false){
        camera.position.set(4,submerged?-2:2,0);
        camera.lookAt(0,0,0);
        sea.conditions.waterReflections=quality;
        prepareReflections(sea,root,shadows);
        renderer.render(scene,camera);
        const pixel=new Uint8Array(4);
        renderer.readRenderTargetPixels(frame,32,32,1,1,pixel);
        return Array.from(pixel);
      }
      const off=render('off'),one=render('medium'),three=render('high');
      root.position.z=.211;
      const edge=render('medium'),softEdge=render('high');
      root.position.set(-6,3,0);root.rotation.z=Math.PI;
      const reversed=render('medium');
      root.position.set(0,0,0);root.rotation.set(Math.PI,0,0);
      const below=render('high',true);
      root.position.z=1;
      const miss=render('medium',true);
      frame.dispose();shadows.dispose();renderer.dispose();
      return {off,one,three,edge,softEdge,reversed,below,miss};
    });
    assert.deepEqual(errors,[]);
    assert.deepEqual(result.off,[0,0,255,255]);
    assert.deepEqual(result.miss,result.off);
    assert.deepEqual(result.edge,result.off);
    assert.ok(result.softEdge[0]>50&&result.softEdge[2]===170,'Only one of the three rays hits the edge');
    for(const c of [result.one,result.three,result.below])
      assert.ok(c[0]>55&&c[1]===0&&c[2]<12,JSON.stringify(result));
    const [red,green,blue]=result.reversed;
    assert.ok(green>220&&red===0&&blue===0,JSON.stringify(result));
  }finally{await browser.close()}
});
