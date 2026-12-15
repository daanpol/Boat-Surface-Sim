import test from 'node:test';
import assert from 'node:assert/strict';
import {Color,NoColorSpace} from 'three';
import {SpatialAA} from '../src/spatial-aa.js';

test('Spatial AA bypasses other modes and restores the active target even on a failed draw',()=>{
  const aa=new SpatialAA(),texture={},original={},clear=new Color(0x125697);
  let bound=original;
  const renderer={
    autoClear:true,getClearColor:c=>c.copy(clear),getClearAlpha:()=>1,
    getRenderTarget:()=>bound,getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
    setRenderTarget:t=>{bound=t},render:()=>{throw Error('test draw failure')}
  };
  assert.equal(aa.resolve(renderer,texture,'off',73,41),texture);
  assert.ok(!aa.target);
  assert.throws(()=>aa.resolve(renderer,texture,'fxaa',73,41),/test draw failure/);
  assert.equal(bound,original);
  assert.equal(renderer.autoClear,true);
  assert.equal(aa.target.texture.colorSpace,NoColorSpace);
  assert.deepEqual(aa.fxaa.uniforms.resolution.value.toArray(),[1/73,1/41]);
  aa.dispose();
});

if(process.env.CHROME)test('FXAA and SMAA smooth a diagonal without changing flat colours on RGBA8 hardware',async t=>{
  const {chromium}=await import('playwright-core');
  const {build}=await import('esbuild');
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
    import {SpatialAA} from './src/spatial-aa.js';
    import * as T from 'three';
    window.testAA=async()=>{
      const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2');
      const extension=gl.getExtension.bind(gl);
      gl.getExtension=k=>/^EXT_color_buffer/.test(k)?null:extension(k);
      const r=new T.WebGLRenderer({canvas,context:gl}),aa=new SpatialAA();
      const previous=new T.WebGLRenderTarget(1,1);
      r.setRenderTarget(previous);
      r.setClearColor(0x91ceff,.25);
      r.autoClear=false;
      function draw(mode,w,h){
        const input=new Uint8Array(w*h*4);
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const i=4*(x+y*w),v=x<.6*y+.25*w?56:208;
          input.fill(v,i,i+3);input[i+3]=255;
        }
        const source=new T.DataTexture(input,w,h);
        source.minFilter=source.magFilter=T.LinearFilter;
        source.needsUpdate=true;
        aa.resolve(r,source,mode,w,h);
        const output=new Uint8Array(input.length);
        r.readRenderTargetPixels(aa.target,0,0,w,h,output);
        let smoothed=0,flatError=0;
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const i=4*(x+y*w);
          if(output[i]>57&&output[i]<207)smoothed++;
          if(Math.abs(x-.6*y-.25*w)>2)flatError=Math.max(flatError,Math.abs(output[i]-input[i]));
        }
        source.dispose();
        return {smoothed,flatError,restored:r.getRenderTarget()===previous&&!r.autoClear&&
          r.getClearColor(new T.Color()).getHex()===0x91ceff&&r.getClearAlpha()===.25};
      }
      const fxaa=draw('fxaa',128,80),loading=draw('smaa',128,80);
      await Promise.all([aa.smaa._areaTexture.image.decode(),aa.smaa._searchTexture.image.decode()]);
      const smaa=draw('smaa',128,80),resized=draw('smaa',93,63);
      const size=[aa.smaa._weightsRT.width,aa.smaa._edgesRT.height];
      aa.dispose();previous.dispose();
      const remaining=r.info.memory.textures,error=gl.getError();
      r.dispose();
      return {fxaa,loading,smaa,resized,size,remaining,error};
    };`},bundle:true,format:'iife',write:false});
  const browser=await chromium.launch({executablePath:process.env.CHROME,
    args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  try{
    const page=await browser.newPage(),errors=[];
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const result=await page.evaluate(()=>window.testAA());
    t.diagnostic(JSON.stringify(result));
    assert.deepEqual(errors,[]);
    for(const frame of [result.fxaa,result.loading,result.smaa,result.resized]){
      assert.equal(frame.restored,true);
      assert.ok(frame.smoothed>30);
      assert.equal(frame.flatError,0);
    }
    assert.deepEqual(result.size,[93,63]);
    assert.equal(result.remaining,0);
    assert.equal(result.error,0);
  }finally{await browser.close()}
});
