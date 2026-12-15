import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene,PerspectiveCamera,Vector3,MathUtils} from 'three';
import {Ocean} from '../src/ocean.js';
import {waterTriangleCounts} from '../src/water-resolution.js';

test('The camera focus follows live mesh changes and leaves physics, X-ray and external grids alone',t=>{
  const sea=new Ocean(new Scene()),camera=new PerspectiveCamera(),hull=new Vector3();
  t.after(()=>sea.dispose());
  camera.position.set(82,3,-47);
  sea.set({swell:1});
  const reference=sea.sample(1,2,{});
  const u=sea.uniforms;
  for(const waterTriangles of waterTriangleCounts){
    sea.setResolution({waterTriangles});
    sea.draw(camera,hull);
    const {x:p,y:m,z:b,w:c}=u.pitchLaw.value;
    const pos=sea.water.geometry.attributes.position;
    assert.equal(p,sea.profile.pitch);
    for(let i=sea.profile.segments/2;i<sea.profile.segments;i++){
      const d=Math.abs(pos.getX(i));
      const step=Math.max(p,p+m*(d-b),.21*d+c);
      assert.ok(Math.abs(pos.getX(i)-pos.getX(i+1)+step)<.00001*step+1.e-5);
    }
    assert.ok(u.gridWeight.value.x>.85&&u.gridWeight.value.y>.85);
    assert.deepEqual(sea.sample(1,2,{}),reference);
    assert.equal(u.maxWaveK.value,Math.max(...sea.components.map(w=>w.k)));
  }
  sea.set({xray:true});
  sea.draw(camera,hull);
  assert.equal(u.gridWeight.value.length(),0);
  sea.set({xray:false});
  sea.setGrid({size:2,span:12,x:1,z:0,data:new Float32Array(4).fill(.25)});
  sea.draw(camera,hull);
  assert.equal(u.gridWeight.value.length(),0);
  assert.equal(sea.sample(1,2,{}).h,.25);
  sea.setGrid(null);
  camera.position.set(1,85,1);
  sea.draw(camera,hull);
  assert.equal(u.gridWeight.value.length(),0);
});

// Read back a cross-section of the production vertex program, before
// rasterisation. No shadows, visual detail or external height feeds.
test('Flyby vertices refine around the eye, keep the hull fixed and match the full filtered wave sum',
  {skip:!process.env.CHROME},async t=>{
  const {chromium}=await import('playwright-core');
  const browser=await chromium.launch({executablePath:process.env.CHROME,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const sea=new Ocean(new Scene()),camera=new PerspectiveCamera();
  t.after(()=>{sea.dispose();return browser.close()});
  const page=await browser.newPage();
  const pos=sea.water.geometry.attributes.position,half=sea.profile.segments/2;
  const row=Array.from({length:half+1},(_,i)=>{
    const index=half*(2*half+2)+i;
    return [pos.getX(index),pos.getY(index),0];
  });
  camera.position.set(64,3,0);
  sea.time=4.2;
  for(const swell of [0,1]){
    sea.set({swell,wind:6,wave:1.75,period:4.7});
    sea.draw(camera,new Vector3());
    const u=sea.uniforms;
    const result=await page.evaluate(({source,grid,uniforms,count,chop})=>{
      const gl=document.createElement('canvas').getContext('webgl2');
      const program=gl.createProgram();
      function attach(type,code){
        const s=gl.createShader(type);
        gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+code);
        gl.compileShader(s);
        if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
        gl.attachShader(program,s);
      }
      attach(gl.VERTEX_SHADER,'in vec3 position;uniform mat4 viewMatrix,modelMatrix,projectionMatrix;\n'+
        source.replace(/#include <.*>/g,'').replaceAll('varying ','out '));
      attach(gl.FRAGMENT_SHADER,'out vec4 colour;void main(){colour=vec4(0.);}');
      gl.transformFeedbackVaryings(program,['materialXZ','meshPitch','world','waterSpeed'],gl.INTERLEAVED_ATTRIBS);
      gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      const loc=k=>gl.getUniformLocation(program,k);
      for(const [k,v] of Object.entries(uniforms)){
        const n=k==='orbital'||k==='gridWeight'?2:4;
        gl['uniform'+n+'fv'](loc(k),v);
      }
      gl.uniform1i(loc('waveCount'),count);
      gl.uniform1f(loc('chop'),chop);
      const attr=gl.getAttribLocation(program,'position');
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(grid.flat()),gl.STATIC_DRAW);
      gl.vertexAttribPointer(attr,3,gl.FLOAT,false,0,0);
      gl.enableVertexAttribArray(attr);
      const target=gl.TRANSFORM_FEEDBACK_BUFFER,out=new Float32Array(grid.length*7);
      gl.bindBufferBase(target,0,gl.createBuffer());
      gl.bufferData(target,out.byteLength,gl.STREAM_READ);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS,0,grid.length);
      gl.endTransformFeedback();
      gl.getBufferSubData(target,0,out);
      if(gl.getError()!==0)throw Error('Vertex feedback failed');
      return grid.map((_,i)=>Array.from(out.slice(i*7,i*7+7)));
    },{
      source:sea.water.material.vertexShader,grid:row,count:u.waveCount.value,chop:sea.chop,
      uniforms:{harmonics:[...sea.harmonics],orbital:[...sea.orbital],
        gridWeight:u.gridWeight.value.toArray(),gridFocus:u.gridFocus.value.toArray(),pitchLaw:u.pitchLaw.value.toArray()}
    });
    let oldCount=0,newCount=0,dh=0,dv=0;
    for(const [index,[qx,qz,step,x,y,z,speed]] of result.entries()){
      if(index)assert.ok(qx>result[index-1][0],'reversed face');
      assert.ok(step>0);
      if(row[index][0]<10||row[index][0]>140)assert.equal(qx,row[index][0]);
      const near=v=>Math.abs(v-u.gridFocus.value.x)<3;
      if(near(row[index][0]))oldCount++;
      if(near(qx))newCount++;
      let h=0,vy=0;
      for(const c of sea.components){
        const gain=1-MathUtils.smoothstep(c.k*Math.max(step-.16,0),.72,2.7);
        const phase=c.kx*qx+c.kz*qz+c.phase;
        h+=gain*c.a*Math.cos(phase);
        vy+=gain*c.omega*c.a*Math.sin(phase);
      }
      dh=Math.max(dh,Math.abs(h-y));dv=Math.max(dv,Math.abs(vy-speed));
      if(qx<10)assert.ok(Math.abs(y-sea.sample(x,z,{}).h)<.0001);
    }
    // Allow for the differences between GPU trigonometry and JS doubles.
    assert.ok(dh<.0003&&dv<.0006,JSON.stringify({dh,dv}));
    assert.ok(newCount>3*oldCount,'expected more samples in front of camera');
  }
});
