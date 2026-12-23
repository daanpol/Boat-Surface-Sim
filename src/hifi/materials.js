// One family of physical materials for every surface on board. The name of a
// material in the model picks a row of surfaces.js, a row is a set of uniforms,
// so paint, varnish, vinyl and brushed metal share a handful of programs.
//
// Layers, from the eye inwards: clear coat with its own smooth normal, orange
// peel and hairline scratches; the finish itself with fine relief from shared
// tiling maps; colour, occlusion and metalness from the model. Relief that a
// pixel cannot resolve turns into roughness instead of glitter.
import {MeshPhysicalMaterial,FrontSide,DoubleSide,Color,Vector4} from 'three';
import {finishOf} from './surfaces.js';
import {detail,layerIndex} from './detail-maps.js';

const declarations=/* glsl */`
uniform highp sampler2DArray detailMaps;
uniform float detailReady,yardDetail,yardContactGain;
// layer, repeats per metre across and along, slope gain
uniform vec4 keelDetail;
// roughness, tone, share of the relief in the coat, darkening when wet
uniform vec4 keelBlend;
// orange peel slope, scratches, anisotropy, direction of the fibres
uniform vec4 keelCoat;
// perforation, hose rings, metal flakes, back light
uniform vec4 keelExtra;
// wet film, drops, back light level, spare
uniform vec4 keelWet;
// width of a plank, width of the seam, spread of the plank colours, shine of the seam
uniform vec4 keelBoard;
uniform vec3 keelSeam;
// roughness below a clear coat, or 0 without one
uniform float keelBase;
// share of the second layer of grain, gleam from inside the fibres of wood
uniform float keelLong,keelOwn;
float keelCoatRough;
varying vec3 keelPoint;
#ifndef KEEL_BOX
varying vec2 keelUv;
#endif
#define KEEL_COAT_LAYER ${layerIndex('coat')}.
#define KEEL_DROP_LAYER ${layerIndex('drops')}.
vec2 keelAcross,keelGradX,keelGradY;
vec3 keelT,keelB;
vec4 keelTexel;
float keelVariance;
float keelOpen;

// Metric surface coordinates: the model's own, or a box projection for meshes
// without any. Gradients come from the smooth position, so the seams between
// the sides of the box stay invisible.
void keelFrame(vec3 n){
#ifdef KEEL_BOX
  vec3 dx=dFdx(keelPoint),dy=dFdy(keelPoint),f=abs(cross(dx,dy));
  bool top=f.y>=max(f.x,f.z),end=f.z>f.x&&!top;
  keelAcross=top?keelPoint.xz:end?keelPoint.yx:keelPoint.yz;
  keelGradX=top?dx.xz:end?dx.yx:dx.yz;
  keelGradY=top?dy.xz:end?dy.yx:dy.yz;
#else
  keelAcross=keelUv;keelGradX=dFdx(keelUv);keelGradY=dFdy(keelUv);
#endif
  vec3 px=dFdx(-vViewPosition),py=dFdy(-vViewPosition);
  vec3 a=cross(py,n),b=cross(n,px);
  keelT=a*keelGradX.x+b*keelGradY.x;
  keelB=a*keelGradX.y+b*keelGradY.y;
  keelT*=inversesqrt(max(dot(keelT,keelT),1e-20));
  keelB*=inversesqrt(max(dot(keelB,keelB),1e-20));
}
vec4 keelFetch(vec2 at,vec2 scale,float layer){
  return textureGrad(detailMaps,vec3(at*scale,layer),keelGradX*scale,keelGradY*scale);
}
vec3 keelBend(vec3 n,vec2 slope){return normalize(n-slope.x*keelT-slope.y*keelB);}
`;

// Colour and occlusion, before the lights.
const colour=/* glsl */`
{
  keelOpen=1.;
  #ifdef USE_COLOR_ALPHA
    keelOpen=vColor.a;
  #endif
  keelFrame(normalize(vNormal));
  keelTexel=vec4(.5,.5,0.,.5);
  vec2 at=keelAcross;
  float shade=1.,seam=0.;
  if(keelBoard.x>0.){
    // Every plank is another piece of the same few boards. Far away, where a
    // pixel covers several, they fade to their mean and do not flicker.
    float x=at.x/keelBoard.x,i=floor(x),h=fract(sin(i*12.9898)*43758.5453);
    float width=max(abs(keelGradX.x),abs(keelGradY.x))/keelBoard.x+1e-4;
    at.y+=h*7.3;at.x+=keelBoard.x*floor(16.*fract(h*7.7));
    shade+=keelBoard.z*(2.*fract(h*31.7)-1.)*(1.-smoothstep(.4,1.6,width));
    // Exact share of the seam in the width of the pixel.
    float share=keelBoard.y/keelBoard.x,from=x+.5*share-.5*width,to=from+width;
    seam=clamp((floor(to)*share+min(fract(to),share)-floor(from)*share-min(fract(from),share))/width,0.,1.);
  }
  if(detailReady*yardDetail>0.&&keelDetail.x>=0.)keelTexel=keelFetch(at,keelDetail.yz,keelDetail.x);
  float tone=2.*keelTexel.a-1.;
  if(keelLong>0.){
    // Long quiet grain: the same wood once more, larger and shifted, hides the repeat.
    tone=mix(tone,2.*keelFetch(at+vec2(.071,.33),keelDetail.yz*vec2(.62,.27),keelDetail.x).a-1.,keelLong*detailReady);
  }
  diffuseColor.rgb*=shade*(1.+yardDetail*keelBlend.y*tone);
  if(seam>0.){
    diffuseColor.rgb=mix(diffuseColor.rgb,keelSeam*(1.+.35*keelBoard.w*keelBlend.y*tone),seam);
    keelTexel=mix(keelTexel,vec4(.5,.5,0.,.5),seam*(1.-.6*keelBoard.w));
  }
  diffuseColor.rgb*=1.-keelBlend.w*keelWet.x*(1.-seam);
}
`;

const relief=/* glsl */`
vec3 keelSmooth=normal;
{
  #if defined(USE_ROUGHNESSMAP)&&defined(USE_CLEARCOAT)
    // The map holds the gloss that one sees. That is the coat while it is
    // glossy, and film or matt lettering has no gloss at all.
    keelCoatRough=mix(.25*roughnessFactor+.03,.9*roughnessFactor,smoothstep(.3,.55,roughnessFactor));
    roughnessFactor=max(keelBase,.8*roughnessFactor);
  #endif
  // Plain colours and lettering in a livery have no flakes.
  float gain=keelDetail.w*yardDetail*mix(1.,smoothstep(.08,.5,metalnessFactor),keelExtra.z);
  vec2 slope=(2.*keelTexel.rg-1.)*gain;
  // Second moment minus the square of the mean: the part of the relief that
  // this pixel only sees as a wider highlight.
  keelVariance=gain*gain*max(0.,2.*keelTexel.b-dot(2.*keelTexel.rg-1.,2.*keelTexel.rg-1.));
  if(keelExtra.y>0.){
    // A corrugated hose: rings every 6 mm along its length.
    float w=length(vec2(keelGradX.y,keelGradY.y)),fade=1.-smoothstep(.0012,.0045,w);
    float a=keelAcross.y*1047.2;
    slope.y+=.62*keelExtra.y*fade*cos(a);
    diffuseColor.rgb*=1.-.45*keelExtra.y*fade*smoothstep(.1,-1.,sin(a));
    keelVariance+=.19*keelExtra.y*(1.-fade);
  }
  if(keelExtra.x>0.){
    // Perforated leather: 1.3 mm holes on a 5 mm staggered grid.
    vec2 g=keelAcross/.005;g.x+=.5*mod(floor(g.y),2.);
    float w=max(length(keelGradX),length(keelGradY)),fade=1.-smoothstep(.0011,.0035,w);
    float hole=1.-smoothstep(.10,.17,length(fract(g)-.5));
    diffuseColor.rgb*=1.-keelExtra.x*mix(.055,.86*hole,fade);
    keelOpen*=1.-.8*hole*fade*keelExtra.x;
  }
  roughnessFactor=clamp(roughnessFactor*(1.+yardDetail*keelBlend.x*(2.*keelTexel.a-1.)),.03,1.);
  roughnessFactor=mix(roughnessFactor,min(roughnessFactor,.16),.8*keelWet.x*step(.001,keelBlend.w));
  normal=keelBend(normal,slope);
  // Peel, scratches and drops bend the outer surface only.
  vec2 outer=slope*keelBlend.z;
  if(detailReady*(keelCoat.x+keelCoat.y)>0.){
    vec4 c=2.*keelFetch(keelAcross,vec2(8.3333),KEEL_COAT_LAYER)-1.;
    outer+=detailReady*yardDetail*(keelCoat.x*c.rg+.11*keelCoat.y*c.ba);
  }
  if(detailReady*keelWet.y>.01){
    vec4 d=keelFetch(keelAcross,vec2(7.143),KEEL_DROP_LAYER);
    float on=smoothstep(1.-keelWet.y,1.05-keelWet.y,d.b);
    outer+=1.1*on*(2.*d.rg-1.);
    keelOpen*=1.-.18*on*d.a;
  }
  keelSmooth=keelBend(keelSmooth,outer);
}
`;

// Only indirect light loses visibility. Direct sun has its own shadow.
const occlusion=/* glsl */`
{
  float visibility=max(.06,1.-(1.-keelOpen)*yardContactGain);
  reflectedLight.indirectDiffuse*=visibility;
  float nv=saturate(dot(geometryNormal,geometryViewDir));
  reflectedLight.indirectSpecular*=computeSpecularOcclusion(nv,visibility,material.roughness);
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect*=computeSpecularOcclusion(saturate(dot(geometryClearcoatNormal,geometryViewDir)),visibility,material.clearcoatRoughness);
  #endif
  #ifdef USE_SHEEN
    sheenSpecularIndirect*=visibility;
  #endif
  if(keelExtra.w>0.)totalEmissiveRadiance+=keelExtra.w*keelWet.z*diffuseColor.rgb*vec3(1.,.78,.52);
}
`;

const shading=/* glsl */`
{
  // Widen both lobes by the bend of the surface inside the pixel (Tokuyoshi
  // and Kaplanyan 2019) and by the unresolved relief.
  vec3 nx=dFdx(nonPerturbedNormal),ny=dFdy(nonPerturbedNormal);
  float bend=min(.18,.318*(dot(nx,nx)+dot(ny,ny)));
  float a2=pow2(pow2(max(roughnessFactor,.0525)));
  material.roughness=min(1.,sqrt(sqrt(a2+bend+keelVariance)));
  // The gleam of wood comes from inside the fibres and carries their colour.
  if(keelOwn>0.)material.specularColor=keelOwn*diffuseColor.rgb;
  #ifdef USE_CLEARCOAT
    material.clearcoat=clearcoat;
    #ifdef USE_ROUGHNESSMAP
      float seen=max(keelCoatRough,clearcoatRoughness);
    #else
      float seen=clearcoatRoughness;
    #endif
    float c2=pow2(pow2(max(seen,.045)));
    material.clearcoatRoughness=min(1.,sqrt(sqrt(c2+bend+keelBlend.z*keelBlend.z*keelVariance)));
  #endif
  #ifdef USE_ANISOTROPY
    vec3 line=keelCoat.w<.5?keelB:keelCoat.w<1.5?keelT:keelB;
    if(keelCoat.w>2.5){
      float turn=3.14159265*keelTexel.a;
      line=cos(turn)*keelT+sin(turn)*keelB;
    }else if(keelCoat.w>1.5)line=mix(keelT,keelB,step(.5,keelTexel.a));
    line=normalize(line-normal*dot(line,normal));
    // Two bundles in one pixel cancel each other: fade to an even gloss.
    float near=1.-smoothstep(.0012,.006,max(length(keelGradX),length(keelGradY)));
    material.anisotropy=keelCoat.z*(keelCoat.w>1.5?near:1.);
    material.alphaT=mix(pow2(material.roughness),1.,pow2(material.anisotropy));
    material.anisotropyB=line;
    material.anisotropyT=cross(line,normal);
  #endif
  #ifdef USE_SHEEN
    material.sheenColor=sheenColor*mix(1.,.35,keelWet.x);
  #endif
}
`;

// The boat chooser has no environment map. A soft studio strip and its two
// hemisphere colours give polished parts something to mirror.
const studio=/* glsl */`
#if (NUM_HEMI_LIGHTS > 0) && !defined(USE_ENVMAP)
{
  #ifdef USE_CLEARCOAT
    vec3 face=geometryClearcoatNormal;float r=material.clearcoatRoughness;
  #else
    vec3 face=geometryNormal;float r=material.roughness;
  #endif
  vec3 ray=reflect(-geometryViewDir,face);
  float h=dot(ray,hemisphereLights[0].direction),blur=r*r;
  vec3 room=mix(.073*hemisphereLights[0].groundColor,.24*hemisphereLights[0].skyColor,smoothstep(-.03-blur,.03+blur,h));
  room+=hemisphereLights[0].skyColor*(1.-smoothstep(.06,.099+.27*blur,abs(h-.29)))*(.66-.62*blur);
  float nv=saturate(dot(face,geometryViewDir));
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect+=room*F_Schlick(material.clearcoatF0,1.,nv)*(1.-.86*blur);
  #else
    reflectedLight.indirectSpecular+=room*F_Schlick(material.specularColor,1.,nv)*(1.-.86*blur);
  #endif
}
#endif
`;

const vertexHead=/* glsl */`
varying vec3 keelPoint;
#ifndef KEEL_BOX
varying vec2 keelUv;
#endif
`;

const U=value=>({value});
// Weather on board, one record per boat. boat.js advances it.
export const weatherState=()=>({value:new Vector4(0,0,0,0)});
const dry=weatherState();

const controls=new WeakMap();
export const finishState=material=>controls.get(material);

const directions={v:0,u:1,mask:2,angle:3};
function fibres(look){
  if(look.layer==='twill')return directions.mask;
  if(look.layer==='forged')return directions.angle;
  return look.across?directions.u:directions.v;
}

// Shared by new and old models. options: {color, roughness, metalness, map,
// normalMap, aoMap, roughnessMap, metalnessMap, side, contact, box, weather}.
// contact: COLOR_0 carries occlusion in its alpha. box: the mesh has no UVs.
export function finishMaterial(name,{contact=false,box=false,weather=dry,side=FrontSide,vertexColors=contact,...options}={}){
  const {id,look}=finishOf(name);
  const coated=look.coat>0;
  // A model states the gloss that one sees. Under a coat that is the gloss of
  // the coat, and the layer below keeps the roughness of its pigment.
  const gloss=options.roughness??.5;
  const mat=new MeshPhysicalMaterial({...options,side,vertexColors,name:String(name),
    roughness:coated&&look.base!==null&&!options.roughnessMap?Math.max(look.base,.8*gloss):gloss,
    metalness:look.metal===undefined?options.metalness??0:Math.max(options.metalness??0,look.metal),
    clearcoat:look.coat,clearcoatRoughness:Math.max(.045,coated&&gloss<.3&&!options.roughnessMap?Math.min(look.coatRough,.25*gloss+.03):look.coatRough),
    ior:look.ior,specularIntensity:Math.min(1,look.specular),
    anisotropy:look.brush,sheen:look.sheen,sheenRoughness:look.sheenRough});
  if(look.specular>1)mat.specularColor.setScalar(look.specular);
  if(look.sheen)mat.sheenColor.copy(mat.color).lerp(new Color(1,1,1),look.sheenTint);
  mat.userData.surface=id;
  const state={roughness:mat.roughness,metalness:mat.metalness,clearcoat:mat.clearcoat,clearcoatRoughness:mat.clearcoatRoughness,sheen:mat.sheen,
    detail:U(1),contact:U(1)};
  controls.set(mat,state);
  const layer=look.layer===null?-1:layerIndex(look.layer);
  const uniforms={
    detailMaps:detail.map,detailReady:detail.ready,yardDetail:state.detail,yardContactGain:state.contact,keelWet:weather,
    keelDetail:U(new Vector4(layer,1/look.tile[0],1/look.tile[1],look.relief)),
    keelBlend:U(new Vector4(look.rough,look.tone,look.follow,look.wetDark)),
    keelCoat:U(new Vector4(look.peel,look.scratch,look.brush,fibres(look))),
    keelBase:U(coated?look.base??0:0),
    keelBoard:U(new Vector4(look.board,look.caulk,look.boardTint,look.seamWood)),keelSeam:U(new Color(look.seam)),keelLong:U(look.long),keelOwn:U(look.own??0),
    keelExtra:U(new Vector4(look.holes??0,look.ribs??0,look.layer==='flake'?1:0,look.lit??0))
  };
  mat.userData.uniforms=uniforms;
  if(box)mat.defines.KEEL_BOX=1;
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader=vertexHead+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      keelPoint=transformed;
      #ifndef KEEL_BOX
        keelUv=uv;
      #endif`);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>','#include <clipping_planes_pars_fragment>\n'+declarations)
      .replace('#include <color_fragment>','#include <color_fragment>\n'+colour)
      .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+relief)
      .replace('#include <clearcoat_normal_fragment_maps>',`#include <clearcoat_normal_fragment_maps>
        #ifdef USE_CLEARCOAT
          clearcoatNormal=keelSmooth;
        #else
          normal=keelBlend.z>.5?keelSmooth:normal;
        #endif`)
      .replace('#include <lights_physical_fragment>','#include <lights_physical_fragment>\n'+shading)
      .replace('#include <lights_fragment_end>','#include <lights_fragment_end>\n'+studio)
      .replace('#include <aomap_fragment>','#include <aomap_fragment>\n'+occlusion);
  };
  mat.customProgramCacheKey=()=>'keel-finish-3'+(box?'-box':'');
  return mat;
}

// Lets one end of a hose follow another part. UV1.x says how far each vertex
// belongs to the other end, bend is the way that end has moved.
export function bendable(material,bend){
  const hook=material.onBeforeCompile,key=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,renderer){
    hook.call(this,shader,renderer);
    shader.uniforms.keelBendTo={value:bend};
    shader.vertexShader=`uniform mat4 keelBendTo;
#ifndef USE_UV1
attribute vec2 uv1;
#endif
`+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed=mix(transformed,(keelBendTo*vec4(transformed,1.)).xyz,uv1.x);');
  };
  material.customProgramCacheKey=()=>key+'-hose';
  return material;
}

const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
// User edits always start from the values of the model, so a slider never
// accumulates. env.finishes[family] holds only what the user changed.
export function setFinish(material,env){
  const state=controls.get(material);
  if(!state)return;
  const edit=env.finishes?.[material.userData.surface];
  material.roughness=clamp(state.roughness+(edit?.roughness??0),.03,1);
  material.metalness=edit?.metalness??state.metalness;
  if(state.clearcoat>0){
    material.clearcoat=edit?.clearcoat??state.clearcoat;
    material.clearcoatRoughness=edit?.clearcoatRoughness??state.clearcoatRoughness;
  }
  if(state.sheen>0)material.sheen=edit?.sheen??state.sheen;
  if(state.detail)state.detail.value=edit?.detail??1;
  if(material.aoMap)material.aoMapIntensity=env.xray?0:Math.min(1.5,(env.contactAO??1)*(env.ao??1));
  if(state.contact)state.contact.value=env.xray?0:(env.contactAO??1)*(env.ao??1);
}
export const registerFinish=(material,surface,state)=>{material.userData.surface=surface;controls.set(material,state);return material};
export {FrontSide,DoubleSide};
