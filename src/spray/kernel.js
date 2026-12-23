import {emitterGLSL,totalsRow} from './emitters.js';
import {dryInteriorGLSL} from '../dry-interior.js';

// Kinds of parcels. The number is stored with each one and decides its flight.
export const kinds={cluster:0,drop:1,mist:2,crest:3};
export const kindGLSL=Object.entries(kinds).map(([k,v])=>`const int ${k.toUpperCase()}=${v};`).join('\n');

// State of a parcel, four texels:
//   A  position (m), age (s). A negative age is an empty place.
//   B  velocity (m/s), whole part = 32 x linear drag, fraction = quadratic drag
//   C  radius (m), cross section of its drops (m²), life (s), 4 x family + kind + seed
//   D  velocity of the source, and for mist the time it leaves the liquid,
//      otherwise the number of the step in which it met the sea
export const stateGLSL=/* glsl */`
${kindGLSL}
uniform highp sampler2D parcelA,parcelB,parcelC,parcelD;
int kindOf(vec4 c){return int(c.w)&3;}
int familyOf(vec4 c){return int(c.w)>>2;}
float seedOf(vec4 c){return fract(c.w);}
`;

// Integer hash (Jarzynski and Olano, 2020). The same serial number gives the
// same parcel on every machine and at every frame rate.
export const randomGLSL=/* glsl */`
uvec3 scramble(uvec3 v){
  v=v*1664525u+1013904223u;
  v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;
  v^=v>>16u;
  v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;
  return v;
}
vec3 random3(uint id,uint salt){return vec3(scramble(uvec3(id,salt,0x5bad1982u))>>8u)/16777216.;}
// Smooth noise with three independent channels, 0 to 1.
vec3 ripple3(vec2 p){
  vec2 cell=floor(p),f=p-cell;
  f=f*f*(3.-2.*f);
  uvec2 i=uvec2(ivec2(cell));
  vec3 a=random3(i.x,i.y),b=random3(i.x+1u,i.y),c=random3(i.x,i.y+1u),d=random3(i.x+1u,i.y+1u);
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}`;

// Height of the visible sea in a square around the boat, red channel.
export const seaMapGLSL=/* glsl */`
uniform sampler2D seaMap;
uniform vec3 seaRect; // centre x and z, 1 / span
vec2 seaUV(vec2 p){return vec2(p.x-seaRect.x,seaRect.y-p.y)*seaRect.z+.5;}
float seaHeight(vec2 p){return textureLod(seaMap,clamp(seaUV(p),.002,.998),0.).r;}
`;

const airGLSL=/* glsl */`
uniform vec2 windSpeed;
uniform vec4 hullPlace;    // transom at the waterline, half beam
uniform vec4 hullCourse;   // horizontal heading, speed over ground, length
uniform float clock;

// A few plane waves, each across its own direction, so the flow neither
// gathers nor thins the spray. Lengths run from 7 m down to 0.9 m.
vec3 eddies(vec3 p,float t){
  vec3 v=vec3(0.);
  v+=vec3(.00,.80,.60)*sin(dot(p,vec3(.92,.00,.00))+.9*t);
  v+=vec3(.79,.00,.61)*sin(dot(p,vec3(-.96,.62,1.24))+1.7*t+1.3);
  v+=vec3(.70,.55,.00)*sin(dot(p,vec3(1.31,-1.67,1.72))-2.6*t+4.1);
  v+=vec3(.00,-.52,.55)*sin(dot(p,vec3(-3.24,2.02,1.91))+3.9*t+2.2);
  v+=vec3(.48,.00,-.43)*sin(dot(p,vec3(3.72,4.16,4.15))-5.6*t+.7);
  return v;
}
// Wind near the water, turbulence, and the air that a fast hull drags along.
vec3 airAt(vec3 p){
  float height=clamp(p.y*.12,0.,1.);
  vec3 air=vec3(windSpeed.x,0.,windSpeed.y)*(.55+.45*height);
  vec2 d=p.xz-hullPlace.xz;
  float behind=-dot(d,hullCourse.xy),across=dot(d,vec2(-hullCourse.y,hullCourse.x));
  float speed=hullCourse.z,reach=hullCourse.w;
  float wake=exp(-max(0.,behind)/(1.6*reach))*smoothstep(-reach,-.5*reach,behind);
  vec2 off=vec2(across/1.7,max(0.,p.y-hullPlace.y)/1.3)/hullPlace.w;
  float narrow=exp(-dot(off,off));
  air.xz+=hullCourse.xy*(speed*.42*wake*narrow*smoothstep(-.1*reach,.12*reach,behind));
  float stir=.30+.05*length(windSpeed)+.050*speed*exp(-length(d)/(3.*reach));
  return air+stir*eddies(p,clock);
}
`;

const birthGLSL=/* glsl */`
uniform highp sampler2D emitterTable;
uniform int emitterCount;
uniform uvec4 serials;     // parcels made before this step, per kind

// Emitters are listed with running totals. Find the one that owns a number.
int ownerOf(int n,int slot){
  int lo=0,hi=emitterCount-1;
  for(int i=0;i<8&&lo<hi;i++){
    int mid=(lo+hi+1)>>1;
    if(int(texelFetch(emitterTable,ivec2(${totalsRow},mid),0)[slot])<=n)lo=mid;else hi=mid-1;
  }
  return lo;
}

// How open the sheet is at a place q (m) on the edge and a moment t (s).
// Streaks follow the stream: a few centimetres wide, a tenth of a second long.
float opening(float q,float t){
  return .40*ripple3(vec2(q*6.3,t*5.)).x+.34*ripple3(vec2(q*18.+31.,t*12.)).y+.26*ripple3(vec2(q*2.2+77.,t*19.)).z;
}

void born(int kind,int n,out vec4 A,out vec4 B,out vec4 C,out vec4 D){
  readEmitter(emitterTable,ownerOf(n,kind));
  uint id=serials[kind]+uint(n),salt=uint(kind)*16u;
  vec3 a=random3(id,salt),b=random3(id,salt+1u),c=random3(id,salt+2u),d=random3(id,salt+3u);

  // Try three places on the edge and moments in the step. Keep the one where
  // most water leaves, so gaps appear without wasting a parcel.
  vec2 best=a.xy;
  float most=-1.;
  for(uint i=0u;i<3u;i++){
    vec3 r=random3(id,salt+8u+i);
    float q=row_lane+r.x*row_reach,t=clock-dt*(1.-r.y);
    float flow=mix(r.z,opening(q,t),row_streaks);
    if(row_beat>0.)flow+=.30*cos(6.2831853*(t-clock+row_phase)/row_beat);
    if(flow>most){most=flow;best=r.xy;}
  }
  float q=row_lane+best.x*row_reach,age=dt*(1.-best.y),t=clock-age;

  // Smooth noise over the edge and time moves whole folds of the sheet. The
  // parcels are samples of that surface, so ridges and fingers form where it
  // turns over, as they do in a splash.
  vec3 fold=.40*ripple3(vec2(q*.55,t*6.1))+.27*ripple3(vec2(q*1.7+9.,t*19.))
           +.20*ripple3(vec2(q*4.6+23.,t*53.))+.13*ripple3(vec2(q*11.+41.,t*139.));
  fold=clamp((fold-.5)*2.6,-1.,1.);
  // Neighbours on the sheet leave with almost the same velocity. That is what
  // makes rims, ridges and fingers. Only strays scatter around it.
  bool core=c.x<row_core,stray=c.x>.90;
  float loose=stray?.85:core?.10:.20;
  // Water leaves in surges a few metres long. The strong ones carry most of
  // the water and fly farthest, so dark gaps open between bright fingers.
  float surge=.58*ripple3(vec2(q*.42+113.,t*8.5)).x+.42*ripple3(vec2(q*1.25+57.,t*25.)).y;
  surge=smoothstep(.34,.67,surge);
  float w=clamp(.5+(a.z-.5)*loose+.62*row_ragged*fold.x,0.,1.08);
  float u=clamp(.44+(b.x-.5)*1.5*loose+.80*row_ragged*fold.y,0.,1.12);
  float v=mix(clamp(.5+(b.y-.5)*(core?.45:1.),0.,1.),w,row_bond);
  float pace=mix(row_slow,1.,clamp(.46+.62*row_ragged*fold.z+.52*(surge-.45)+(b.z-.5)*1.5*loose,0.,1.));
  float lane=opening(q,t);
  float share=mix(1.,(.03+1.9*surge)*(.12+7.*lane*lane*lane*lane),min(1.,1.25*row_streaks))*(stray?.45:1.);
  if(row_beat>0.)pace*=1.+.028*cos(6.2831853*(t-clock+row_phase)/row_beat);

  vec3 away=row_side*mix(row_side0,row_side1,w)+row_run*mix(row_run0,row_run1,v)+row_rise*mix(row_rise0,row_rise1,u);
  vec3 velocity=row_base+pace*away;
  velocity+=(random3(id,salt+4u)+random3(id,salt+5u)-1.)*row_chaos*(core?.6:stray?2.4:1.);

  A=vec4(row_origin+best.x*row_edge+(velocity-row_source)*age,age);
  C.w=float(4*int(row_family)+kind)+min(d.z,.9999);
  D=vec4(row_source,-1.);
  float drag=row_drag,aero;
  if(kind==DROP){
    // Few large drops, many small ones. Small ones stop sooner.
    float size=row_bead*(.34+.7*d.x*d.x+2.6*pow(d.x,14.));
    aero=min(.45,.00052/size);
    C.xyz=vec3(size,.7854*size*size,row_life);
    drag*=.5;
  }else if(kind==MIST){
    // Mist rides with the liquid before it is torn off along the way.
    aero=row_aero*.7;
    C.xyz=vec3(row_size*(4.6+4.2*d.x),row_area*mix(1.,share,.45)*(4.2+3.*d.y),26.+5.*d.x);
    D.w=.10+1.05*d.y*max(.25,velocity.y/9.80665);
  }else{
    aero=row_aero*exp2(1.7*(d.x-.5))*(core?.62:1.);
    C.xyz=vec3(row_size*(.62+.85*d.y),row_area*share*(.55+.9*d.x),row_life);
  }
  B=vec4(velocity,floor(32.*drag+.5)+min(aero,.98));
}
`;

// Spray that the wind tears off steep crests. Each parcel looks at a number of
// places around the camera and leaves from the sharpest raised crest it finds,
// so the water gathers on the lips that break and nowhere else.
const crestGLSL=/* glsl */`
uniform vec4 crestSeek;    // centre x and z, radius, strength 0 to 1
uniform float crestScale;  // significant wave height, m
bool crestBorn(int n,out vec4 A,out vec4 B,out vec4 C,out vec4 D){
  uint id=serials[CREST]+uint(n);
  float e=clamp(.35*crestScale,.5,1.1),best=0.,height=0.,far=0.;
  vec2 place=vec2(0.);
  for(uint i=0u;i<14u;i++){
    vec3 a=random3(id,64u+i);
    float r=crestSeek.z*pow(a.x,.62),angle=6.2831853*a.y;
    vec2 p=crestSeek.xy+r*vec2(cos(angle),sin(angle));
    if(any(greaterThan(abs(seaUV(p)-.5),vec2(.49))))continue;
    float h=seaHeight(p);
    float around=.25*(seaHeight(p+vec2(e,0.))+seaHeight(p-vec2(e,0.))+seaHeight(p+vec2(0.,e))+seaHeight(p-vec2(0.,e)));
    float sharp=(h-around)/(e*e)*max(.2,crestScale),raised=h/max(.12,crestScale);
    float score=smoothstep(.17,.46,sharp)*smoothstep(.10,.38,raised)*(.55+.45*a.z);
    if(score>best){best=score;place=p;height=h;far=r;}
  }
  vec3 a=random3(id,48u),b=random3(id,49u),c=random3(id,50u);
  if(a.x>2.2*best*crestSeek.w)return false;
  float wind=length(windSpeed),fine=b.x*b.x;
  vec3 blow=vec3(windSpeed.x,0.,windSpeed.y);
  // Gusts come in lines across the wind. They let single lips smoke at a time.
  float gust=ripple3(vec2(dot(place,vec2(-windSpeed.y,windSpeed.x)/max(1.,wind))*.22,clock*.9+dot(place,windSpeed/max(1.,wind))*.05)).x;
  gust=smoothstep(.25,.75,gust);
  vec3 v=blow*(.30+.42*fine+.15*gust)+vec3(0.,(.3+2.2*b.y*b.y)*(.35+.045*wind)*(.5+gust),0.)+(c-.5)*(.6+.07*wind);
  A=vec4(place.x,height+.04,place.y,dt*b.z);
  B=vec4(v,floor(32.*mix(.9,3.2,fine))+.08);
  C=vec4((.07+.20*fine)*(1.+far/90.),(.040+.16*c.x*c.x)*(.35+1.5*gust)*(1.+far/45.),.7+(1.2+1.5*fine)*c.y*crestSeek.w,float(8+CREST)+min(c.z,.9999));
  D=vec4(blow*.5,-1.);
  return true;
}
`;

const flightGLSL=/* glsl */`
uniform float tick;
void fly(uint id,inout vec4 A,inout vec4 B,inout vec4 C,inout vec4 D){
  int kind=kindOf(C);
  float seed=seedOf(C);
  A.w+=dt;
  if(A.w>C.z){A.w=-1.;return;}
  float drag=floor(B.w)/32.,aero=fract(B.w),fall=9.80665;
  if(kind==MIST){
    // Torn loose, droplets of a tenth of a millimetre take on the speed of
    // the air within a second and sink at a few decimetres per second.
    float free=smoothstep(D.w,D.w+.40,A.w);
    drag=mix(drag,1.9+1.6*seed,free);
    fall=mix(fall,drag*(.05+.20*seed*seed),free);
  }
  // Exact for constant air over the step: v' = -(k + b|v|) v, gravity split.
  vec3 air=airAt(A.xyz),slip=B.xyz-air;
  slip.y-=.5*fall*dt;
  float loss=1.-exp(-drag*dt),travel=loss/max(1e-5,drag),q=aero*length(slip);
  A.xyz+=air*dt+slip*(q>1e-6?log(1.+q*travel)/q:travel);
  B.xyz=air+slip*((1.-loss)/(1.+q*travel));
  B.y-=.5*fall*dt;

  float h=seaHeight(A.xz);
  if(A.y<h){
    if(kind==MIST){A.y=h+.03;B.y=max(0.,B.y);return;}
    float impact=-B.y;
    bool again=kind!=CREST&&D.w<0.&&impact>3.;
    D.w=tick;
    vec3 r=random3(id,uint(tick));
    if(!again||r.x>.42){A.w=-1.;return;}
    // Heavy drops knock a low second splash out of the surface.
    A.y=h+.01;
    B.xyz=vec3(.30*B.x,impact*(.10+.22*r.y),.30*B.z)+vec3(r.z-.5,0.,r.y-.5)*.22*impact;
    C.y*=.30;C.x*=.8;C.z=A.w+.7;
  }else if(kind!=MIST&&insideBoat(A.xyz))A.w=-1.;
}
`;

// One pass per physics step over all parcels.
export const stepShader=/* glsl */`
layout(location=0) out vec4 nextA;
layout(location=1) out vec4 nextB;
layout(location=2) out vec4 nextC;
layout(location=3) out vec4 nextD;
uniform float dt;
uniform ivec4 poolStart,poolSize,poolHead,poolBirths;
${stateGLSL}
${randomGLSL}
${emitterGLSL}
${seaMapGLSL}
${dryInteriorGLSL}
${airGLSL}
${birthGLSL}
${crestGLSL}
${flightGLSL}
void main(){
  ivec2 at=ivec2(gl_FragCoord.xy);
  int index=at.y*textureSize(parcelA,0).x+at.x;
  int kind=index>=poolStart.w?CREST:index>=poolStart.z?MIST:index>=poolStart.y?DROP:CLUSTER;
  int n=index-poolStart[kind]-poolHead[kind];
  if(n<0)n+=poolSize[kind];
  if(n<poolBirths[kind]){
    if(kind==CREST){
      if(!crestBorn(n,nextA,nextB,nextC,nextD)){nextA=vec4(0.,-99.,0.,-1.);nextB=nextC=nextD=vec4(0.);}
    }else born(kind,n,nextA,nextB,nextC,nextD);
    return;
  }
  nextA=texelFetch(parcelA,at,0);
  nextB=texelFetch(parcelB,at,0);
  nextC=texelFetch(parcelC,at,0);
  nextD=texelFetch(parcelD,at,0);
  if(nextA.w>=0.)fly(uint(index),nextA,nextB,nextC,nextD);
  // A parcel without a finite place would spoil every map it is added to.
  if(!(dot(nextA,nextA)+dot(nextB,nextB)<1e14))nextA=vec4(0.,-99.,0.,-1.);
}
`;

export const screenVertex='void main(){gl_Position=vec4(position.xy,0.,1.);}';
