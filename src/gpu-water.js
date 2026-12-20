import {foamRetention} from './foam.js';
import * as T from 'three';
import {makeBands} from './spectral.js';

// ANGLE's backend is chosen by the browser. A Vulkan string can also
// describe SwiftShader, so identify software before labelling hardware.
export function graphicsDevice(renderer){
  if(!renderer)return {name:'CPU',hardware:false};
  const gl=renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info');
  const label=info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'';
  const software=/swiftshader|llvmpipe|software renderer|basic render|warp rasterizer/i.test(label);
  const api=label.match(/Vulkan(?: [\d.]+)?|Direct3D\w+|Metal|OpenGL/i)?.[0];
  const name=software?'Software WebGL 2':api?'WebGL 2 · '+api:'WebGL 2';
  return {name,hardware:!software};
}

// Scatter the sparse, seeded coefficients directly to bit-reversed
// texel centres. Two real fields share each complex transform. Only
// these time-independent amplitudes and frequencies cross from the CPU.
function coefficients(bins,N){
  const vertices=new Float32Array(2*bins.length);
  for(let i=0,j=0;i<bins.length;i+=6)for(let side=0;side<2;side++){
    const cell=bins[i+side]/2,sign=side?-1:1;
    vertices[j++]=cell%N;
    vertices[j++]=Math.floor(cell/N);
    vertices[j++]=bins[i+2];
    vertices[j++]=sign*bins[i+3];
    vertices[j++]=sign*bins[i+4];
    vertices[j++]=bins[i+5];
  }
  const geo=new T.BufferGeometry(),buffer=new T.InterleavedBuffer(vertices,6);
  geo.setAttribute('position',new T.InterleavedBufferAttribute(buffer,3,0));
  geo.setAttribute('motion',new T.InterleavedBufferAttribute(buffer,3,3));
  return geo;
}
const initVertex=`
  attribute vec3 motion;
  uniform float seconds,side;
  varying vec2 field;
  void main(){
    float theta=motion.x-seconds*motion.y;
    vec2 h=position.z*vec2(cos(theta),sin(theta));
    field=h+motion.z*vec2(-h.y,h.x);
    gl_PointSize=1.;
    gl_Position=vec4((position.xy+.5)*(2./side)-1.,0.,1.);
  }`;
const fftFragment=`
  uniform sampler2D src;
  uniform ivec2 axis;
  uniform int stride;
  void main(){
    ivec2 pixel=ivec2(gl_FragCoord.xy);
    int index=pixel.x*axis.x+pixel.y*axis.y;
    ivec2 first=pixel-axis*(index & stride);
    float phase=3.14159265359*float(index & (2*stride-1))/float(stride);
    vec2 a=texelFetch(src,first,0).rg;
    vec2 b=texelFetch(src,first+axis*stride,0).rg;
    vec2 value=a+b*cos(phase)+vec2(-b.y,b.x)*sin(phase);
    gl_FragColor=vec4(value,0.,1.);
  }`;
const packFragment=`
  uniform int side;
  uniform sampler2D src;
  void main(){
    ivec2 p=ivec2(gl_FragCoord.xy);
    ivec2 mask=ivec2(side-1);
    ivec2 x=ivec2(1,0),y=ivec2(0,1);
    float dx=texelFetch(src,(p+x)&mask,0).r-texelFetch(src,(p-x)&mask,0).r;
    float dy=texelFetch(src,(p+y)&mask,0).r-texelFetch(src,(p-y)&mask,0).r;
    vec2 slope=vec2(dx,dy)*float(mask.x+1)/160.;
    gl_FragColor=floor(vec4(slope,texelFetch(src,p,0).rg)+128.5)/255.;
  }`;

// RG are the two display masks. Keep the low bytes in BA to avoid a
// frozen tail from rounding weak foam back to the same value each tick.
const crestFragment=`
  uniform sampler2D largeWave,midWave,history;
  uniform float retain,bias;
  uniform int side;
  void main(){
    ivec2 p=ivec2(gl_FragCoord.xy);
    ivec2 a=p*textureSize(largeWave,0)/side,b=p*textureSize(midWave,0)/side;
    vec2 compression=vec2(texelFetch(largeWave,a,0).a,texelFetch(midWave,b,0).a)*255.;
    vec2 fresh=(compression-bias-vec2(167.,172.))/vec2(27.,28.);
    vec4 old=retain>0.?texelFetch(history,p,0):vec4(0.);
    vec2 carry=(old.rg*256.+old.ba)/257.*vec2(retain,retain*retain);
    vec2 v=floor(clamp(max(carry,fresh),0.,1.)*65535.);
    gl_FragColor=vec4(floor(v/256.),mod(v,256.))/255.;
  }`;

function material(fragmentShader,uniforms,vertexShader='void main(){gl_Position=vec4(position,1.);}'){
  return new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,
    blending:T.NoBlending,depthTest:false,depthWrite:false,toneMapped:false});
}

function tile(size){
  return new T.WebGLRenderTarget(size,size,{depthBuffer:false,
    wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping,
    minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter,generateMipmaps:true});
}

export class GPUWaterMaps {
  constructor(renderer,size,crestSize){
    const sizes=this.sizes=Array.isArray(size)?size:[size,size,size];
    size=Math.max(...sizes);
    crestSize??=Math.max(sizes[0],sizes[1]);
    this.renderer=renderer;this.size=size;this.gpu=true;this.ready=false;
    this.camera=new T.Camera();
    this.clear=new T.Color();
    this.work=[0,1].map(()=>new T.WebGLRenderTarget(size,size,{
      type:T.FloatType,format:T.RGFormat,depthBuffer:false,
      minFilter:T.NearestFilter,magFilter:T.NearestFilter}));
    this.output=sizes.map(tile);
    this.history=[tile(crestSize),tile(crestSize)];
    this.maps=this.output.map(t=>t.texture);
    [this.large,this.medium,this.fine]=this.maps;
    this.crests={mask:this.history[0].texture,reset:()=>{this.lastFoam=undefined},
      dispose:()=>{for(const t of this.history)t.dispose()}};
    const U=value=>({value});
    this.initial=material('varying vec2 field;void main(){gl_FragColor=vec4(field,0.,1.);}',
      {seconds:U(0),side:U(size)},initVertex);
    this.bands=makeBands(sizes).map((bins,i)=>new T.Points(coefficients(bins,sizes[i]),this.initial));
    for(const points of this.bands)points.frustumCulled=false;
    const src=U(null);
    this.fft=material(fftFragment,{src,axis:U(new T.Vector2()),stride:U(1)});
    this.pack=material(packFragment,{src,side:U(size)});
    this.foam=material(crestFragment,{side:U(crestSize),largeWave:U(this.large),midWave:U(this.medium),history:U(null),bias:U(0),retain:U(0)});
    const plane=new T.BufferGeometry();
    plane.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    this.quad=new T.Mesh(plane,this.fft);
    this.quad.frustumCulled=false;
  }

  _pass(material,target){
    this.quad.material=material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad,this.camera);
  }

  update(time,anisotropy=1,{normalSpeed=1,crestLife,crestThreshold=1}={}){
    const r=this.renderer,filterChanged=anisotropy!==this.filter;
    if(time===this.time&&!filterChanged&&time===this.lastFoam&&this.speed===normalSpeed)return;
    this.speed=normalSpeed;
    const target=r.getRenderTarget(),auto=r.autoClear,alpha=r.getClearAlpha();
    r.getClearColor(this.clear);
    try{
      r.autoClear=false;
      r.setClearColor(0,0);
      if(filterChanged){
        // Three sets texture parameters when a render target is allocated.
        for(const t of [...this.output,...this.history]){
          if(this.ready)t.dispose();
          t.texture.anisotropy=anisotropy;
        }
        this.filter=anisotropy;
        this.lastFoam=undefined;
      }
      const fft=this.fft.uniforms;
      for(let i=0;i<3;i++){
        // Reuse the largest FFT workspace. Packing and butterflies read
        // only the active lower-left square, even with mixed resolutions.
        const n=this.sizes[i];
        for(const target of this.work)target.viewport.set(0,0,n,n);
        this.initial.uniforms.side.value=this.pack.uniforms.side.value=n;
        this.initial.uniforms.seconds.value=i===2?time*normalSpeed:time;
        r.setRenderTarget(this.work[0]);
        r.clear(true,false,false);
        r.render(this.bands[i],this.camera);
        let source=0;
        for(let axis=0;axis<2;axis++){
          fft.axis.value.set(1-axis,axis);
          for(let stride=1;stride<n;stride*=2){
            fft.stride.value=stride;
            fft.src.value=this.work[source].texture;
            source=1-source;
            this._pass(this.fft,this.work[source]);
          }
        }
        fft.src.value=this.work[source].texture;
        this._pass(this.pack,this.output[i]);
      }
      const dt=time-this.lastFoam;
      this.foam.uniforms.retain.value=dt===0?1:foamRetention(dt,crestLife);
      this.foam.uniforms.bias.value=(crestThreshold-1)*35;
      this.foam.uniforms.history.value=this.lastFoam===undefined?this.large:this.history[0].texture;
      this._pass(this.foam,this.history[1]);
      this.history.reverse();
      this.crests.mask=this.history[0].texture;
      this.lastFoam=this.time=time;
      this.ready=true;
    }finally{
      r.setRenderTarget(target);
      r.setClearColor(this.clear,alpha);
      r.autoClear=auto;
    }
  }

  dispose(){
    for(const points of this.bands)points.geometry.dispose();
    this.quad.geometry.dispose();
    for(const x of [...this.work,...this.output,this.fft,this.pack,this.foam,this.initial])x.dispose();
  }
}
