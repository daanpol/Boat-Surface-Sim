// GLSL of the vegetation. Three programs share the lighting and the lookup of a
// plant: leaves, wood, and the pictures (impostors) of plants that are far away.
//
// An instance is two texels: x y z size | variant*8+yaw, tint, stand, canopy.
// stand packs how open the surroundings are (all round, east, south), canopy is
// the height of the neighbours above the foot of this plant in metres.
// A variant is five texels: tint and gloss | height, crown radius, depth range
// of its picture, colour spread | picture rectangle | crown radius and base for
// the shadow, low plant or not | centre and half size of a leaf tile that gives
// the picture its fine detail, metres it covers.

import {MIRROR} from './plant-layout.js';
import {tags} from '../surface-tag.js';

export const DRAWS=192;                       // draw ranges per call
export const LIST=256;                        // side of the list of visible plants
export const PER_ROW=1024;                    // instances per texture row
export const AZIMUTHS=8,ELEVATIONS=[0,.35,.80];   // views of a picture, elevations in radians

const lookup=/* glsl */`
precision highp usampler2D;
uniform vec4 draws[${DRAWS}];
uniform sampler2D instances,kinds;
uniform usampler2D visible;
uniform vec3 eye;                             // of the main view, also in the mirror
uniform float zoom,frame;
uniform vec4 breeze;                          // direction, strength, time
#ifdef SINGLE_DRAWS
uniform int drawIndex;
#else
#define drawIndex gl_DrawID
#endif
struct Plant{vec3 foot;float size,yaw,tint,canopy,height;vec3 stand;int kind;};
Plant plantAt(int id){
  ivec2 at=ivec2((id%${PER_ROW})*2,id/${PER_ROW});
  vec4 a=texelFetch(instances,at,0),b=texelFetch(instances,at+ivec2(1,0),0);
  Plant p;
  p.foot=a.xyz;p.size=a.w;
  p.kind=int(b.x*.125);p.yaw=b.x-8.*float(p.kind);
  p.tint=b.y;p.canopy=b.w;
  p.stand=vec3(mod(b.z,256.)/255.,mod(floor(b.z/256.),256.)/127.5-1.,floor(b.z/65536.)/127.5-1.);
  p.height=texelFetch(kinds,ivec2(1,p.kind),0).x*p.size;
  return p;
}
vec3 turned(vec3 v,vec2 cs){return vec3(v.x*cs.x+v.z*cs.y,v.y,v.z*cs.x-v.x*cs.y);}
// Where one level hands over to the next, in metres at the normal lens. The
// same three numbers are used by the list builder in plants.js.
vec3 reach(float h){return vec3(40.,12.+7.5*h,35.+14.*h+70.*exp(-.9*h));}
// Shares of a level that are visible: x grows as the level comes in, y as it
// leaves. -1 is the second level of a plant that has no near model, 4 the
// models close to the camera in the mirror.
vec2 shares(int level,float d,float h){
  vec3 r=reach(h);
  float a=level==1?r.x:level==2?r.y:level==3?r.z:0.;
  float b=level==0?r.x:level==1||level==-1?r.y:level==2?r.z:level==4?${MIRROR.toFixed(1)}:1e9;
  return vec2(a>0.?smoothstep(.88*a,a,d):1.,smoothstep(.88*b,b,d));
}
// Gusts travel with the wind over the whole coast.
float gust(vec2 p){
  float along=dot(p,breeze.xy);
  return .62+.38*sin(along*.045-breeze.w*.9+1.7*sin(p.x*.013+p.y*.017))*sin(along*.013-breeze.w*.31);
}
vec3 sway(vec3 p,Plant plant,vec4 move,vec3 n){
  float w=breeze.z*gust(plant.foot.xz),t=breeze.w,seed=plant.tint*43.,h=max(plant.height,.5);
  float high=clamp(p.y/h,0.,1.2);
  // The stem leans with the wind and rocks about that, thin tall plants most.
  float lean=high*high*h*.028*w*(1.+.55*sin(t*(2.6/(1.+.09*h))+seed));
  // Branches move on their own, tips most. Leaves shiver.
  float phase=6.283*move.y+seed;
  float branch=move.x*w*(.10+.012*h)*(sin(t*1.9+phase)+.5*sin(t*3.3+1.7*phase));
  vec3 d=vec3(breeze.x,0.,breeze.y)*(lean+branch)+vec3(0.,.35*branch-.12*lean*high,0.);
  return d+n*move.z*w*.030*sin(t*9.+phase*3.+dot(p,vec3(3.1,2.3,4.7)));
}
`;

// Light left for a leaf that lies deep in its bough. x: sun, y: sky. This is
// what breaks a card up into lit leaves and dark gaps.
const leafDepth=/* glsl */`
vec2 leafDepth(float ao){return vec2(.12+1.13*smoothstep(.12,.92,ao),.30+.80*ao);}
`;

// Light on a leaf. n is the side that is seen, open the light that reaches the
// spot: constant and direction. Everything is linear radiance.
export const plantLight=/* glsl */`
uniform sampler2D envMap;
uniform mat3 envTurn;
uniform float envGain;
uniform bool mainView;
uniform float wet;
#include <cube_uv_reflection_fragment>
// Sun after clouds and ridges, and after the shadow maps of boat and coast.
float sunAt(vec3 p){
  return getShadowMask()*sunOpen(p);
}
vec3 skyLight(vec3 n){
  vec3 c=envGain*textureCubeUV(envMap,envTurn*n,1.).rgb;
  #if NUM_HEMI_LIGHTS > 0
    c+=mix(hemisphereLights[0].groundColor,hemisphereLights[0].skyColor,.5+.5*n.y)*RECIPROCAL_PI;
  #endif
  return c;
}
${leafDepth}
vec3 plantColour(vec3 rgb,float tint,float vary){
  // Two plants never have the same green: brightness, yellow against blue.
  vec2 h=fract(tint*vec2(17.31,41.77))-.5;
  return rgb*exp(vary*(1.1*(tint-.5)+1.7*h.x))*vec3(1.+2.1*vary*h.y,1.+.35*vary*h.y,1.-1.7*vary*h.y);
}
vec3 leafLight(vec3 albedo,float through,float gloss,float rough,vec3 n,vec3 view,vec3 sunDir,vec3 sunLight,float direct,float sky,float shine){
  float k=dot(n,sunDir);
  // Leaves point everywhere. Part of the light is spread over all angles.
  float lit=mix(max(k,0.),.50,.35),back=mix(max(-k,0.),.42,.35);
  vec3 glow=albedo*vec3(1.42,1.22,.42)*through;
  float ahead=max(0.,dot(-view,sunDir));
  back*=1.+1.9*pow(ahead,5.);
  vec3 c=sunLight*direct*RECIPROCAL_PI*(albedo*lit+glow*back);
  // Shine of the wax layer: one lobe for the sun, one for the sky.
  vec3 h=normalize(sunDir+view);
  float nh=max(0.,dot(n,h)),a=rough*rough,q=nh*nh*(a*a-1.)+1.;
  float f=.04+.96*pow(1.-max(0.,dot(view,h)),5.);
  c+=sunLight*direct*gloss*shine*min(6.,a*a/(PI*q*q)*.25)*f*smoothstep(-.05,.35,k);
  vec3 ambient=skyLight(n),behind=skyLight(-n);
  c+=sky*(albedo*ambient+glow*.55*behind);
  // Sheen of the sky, from the mirrored direction. Grazing views see the pale horizon.
  vec3 mirror=envGain*textureCubeUV(envMap,envTurn*reflect(-view,n),.55).rgb;
  c+=sky*sky*gloss*(.018+.085*pow(1.-max(0.,dot(n,view)),4.))*mirror;
  return c;
}
`;

// Light that reaches a spot of the crown, from the ray cast openness of the
// plant itself and from the neighbours. x: sun, y: sky.
const reachLight=/* glsl */`
vec2 lightAt(vec4 open,vec3 n,float y,Plant plant,vec3 sunDir){
  float self=clamp(1.18*(open.x+dot(open.yzw,sunDir))-.03,0.,1.);
  float deep=clamp(1.-y/max(plant.canopy,.1),0.,1.);
  vec2 level=sunDir.xz/max(.05,length(sunDir.xz));
  float side=clamp(plant.stand.x+dot(plant.stand.yz,level),0.,1.);
  float stand=mix(1.,mix(side,1.,smoothstep(.10,1.,sunDir.y)*(1.-.75*deep)),smoothstep(0.,.55,deep));
  vec3 up=normalize(n*.6+vec3(0.,.8,0.));
  float sky=clamp(open.x+.67*dot(open.yzw,up),.02,1.);
  float around=clamp(plant.stand.x+.6*dot(plant.stand.yz,n.xz),0.,1.);
  sky*=mix(1.,.18+.82*around,smoothstep(0.,.9,deep));
  return vec2(self*stand,sky);
}
`;

// Screen noise that changes every frame, so that temporal AA turns it into a
// smooth blend. The same pattern decides both levels of a cross-fade.
const dither=/* glsl */`
uniform float frame,hashed;
float grain(float shift){
  // Even over the screen in one frame, and even over the frames in one pixel.
  float still=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  return fract(still+.61803399*mod(frame*hashed,128.)+shift);
}
`;

const shadowVertex=/* glsl */`
  // Look up shadows outside the crown: the crown shades itself by its openness.
  vec3 transformedNormal=(viewMatrix*vec4(sunDir,0.)).xyz;
  vec4 worldPosition=vec4(shadowSpot,1.);
  #include <shadowmap_vertex>
`;

const meshVaryings=/* glsl */`
varying vec2 vMap,vShare,vLight;
varying vec3 vNormal,vWorld;
varying vec4 vTone;
`;

const meshVertex=wood=>/* glsl */`
#include <common>
attribute vec4 bent,move,open;
${lookup}
${reachLight}
${meshVaryings}
#include <shadowmap_pars_vertex>
uniform vec3 sunDir;
void main(){
  vec4 draw=draws[drawIndex];
  int k=int(draw.x)+gl_InstanceID;
  Plant plant=plantAt(int(texelFetch(visible,ivec2(k%${LIST},k/${LIST}),0).r));
  vec2 cs=vec2(cos(plant.yaw),sin(plant.yaw));
  float d=distance(eye,plant.foot)*zoom;
  vShare=shares(int(draw.y),d,plant.height);
  vec3 p=turned(position,cs)*plant.size;
  vec3 n=turned(bent.xyz,cs);
  vLight=lightAt(vec4(open.x,turned(open.yzw*1.27,cs)),n,p.y,plant,sunDir);
  p+=sway(p,plant,move,n);
  vec3 shadowSpot=plant.foot+vec3(0.,.55*plant.height,0.)+sunDir*(.45*plant.height+1.);
  vWorld=plant.foot+p;
  vNormal=n;
  vMap=uv${wood?'*32.':''};
  vTone=vec4(move.w,plant.tint,bent.w,float(plant.kind));
  // Outside its range a plant shrinks to a point and costs no pixels.
  if(vShare.x<=0.||vShare.y>=1.)vWorld=plant.foot;
  gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
  ${shadowVertex}
}
`;

const meshFragment=/* glsl */`
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${meshVaryings}
uniform sampler2D kinds;
uniform vec3 sunDir;
${dither}
${plantLight}
// Frame of the texture on the surface, from screen derivatives. y points up in the image.
vec3 bump(vec3 n,vec2 xy){
  vec3 q0=dFdx(vWorld),q1=dFdy(vWorld);
  vec2 s0=dFdx(vMap),s1=dFdy(vMap);
  vec3 a=cross(q1,n),b=cross(n,q0);
  vec3 t=a*s0.x+b*s1.x,u=-(a*s0.y+b*s1.y);
  float m=max(dot(t,t),dot(u,u));
  return m==0.?n:normalize(n*sqrt(max(.02,1.-dot(xy,xy)))+(t*xy.x+u*xy.y)*inversesqrt(m));
}
`;

const leafFragment=meshFragment+/* glsl */`
uniform sampler2D leafColour,leafData;
void main(){
  vec4 t=texture2D(leafColour,vMap);
  float noise=grain(0.);
  // A sharp edge about one pixel wide, softened by the grain under temporal AA.
  float a=(t.a-.5)/max(fwidth(t.a),.06)+.5;
  if(a<mix(.5,noise,.8*hashed)||noise>vShare.x||noise<vShare.y)discard;
  vec4 data=texture2D(leafData,vMap),look=texelFetch(kinds,ivec2(0,int(vTone.w+.5)),0);
  float vary=texelFetch(kinds,ivec2(1,int(vTone.w+.5)),0).w;
  vec3 view=normalize(cameraPosition-vWorld);
  float far=length(cameraPosition-vWorld);
  vec3 n=bump(normalize(vNormal),(data.xy*2.-1.)*(1.-.5*smoothstep(20.,120.,far)));
  vec3 rgb=plantColour(t.rgb*look.rgb,vTone.y,vary)*exp(.55*(vTone.x-.5));
  rgb=mix(rgb,vec3(.30,.175,.085)*(.35+3.2*dot(rgb,vec3(.3,.6,.1))),clamp(vTone.z,0.,1.)*.85);
  if(!gl_FrontFacing){n=-n;rgb*=vec3(1.18,1.12,1.35);}
  rgb*=1.-.22*wet;
  vec2 under=leafDepth(data.w);
  float rough=mix(.40,.62,smoothstep(15.,110.,far));
  gl_FragColor=vec4(leafLight(rgb,data.z*(1.-.6*vTone.z),look.a*(1.+.8*wet),mix(rough,.28,wet*.6),n,view,sunDir,directionalLights[0].color,
    vLight.x*sunAt(vWorld)*under.x,vLight.y*under.y,1.-.75*smoothstep(25.,160.,far)),mainView?${tags.leaf}:1.);
}
`;

const woodFragment=meshFragment+/* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray barkColour,barkData;
void main(){
  float noise=grain(0.);
  if(noise>vShare.x||noise<vShare.y)discard;
  vec3 at=vec3(vMap.x,-vMap.y,floor(vTone.x*255.+.5));
  vec4 t=texture(barkColour,at),data=texture(barkData,at);
  vec3 view=normalize(cameraPosition-vWorld);
  vec3 n=bump(normalize(vNormal),(data.xy*2.-1.)*1.3);
  // Between wind and water: algae, then wood that stays wet.
  float tide=(1.-smoothstep(.05,.42,vWorld.y+.10*data.z))*step(-6.,vWorld.y);
  vec3 rgb=t.rgb*(.80+.40*fract(vTone.y*7.7));
  rgb=mix(rgb,rgb*vec3(.42,.42,.33),tide);
  rgb*=1.-.35*wet;
  float shade=.35+.65*data.z,gloss=max(.15,max(tide,wet));
  gl_FragColor=vec4(leafLight(rgb,0.,gloss,mix(.72,.34,max(tide,wet)),n,view,sunDir,directionalLights[0].color,
    vLight.x*sunAt(vWorld)*shade,vLight.y*shade,1.),mainView?${tags.land.toFixed(1)}:1.);
}
`;

// ---------------------------------------------------------------- pictures

const frameAxes=/* glsl */`
// View k of a picture: azimuth in eighths, row = elevation.
void frameAxes(float turn,int row,out vec3 f,out vec3 r,out vec3 u){
  float a=turn*${(2*Math.PI/AZIMUTHS).toFixed(7)};
  float e=row==0?${ELEVATIONS[0].toFixed(3)}:row==1?${ELEVATIONS[1].toFixed(3)}:${ELEVATIONS[2].toFixed(3)};
  f=vec3(sin(a)*cos(e),sin(e),cos(a)*cos(e));
  r=vec3(cos(a),0.,-sin(a));
  u=cross(f,r);
}
// Half width and half height of a picture that just holds the plant, seen from
// an elevation with this sine. body: height, crown radius, depth range.
vec2 frameSize(vec3 body,float rise){
  return vec2(body.y,.5*body.x*sqrt(max(0.,1.-rise*rise))+body.y*abs(rise))*1.03;
}
`;

const farVaryings=/* glsl */`
varying vec4 vView0,vView1,vView2,vView3;     // ray of the pixel in the frame of each picture
varying vec4 vCell0,vCell1,vMix;              // corners of the four pictures, their weights
varying vec4 vTone;
varying vec3 vWorld,vSpread;
varying vec2 vShare,vTurn;
varying vec4 vStand,vFine;
varying float vFineSize;
`;

const farVertex=/* glsl */`
#include <common>
${lookup}
${farVaryings}
${frameAxes}
#include <shadowmap_pars_vertex>
uniform vec3 sunDir;
uniform float nearest,pixels,photoStretch;    // where pictures begin (0 = by height), pixels per radian, width of the sheet by height
// The ray of this pixel in one picture: where it meets the middle plane, and
// how far it moves per unit of stored depth.
vec4 ray(vec3 x,vec3 v,vec2 cs,float turn,int row,vec3 body){
  vec3 f,r,u;
  frameAxes(turn,row,f,r,u);
  f=turned(f,cs);r=turned(r,cs);u=turned(u,cs);
  vec3 o=vec3(dot(x,r),dot(x,u),dot(x,f)),d=vec3(dot(v,r),dot(v,u),dot(v,f));
  vec2 s=d.xy/min(d.z,-.2),size=frameSize(body,f.y);
  return vec4((o.xy-s*o.z)/size,s*body.z/size);
}
void main(){
  Plant plant=plantAt(int(draws[drawIndex].x)+gl_InstanceID);
  vec4 body=texelFetch(kinds,ivec2(1,plant.kind),0),cell=texelFetch(kinds,ivec2(2,plant.kind),0);
  vec3 size=body.xyz*plant.size;
  float d=distance(eye,plant.foot)*zoom;
  vShare=nearest>0.?vec2(smoothstep(.85*nearest,nearest,d),0.):shares(3,d,plant.height);
  vec3 centre=vec3(0.,.5*size.x,0.);
  centre+=sway(centre,plant,vec4(0.),vec3(0.));
  centre+=plant.foot;
  vec3 look=cameraPosition-centre;
  float away=length(look);
  look/=away;
  vec3 right=normalize(vec3(look.z,0.,-look.x)),up=cross(look,right);
  vec2 half2=frameSize(size,look.y);
  vec3 x=right*position.x*half2.x+up*position.y*half2.y;
  vWorld=centre+x;
  vec2 cs=vec2(cos(plant.yaw),sin(plant.yaw));
  float turn=mod((atan(look.x,look.z)-plant.yaw)*${(AZIMUTHS/2/Math.PI).toFixed(7)},${AZIMUTHS}.);
  float a0=floor(turn),af=turn-a0,a1=mod(a0+1.,${AZIMUTHS}.);
  float e=max(0.,asin(clamp(look.y,-1.,1.)));
  int row=e<${ELEVATIONS[1].toFixed(3)}?0:1;
  float ef=row==0?e/${ELEVATIONS[1].toFixed(3)}:clamp((e-${ELEVATIONS[1].toFixed(3)})/${(ELEVATIONS[2]-ELEVATIONS[1]).toFixed(3)},0.,1.);
  // Sharper than linear: most pixels show one picture, few show a blend.
  af=smoothstep(.12,.88,af);ef=smoothstep(.10,.90,ef);
  vec3 v=normalize(vWorld-cameraPosition);
  vView0=ray(x,v,cs,a0,row,size);vView1=ray(x,v,cs,a1,row,size);
  vView2=ray(x,v,cs,a0,row+1,size);vView3=ray(x,v,cs,a1,row+1,size);
  float R=float(row);
  float tall=cell.z*photoStretch;
  vCell0=vec4(cell.x+a0*cell.z,cell.y+R*tall,cell.x+a1*cell.z,cell.y+R*tall);
  vCell1=vCell0+vec4(0.,tall,0.,tall);
  vMix=vec4((1.-af)*(1.-ef),af*(1.-ef),(1.-af)*ef,af*ef);
  // Mip level from the size on screen. Derivatives would break at the parallax steps.
  vSpread=vec3(cell.z,clamp(log2(cell.w*away/(2.*max(half2.x,half2.y)*pixels)),0.,3.6),vWorld.y-plant.foot.y);
  vec4 fine=texelFetch(kinds,ivec2(4,plant.kind),0);
  vFine=vec4(position.xy*half2/max(fine.w,.01)+plant.tint*vec2(7.,13.),fine.xy);vFineSize=fine.w>0.?fine.z:0.;
  vTone=vec4(size.y,plant.tint,body.w,float(plant.kind));
  vStand=vec4(plant.stand,plant.canopy);
  vTurn=cs;
  // Pads on the water are too flat for a picture.
  if(texelFetch(kinds,ivec2(3,plant.kind),0).z>1.5)vShare.x=0.;
  if(vShare.x<=0.||vShare.y>=1.)vWorld=centre;
  gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
  vec3 shadowSpot=centre+sunDir*(max(size.x*.5,size.y)+1.);
  ${shadowVertex}
}
`;

const farFragment=/* glsl */`
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
struct Plant{float canopy;vec3 stand;};
${reachLight}
${farVaryings}
uniform sampler2D kinds,photoColour,photoShape,photoOpen,leafColour;
uniform vec3 sunDir;
uniform float photoStretch,leafStretch;
${dither}
${plantLight}
vec3 turned(vec3 v,vec2 cs){return vec3(v.x*cs.x+v.z*cs.y,v.y,v.z*cs.x-v.x*cs.y);}
void main(){
  float noise=grain(0.);
  if(noise>vShare.x||noise<vShare.y)discard;
  // One of the four pictures around this direction, by chance in the ratio of
  // their weights. Temporal AA does the blending. Without it the nearest wins.
  vec4 w=vMix;
  float best=max(max(w.x,w.y),max(w.z,w.w)),pick=hashed>0.?fract(noise*7.31+.37):-1.;
  int k=pick<0.?(w.x==best?0:w.y==best?1:w.z==best?2:3):pick<w.x?0:pick<w.x+w.y?1:pick<w.x+w.y+w.z?2:3;
  vec4 q=k==0?vView0:k==1?vView1:k==2?vView2:vView3;
  vec2 corner=k==0?vCell0.xy:k==1?vCell0.zw:k==2?vCell1.xy:vCell1.zw,cell=vSpread.x*vec2(1.,photoStretch);
  // One step along the ray to the depth stored in the picture.
  vec2 st=clamp(q.xy*.5+.5,.004,.996);
  vec4 s=textureLod(photoShape,corner+st*cell,vSpread.y);
  // Beside a thin stem there is no depth. Take that of the surroundings.
  if(s.a<.3)s=textureLod(photoShape,corner+st*cell,vSpread.y+2.5);
  float z=s.a>.02?s.z/s.a*2.-1.:0.;
  st=q.xy+q.zw*z;
  if(max(abs(st.x),abs(st.y))>.99)discard;
  st=corner+(st*.5+.5)*cell;
  vec4 colour=textureLod(photoColour,st,vSpread.y),shape=textureLod(photoShape,st,vSpread.y),open=textureLod(photoOpen,st,vSpread.y);
  // The picture knows the shape of the crown, the leaf tile knows the leaves.
  // Its folded middle is laid over the picture at true size and fades by its own mip levels.
  vec4 fine=texture2D(leafColour,vFine.zw+vFineSize*vec2(1.,leafStretch)*(abs(fract(vFine.xy)*2.-1.)*2.-1.));
  if(vFineSize==0.)fine=vec4(vec3(.077),1.);
  float cover=colour.a-.42*(1.-fine.a)*smoothstep(1.,.55,colour.a);
  // Neighbours may show other views, so no derivatives here. The edge is about
  // one texel wide: sharp close by, soft where a texel is smaller than a pixel.
  float a=(cover-.42)/mix(.30,.75,min(1.,vSpread.y))+.5;
  if(a<mix(.5,fract(noise+.37),.85*hashed))discard;
  float inv=1./max(colour.a,.02);
  vec3 rgb=colour.rgb*inv;rgb*=rgb;
  rgb*=mix(1.,.30+9.*dot(fine.rgb,vec3(.3,.6,.1)),.55*fine.a)*(.72+.28*fine.a);
  vec2 oct=shape.xy*inv*2.-1.;
  vec3 n=vec3(oct.x,1.-abs(oct.x)-abs(oct.y),oct.y);
  if(n.y<0.)n.xz=(1.-abs(n.zx))*vec2(n.x<0.?-1.:1.,n.z<0.?-1.:1.);
  n=turned(normalize(n),vTurn);
  vec4 light=open*inv;
  light=vec4(light.x,turned((light.yzw*2.-1.)*1.27,vTurn));
  vec4 look=texelFetch(kinds,ivec2(0,int(vTone.w+.5)),0);
  float leaf=smoothstep(.0,.25,(rgb.g-rgb.r)/(rgb.g+.004)+.12);
  rgb=mix(rgb,plantColour(rgb*look.rgb,vTone.y,vTone.z),leaf);
  rgb*=1.-.22*wet;
  Plant plant=Plant(vStand.w,vStand.xyz);
  vec3 view=normalize(cameraPosition-vWorld);
  vec2 reached=lightAt(light,n,vSpread.z,plant,sunDir);
  gl_FragColor=vec4(leafLight(rgb,.62*leaf,look.a,.6,n,view,sunDir,directionalLights[0].color,reached.x*sunAt(vWorld),reached.y,.25),mainView?${tags.leaf}:1.);
}
`;

// ---------------------------------------------------------------- shadows on the ground

// Every tree casts one card that faces the sun and carries the picture that was
// taken from that side: the real outline of the crown for two triangles.
const casterVertex=/* glsl */`
#include <common>
${lookup}
${frameAxes}
uniform vec3 sunDir;
uniform float photoStretch;
varying vec2 vMap;
void main(){
  Plant plant=plantAt(int(draws[drawIndex].x)+gl_InstanceID);
  vec4 body=texelFetch(kinds,ivec2(1,plant.kind),0),cell=texelFetch(kinds,ivec2(2,plant.kind),0);
  float low=texelFetch(kinds,ivec2(3,plant.kind),0).z;
  vec3 size=body.xyz*plant.size;
  vec3 right=normalize(vec3(sunDir.z,0.,-sunDir.x)),up=cross(sunDir,right),x=plant.foot+vec3(0.,.5*size.x,0.);
  vec2 half2=frameSize(size,sunDir.y);
  if(low<.5&&size.x>1.2)x+=right*position.x*half2.x+up*position.y*half2.y;
  float turn=floor(mod((atan(sunDir.x,sunDir.z)-plant.yaw)*${(AZIMUTHS/2/Math.PI).toFixed(7)}+.5,${AZIMUTHS}.));
  float row=sunDir.y<${Math.sin((ELEVATIONS[0]+ELEVATIONS[1])/2).toFixed(3)}?0.:sunDir.y<${Math.sin((ELEVATIONS[1]+ELEVATIONS[2])/2).toFixed(3)}?1.:2.;
  vMap=cell.xy+(vec2(turn,row)+position.xy*.5+.5)*cell.z*vec2(1.,photoStretch);
  gl_Position=projectionMatrix*viewMatrix*vec4(x,1.);
}
`;
const casterFragment=/* glsl */`
#include <common>
#include <packing>
varying vec2 vMap;
uniform sampler2D photoColour;
void main(){
  if(textureLod(photoColour,vMap,1.5).a<.45)discard;
  gl_FragColor=packDepthToRGBA(gl_FragCoord.z);
}
`;

// ---------------------------------------------------------------- taking the pictures

// All views of all variants are drawn in one call. A job is one plant in one
// view: cell centre and half size in clip space, view | offset, yaw | row and
// size of the plant | light between its neighbours, tint.
const photoVertex=wood=>/* glsl */`
precision highp float;
uniform sampler2D jobs,kinds;
uniform vec3 sunDir;
#ifdef SINGLE_DRAWS
uniform int drawIndex;
#else
#define drawIndex gl_DrawID
#endif
in vec4 bent,move,open;
out vec2 vMap;out vec3 vNormal,vWorld;out vec4 vOpen,vTone;out float vDepth;
${frameAxes}
vec3 turned(vec3 v,vec2 cs){return vec3(v.x*cs.x+v.z*cs.y,v.y,v.z*cs.x-v.x*cs.y);}
void main(){
  ivec2 at=ivec2(0,drawIndex);
  vec4 cell=texelFetch(jobs,at,0),place=texelFetch(jobs,at+ivec2(1,0),0),more=texelFetch(jobs,at+ivec2(2,0),0),stand=texelFetch(jobs,at+ivec2(3,0),0);
  vec2 cs=vec2(cos(place.w),sin(place.w));
  vec3 p=turned(position,cs)+place.xyz;
  vec3 f,r,u;
  frameAxes(cell.w,int(more.x),f,r,u);
  vec3 q=p-vec3(0.,.5*more.y,0.),body=vec3(more.y,more.z,more.w);
  vDepth=dot(q,f)/body.z;
  gl_Position=vec4(cell.xy+vec2(dot(q,r),dot(q,u))/frameSize(body,f.y)*cell.z,-vDepth*.5,1.);
  #ifdef USE_REVERSED_DEPTH_BUFFER
    gl_Position.z=vDepth*.5+.5;
  #endif
  vMap=uv${wood?'*32.':''};
  vNormal=turned(bent.xyz,cs);vWorld=p;vTone=vec4(move.w,stand.w,bent.w,0.);
  // Neighbours in a group of trees take light away, more so further down.
  vec4 o=vec4(open.x,turned(open.yzw*1.27,cs));
  float deep=smoothstep(0.,.8,1.-p.y/max(.1,more.y));
  vec3 s=mix(vec3(1.,0.,0.),stand.xyz,deep);
  vOpen=vec4(o.x*s.x+(o.y*s.y+o.w*s.z)*.33,o.yzw*s.x+vec3(s.y,0.,s.z)*o.x);
}
`;
const photoFragment=(wood)=>/* glsl */`
precision highp float;precision highp sampler2DArray;
in vec2 vMap;in vec3 vNormal,vWorld;in vec4 vOpen,vTone;in float vDepth;
layout(location=0) out vec4 colour;
layout(location=1) out vec4 shape;
layout(location=2) out vec4 light;
${wood?'uniform sampler2DArray barkColour,barkData;':'uniform sampler2D leafColour,leafData;'}
${leafDepth}
void main(){
  vec3 n=normalize(vNormal),rgb;
  float shade;
  ${wood?`
  vec3 at=vec3(vMap.x,-vMap.y,floor(vTone.x*255.+.5));
  rgb=texture(barkColour,at).rgb;shade=.35+.65*texture(barkData,at).z;`:`
  vec4 t=texture(leafColour,vMap);
  if(t.a<.5)discard;
  vec2 under=leafDepth(texture(leafData,vMap).w);shade=.5*(under.x+under.y);
  rgb=t.rgb*exp(.55*(vTone.x-.5));
  rgb=mix(rgb,vec3(.30,.175,.085)*(.35+3.2*dot(rgb,vec3(.3,.6,.1))),clamp(vTone.z,0.,1.)*.85);
  if(!gl_FrontFacing){n=-n;rgb*=vec3(1.18,1.12,1.35);}`}
  // Square root keeps the dark greens apart in eight bits.
  colour=vec4(sqrt(rgb),1.);
  vec2 o=n.xz/(abs(n.x)+abs(n.y)+abs(n.z));
  if(n.y<0.)o=(1.-abs(o.yx))*vec2(o.x<0.?-1.:1.,o.y<0.?-1.:1.);
  shape=vec4(o*.5+.5,vDepth*.5+.5,1.);
  light=vec4(clamp(vOpen.x*shade,0.,1.),clamp(vOpen.yzw*shade/1.27,-1.,1.)*.5+.5);
}
`;
// Four samples per texel, from a scratch target of twice the size.
const shrinkFragment=/* glsl */`
precision highp float;
uniform sampler2D a,b,c;
uniform ivec2 origin;
layout(location=0) out vec4 colour;
layout(location=1) out vec4 shape;
layout(location=2) out vec4 light;
vec4 four(sampler2D m,ivec2 p){
  return .25*(texelFetch(m,p,0)+texelFetch(m,p+ivec2(1,0),0)+texelFetch(m,p+ivec2(0,1),0)+texelFetch(m,p+ivec2(1,1),0));
}
void main(){
  ivec2 p=2*(ivec2(gl_FragCoord.xy)-origin);
  colour=four(a,p);shape=four(b,p);
  float n=0.;light=vec4(0.);
  for(int k=0;k<4;k++){ivec2 q=p+ivec2(k%2,k/2);float w=texelFetch(a,q,0).a;light+=w*texelFetch(c,q,0);n+=w;}
  light*=.25;
}
`;

export const shaders={leafVertex:meshVertex(false),woodVertex:meshVertex(true),leafFragment,woodFragment,farVertex,farFragment,
  casterVertex,casterFragment,photoLeafVertex:photoVertex(false),photoWoodVertex:photoVertex(true),
  photoLeafFragment:photoFragment(false),photoWoodFragment:photoFragment(true),shrinkFragment};
