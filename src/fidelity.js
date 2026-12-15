import * as T from 'three';

/*!
 * AMD FidelityFX Super Resolution 1, adapted for WebGL 2 from ffx_fsr1.h
 * https://github.com/GPUOpen-Effects/FidelityFX-FSR
 * Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */

// Both passes operate on tone-mapped, display-encoded RGB. Use explicit
// clamped fetches in place of the texture gathers unavailable in WebGL 2.
const inputGLSL=/* glsl */`
uniform sampler2D sourceMap;
vec3 readRGB(ivec2 p){
  return texelFetch(sourceMap,clamp(p,ivec2(0),textureSize(sourceMap,0)-1),0).rgb;
}
`;

const easu=/* glsl */`
${inputGLSL}
uniform vec2 outputSize;
float luma(vec3 c){return dot(c,vec3(.5,1.,.5));}

// Bilinearly blend the direction and confidence of the four local gradients.
// Opposing slopes reduce confidence, keeping isolated detail isotropic.
void edge(inout vec3 field, float w, float n, float l, float c, float r, float s){
  vec2 slope=vec2(r-l,s-n);
  vec2 span=max(abs(vec2(l,n)-c),abs(vec2(r,s)-c));
  vec2 confidence=min(vec2(1.),abs(slope)/max(span,vec2(1.e-6)));
  field+=w*vec3(slope,dot(confidence,confidence));
}

// Windowed Lanczos-2 approximation in a local, edge-aligned ellipse.
void accumulate(inout vec4 sum, vec3 c, vec2 offset, mat2 ellipse, float lobe){
  vec2 v=ellipse*offset;
  float rr=min(dot(v,v),1./lobe);
  float base=.4*rr-1.;
  float window=lobe*rr-1.;
  sum+=vec4(c,1.)*((1.5625*base*base-.5625)*window*window);
}

void main(){
  vec2 source=gl_FragCoord.xy*vec2(textureSize(sourceMap,0))/outputSize-.5;
  ivec2 origin=ivec2(floor(source));
  vec2 f=fract(source);
  vec3 b=readRGB(origin+ivec2(0,-1)),c=readRGB(origin+ivec2(1,-1));
  vec3 e=readRGB(origin+ivec2(-1,0)),p=readRGB(origin);
  vec3 g=readRGB(origin+ivec2(1,0)),h=readRGB(origin+ivec2(2,0));
  vec3 i=readRGB(origin+ivec2(-1,1)),j=readRGB(origin+ivec2(0,1));
  vec3 k=readRGB(origin+ivec2(1,1)),l=readRGB(origin+ivec2(2,1));
  vec3 n=readRGB(origin+ivec2(0,2)),o=readRGB(origin+ivec2(1,2));

  vec3 field=vec3(0.);
  edge(field,(1.-f.x)*(1.-f.y),luma(b),luma(e),luma(p),luma(g),luma(j));
  edge(field,    f.x *(1.-f.y),luma(c),luma(p),luma(g),luma(h),luma(k));
  edge(field,(1.-f.x)*    f.y, luma(p),luma(i),luma(j),luma(k),luma(n));
  edge(field,    f.x *    f.y, luma(g),luma(j),luma(k),luma(l),luma(o));
  vec2 axis=dot(field.xy,field.xy)<1./32768.?vec2(1.,0.):normalize(field.xy);
  float confidence=.25*field.z*field.z;
  float stretch=1./max(abs(axis.x),abs(axis.y));
  vec2 scale=mix(vec2(1.),vec2(stretch,.5),confidence);
  mat2 ellipse=mat2(scale*vec2(axis.x,-axis.y),scale*axis.yx);
  float lobe=mix(.5,.21,confidence);

  vec4 sum=vec4(0.);
  accumulate(sum,b,vec2( 0,-1)-f,ellipse,lobe);
  accumulate(sum,c,vec2( 1,-1)-f,ellipse,lobe);
  accumulate(sum,e,vec2(-1, 0)-f,ellipse,lobe);
  accumulate(sum,p,vec2( 0, 0)-f,ellipse,lobe);
  accumulate(sum,g,vec2( 1, 0)-f,ellipse,lobe);
  accumulate(sum,h,vec2( 2, 0)-f,ellipse,lobe);
  accumulate(sum,i,vec2(-1, 1)-f,ellipse,lobe);
  accumulate(sum,j,vec2( 0, 1)-f,ellipse,lobe);
  accumulate(sum,k,vec2( 1, 1)-f,ellipse,lobe);
  accumulate(sum,l,vec2( 2, 1)-f,ellipse,lobe);
  accumulate(sum,n,vec2( 0, 2)-f,ellipse,lobe);
  accumulate(sum,o,vec2( 1, 2)-f,ellipse,lobe);
  vec3 lo=min(min(p,g),min(j,k)),hi=max(max(p,g),max(j,k));
  gl_FragColor=vec4(clamp(sum.rgb/max(sum.a,1.e-6),lo,hi),1.);
}`;

const rcas=/* glsl */`
${inputGLSL}
uniform float gain;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec3 c=readRGB(p);
  vec3 n=readRGB(p+ivec2(0,-1)),s=readRGB(p+ivec2(0,1));
  vec3 w=readRGB(p+ivec2(-1,0)),e=readRGB(p+ivec2(1,0));
  vec3 lo=min(min(n,s),min(w,e)),hi=max(max(n,s),max(w,e));
  // Use the most conservative channel to avoid hue shifts near saturation.
  vec3 dark=min(lo,c)/max(4.*hi,vec3(1.e-6));
  vec3 light=(1.-max(hi,c))/max(4.*(1.-lo),vec3(1.e-6));
  vec3 limit=min(dark,light);
  float lobe=-gain*min(.1875,min(limit.r,min(limit.g,limit.b)));
  gl_FragColor=vec4((c+lobe*(n+s+w+e))/(1.+4.*lobe),1.);
}`;

function stage(name,fragmentShader,uniforms){
  return new T.ShaderMaterial({
    name,uniforms:{sourceMap:{value:null},...uniforms},fragmentShader,
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false
  });
}

function target(name){
  const buffer=new T.WebGLRenderTarget(1,1,{
    type:T.UnsignedByteType,colorSpace:T.NoColorSpace,depthBuffer:false,generateMipmaps:false
  });
  buffer.texture.name=name;
  return buffer;
}

export class FidelityFX {
  constructor(){
    this.upscale=stage('FSR 1 EASU',easu,{outputSize:{value:new T.Vector2()}});
    this.sharpen=stage('FSR 1 RCAS',rcas,{gain:{value:0}});
    this.expanded=target('FSR 1 upscaled');
    this.sharp=target('FSR 1 sharpened');
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    this.screen=new T.Mesh(geometry,this.upscale);
    this.screen.frustumCulled=false;
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
  }
  resolve(renderer,texture,width,height,sharpness=.6){
    const previous=renderer.getRenderTarget();
    try{
      this.expanded.setSize(width,height);
      this.upscale.uniforms.outputSize.value.set(width,height);
      this.upscale.uniforms.sourceMap.value=texture;
      this.screen.material=this.upscale;
      renderer.setRenderTarget(this.expanded);
      renderer.render(this.screen,this.camera);
      if(!(sharpness>0))return this.expanded.texture;

      this.sharp.setSize(width,height);
      this.sharpen.uniforms.sourceMap.value=this.expanded.texture;
      // Linear gain, equivalent to setting the RCAS reduction to -log2(gain) stops.
      this.sharpen.uniforms.gain.value=Math.min(sharpness,1);
      this.screen.material=this.sharpen;
      renderer.setRenderTarget(this.sharp);
      renderer.render(this.screen,this.camera);
      return this.sharp.texture;
    }finally{
      renderer.setRenderTarget(previous);
    }
  }
  dispose(){
    this.screen.geometry.dispose();
    this.upscale.dispose();this.sharpen.dispose();
    this.expanded.dispose();this.sharp.dispose();
  }
}
