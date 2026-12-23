import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {TemporalAA} from '../src/temporal-aa.js';
import {Archipelago} from '../src/islands.js';

test('Subpixel jitter covers a centred cycle and preserves the camera view offset and inverse',()=>{
  const aa=new TemporalAA(),camera=new T.PerspectiveCamera(43,1.8,.04,15000);
  camera.setViewOffset(1440,800,-217,-12,1440,800);
  const projection=camera.projectionMatrix.clone(),inverse=camera.projectionMatrixInverse.clone();
  const point=new T.Vector3(2,.5,-9),base=point.clone().project(camera),seen=new Set(),sum=new T.Vector2();
  for(let i=0;i<8;i++){
    aa.begin(camera,1440,800,true);
    const p=point.clone().project(camera);
    assert.ok(Math.abs((p.x-base.x)*.5-aa.jitter.x)<1e-12);
    assert.ok(Math.abs((p.y-base.y)*.5-aa.jitter.y)<1e-12);
    assert.equal(p.z,base.z);
    const shift=aa.jitter.clone().multiply(new T.Vector2(1440,800));
    assert.ok(Math.abs(shift.x)<.5&&Math.abs(shift.y)<.5);
    assert.ok(p.unproject(camera).distanceTo(point)<1e-12);
    seen.add(shift.toArray().join(','));
    sum.add(shift);
    aa.end(camera);
    assert.deepEqual(camera.projectionMatrix,projection);
    assert.deepEqual(camera.projectionMatrixInverse,inverse);
  }
  assert.equal(seen.size,8);
  assert.ok(sum.length()<1e-12);
  aa.begin(camera,1440,800,false);
  assert.deepEqual(camera.projectionMatrix,projection);
  aa.dispose();
});

test('History alternates targets, resets on cuts, bypasses paused view and releases resized buffers',()=>{
  const aa=new TemporalAA(),camera=new T.PerspectiveCamera(),external={};
  let active=external,reused=[];
  const renderer={getRenderTarget:()=>active,setRenderTarget:t=>active=t,render(mesh){
    const u=mesh.material.uniforms;
    assert.notEqual(u.lastColour.value,active.texture);
    reused.push(u.reuse.value);
  }};
  let source=new T.DataTexture(new Float32Array(64),4,4,T.RGBAFormat,T.FloatType);
  const motion={valid:true,uniforms:{}};
  function render(state={}){
    const {width:w,height:h}=source.image;
    aa.begin(camera,w,h,!(state.paused||state.inspect));
    const result=aa.resolve(renderer,source,{},motion,state);
    aa.end(camera);
    assert.equal(active,external);
    return result;
  }
  const first=render(),jitter=aa.jitter.clone(),second=render();
  assert.ok(aa.jitterDelta.equals(jitter.sub(aa.jitter)));
  assert.equal(second.type,T.FloatType);
  assert.equal(second.colorSpace,T.LinearSRGBColorSpace);
  assert.equal(aa.history.depthTexture,null,'The distance travels in alpha');
  assert.notEqual(second,first);
  assert.equal(render(),first);
  motion.valid=false;
  assert.equal(render(),second);
  motion.valid=true;
  assert.equal(render({paused:true}),source);
  render();
  assert.equal(render({inspect:true}),source);
  render();
  aa.reset();render();
  let disposed=0;
  const listen=()=>[aa.history,aa.write].forEach(t=>t.addEventListener('dispose',()=>disposed++));
  listen();
  source=new T.DataTexture(new Uint8Array(128),8,4);
  assert.equal(render().type,T.UnsignedByteType);
  assert.equal(disposed,2);
  assert.deepEqual(reused,[false,true,true,false,false,false,false,false]);
  listen();aa.dispose();
  assert.equal(disposed,4);
});

test('The temporal land tag can be disabled for opaque mirror and refraction draws',()=>{
  const land=new Archipelago(new T.Scene());
  land.update(new T.Vector3(),true);
  assert.equal(land.temporal,false);
  const materials=new Set();
  land.groves[0].copies[0].traverse(mesh=>{if(mesh.material)materials.add(mesh.material)});
  assert.equal(materials.size,3);
  for(const mat of materials){
    const shader={uniforms:{},vertexShader:'',fragmentShader:'#include <opaque_fragment>'};
    mat.onBeforeCompile(shader);
    assert.match(shader.fragmentShader,/if\(temporalShore\)gl_FragColor.a=.5/);
    land.temporal=true;
    assert.equal(shader.uniforms.temporalShore.value,true);
    land.temporal=false;
    assert.equal(shader.uniforms.temporalShore.value,false);
  }
});

if(process.env.CHROME)test('WebGL temporal samples reduce shimmer and reject disocclusion with a moving camera',async()=>{
  const {chromium}=await import('playwright-core');
  const {build}=await import('esbuild');
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
    export * as T from 'three';
    export {TemporalAA} from './src/temporal-aa.js';
  `},bundle:true,format:'iife',globalName:'temporal',write:false});
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  try{
    const page=await browser.newPage(),errors=[];
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const result=await page.evaluate(()=>{
      const {T,TemporalAA}=window.temporal;
      const renderer=new T.WebGLRenderer(),aa=new TemporalAA(),cam=new T.PerspectiveCamera();
      const n=8,bytes=new Uint8Array(4*n*n),z=new Float32Array(n*n);
      const src=new T.DataTexture(bytes,n,n),depth=new T.DataTexture(z,n,n,T.RedFormat,T.FloatType);
      const world=new T.Matrix4(),boat=new T.Matrix4(),U=value=>({value});
      const motion={world,boat,valid:true,uniforms:{worldMotion:U(world),boatMotion:U(boat),clipToBoat:U(new T.Matrix4()),
        verticalMotion:U(new T.Vector4()),worldW:U(new T.Vector4()),boatMin:U(new T.Vector3(-9,-9,-9)),boatMax:U(new T.Vector3(9,9,9)),
        crewOn:U(false),crewMotion:U(null)}};
      const read=new Uint8Array(4);
      const draw=(level,tag=255,d=.95,shift=0)=>{
        aa.begin(cam,n,n,true);
        // The middle column represents one edge crossed by subpixel jitter.
        for(let i=0;i<n*n;i++){
          const x=i%n,l=x<4?0:x>4?255:level;
          bytes.set([l,l,l,tag],4*i);z[i]=d;
        }
        src.needsUpdate=depth.needsUpdate=true;
        const {x,y}=aa.jitterDelta;
        motion.world.makeTranslation(2*(x+shift/n),2*y,0);
        motion.boat.makeTranslation(2*x,2*y,0);
        aa.resolve(renderer,src,depth,motion,{});
        renderer.readRenderTargetPixels(aa.history,4,4,1,1,read);
        aa.end(cam);
        return Array.from(read.subarray(0,3));
      };
      const edge=[];
      for(let i=0;i<16;i++)edge.push(draw(i%2?255:0)[0]);
      motion.valid=false;
      const cut=draw(0);
      motion.valid=true;
      const rigid=draw(255,255,.95,1);
      const shore=draw(0,128,.95,1);
      const staticShore=draw(0,128,.95,1);
      const revealed=draw(0,128,.85,1);
      const receded=draw(255,128,.95,0);
      draw(0,128,.85,0);
      const sea=draw(255,64,.85);
      let hdr;
      if(renderer.extensions.has('EXT_color_buffer_float')){
        const values=new Float32Array(4*n*n);
        for(let i=0;i<n*n;i++)values.set([17,2,.75,.25],4*i);
        const high=new T.DataTexture(values,n,n,T.RGBAFormat,T.FloatType);
        high.needsUpdate=true;
        for(let i=0;i<2;i++){
          aa.begin(cam,n,n,true);
          const {x,y}=aa.jitterDelta;
          motion.world.makeTranslation(2*x,2*y,0);
          aa.resolve(renderer,high,depth,motion,{});
          aa.end(cam);
        }
        const bright=new Float32Array(4);
        renderer.readRenderTargetPixels(aa.history,4,4,1,1,bright);
        hdr=Array.from(bright);
        high.dispose();
      }
      const err=renderer.getContext().getError();
      aa.dispose();src.dispose();depth.dispose();renderer.dispose();
      return {edge,cut,rigid,shore,staticShore,revealed,receded,sea,hdr,err};
    });
    assert.deepEqual(errors,[]);
    const {edge,cut,rigid,staticShore,revealed,receded,sea,err}=result;
    const steady=edge.slice(-8);
    assert.ok(Math.max(...steady)-Math.min(...steady)<70,JSON.stringify(result));
    assert.deepEqual(cut,[0,0,0]);
    assert.ok(rigid[0]<150,'The tracked hull has zero motion in the image');
    assert.ok(staticShore[0]>25,'Shore samples use camera motion');
    assert.deepEqual(revealed,[0,0,0]);
    assert.deepEqual(receded,[255,255,255]);
    assert.ok(sea[0]>150,'Sea stays reactive '+sea);
    if(result.hdr)for(const [i,v] of [17,2,.75].entries())assert.ok(Math.abs(result.hdr[i]-v)<.02*v,JSON.stringify(result.hdr));
    assert.equal(err,0);
  }finally{await browser.close()}
});
