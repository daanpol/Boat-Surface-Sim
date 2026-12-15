import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Scene,Vector3} from 'three';
import {Ocean} from '../src/ocean.js';
import {SunMask} from '../src/sun-mask.js';
import {cloudLight} from '../src/cloud-light.js';

test('sky, reflected sky and sun transmission share the camera position',t=>{
  const sea=new Ocean(new Scene());
  const mask=new SunMask(sea.uniforms,false);
  t.after(()=>{mask.dispose();sea.dispose()});
  const camera=new PerspectiveCamera();
  for(const height of [18,-2]){
    camera.position.set(44,height,-160);
    sea.draw(camera,new Vector3());
    assert.deepEqual(sea.uniforms.cloudEye.value,camera.position);
    for(const draw of [sea.sky,sea.water,mask.mesh])
      assert.equal(draw.material.uniforms.cloudEye,sea.uniforms.cloudEye);
  }
});

// CHROME=/path/to/chromium node --test tests/cloud-projection.test.js
test('a crosswind translates the cloud without tilting it',{skip:!process.env.CHROME},async t=>{
  const {chromium}=await import('playwright-core');
  const browser=await chromium.launch({executablePath:process.env.CHROME,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const results=await page.evaluate(glsl=>{
    const canvas=document.createElement('canvas');
    canvas.width=49;canvas.height=32;
    const gl=canvas.getContext('webgl2');
    const program=gl.createProgram();
    function shader(type,source){
      const s=gl.createShader(type);
      gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+source);
      gl.compileShader(s);
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(program,s);
    }
    shader(gl.VERTEX_SHADER,`void main(){
      gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);
    }`);
    shader(gl.FRAGMENT_SHADER,`
      uniform vec3 keyDir,keyRGB;
      uniform vec2 windDir;
      uniform float time,wind,day,night,dusk;
      ${glsl}
      out vec4 pixel;
      void main(){
        vec3 ray=normalize(vec3((gl_FragCoord.x-24.5)/240.,.06+.09*gl_FragCoord.y/32.,1.));
        float transmission;
        pixel=vec4(traceClouds(vec3(0.),ray,0.,transmission),1.-transmission);
      }`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const loc=name=>gl.getUniformLocation(program,name);
    // Replace each orthographic view with an opaque horizontal gradient.
    // A tilted projection would yield different G values up each column.
    const gradient=new Uint8Array(3*256*4);
    for(let i=0;i<3*256;i++){gradient[i*4+1]=i%256;gradient[i*4+3]=255}
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,3*256,1,0,gl.RGBA,gl.UNSIGNED_BYTE,gradient);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.uniform1i(loc('foamMap'),1);
    gl.uniform1f(loc('cloudCover'),1);
    gl.uniform3f(loc('keyRGB'),0,1/2.38,0);
    gl.uniform2f(loc('windDir'),1,0);
    gl.uniform1f(loc('wind'),10);
    function frame(time,travel){
      // Centre of cell (0,0), viewed from 1.5 cells to its south.
      gl.uniform3f(loc('cloudEye'),868+travel,0,-9548);
      gl.uniform1f(loc('time'),time);
      gl.drawArrays(gl.TRIANGLES,0,3);
      const bytes=new Uint8Array(canvas.width*canvas.height*4);
      gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
      return [...bytes];
    }
    return [frame(0,0),frame(40,0),frame(2800,28000)];
  },cloudLight);
  const [still,drift,tracking]=results;
  assert.deepEqual(still,tracking,'camera moving at wind speed must see the same cloud');
  assert.ok(still[4*24+1]-drift[4*24+1]>20,'wind must shift the cloud to the right');
  for(const frame of [still,drift]){
    for(let i=0;i<frame.length;i+=4){
      assert.equal(frame[i+3],255,'the reference cloud covers the entire frame');
      assert.ok(Math.abs(frame[i+1]-frame[i%(49*4)+1])<=1,'cloud top tilted relative to base');
    }
  }
});
