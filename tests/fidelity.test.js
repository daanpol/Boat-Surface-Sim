import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {NoColorSpace} from 'three';
import {FidelityFX} from '../src/fidelity.js';

test('FSR uses an independent full-size sharpening pass and restores the active target',t=>{
  const fx=new FidelityFX(),previous={},input={},calls=[];
  t.after(()=>fx.dispose());
  let bound=previous;
  const renderer={
    getRenderTarget:()=>bound,
    setRenderTarget:value=>{bound=value},
    render:mesh=>calls.push([mesh.material.uniforms.sourceMap.value,bound.texture])
  };
  const result=fx.resolve(renderer,input,257,163,.45);
  assert.equal(bound,previous);
  assert.equal(calls.length,2);
  assert.equal(calls[0][0],input);
  assert.equal(calls[1][0],calls[0][1]);
  assert.equal(result,calls[1][1]);
  assert.notEqual(result,calls[1][0]);
  assert.equal(result.colorSpace,NoColorSpace);
  assert.deepEqual([result.image.width,result.image.height],[257,163]);
  calls.length=0;
  const resized=fx.resolve(renderer,input,516,351,0);
  assert.equal(calls.length,1);
  assert.equal(resized,calls[0][1]);
  assert.deepEqual([resized.image.width,resized.image.height],[516,351]);
  renderer.render=()=>{throw Error('test failure')};
  assert.throws(()=>fx.resolve(renderer,input,8,7),/test failure/);
  assert.equal(bound,previous);
});

test('WebGL FSR preserves uniform colours, bounds diagonal edges and restores local contrast',
  {skip:!process.env.CHROME},async t=>{
    const {chromium}=await import('playwright-core');
    const browser=await chromium.launch({executablePath:process.env.CHROME,
      args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    t.after(()=>browser.close());
    const page=await browser.newPage(),errors=[];
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    // Load only the module under test and the installed Three.js distribution.
    const modules={
      '/fidelity.js':'../src/fidelity.js',
      '/three.module.js':'../node_modules/three/build/three.module.js',
      '/three.core.js':'../node_modules/three/build/three.core.js'
    };
    await page.route('http://keel.test/**',route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/')return route.fulfill({contentType:'text/html',
        body:'<script type="importmap">{"imports":{"three":"/three.module.js"}}</script>'});
      if(!modules[path])return route.fulfill({status:204});
      return route.fulfill({contentType:'text/javascript',path:fileURLToPath(new URL(modules[path],import.meta.url))});
    });
    await page.goto('http://keel.test/');
    const output=await page.evaluate(async()=>{
      const T=await import('/three.module.js'),{FidelityFX}=await import('/fidelity.js');
      const renderer=new T.WebGLRenderer(),fx=new FidelityFX();
      const bytes=new Uint8Array(8*7*4);
      const input=new T.DataTexture(bytes,8,7);
      function resolve(amount){
        const texture=fx.resolve(renderer,input,13,11,amount);
        const out=new Uint8Array(13*11*4);
        renderer.readRenderTargetPixels(texture.renderTarget,0,0,13,11,out);
        return out;
      }
      for(let i=0;i<56;i++)bytes.set([0,151,255,255],i*4);
      input.needsUpdate=true;
      const uniform=resolve(1);
      for(let y=0;y<7;y++)for(let x=0;x<8;x++){
        const value=x>y?185:63;
        bytes.set([value,value,value,255],4*(8*y+x));
      }
      input.needsUpdate=true;
      const edge=resolve(0),sharp=resolve(1),glError=renderer.getContext().getError();
      input.dispose();fx.dispose();renderer.dispose();
      const red=a=>Array.from(a.filter((_,k)=>k%4===0));
      return {uniform:[...uniform],edge:red(edge),sharp:red(sharp),glError};
    });
    const {uniform,edge,sharp,glError}=output;
    assert.deepEqual(errors,[]);
    assert.equal(glError,0);
    assert.ok(uniform.every((v,i)=>v===[0,151,255,255][i%4]));
    assert.equal(Math.min(...edge),63);
    assert.equal(Math.max(...edge),185);
    // At output y=2 a bilinear blend would leave partial coverage at
    // x=2 and x=4. The directional kernel reconstructs a single transition.
    const row=2*13;
    assert.ok(edge[row+2]<=64&&edge[row+4]>=184);
    assert.ok(Math.abs(edge[row+3]-132)<=2);
    assert.equal(edge[12],185);
    assert.equal(edge[130],63);
    assert.ok(sharp[row+2]<edge[row+2]-20&&sharp[row+4]>edge[row+4]+20);
    assert.equal(sharp[row+8],185);
  });
