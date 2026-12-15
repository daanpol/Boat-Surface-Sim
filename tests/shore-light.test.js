import test from 'node:test';
import assert from 'node:assert/strict';
import {bakeLenses} from '../src/caustics.js';

test('The ray-density map conserves mean irradiance while resolving bright folds',()=>{
  const map=bakeLenses();
  assert.equal(map,bakeLenses());
  const mean=map.reduce((sum,value)=>sum+value,0)/(32*map.length);
  assert.ok(Math.abs(mean-1)<.01,mean);
  assert.ok(map.some(x=>x>200)&&map.some(x=>x<6));
});

if(process.env.CHROME)test('Bank caustics follow sun and wave activity, wet sand follows the simulated waves',async t=>{
  const {chromium}=await import('playwright-core');
  const {build}=await import('esbuild');
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
    export * as T from 'three';
    export {Ocean} from './src/ocean.js';
    export {Archipelago} from './src/islands.js';
    export {bankGLSL} from './src/sandbanks.js';
  `},bundle:true,format:'iife',globalName:'lagoon',write:false});
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  t.after(()=>browser.close());
  const page=await browser.newPage(),errors=[];
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const result=await page.evaluate(()=>{
    const {T,Ocean,Archipelago,bankGLSL}=window.lagoon;
    const sea=new Ocean(new T.Scene()),u=sea.uniforms;
    const renderer=new T.WebGLRenderer(),size=128;
    const target=new T.WebGLRenderTarget(size,size);
    renderer.setRenderTarget(target);
    const camera=new T.OrthographicCamera(-12,12,12,-12,.1,100);
    const floor=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
      uniforms:u,vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:`
        uniform sampler2D foamMap;
        uniform vec3 keyRGB,keyDir,sun;
        uniform float day,time,flash;
        ${bankGLSL}
        void main(){
          vec2 p=gl_FragCoord.xy*.03125;
          gl_FragColor=vec4(.45*sandRadiance(vec3(p.x,-2.5,p.y),.03125,1.),1.);
        }`
    }));
    floor.frustumCulled=false;
    const frame=(object,gain,time=1)=>{
      sea.time=time;
      u.causticGain.value=gain;
      sea.draw(null,new T.Vector3());
      renderer.render(object,camera);
      const pixel=new Uint8Array(size*size*4);
      renderer.readRenderTargetPixels(target,0,0,size,size,pixel);
      return pixel;
    };
    const diff=(a,b)=>a.reduce((n,x,i)=>n+(Math.abs(x-b[i])>1),0);
    sea.set({seabed:'sand',waterColor:'lagoon',hour:12,swell:1});
    const day=frame(floor,1);
    const active=diff(day,frame(floor,0)),moving=diff(day,frame(floor,1,1.5));
    const paused=diff(day,frame(floor,1));
    sea.set({hour:18.25});
    const sunset=diff(frame(floor,2),frame(floor,0));
    sea.set({hour:23});
    const night=diff(frame(floor,2),frame(floor,0));
    sea.set({hour:12,wind:0,wave:0});
    const calm=diff(frame(floor,2),frame(floor,0));
    // Isolate the land material so only changes in the wet band count.
    camera.position.set(4,36,-93);
    camera.up.set(0,0,-1);
    camera.lookAt(4,0,-93);
    const beach=new T.Scene(),land=new Archipelago(beach);
    beach.add(new T.AmbientLight(0xffffff,2));
    land.update(camera.position,true,u);
    const still=diff(frame(beach,1),frame(beach,1,3));
    sea.set({wave:.42});
    const wet=frame(beach,1),swash=diff(wet,frame(beach,1,3));
    const repeat=diff(wet,frame(beach,1));
    return {active,moving,paused,sunset,night,calm,still,swash,repeat,error:renderer.getContext().getError()};
  });
  assert.deepEqual(errors,[]);
  t.diagnostic(JSON.stringify(result));
  for(const key of ['paused','sunset','night','calm','still','repeat','error'])assert.equal(result[key],0,key);
  assert.ok(result.active>5000&&result.moving>5000);
  assert.ok(result.swash>100);
});
