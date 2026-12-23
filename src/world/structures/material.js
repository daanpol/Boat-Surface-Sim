// One physically based material for bridges, houses, boats at anchor and people.
// It extends MeshStandardMaterial, so sun, shadows, sky probe and the tags of
// the resolve pass come from the same code as everywhere else.
import * as T from 'three';
import {tags,tagSurface} from '../../surface-tag.js';
import {surfaces} from './surfaces.js';
import {TEXELS} from './batch.js';
import {flags,special} from './codes.js';


// Where an instance stands and how it rides the waves. The wires read it too.
export const seatGLSL=/* glsl */`
uniform highp sampler2D batchingTexture;
uniform float structureTime;
uniform vec2 swell;
vec3 turned(vec4 q,vec3 v){vec3 t=2.*cross(q.xyz,v);return v+q.w*t+cross(q.xyz,t);}
ivec2 seatTexel(int which){int across=textureSize(batchingTexture,0).x/${TEXELS};return ivec2((which%across)*${TEXELS},which/across);}
vec4 seatPart(ivec2 at,int i){return texelFetch(batchingTexture,at+ivec2(i,0),0);}
// Boats at anchor. form: heave, roll, pitch, pace. Returns the lift.
float rock(vec4 form,float seed,inout vec3 p,inout vec3 n){
  float t=structureTime*form.w+seed*60.;
  float roll=form.y*swell.y*(.8*sin(.83*t+2.)+.3*sin(1.9*t)),pitch=form.z*swell.y*(.8*sin(1.1*t+.6)+.25*sin(2.3*t));
  p=vec3(p.x-p.y*roll,p.y+p.x*roll-p.z*pitch,p.z+p.y*pitch);
  n=normalize(vec3(n.x-n.y*roll,n.y+n.x*roll-n.z*pitch,n.z+n.y*pitch));
  return form.x*swell.x*(.7*sin(t)+.3*sin(1.7*t+1.3));
}
`;

const vertexHead=seatGLSL+/* glsl */`
#if !defined(GL_ANGLE_multi_draw)
  #define gl_DrawID _gl_DrawID
  uniform int _gl_DrawID;
#endif
uniform highp usampler2D batchingIdTexture;
uniform vec3 breeze;
attribute vec4 tone;
attribute vec4 kind;
varying vec4 vTone;
varying vec2 vMetric;
varying vec3 vPlace;
flat varying vec4 vKind;
flat varying vec4 vPaint;
flat varying vec2 vFade;
vec3 decodeOctahedral(vec2 e){
  vec3 n=vec3(e,1.-abs(e.x)-abs(e.y));
  if(n.z<0.)n.xy=(1.-abs(n.yx))*vec2(n.x<0.?-1.:1.,n.y<0.?-1.:1.);
  return normalize(n);
}
vec3 unpackPaint(float v){vec3 c=vec3(floor(v/65536.),mod(floor(v/256.),256.),mod(v,256.))/255.;return c*c;}
uint listed(int i){int w=textureSize(batchingIdTexture,0).x;return texelFetch(batchingIdTexture,ivec2(i%w,i/w),0).r;}
`;

const vertexBody=/* glsl */`
uint entry=listed(int(listed(gl_DrawID))+gl_InstanceID);
int which=int(entry&0xFFFFFu);
ivec2 texel=seatTexel(which);
vec4 seat=seatPart(texel,0),spin=seatPart(texel,1),paint=seatPart(texel,2),form=seatPart(texel,3);
vFade=vec2(float((entry>>20)&127u)/127.,float((entry>>27)&1u));
int mode=int(paint.w);float seed=fract(paint.w);
vec3 shaped=position,shapedNormal=decodeOctahedral(normal.xy);
vec2 metric=uv;
int bits=int(kind.z+.5);
if(mode==1){
  // Bend a span along the road: form.x turn, form.y change of slope, per metre.
  float s=-shaped.z,a=form.x*s,b=form.y*s;
  vec3 mid=vec3(.5*form.x*s*s,.5*form.y*s*s,-s);
  mat3 turn=mat3(cos(a),0.,sin(a),0.,1.,0.,-sin(a),0.,cos(a));
  shaped=mid+turn*vec3(shaped.x,shaped.y,shaped.y*b);
  shapedNormal=normalize(turn*vec3(shapedNormal.x,shapedNormal.y-shapedNormal.z*b,shapedNormal.z+shapedNormal.y*b));
}else if(mode==2){
  // A pier or pole that is taller than its model grows above one height.
  float up=step(form.y,shaped.y)*form.x;
  shaped.y+=up;metric.y+=up;
}
if((bits&${flags.sway})!=0){
  // Cloth: waves run away from the hoist, uv.x metres from it.
  float d=uv.x,w=breeze.z,f=structureTime*(2.2+.9*w)-d*4.2+seed*40.;
  float amount=.12*min(d,2.5)*min(1.4,.25+.18*w);
  vec3 local=turned(vec4(-spin.xyz,spin.w),vec3(-breeze.y,0.,breeze.x));
  shaped+=local*(sin(f)+.45*sin(1.9*f+uv.y*3.+1.))*amount;
  shaped.y-=.10*d*d/(1.+.6*w);
  shapedNormal=normalize(shapedNormal+local*cos(f)*.35);
}
if((bits&${flags.slots})!=0&&uv.y>0.){
  // People: the arm or the upper body turns about the pivot of the figure.
  float a=uv.y*(.35*sin(structureTime*(3.+3.*seed)+seed*50.)+.15*sin(structureTime*1.7+seed*20.));
  vec3 k=vec3(0.,mode==3?vec2(1.35,0.):form.xy),q=shaped-k;
  float c=cos(a),s=sin(a);
  shaped=k+vec3(q.x*c-q.y*s,q.x*s+q.y*c,q.z);
}
vec3 lift=vec3(0.);
if(mode==3){
  // Fenders, flags and people belong to a boat: first to their place on deck.
  vec4 aside=seatPart(texel,5);
  float c=cos(aside.w),q=sin(aside.w);
  shaped=aside.xyz+vec3(shaped.x*c+shaped.z*q,shaped.y,shaped.z*c-shaped.x*q);
  shapedNormal=vec3(shapedNormal.x*c+shapedNormal.z*q,shapedNormal.y,shapedNormal.z*c-shapedNormal.x*q);
  lift.y=rock(form,seed,shaped,shapedNormal);
}
mat4 batchingMatrix=mat4(vec4(turned(spin,vec3(seat.w,0.,0.)),0.),vec4(turned(spin,vec3(0.,seat.w,0.)),0.),
  vec4(turned(spin,vec3(0.,0.,seat.w)),0.),vec4(seat.xyz+lift,1.));
`;
const vertexTail=/* glsl */`
vPlace=(batchingMatrix*vec4(shaped,1.)).xyz;
vMetric=metric;vTone=vec4(tone.rgb*tone.rgb,tone.a);
vKind=kind;vPaint=vec4(paint.rgb,seed);
if((bits&${flags.slots})!=0){
  int slot=int(uv.x*8.);
  vec4 wardrobe=seatPart(texel,4);
  if(slot>0)vTone.rgb*=unpackPaint(slot==1?wardrobe.x:slot==2?wardrobe.y:slot==3?wardrobe.z:wardrobe.w);
}else if((bits&${flags.tint})!=0)vTone.rgb*=paint.rgb;
`;

const fragmentHead=/* glsl */`
uniform highp sampler2DArray surfaceColour,surfaceRelief;
uniform sampler2D signs;
uniform float surfaceSize[${surfaces.length}];
uniform float structureTime,nightLights,ditherPhase,wetness;
varying vec4 vTone;
varying vec2 vMetric;
varying vec3 vPlace;
flat varying vec4 vKind;
flat varying vec4 vPaint;
flat varying vec2 vFade;
vec2 surfaceSlope;float surfaceRough,surfaceMetal,surfaceOpen;vec3 surfaceGlow;
float chance(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}
float screenNoise(){return fract(52.9829189*fract(dot(gl_FragCoord.xy+ditherPhase*5.588238,vec2(.06711056,.00583715))));}
// A room behind a window: walls, floor and ceiling where the view ray meets them.
vec3 room(vec2 at,vec3 dir,float id,out float lit){
  vec3 size=vec3(3.4,2.7,4.+2.*fract(id*7.1)),p=vec3(mod(at.x+id*17.,size.x),mod(at.y,size.y),0.);
  dir.z=max(dir.z,.04);
  vec3 reach=(mix(vec3(0.),size,step(0.,dir))-p)/dir;
  float t=min(reach.x,min(reach.y,reach.z));vec3 hit=p+dir*t;
  float back=step(reach.z,min(reach.x,reach.y)),floor_=step(reach.y,min(reach.x,reach.z))*step(dir.y,0.);
  vec3 wall=mix(vec3(.42,.38,.32),vec3(.34,.38,.42),fract(id*3.7));
  wall=mix(wall,vec3(.20,.13,.08),floor_);
  // Something stands in the room, a curtain hangs at one side.
  float dark=back*smoothstep(1.25,1.15,hit.y)*step(.35,fract(hit.x*.41+id*5.));
  wall*=mix(1.,.35,dark);
  lit=exp(-hit.z*.35);
  return wall*lit;
}
`;

const mapFragment=/* glsl */`
int layer=int(vKind.x+.5),bits=int(vKind.z+.5);
surfaceRough=vKind.y/255.;surfaceMetal=vKind.w/255.;surfaceOpen=vTone.a;surfaceSlope=vec2(0.);surfaceGlow=vec3(0.);
vec3 base=vTone.rgb;
#ifdef STRUCTURE_CUT
  if(vFade.x<1.){
    float n=screenNoise();
    if(vFade.y>.5?n<vFade.x:n>=vFade.x)discard;
  }
#endif
vec2 mdx=dFdx(vMetric),mdy=dFdy(vMetric);
if(layer<${surfaces.length}){
  float size=surfaceSize[layer];
  vec3 at=vec3(vMetric/size,float(layer));
  // Every second look at the same tile is moved and turned, so that no pattern repeats along a kilometre of bridge.
  vec4 c=textureGrad(surfaceColour,at,mdx/size,mdy/size),r=textureGrad(surfaceRelief,at,mdx/size,mdy/size);
  #ifdef STRUCTURE_CUT
    if(layer==${surfaces.findIndex(([n])=>n==='grid')}&&c.a<mix(.5,screenNoise(),clamp(length(mdx)*22.,0.,1.)))discard;
  #endif
  base*=c.rgb*2.;
  surfaceSlope=(r.xy-.5)*3.;surfaceRough=clamp(surfaceRough*r.z*2.,.04,1.);surfaceOpen*=r.w;
  if(layer==${surfaces.findIndex(([n])=>n==='steel')}||layer==${surfaces.findIndex(([n])=>n==='metal')})surfaceMetal*=smoothstep(1.3,1.,r.z*2.);
  bool mineral=layer==1||layer==2||(layer>=11&&layer<=15);
  if(layer>0&&layer!=${surfaces.findIndex(([n])=>n==='skin')}&&(bits&${flags.dry})==0){
    // Weather in world space. Two slow samples of the rock tile serve as noise.
    vec2 w=vec2(vPlace.x+vPlace.z*.7,vPlace.z-vPlace.x*.6);
    float slow=texture(surfaceColour,vec3(w*.021+vPlace.y*.013,15.)).a,patch_=texture(surfaceColour,vec3(w*.11+vec2(0.,vPlace.y*.09),15.)).a;
    base*=1.+.34*(slow-.45)+.16*(patch_-.45);
    float upright=1.-abs(normalize(cross(dFdx(vPlace),dFdy(vPlace))).y);
    if(mineral){
      // Rain draws dark runs down a wall, lime draws pale ones.
      float run=texture(surfaceColour,vec3(dot(w,vec2(.23,.17)),vPlace.y*.02+slow*.3,15.)).a;
      float drip=smoothstep(.50,.78,run)*upright,lime=smoothstep(.60,.80,1.-run)*upright*smoothstep(.4,.6,patch_);
      base*=1.-.42*drip*(.4+.6*slow);
      base=mix(base,base*1.35+.03,.35*lime);
      base*=mix(vec3(1.),vec3(1.,.93,.80),.5*smoothstep(.45,.7,patch_)*upright);
    }
    // Between the tides everything is dark, slippery and rough with shells.
    float tide=vPlace.y+.22*(patch_-.45)-.05;
    float band=smoothstep(.42,.16,tide);
    if(band>0.){
      vec3 weed=mix(vec3(.030,.034,.018),vec3(.075,.070,.050),smoothstep(.35,.75,patch_))*(.7+.9*c.a);
      weed=mix(weed,vec3(.20,.19,.16),.6*smoothstep(.62,.72,texture(surfaceColour,vec3(w*1.9+vPlace.y*1.7,15.)).a)*smoothstep(.34,.12,tide)*smoothstep(-.35,-.05,tide));
      base=mix(base,weed,band*.93);
      surfaceRough=mix(surfaceRough,mix(.55,.22,smoothstep(.12,-.04,tide)),band);
    }
    // The splash zone stays damp.
    base*=1.-.22*smoothstep(1.3,.3,tide)*(1.-band);
  }
  surfaceRough=mix(surfaceRough,.25,wetness*.6);base*=1.-.35*wetness;
}else if(layer==${special.glass}){
  vec3 n=normalize(cross(dFdx(vPlace),dFdy(vPlace)));
  if(dot(n,cameraPosition-vPlace)<0.)n=-n;
  vec3 ray=normalize(vPlace-cameraPosition);
  vec3 side=normalize(abs(n.y)<.95?cross(vec3(0.,1.,0.),n):vec3(1.,0.,0.)),up=cross(n,side);
  float id=chance(floor(vPlace*.31+n*.5)+vPaint.w*7.),lit;
  float near=smoothstep(.10,.02,length(mdx));
  vec3 inside=room(vMetric,vec3(dot(ray,side),dot(ray,up),-dot(ray,n)),id,lit);
  float blind=step(.62,id)*step(fract(id*13.)*1.2+.2,fract(vMetric.y/2.7));
  inside=mix(inside*.55,vec3(.50,.48,.43),blind*.7);
  float on=nightLights*step(fract(id*91.7),.42);
  surfaceGlow=mix(vec3(1.,.70,.40),vec3(1.,.86,.66),fract(id*31.))*on*(near>0.?mix(.35,1.2*lit+.5*blind,near):.35)*2.2;
  base=mix(base,base+inside*.16,near*(1.-on));
  // No two panes hang exactly in one plane.
  surfaceSlope=(vec2(fract(id*51.),fract(id*77.))-.5)*.030+.006*vec2(sin(vMetric.y*3.+id*9.),sin(vMetric.x*2.3+id*5.));
  surfaceRough=.045;surfaceMetal=0.;
}else if(layer==${special.light}){
  surfaceGlow=base*nightLights*14.;
}else{
  vec4 sign_=texture(signs,vMetric);
  #ifdef STRUCTURE_CUT
    if(sign_.a<.5)discard;
  #endif
  base=sign_.rgb/max(sign_.a,.01);
}
if((bits&${flags.night})!=0)surfaceGlow=base*nightLights*1.5;
diffuseColor.rgb=base;
`;

const normalFragment=/* glsl */`
{
  // Frame of the metric uv from its derivatives. The slope is metres per metre.
  vec3 px=dFdx(-vViewPosition),py=dFdy(-vViewPosition);
  vec3 a=cross(py,normal),b=cross(normal,px);
  vec3 tu=a*mdx.x+b*mdy.x,tv=a*mdx.y+b*mdy.y;
  float big=max(dot(tu,tu),dot(tv,tv));
  if(big>0.&&dot(surfaceSlope,surfaceSlope)>0.){
    float k=inversesqrt(big);
    // Relief fades before it can sparkle.
    float keep=layer<${surfaces.length}?smoothstep(.06,.008,length(mdx)):1.;
    normal=normalize(normal+faceDirection*(tu*k*surfaceSlope.x+tv*k*surfaceSlope.y)*keep);
  }
}
`;

const occlusion=/* glsl */`
{
  float open=surfaceOpen;
  reflectedLight.indirectDiffuse*=open;
  float nv=saturate(dot(geometryNormal,geometryViewDir));
  reflectedLight.indirectSpecular*=saturate(pow(nv+open,exp2(-16.*material.roughness-1.))-1.+open);
}
`;

function patchVertex(shader,shared){
  Object.assign(shader.uniforms,shared);
  shader.vertexShader=shader.vertexShader
    .replace('#include <batching_pars_vertex>',vertexHead)
    .replace('#include <batching_vertex>',vertexBody)
    .replace('#include <beginnormal_vertex>','vec3 objectNormal=shapedNormal;')
    .replace('#include <begin_vertex>','vec3 transformed=shaped;'+vertexTail);
}

export function makeMaterials(shared){
  const uniforms={...shared,surfaceSize:{value:surfaces.map(s=>s[1])}};
  const lit=cut=>{
    const m=new T.MeshStandardMaterial({name:cut?'Structures with holes':'Structures',roughness:1,metalness:0,side:cut?T.DoubleSide:T.FrontSide,shadowSide:T.DoubleSide});
    if(cut)m.defines={...m.defines,STRUCTURE_CUT:''};
    m.onBeforeCompile=shader=>{
      patchVertex(shader,uniforms);
      shader.fragmentShader=fragmentHead+shader.fragmentShader
        .replace('#include <map_fragment>',mapFragment)
        .replace('#include <roughnessmap_fragment>','float roughnessFactor=surfaceRough;')
        .replace('#include <metalnessmap_fragment>','float metalnessFactor=surfaceMetal;')
        .replace('#include <normal_fragment_maps>',normalFragment)
        .replace('#include <emissivemap_fragment>','totalEmissiveRadiance+=surfaceGlow;')
        .replace('#include <aomap_fragment>',occlusion);
    };
    m.customProgramCacheKey=()=>'structures'+(cut?'-cut':'');
    return tagSurface(m,tags.land);
  };
  const depth=()=>{
    const m=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking});
    m.onBeforeCompile=shader=>patchVertex(shader,uniforms);
    m.customProgramCacheKey=()=>'structures-depth';
    return m;
  };
  return {solid:lit(false),cut:lit(true),depth:depth(),cutDepth:depth(),dispose(){for(const m of [this.solid,this.cut,this.depth,this.cutDepth])m.dispose()}};
}
