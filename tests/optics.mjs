// CHROME=/path/to/chromium node tests/optics.mjs. No HTML build needed.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {bankElevation,bankGLSL,bankTexture} from '../src/sandbanks.js';

// Use the angle form of Fresnel's equations as an independent reference
// for the shader's direction-cosine form, including the Brewster minimum.
function reference(angle,ratio){
  if(angle===0)return ((ratio-1)/(ratio+1))**2;
  const sine=ratio*Math.sin(angle);
  if(sine>=1)return 1;
  const out=Math.asin(sine);
  return .5*((Math.sin(angle-out)/Math.sin(angle+out))**2+
             (Math.tan(angle-out)/Math.tan(angle+out))**2);
}
const optics=[];
for(const n of [1.333,1.339]){
  for(const [ratio,angle] of [
    [1/n,0],[1/n,Math.atan(n)],[1/n,89.5*Math.PI/180],
    [n,Math.asin(1/n)-.02],[n,Math.asin(1/n)+.02]
  ])optics.push({ratio,angle});
}
const depth=2.2,limit=72;
const rays=[
  [[.37,0,-12.63],[0,-1,0]],
  [[-.7,0,9],[.63,-.82,-.1]],             // Cross the zero meridian
  [[511.23,-.5,511.25],[.4,-.78,.42]],   // Cross both periodic boundaries
  [[-12.6,-4,-1],[1,-.12,.1]],           // Underwater, looking into a bank
  [[0,-1,0],[0,1,0]]                     // Clear path back to the surface
];
function firstHit([[x,y,z],[dx,dy,dz]]){
  const length=Math.hypot(dx,dy,dz);
  // Independent millimetre steps in place of the GPU root finder.
  for(let d=0;d<limit;d+=.001){
    const t=d/length;
    if(y+t*dy<=bankElevation(x+t*dx,z+t*dz,depth))return d;
  }
  return limit;
}

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
const map=bankTexture();
try {
  const page=await browser.newPage();
  const {width,height,data}=map.image;
  const result=await page.evaluate(({source,bytes,width,height,depth,limit,optics,rays})=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=1;
    const gl=canvas.getContext('webgl2',{antialias:false,premultipliedAlpha:false});
    const program=gl.createProgram();
    function attach(type,code){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,code);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
    }
    attach(gl.VERTEX_SHADER,`#version 300 es
      void main(){gl_Position=vec4(0.,0.,0.,1.);gl_PointSize=1.;}`);
    attach(gl.FRAGMENT_SHADER,`#version 300 es
      precision highp float;
      precision highp sampler2D;
      uniform vec3 keyDir,keyRGB,sun,origin,direction;
      uniform float time,day,flash,ratio,mu,reach;
      uniform sampler2D foamMap;
      out vec4 colour;
      ${source}
      void main(){
        float v=ratio>0. ? waterReflectance(mu,ratio) : traceBank(origin,normalize(direction),reach)/reach;
        // Pack a scalar into two bytes without requiring float targets.
        float q=floor(v*65535.+.5);
        colour=vec4(floor(q/256.),mod(q,256.),0.,255.)/255.;
      }`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.disable(gl.DITHER);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,
      Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)));
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    const loc=name=>gl.getUniformLocation(program,name);
    gl.uniform1f(loc('bankDepth'),depth);
    gl.uniform1f(loc('reach'),limit);
    const pixel=new Uint8Array(4);
    function read(){
      gl.drawArrays(gl.POINTS,0,1);
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      return (pixel[0]*256+pixel[1])/65535;
    }
    const reflectance=optics.map(({ratio,angle})=>{
      gl.uniform1f(loc('ratio'),ratio);
      gl.uniform1f(loc('mu'),Math.cos(angle));
      return read();
    });
    gl.uniform1f(loc('ratio'),0);
    const distance=rays.map(([origin,direction])=>{
      gl.uniform3fv(loc('origin'),origin);
      gl.uniform3fv(loc('direction'),direction);
      return read()*limit;
    });
    return {reflectance,distance,error:gl.getError()};
  },{source:bankGLSL,bytes:Buffer.from(data).toString('base64'),width,height,depth,limit,optics,rays});
  assert.equal(result.error,0);
  for(const [i,{angle,ratio}] of optics.entries()){
    const expected=reference(angle,ratio),actual=result.reflectance[i];
    assert.ok(Math.abs(actual-expected)<.00003,`Fresnel ${i} expected ${expected}, got ${actual}`);
  }
  for(const [i,ray] of rays.entries()){
    const expected=firstHit(ray),actual=result.distance[i];
    assert.ok(Math.abs(actual-expected)<.03,`Bank ray ${i} expected ${expected} m, got ${actual} m`);
  }
  console.log(`GPU optics passed for ${optics.length} Fresnel values and ${rays.length} seabed rays.`);
} finally {
  map.dispose();
  await browser.close();
}
