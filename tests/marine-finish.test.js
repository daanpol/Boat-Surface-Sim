import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {yard} from '../src/vessel.js';
import {yardMaterial} from '../src/marine-finish.js';

const finishes=['paint','mahogany','teak','carbon','glass','chrome','alloy','rubber','leather'];

test('Marine finishes retain batched geometry, colour and glass flags without a DOM or texture maps',()=>{
  const group=new T.Group(),f=yard(group);
  for(const kind of finishes){
    const glass=kind==='glass';
    const m=f.finish(0x6480af,.28,.18,{surface:kind,transparent:glass,opacity:glass?.56:1});
    assert.ok(m.isMeshStandardMaterial);
    assert.equal(m.color.getHex(),0x6480af);
    assert.equal(m.userData.surface,kind);
    assert.ok(glass?m.opacity>0&&m.opacity<.5:m.opacity===1);
    assert.ok(m.roughness>=.28&&m.roughness<=.6);
    assert.ok(m.metalness===.18||['chrome','alloy'].includes(kind)||glass);
    assert.equal(m.map,null);
    assert.equal(m.normalMap,null);
    assert.equal(m.clearcoat>0,['paint','mahogany','carbon'].includes(kind));
    for(let i=0;i<2;i++)f.box(m,[i,0,0],[.1,.1,.1]);
  }
  f.build();
  assert.equal(group.children.length,finishes.length);
  for(const mesh of group.children){
    assert.equal(mesh.geometry.attributes.position.count,2*12*3);
    assert.equal(mesh.castShadow,mesh.material.userData.surface!=='glass');
    assert.equal(mesh.geometry.attributes.uv,undefined);
    mesh.material.dispose();mesh.geometry.dispose();
  }
  const plain=yardMaterial(0xffffff,.5,.5);
  assert.equal(plain.onBeforeCompile,T.Material.prototype.onBeforeCompile);
  assert.throws(()=>yardMaterial(0xffffff,.5,.5,{surface:'unknown'}),RangeError);
  plain.dispose();
});

test('All finishes share one shader source, only their numbers differ',()=>{
  const panels=finishes.filter(s=>s!=='glass').map(surface=>{
    const m=yardMaterial(0x808080,.3,.1,{surface});
    const shader={...T.ShaderLib.physical,uniforms:{}};
    m.onBeforeCompile(shader);
    m.dispose();
    return {shader,key:m.customProgramCacheKey()};
  });
  assert.equal(new Set(panels.map(p=>p.key)).size,1);
  assert.equal(new Set(panels.map(p=>p.shader.fragmentShader)).size,1);
  // The hull lighting hooks into these chunks afterwards.
  for(const chunk of ['lights_fragment_maps','aomap_fragment','opaque_fragment'])assert.ok(panels[0].shader.fragmentShader.includes('#include <'+chunk+'>'),chunk);
  assert.ok(panels[0].shader.vertexShader.includes('#include <project_vertex>'));
  assert.equal(new Set(panels.map(p=>JSON.stringify(p.shader.uniforms.keelDetail.value))).size,panels.length-1);
});

test('Wood and twill render on UV-free panels, retain object coordinates and fade in the distance',
  {skip:!process.env.CHROME},async t=>{
  const {chromium}=await import('playwright-core');
  const {build}=await import('esbuild');
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
    export * as T from 'three';
    export {yardMaterial} from './src/marine-finish.js';
    export {HullLighting} from './src/illumination.js';
  `},bundle:true,format:'iife',globalName:'KEEL',write:false});
  const browser=await chromium.launch({executablePath:process.env.CHROME,
    args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  t.after(()=>browser.close());
  const page=await browser.newPage(),errors=[];
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const stats=await page.evaluate(()=>{
    const {T,yardMaterial,HullLighting}=window.KEEL;
    const renderer=new T.WebGLRenderer(),size=132;
    renderer.setSize(size,size);
    const gl=renderer.getContext();
    const scene=new T.Scene(),group=new T.Group();
    scene.add(group,new T.HemisphereLight(0xebf7ff,0xa9bbc0,1.6));
    const camera=new T.OrthographicCamera(-1,1,1,-1,.01,100);
    camera.up.set(0,0,-1);
    const wood=yardMaterial(0x92623f,.23,.09,{surface:'mahogany'});
    const carbon=yardMaterial(0x333333,.26,.18,{surface:'carbon'});
    const panel=new T.Mesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),wood);
    panel.geometry.deleteAttribute('uv');
    group.add(panel);
    function frame(m,width,shift=0){
      camera.position.set(shift,10,0);camera.lookAt(shift,0,0);
      camera.zoom=2/width;camera.updateProjectionMatrix();
      group.position.x=shift;
      panel.material=m;panel.geometry.dispose();
      panel.geometry=new T.PlaneGeometry(width,width).rotateX(-Math.PI/2);
      panel.geometry.deleteAttribute('uv');
      renderer.render(scene,camera);
      const data=new Uint8Array(size*size*4);
      gl.readPixels(0,0,size,size,gl.RGBA,gl.UNSIGNED_BYTE,data);
      let along=0,across=0;
      for(let y=1;y<size-1;y++)for(let x=1;x<size-1;x++){
        const i=4*(x+y*size);
        along+=Math.abs(data[i]-data[i-4*size]);
        across+=Math.abs(data[i]-data[i-4]);
      }
      return {along,across};
    }
    const near=frame(wood,.12),far=frame(wood,10),twill=frame(carbon,.12);
    const offset=frame(wood,.12,2);
    // Launching a boat from the chooser chains voxel lighting onto its
    // existing finishes. Preserve both shader hooks and the metre scale.
    const u={};
    for(const key of ['day','time','mirrorLevel'])u[key]={value:1};
    for(const key of ['keyRGB','keyDir','seaTint','spectrumGain'])u[key]={value:new T.Vector3(0,1,0)};
    u.windDir={value:new T.Vector2(1,0)};
    u.swellMap={value:null};
    const lighting=new HullLighting({uniforms:u});
    lighting.install(group);lighting.update({wave:0,wind:0,ao:0,gi:0});
    const lit=frame(wood,.12,2);
    lighting.dispose();
    return {near,far,twill,offset,lit,error:gl.getError()};
  });
  assert.deepEqual(errors,[]);
  assert.equal(stats.error,0);
  assert.ok(stats.near.across>5000&&stats.near.across>stats.near.along*2);
  assert.ok(stats.twill.across>5000&&stats.twill.along>5000);
  assert.ok(stats.far.across<stats.near.across*.05);
  assert.ok(Math.abs(stats.offset.across/stats.near.across-1)<.01);
  assert.deepEqual(stats.offset,stats.lit);
});
