import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Vector3} from 'three';
import {Ocean} from '../src/ocean.js';
import {spectralDomain} from '../src/sea-distance.js';

const near=(x,y,tol=1.e-9)=>assert.ok(Math.abs(x-y)<tol,`${x} vs ${y}`);
const variance=waves=>waves.reduce((sum,c)=>sum+.5*c.a**2,0);
function setup(t){
  const sea=new Ocean(new Scene());
  t.after(()=>sea.dispose());
  sea.set({period:5.2,wave:1.75,wind:7,steepness:.81});
  sea.time=4;
  return sea;
}

test('Long swell shifts variance into a lower frequency train at fixed significant height',t=>{
  const sea=setup(t),before=sea.sample(2,-3,{});
  const wind=sea.harmonics.slice();
  for(const swell of [.2,1,2]){
    sea.set({swell});
    const local=sea.components.slice(0,16),long=sea.components.slice(16);
    assert.equal(long.length,4);
    assert.equal(sea.uniforms.waveCount.value,20);
    assert.ok(Math.max(...long.map(c=>c.k))<Math.min(...local.map(c=>c.k)));
    near(4*Math.sqrt(variance(sea.components)),1.75);
    near(Math.sqrt(variance(long)/variance(local)),.65*swell);
    assert.notEqual(sea.sample(2,-3,{}).h,before.h);
  }
  sea.set({swell:0});
  assert.equal(sea.uniforms.waveCount.value,16);
  assert.deepEqual(sea.sample(2,-3,{}),before);
  assert.deepEqual(sea.harmonics,wind);
});

test('The CPU and shader agree on long wave height and velocity in deep and shoaling water',t=>{
  const sea=setup(t);
  sea.set({swell:2,wind:21,wave:3,steepness:1});
  for(const depth of [Infinity,2.1,.42]){
    sea.bedHeight=()=>-depth;
    sea.set({seabed:Number.isFinite(depth)?'sand':'deep'});
    sea.prepareStep({pos:new Vector3()});
    assert.ok(sea.localHs<=.6*depth+1.e-9);
    assert.ok(sea.components.reduce((s,c)=>s+c.k*c.a*c.orbit*sea.chop,0)<=.850001);
    for(let i=0;i<32;i++){
      sea.time=i*.37;
      sea.draw(null,new Vector3());
      const {harmonics,orbital,waveCount,chop}=sea.water.material.uniforms;
      const qx=9*Math.cos(i),qz=11*Math.sin(i);
      let x=qx,z=qz,h=0,vx=0,vy=0,vz=0;
      for(let j=0;j<waveCount.value;j++){
        const kx=harmonics.value[4*j],kz=harmonics.value[4*j+1],a=harmonics.value[4*j+2];
        const phase=qx*kx+qz*kz+harmonics.value[4*j+3],omega=orbital.value[2*j+1];
        const offset=chop.value*orbital.value[2*j]/Math.hypot(kx,kz);
        const c=a*Math.cos(phase),s=a*Math.sin(phase);
        x-=kx*offset*s;z-=kz*offset*s;h+=c;
        vx+=kx*offset*c*omega;vz+=kz*offset*c*omega;vy+=s*omega;
      }
      const point=sea.sample(x,z,{});
      near(point.h,Math.max(-.95*depth,Math.min(depth,h)),1.e-4);
      near(point.vx,vx,5.e-4);near(point.vy,vy,5.e-4);near(point.vz,vz,5.e-4);
    }
  }
});

test('External readback overrides long waves, and zero wave height remains flat',t=>{
  const sea=setup(t);
  sea.set({swell:2});
  sea.setGrid({size:2,span:12,x:1,z:0,data:new Float32Array(4).fill(.25)});
  assert.deepEqual(sea.sample(1,0,{}),{h:.25,vx:0,vy:0,vz:0});
  sea.setGrid(null);
  sea.set({wave:0});
  assert.deepEqual(sea.sample(0,1,{}),{h:0,vx:0,vy:0,vz:0});
});

test('Changing the mix over a shoal retains the current depth and phase of all wave trains',t=>{
  const sea=setup(t),hull={pos:new Vector3(8203,0,-4102)};
  sea.bedHeight=()=>-8;
  sea.set({swell:1,seabed:'sand'});
  sea.prepareStep(hull);
  sea.bedHeight=()=>-3;
  sea.time+=1/60;
  sea.prepareStep(hull,1/60);
  const depth=sea.waveDepth;
  assert.ok(depth>3&&depth<8);
  const phases=()=>{
    sea.draw(null,hull.pos);
    return sea.components.map(c=>[c.kx,c.kz,c.phase]);
  };
  const before=phases();
  sea.set({swell:1.75});
  assert.equal(sea.waveDepth,depth);
  assert.deepEqual(phases(),before);
});

if(process.env.CHROME)test('Wind coordinates de-correlate opposite edges of each FFT patch and retain the correct slope',async t=>{
  const {chromium}=await import('playwright-core');
  const browser=await chromium.launch({executablePath:process.env.CHROME,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const result=await page.evaluate(code=>{
    const canvas=document.createElement('canvas');
    canvas.width=96;canvas.height=96;
    const gl=canvas.getContext('webgl2'),program=gl.createProgram();
    function attach(type,source){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,'#version 300 es\n'+source);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
    }
    attach(gl.VERTEX_SHADER,`void main(){
      gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);
    }`);
    attach(gl.FRAGMENT_SHADER,`precision highp float;
      ${code}
      out vec4 colour;
      uniform float width;
      vec2 uv(vec2 p){return windDomain(p).xy;}
      void main(){
        vec2 p=gl_FragCoord.xy*4.-192.,x=vec2(1.,0.),y=x.yx;
        vec4 field=windDomain(p);
        vec2 s=vec2(.6,.8);
        vec2 numeric=4.*vec2(dot(s,uv(p+.125*x)-uv(p-.125*x)),dot(s,uv(p+.125*y)-uv(p-.125*y)));
        float error=length(numeric-windGradient(s,field.zw));
        float dx=length(uv(p+width*x)-field.xy-width*x);
        float dy=length(uv(p+width*y)-field.xy-width*y);
        colour=vec4(8.*dx/width,8.*dy/width,100.*error,1.);
      }`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    return [41,8.3,1.57].map(width=>{
      gl.uniform1f(gl.getUniformLocation(program,'width'),width);
      gl.drawArrays(gl.TRIANGLES,0,3);
      const pixels=new Uint8Array(4*96*96);
      gl.readPixels(0,0,96,96,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      let dx=0,dy=0,maxError=0;
      for(let i=0;i<pixels.length;i+=4){
        dx+=pixels[i];dy+=pixels[i+1];maxError=Math.max(maxError,pixels[i+2]);
      }
      return {dx:dx/(96*96),dy:dy/(96*96),maxError:maxError/25500};
    });
  },spectralDomain);
  for(const {dx,dy,maxError} of result){
    assert.ok(dx>75&&dy>75,`${dx}, ${dy}`);
    assert.ok(maxError<.002,String(maxError));
  }
});
