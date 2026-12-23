import * as T from 'three';
import {cascadeCount,cascadeLayout,seaSpectra,slopeVariance} from './spectral.js';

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

// Full-screen passes of the sea share one triangle, one camera and the
// bookkeeping of the renderer state around a batch of them.
export class ScreenPasses{
  constructor(renderer){
    this.renderer=renderer;
    this.camera=new T.Camera();
    this.clear=new T.Color();
    const plane=new T.BufferGeometry();
    plane.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    this.quad=new T.Mesh(plane);
    this.quad.frustumCulled=false;
  }
  batch(work){
    const r=this.renderer,target=r.getRenderTarget(),auto=r.autoClear;
    try{r.autoClear=false;work()}
    finally{r.setRenderTarget(target);r.autoClear=auto}
  }
  draw(material,target,layer=0){
    this.quad.material=material;
    this.renderer.setRenderTarget(target,layer);
    this.renderer.render(this.quad,this.camera);
  }
  dispose(){this.quad.geometry.dispose()}
}
export function screenMaterial(name,fragmentShader,uniforms,defines={}){
  return new T.ShaderMaterial({name,uniforms,defines,fragmentShader,glslVersion:T.GLSL3,
    vertexShader:'out vec2 uv0;void main(){uv0=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}',
    blending:T.NoBlending,depthTest:false,depthWrite:false,toneMapped:false});
}

// All tiles sit side by side in one strip, so one pass transforms all of them.
// Eight real fields share four complex transforms: height, its two slopes, the
// two horizontal displacements and their three derivatives.
const loop=1200;
const evolve=/* glsl */`
layout(location=0) out highp vec4 first;
layout(location=1) out highp vec4 second;
uniform highp sampler2D amplitudes;
uniform float span[LAYERS],clock[LAYERS];
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  int layer=p.x/SIZE;
  first=second=vec4(0.);
  vec4 h0=texelFetch(amplitudes,p,0);
  if(h0==vec4(0.))return;
  ivec2 n=ivec2(p.x-layer*SIZE,p.y);
  vec2 k=vec2(n-SIZE*ivec2(greaterThanEqual(n,ivec2(SIZE/2))))*(6.28318530718/span[layer]);
  float l=length(k),r=l/370.;
  // Every wave repeats after LOOP seconds. The phase stays exact in a long trial.
  float turns=floor(sqrt(9.80665*l*(1.+r*r))*(LOOP/6.28318530718)+.5);
  float phase=6.28318530718*fract(turns*(clock[layer]/LOOP));
  vec2 e=vec2(cos(phase),-sin(phase));
  vec2 h=vec2(h0.x*e.x-h0.y*e.y,h0.x*e.y+h0.y*e.x)+vec2(h0.z*e.x-h0.w*e.y,-h0.z*e.y-h0.w*e.x);
  vec2 ih=vec2(-h.y,h.x),d=k/l;
  first=vec4(d.x*ih-d.y*h,h-k.x*d.y*ih);
  second=vec4(k.x*ih-k.y*h,-(k.x*d.x*h+k.y*d.y*ih));
}`;
// Stockham autosort, any radix up to eight.
const butterfly=/* glsl */`
layout(location=0) out highp vec4 first;
layout(location=1) out highp vec4 second;
uniform highp sampler2D sourceA,sourceB;
uniform int radix,block;
uniform bool vertical;
vec4 turnBy(vec4 v,vec2 w){return vec4(v.x*w.x-v.y*w.y,v.x*w.y+v.y*w.x,v.z*w.x-v.w*w.y,v.z*w.y+v.w*w.x);}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  int start=vertical?0:p.x/SIZE*SIZE,i=vertical?p.y:p.x-start,m=block/radix;
  int from=i/block*m+i%m;
  float angle=6.28318530718*float(i%block)/float(block);
  first=second=vec4(0.);
  for(int j=0;j<radix;j++){
    int at=from+j*(SIZE/radix);
    ivec2 q=vertical?ivec2(p.x,at):ivec2(start+at,p.y);
    vec2 w=vec2(cos(angle*float(j)),sin(angle*float(j)));
    first+=turnBy(texelFetch(sourceA,q,0),w);
    second+=turnBy(texelFetch(sourceB,q,0),w);
  }
}`;
// Water particles gather at the crests. Look up which particle arrives at each
// texel, so the stored picture is a plain height field with sharp crests and
// flat troughs. RG slope, B height, A compression of the surface (0 = none).
const settle=/* glsl */`
out highp vec4 wave;
uniform highp sampler2D sourceA,sourceB;
uniform float chop,metres;
uniform int layer;
vec4 look(highp sampler2D source,vec2 at){
  vec2 f=fract(at);
  ivec2 a=ivec2(floor(at)),b=a+1;
  a=(a&(SIZE-1));b=(b&(SIZE-1));
  int x=layer*SIZE;
  return mix(mix(texelFetch(source,ivec2(x+a.x,a.y),0),texelFetch(source,ivec2(x+b.x,a.y),0),f.x),
             mix(texelFetch(source,ivec2(x+a.x,b.y),0),texelFetch(source,ivec2(x+b.x,b.y),0),f.x),f.y);
}
void main(){
  vec2 p=floor(gl_FragCoord.xy),q=p;
  float reach=chop*float(SIZE)/metres;
  for(int i=0;i<4;i++)q=p-reach*look(sourceA,q).xy;
  vec4 a=look(sourceA,q),b=look(sourceB,q);
  vec3 m=vec3(1.+chop*b.z,chop*a.w,1.+chop*b.w);
  float area=m.x*m.z-m.y*m.y;
  vec2 slope=vec2(m.z*b.x-m.y*b.y,m.x*b.y-m.y*b.x)/max(.18,area);
  wave=vec4(clamp(slope,-2.5,2.5),a.z,1.-area);
}`;

export function radices(size){
  const list=[];
  for(let bits=Math.log2(size);bits>0;){
    const take=bits===4||bits===2?2:Math.min(3,bits);
    list.push(2**take);bits-=take;
  }
  return list;
}

const neutral=()=>{
  const t=new T.DataArrayTexture(new Uint16Array(4*cascadeCount),1,1,cascadeCount);
  t.format=T.RGBAFormat;t.type=T.HalfFloatType;t.wrapS=t.wrapT=T.RepeatWrapping;t.needsUpdate=true;
  return t;
};

// The animated tiles of the wind sea and the numbers the shader needs to know
// about them. Without float render targets the surface keeps its Gerstner waves
// and shows the missing ripples as roughness.
export class WaveMaps{
  constructor(renderer,size=256){
    this.size=size;
    this.gpu=!!renderer?.extensions?.has('EXT_color_buffer_float');
    const U=value=>({value}),four=()=>new T.Vector4();
    this.uniforms={
      seaWaves:U(null),bandSpan:U(four()),bandTurn:U(four()),
      bandAlong:U(four()),bandAcross:U(four()),bandFrom:U(four()),bandTo:U(four()),bareSlope:U(0)
    };
    if(!this.gpu){this.uniforms.seaWaves.value=neutral();return}
    this.passes=new ScreenPasses(renderer);
    const strip=[size*cascadeCount,size];
    this.work=[0,1].map(()=>new T.WebGLRenderTarget(...strip,{count:2,type:T.FloatType,
      minFilter:T.NearestFilter,magFilter:T.NearestFilter,depthBuffer:false}));
    const target=this.target=new T.WebGLArrayRenderTarget(size,size,cascadeCount,{type:T.HalfFloatType,
      wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping,minFilter:T.LinearMipmapLinearFilter,
      magFilter:T.LinearFilter,generateMipmaps:true,depthBuffer:false,anisotropy:16});
    target.texture.name='Wind sea';
    this.uniforms.seaWaves.value=target.texture;
    this.amplitudes=new T.DataTexture(new Float32Array(4*size*size*cascadeCount),...strip,T.RGBAFormat,T.FloatType);
    const defines={SIZE:size,LAYERS:cascadeCount,LOOP:loop.toFixed(1)};
    const spans=cascadeLayout(size).map(c=>c.span);
    this.evolve=screenMaterial('Sea waves · time',evolve,{amplitudes:U(this.amplitudes),span:U(spans),clock:U(new Float32Array(cascadeCount))},defines);
    this.fft=screenMaterial('Sea waves · transform',butterfly,{sourceA:U(null),sourceB:U(null),radix:U(2),block:U(2),vertical:U(false)},defines);
    this.settle=screenMaterial('Sea waves · surface',settle,{sourceA:U(null),sourceB:U(null),chop:U(1),metres:U(1),layer:U(0)},defines);
    this.spans=spans;
  }

  // `sea` comes from windSea(). Rebuild the amplitudes only when it changes.
  // The two finest tiles can be stretched and turned against the wind.
  set(sea,chop,{scale=1,turn=0}={}){
    const key=JSON.stringify(sea),fresh=key!==this.key;
    if(chop!==this.chop)this.time=undefined;
    this.chop=chop;
    // Without a graphics card only the statistics matter.
    if(fresh)this.layers=seaSpectra(this.gpu?this.size:64,sea);
    const layers=this.layers,u=this.uniforms,fine=i=>i>1;
    u.bandSpan.value.set(...layers.map((l,i)=>1/(l.span*(fine(i)?scale:1))));
    u.bandTurn.value.set(...layers.map((l,i)=>l.turn+(fine(i)?turn:0)));
    u.bandAlong.value.set(...layers.map(l=>l.along));
    u.bandAcross.value.set(...layers.map(l=>l.across));
    u.bandFrom.value.set(...layers.map((l,i)=>l.lostFrom+(fine(i)?Math.log2(scale):0)));
    u.bandTo.value.set(...layers.map((l,i)=>l.lostTo+(fine(i)?Math.log2(scale):0)));
    if(!fresh)return;
    this.key=key;this.time=undefined;
    this.height=layers.map(l=>l.height);
    // Waves too short for the finest tile only ever show as roughness.
    const known=layers.reduce((s,l)=>s+l.along+l.across,0);
    u.bareSlope.value=sea.wind?.5*Math.max(.0004,Math.min(.35*slopeVariance(sea.wind),slopeVariance(sea.wind)-known)):.00002;
    if(!this.gpu)return;
    const strip=this.amplitudes.image.data,N=this.size,W=N*cascadeCount;
    layers.forEach((l,i)=>{
      for(let y=0;y<N;y++)strip.set(l.data.subarray(4*y*N,4*(y+1)*N),4*(y*W+i*N));
    });
    this.amplitudes.needsUpdate=true;
  }

  // `ripples` scales the clock of the two finest tiles.
  update(time,ripples=1){
    if(!this.gpu||(time===this.time&&ripples===this.ripples))return;
    this.time=time;this.ripples=ripples;
    const {passes,work,target}=this,clock=this.evolve.uniforms.clock.value;
    clock.set([time,time,time*ripples,time*ripples].map(t=>t%loop));
    passes.batch(()=>{
      passes.draw(this.evolve,work[0]);
      let from=0;
      const u=this.fft.uniforms;
      for(const vertical of [false,true]){
        u.vertical.value=vertical;
        let block=1;
        for(const radix of radices(this.size)){
          u.block.value=block*=radix;u.radix.value=radix;
          [u.sourceA.value,u.sourceB.value]=work[from].textures;
          from=1-from;
          passes.draw(this.fft,work[from]);
        }
      }
      const s=this.settle.uniforms;
      [s.sourceA.value,s.sourceB.value]=work[from].textures;
      s.chop.value=this.chop;
      for(let i=0;i<cascadeCount;i++){
        s.layer.value=i;s.metres.value=this.spans[i];
        // One mip chain for all layers, after the last of them.
        target.texture.generateMipmaps=i===cascadeCount-1||!this.allocated;
        passes.draw(this.settle,target,i);
        this.allocated=true;
      }
      target.texture.generateMipmaps=true;
    });
  }

  // Sampler settings of a render target are fixed when it is allocated.
  filter(level){
    if(!this.gpu||this.target.texture.anisotropy===level)return;
    this.target.texture.anisotropy=level;
    this.target.dispose();this.allocated=false;this.time=undefined;
  }

  dispose(){
    this.uniforms.seaWaves.value?.dispose();
    if(!this.gpu)return;
    this.passes.dispose();this.amplitudes.dispose();
    for(const x of [...this.work,this.target,this.evolve,this.fft,this.settle])x.dispose();
  }
}

// Shared by the vertex and the fragment stage. Positions are material metres in
// the wind frame, x downwind. Each tile is turned, so its seams never show.
export const waveMapGLSL=/* glsl */`
uniform highp sampler2DArray seaWaves;
uniform vec4 bandSpan,bandTurn,bandAlong,bandAcross,bandFrom,bandTo;
uniform float bareSlope;
// Rotate the plane by -angle. Slopes come back with v*turnAway(angle).
mat2 turnAway(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
// RG slope along and across the wind, B height, A squeeze.
vec4 waveTile(int i,vec2 q,vec2 dx,vec2 dy,float angle,vec2 origin){
  mat2 r=turnAway(angle);
  vec4 w=textureGrad(seaWaves,vec3(r*q*bandSpan[i]+origin,float(i)),r*dx*bandSpan[i],r*dy*bandSpan[i]);
  w.xy=w.xy*r;
  return w;
}
`;
