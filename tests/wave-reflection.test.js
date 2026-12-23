import test from 'node:test';
import assert from 'node:assert/strict';
import {bankGLSL} from '../src/sandbanks.js';
import {waveReflection} from '../src/wave-reflection.js';

// Independent angular form of the unpolarised Fresnel equations.
function reflectance(theta,ratio){
  const sine=ratio*Math.sin(theta);
  if(sine>=1)return 1;
  const exit=Math.asin(sine);
  const a=Math.sin(theta-exit)/Math.sin(theta+exit);
  const b=Math.tan(theta-exit)/Math.tan(theta+exit);
  return (a*a+b*b)/2;
}
function integrate(ior){
  const N=16384;
  let total=0;
  for(let i=0;i<N;i++){
    const a=(i+.5)*Math.PI/(2*N);
    total+=Math.sin(2*a)*reflectance(a,ior);
  }
  return total*Math.PI/(2*N);
}

if(process.env.CHROME)test('GPU wave optics conserve a flat reflection and return light from blocked rays and steep crest interiors',async t=>{
  const {chromium}=await import('playwright-core');
  const browser=await chromium.launch({executablePath:process.env.CHROME,
    args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const indices=[1.30,1.333,1.339,1.365,1.40];
  const rows=await page.evaluate(({source,indices})=>{
    const gl=document.createElement('canvas').getContext('webgl2');
    const program=gl.createProgram();
    function attach(type,code){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,code);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
    }
    attach(gl.VERTEX_SHADER,`#version 300 es
      precision highp float;
      uniform vec3 keyDir,keyRGB,sun;
      uniform float time,day,flash;
      uniform sampler2D foamMap;
      vec3 skyColor(vec3 ray){return vec3(0.);}
      const bool hasClouds=false,clearSky=true;
      vec3 withClouds(vec3 sky,vec3 ray,float lod){return sky;}
      vec3 weatherLight(vec3 sky,vec3 ray,float lod){return sky;}
      ${source}
      out vec4 result;
      void main(){
        gl_Position=vec4(0.,0.,0.,1.);
        vec3 normal=vec3(-.6,.8,0.);
        vec3 through=refract(vec3(1.,0.,0.),normal,1./waterIOR);
        if(gl_VertexID==0)result=waveBounce(vec3(.8,.6,0.),0.);
        if(gl_VertexID==1)result=waveBounce(vec3(1.,0.,0.),.1);
        if(gl_VertexID==2)result=vec4(crestReturn(vec3(0.),vec3(1.),through,normal,1.,.1,2.),
                                     diffuseInternal(waterIOR));
        if(gl_VertexID==3)result=vec4(crestReturn(vec3(.5),vec3(1.),vec3(0.,-1.,0.),normal,1.,.1,2.),1.);
      }`);
    attach(gl.FRAGMENT_SHADER,`#version 300 es
      precision highp float;
      out vec4 colour;
      void main(){colour=vec4(0.);}`);
    gl.transformFeedbackVaryings(program,['result'],gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.uniform3f(gl.getUniformLocation(program,'extinction'),1,.4,.15);
    const out=new Float32Array(16),target=gl.TRANSFORM_FEEDBACK_BUFFER;
    gl.bindBufferBase(target,0,gl.createBuffer());
    gl.bufferData(target,out.byteLength,gl.STREAM_READ);
    gl.enable(gl.RASTERIZER_DISCARD);
    return indices.map(ior=>{
      gl.uniform1f(gl.getUniformLocation(program,'waterIOR'),ior);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS,0,4);
      gl.endTransformFeedback();
      gl.getBufferSubData(target,0,out);
      if(gl.getError()!==0)throw Error('Wave optics feedback failed');
      return [...out];
    });
  },{source:bankGLSL+waveReflection,indices});
  const match=(a,b,tol=.00002)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);
  indices.forEach((ior,i)=>{
    const row=rows[i];
    match(row[0],.8);match(row[1],.6);match(row[2],0);match(row[3],0);
    // A horizontal reflected ray hits the adjacent face, then sees sky.
    const tilt=Math.atan(.068);
    match(row[4],Math.cos(2*tilt));match(row[5],Math.sin(2*tilt));
    match(row[7],1-reflectance(Math.PI/2-tilt,1/ior));
    // Ray enters at x=y=0. Opposite wall is y=.2-.75x, reached
    // above the critical angle. Return all three attenuated bands.
    const angle=Math.asin(.8/ior)-Math.acos(.6);
    const travel=.2/(Math.sin(angle)+.75*Math.cos(angle));
    for(const [j,k] of [1,.4,.15].entries())match(row[8+j],Math.exp(-k*travel));
    match(row[11],integrate(ior),.00015);
    // A downward ray cannot reach the opposite face.
    for(const x of row.slice(12,15))match(x,.5);
  });
});
