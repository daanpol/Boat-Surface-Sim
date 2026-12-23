// Shared tiling maps for the fine structure of every finish: one array texture,
// one sampler. The files hold heights and tones only, because grey pictures
// compress well and do not suffer from chroma subsampling. Slopes and their
// second moment are worked out on the graphics card once, before the first
// boat is shown. tools/materials/make.py writes the files.
import {DataArrayTexture,LinearMipmapLinearFilter,LinearFilter,Mesh,NearestFilter,NoBlending,OrthographicCamera,PlaneGeometry,RepeatWrapping,ShaderMaterial,
  WebGLArrayRenderTarget} from 'three';
import {assetTexture,hasAsset} from '../assets.js';

// kind: how a and b of the file become the four channels.
//   relief  slope from a, second moment, b as it is (tone, thread direction)
//   tilt    a is a slope along V, b tone
//   flakes  a and b are slopes
//   coat    orange peel made here, scratches from b in the last two channels
//   drops   slope from a, order of appearance from b, cover
// steep: height change per texel that fills the range. aspect: V size over U.
const table={
  coat:{kind:'coat',steep:.5},drops:{kind:'drops',steep:.16},flake:{kind:'flakes'},twill:{steep:.22},forged:{steep:.09},teak:{steep:.3,aspect:4},
  mahogany:{kind:'tilt'},vinyl:{steep:.3},hide:{steep:.34},suede:{steep:.42},weave:{steep:.3},webbing:{steep:.3},carpet:{steep:.4},grain:{steep:.36},
  brushed:{steep:.4,aspect:.2},cast:{steep:.3},pebble:{steep:.32},diamond:{steep:.24},star:{steep:.2}
};
const kinds={relief:0,tilt:1,flakes:2,coat:3,drops:4};
export const layers=Object.keys(table);
export function layerIndex(name){
  const i=layers.indexOf(name);
  if(i<0)throw RangeError('Unknown detail map '+name);
  return i;
}

// Uniform objects shared by all materials: they see the maps as soon as the
// maps exist, without another program.
export const detail={map:{value:new DataArrayTexture(new Uint8Array(4),1,1,1)},ready:{value:0}};
detail.map.value.needsUpdate=true;

const vertex='void main(){gl_Position=vec4(position.xy*2.,0.,1.);}';
const fragment=/* glsl */`
precision highp float;
uniform sampler2D sheet;
uniform int kind;
uniform float steep,aspect;
const int n=512;
float a(ivec2 p){return texelFetch(sheet,ivec2(p.x&511,p.y&511),0).r;}
float b(ivec2 p){return texelFetch(sheet,ivec2((p.x&511)+n,p.y&511),0).r;}
// Scharr weights: hardly any direction is favoured.
#define SLOPE(f) vec2((3.*(f(p+ivec2(1,-1))+f(p+ivec2(1,1))-f(p+ivec2(-1,-1))-f(p+ivec2(-1,1)))+10.*(f(p+ivec2(1,0))-f(p-ivec2(1,0))))/32.,\
  (3.*(f(p+ivec2(-1,1))+f(p+ivec2(1,1))-f(p+ivec2(-1,-1))-f(p+ivec2(1,-1)))+10.*(f(p+ivec2(0,1))-f(p-ivec2(0,1))))/32.)
float lattice(ivec2 q,int period){
  q=ivec2((q.x+period)%period,(q.y+period)%period);
  vec3 v=fract(vec3(q.xyx+period)*vec3(.1031,.1030,.0973));v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float wave(vec2 x,int period){
  x*=float(period);ivec2 i=ivec2(floor(x));vec2 f=fract(x);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(lattice(i,period),lattice(i+ivec2(1,0),period),f.x),mix(lattice(i+ivec2(0,1),period),lattice(i+1,period),f.x),f.y);
}
float peel(vec2 x){return wave(x,17)+.42*wave(x+.37,41);}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec4 o=vec4(.5,.5,0.,.5);
  if(kind==3){
    vec2 x=gl_FragCoord.xy/512.,e=vec2(1./512.,0.);
    o.rg=.5+.5*clamp(vec2(peel(x+e)-peel(x-e),peel(x+e.yx)-peel(x-e.yx))/.075,-1.,1.);
    o.ba=.5+.5*clamp(SLOPE(b)/steep,-1.,1.);
  }else{
    vec2 s=kind==1?vec2(0.,2.*a(p)-1.):kind==2?2.*vec2(a(p),b(p))-1.:SLOPE(a)/steep/vec2(1.,aspect);
    s=clamp(s,-1.,1.);
    o=vec4(.5+.5*s,.5*dot(s,s),kind==2?.5:b(p));
    if(kind==4)o=vec4(o.rg,b(p),smoothstep(.02,.1,a(p)));
  }
  gl_FragColor=o;
}`;

let work;
// Loads the sheets and fills the array. Safe to call often.
export function prepareMaterials(renderer){
  return work??=build(renderer).catch(error=>{work=null;throw error});
}
async function build(renderer){
  if(!hasAsset('materials/'+layers[0]+'.webp'))return;
  const sheets=await Promise.all(layers.map(name=>assetTexture('materials/'+name+'.webp',{mipmaps:false,anisotropy:1})));
  const target=new WebGLArrayRenderTarget(512,512,layers.length,{depthBuffer:false});
  const map=target.texture;
  Object.assign(map,{name:'Finish detail',wrapS:RepeatWrapping,wrapT:RepeatWrapping,minFilter:LinearMipmapLinearFilter,magFilter:LinearFilter,generateMipmaps:true,
    anisotropy:Math.min(8,renderer.capabilities.getMaxAnisotropy())});
  const uniforms={sheet:{value:null},kind:{value:0},steep:{value:1},aspect:{value:1}};
  const quad=new Mesh(new PlaneGeometry(1,1),new ShaderMaterial({name:'Finish slopes',uniforms,vertexShader:vertex,fragmentShader:fragment,
    depthTest:false,depthWrite:false,toneMapped:false,blending:NoBlending}));
  quad.frustumCulled=false;
  const camera=new OrthographicCamera(),before=renderer.getRenderTarget();
  try{
    layers.forEach((name,i)=>{
      const {kind='relief',steep=1,aspect=1}=table[name],sheet=sheets[i];
      sheet.minFilter=sheet.magFilter=NearestFilter;
      Object.assign(uniforms.sheet,{value:sheet});
      uniforms.kind.value=kinds[kind];uniforms.steep.value=steep;uniforms.aspect.value=aspect;
      renderer.setRenderTarget(target,i);renderer.render(quad,camera);
      sheet.dispose();sheet.source.data.close?.();
    });
  }finally{renderer.setRenderTarget(before);quad.geometry.dispose();quad.material.dispose()}
  detail.map.value=map;detail.ready.value=1;
}
