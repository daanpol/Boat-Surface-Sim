import test from 'node:test';
import assert from 'node:assert/strict';
import {breakerMaterial} from '../src/breaker-light.js';

test('Breaking sheets reuse live water controls and write the opaque scene depth',()=>{
  const sea={time:{value:1}},material=breakerMaterial(sea);
  assert.equal(material.uniforms,sea);
  assert.ok(material.depthWrite&&!material.transparent&&!material.toneMapped);
  material.dispose();
});

if(process.env.CHROME)test('The lip aerates on impact, responds to foam and light controls, and retains the water tag',async t=>{
  const {chromium}=await import('playwright-core');
  const {build}=await import('esbuild');
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
    export * as T from 'three';
    export {Ocean} from './src/ocean.js';
    export {breakerMaterial} from './src/breaker-light.js';
  `},bundle:true,format:'iife',globalName:'surf',write:false});
  const browser=await chromium.launch({executablePath:process.env.CHROME,
    args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  t.after(()=>browser.close());
  const page=await browser.newPage(),errors=[];
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const result=await page.evaluate(()=>{
    const {T,Ocean,breakerMaterial}=window.surf;
    const sea=new Ocean(new T.Scene()),u=sea.uniforms;
    const renderer=new T.WebGLRenderer({alpha:true}),size=64;
    const target=new T.WebGLRenderTarget(size,size);
    renderer.setRenderTarget(target);
    const camera=new T.OrthographicCamera(-1,1,1,-1,.1,10);
    camera.position.z=3;
    const geo=new T.PlaneGeometry(2,2);
    const data=new T.BufferAttribute(new Float32Array(16),4);
    geo.setAttribute('rollData',data);
    for(let i=0;i<4;i++)geo.attributes.uv.setX(i,geo.attributes.position.getX(i));
    const sheet=new T.Mesh(geo,breakerMaterial(u));
    sea.set({seabed:'deep',waterColor:'atlantic',clear:true,wind:10,wave:1});
    sea.spectral.update(0);
    function frame(phase,whitecaps=1,foamOpacity=1,hour=14,xray=false){
      sea.set({whitecaps,foamOpacity,hour,xray});
      sea.air.update(u.sun.value.y,1);
      for(let i=0;i<4;i++)data.setXYZW(i,1,phase,.35,.23);
      data.needsUpdate=true;
      renderer.render(sheet,camera);
      const rgba=new Uint8Array(size*size*4);
      renderer.readRenderTargetPixels(target,0,0,size,size,rgba);
      let foot=0,lip=0,bad=0;
      for(let i=0;i<rgba.length;i+=4){
        if(rgba[i+3]!== (xray?0:64))bad++;
        if(i<rgba.length*.25)foot+=rgba[i];
        if(i>=rgba.length*.75)lip+=rgba[i];
      }
      return {foot,lip,bad};
    }
    const crash=frame(1),off=frame(1,0),hidden=frame(1,1,0);
    return {crash,off,hidden,growing:frame(.1),night:frame(1,1,1,23),paused:frame(1),xray:frame(1,1,1,14,true)};
  });
  assert.deepEqual(errors,[]);
  for(const frame of Object.values(result))assert.equal(frame.bad,0);
  assert.deepEqual(result.crash,result.paused);
  assert.deepEqual(result.off,result.hidden);
  for(const state of ['off','growing','night'])assert.ok(result.crash.lip>2*result[state].lip,state);
  assert.ok(result.crash.lip>2*result.crash.foot);
});
