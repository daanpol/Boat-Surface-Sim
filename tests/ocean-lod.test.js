import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Scene,PerspectiveCamera,Vector3,MathUtils} from 'three';
import {Ocean} from '../src/ocean.js';
import {waterTriangleCounts} from '../src/water-resolution.js';

// The centre row continues through the midpoint of each outer edge.
function axisIndices(pos){
  const row=[];
  for(let i=0;i<pos.count;i++)if(pos.getZ(i)===0&&pos.getX(i)>=0)row.push(i);
  return row;
}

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
    const {x:p,z:radius}=u.pitchLaw.value;
    const pos=sea.water.geometry.attributes.position;
    const row=axisIndices(pos),{inner}=sea.profile;
    const maxRatio=waterTriangles===165888 ? .031 : waterTriangles===401408 ? .022 : .019;
    assert.equal(p,sea.profile.pitch);
    assert.equal(radius,p*inner);
    assert.equal(pos.getX(row[0]),0);
    assert.equal(pos.getX(row.at(-1)),8000);
    for(let i=1;i<row.length;i++){
      const j=row[i],x=pos.getX(j),step=pos.getY(j);
      const dx=x-pos.getX(row[i-1]);
      if(i<=inner){
        assert.ok(Math.abs(dx-p)<1e-6&&Math.abs(step-p)<1e-7);
        continue;
      }
      // Check the actual pitch consumed by the displacement filter in
      // both directions, including each transition between ring sizes.
      const dz=pos.getZ(j+1),next=i+1<row.length?pos.getX(row[i+1])-x:0;
      assert.ok(Math.abs(step-Math.max(dx,dz,next))<x*2e-7);
      assert.ok(Math.min(dx,dz)>.88*step);
      assert.ok(step<1.16*pos.getY(row[i-1]));
      if(x>=60)assert.ok(step<x*maxRatio);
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
  const pos=sea.water.geometry.attributes.position;
  const row=axisIndices(pos).map(i=>[pos.getX(i),pos.getY(i),0]);
  camera.position.set(64,3,0);
  sea.time=4.2;
  for(const swell of [0,1])for(const crestShape of [0,1,2]){
    sea.set({swell,crestShape,wind:6,wave:1.75,period:4.7});
    sea.draw(camera,new Vector3());
    const u=sea.uniforms;
    const result=await page.evaluate(({source,grid,uniforms,count,chop,crestBias})=>{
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
      gl.uniform1f(loc('crestBias'),crestBias);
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
      crestBias:u.crestBias.value,
      uniforms:{harmonics:[...sea.harmonics],orbital:[...sea.orbital],
        gridWeight:u.gridWeight.value.toArray(),gridFocus:u.gridFocus.value.toArray(),pitchLaw:u.pitchLaw.value.toArray()}
    });
    // GPU trig approximations amplify at sharp crests. The sum of the
    // normalised phase derivative amplitudes is sqrt(1-b²)/(1-b)².
    // This leaves the original linear-wave tolerances intact at b=0.
    const sensitivity=Math.sqrt(1-sea.crestBias**2)/(1-sea.crestBias)**2;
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
        const span=c.k*Math.max(step-.16,0);
        const gain=1-MathUtils.smoothstep(span,.72,2.7);
        const b=sea.crestBias*(1-MathUtils.smoothstep(span,.38,1.34));
        const phase=c.kx*qx+c.kz*qz+c.phase;
        // Sum the individual crest harmonics and their time derivatives
        // independently of the closed form in the CPU and shader code.
        let a=gain*c.a*Math.sqrt(1-b*b);
        for(let n=1;n<=40&&a>1e-12;n++,a*=b){
          h+=a*Math.cos(n*phase);
          vy+=a*n*c.omega*Math.sin(n*phase);
        }
      }
      dh=Math.max(dh,Math.abs(h-y));dv=Math.max(dv,Math.abs(vy-speed));
      if(qx<10){
        const sample=sea.sample(x,z,{});
        assert.ok(Math.abs(y-sample.h)<.0001*sensitivity);
        assert.ok(Math.abs(speed-sample.vy)<.0006*sensitivity);
      }
    }
    assert.ok(dh<.0003*sensitivity&&dv<.0006*sensitivity,JSON.stringify({swell,crestShape,dh,dv}));
    assert.ok(newCount>3*oldCount,'expected more samples in front of camera');
  }
});
