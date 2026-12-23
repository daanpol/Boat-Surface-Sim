// The vortex field is supplied by the vessel simulation rather than
// Cloud Lab's static weather formations. The build reuses Cloud Lab's
// cellular erosion, phase lobes and multi-scatter terms directly.
precision highp sampler3D;
varying vec2 uvSpray;
uniform sampler2D opaqueDepth;
uniform sampler3D cells,sprayDensity,tailDensity,crestDensity;
uniform mat4 invProject,eyeToWorld;
uniform vec3 sun,keyDir,keyRGB,bowMin,tailMin,crestMin,bowExtent,tailExtent,crestExtent;
uniform vec2 windDir;
uniform float wind,time,day,dusk,overcast,flash;
uniform int quality;
const int kind=0;
const float erosion=1.;
const vec3 offset=vec3(.39,.17,.045);
#define seconds time
#include <cloudlab_mist>
#include <sun_visibility>
#include <spray_air>
#include <dry_interior>

// A disabled volume has zero extent. Order the layers on the ray
// and integrate overlapping regions once, irrespective of camera angle.
vec2 interval(vec3 p,vec3 r,vec3 origin,vec3 extent,float limit){
  if(extent.x<=0.)return vec2(1e8,-1.);
  vec3 a=(origin-p)*r,b=a+extent*r;
  vec3 lo=min(a,b),hi=max(a,b);
  float nearT=max(0.,max(lo.x,max(lo.y,lo.z)));
  float farT=min(limit,min(hi.x,min(hi.y,hi.z)));
  return farT<=nearT?vec2(1e8,-1.):vec2(nearT,farT);
}
float density(vec3 p,out float bow){
  float k=0.;
  if(bowExtent.x>0.){
    vec3 uv=(p-bowMin)/bowExtent;
    if(all(lessThan(abs(uv-.5),vec3(.5))))k+=textureLod(sprayDensity,uv,0.).r;
  }
  bow=8.*k;
  if(tailExtent.x>0.){
    vec3 uv=(p-tailMin)/tailExtent;
    if(all(lessThan(abs(uv-.5),vec3(.5))))k+=textureLod(tailDensity,uv,0.).r;
  }
  if(crestExtent.x>0.){
    vec3 uv=(p-crestMin)/crestExtent;
    if(all(lessThan(abs(uv-.5),vec3(.5))))k+=textureLod(crestDensity,uv,0.).r;
  }
  return 8.*k;
}
float density(vec3 p){
  float bow;
  return density(p,bow);
}
void main(){
  float z=texture2D(opaqueDepth,uvSpray).r;
  vec4 view=invProject*vec4(uvSpray*2.-1.,clipDepth(z),1.);
  float limit=length(view.xyz)/max(.0000001,view.w);
  vec3 eye=eyeToWorld[3].xyz;
  vec3 rd=normalize(mat3(eyeToWorld)*view.xyz);
  vec3 r=mix(vec3(-1.),vec3(1.),step(0.,rd))/max(abs(rd),vec3(.000001));
  vec2 a=interval(eye,r,bowMin,bowExtent,limit);
  vec2 b=interval(eye,r,tailMin,tailExtent,limit);
  vec2 c=interval(eye,r,crestMin,crestExtent,limit);
  bool crest=c.y>c.x;
  gl_FragColor=vec4(0.);
  if(c.x<b.x){vec2 tmp=c;c=b;b=tmp;}
  if(c.x<a.x){vec2 tmp=c;c=a;a=tmp;}
  if(b.x<a.x){vec2 tmp=b;b=a;a=tmp;}
  if(a.x>=a.y)return;
  float end=max(a.y,b.y);
  float gap=b.y>b.x?max(0.,b.x-a.y):0.;
  float lastGap=c.y>c.x?max(0.,c.x-end):0.;
  float lengthInMist=max(end,c.y)-a.x-gap-lastGap;
  float mu=clamp(dot(rd,keyDir),-1.,1.);
  #include <cloudlab_phase>
  vec3 ambient=mix(vec3(.026,.046,.09),vec3(.59,.78,1.04),day);
  ambient=mix(ambient,vec3(.56,.39,.39),.72*dusk)*(1.-.33*overcast);
  ambient+=flash*vec3(1.,1.24,1.74);
  float sunlit=incidentSun(rd*(a.x+.4*lengthInMist),eye.y);
  vec3 direct=keyRGB*(.40+.60*sunlit)*(1.-.88*overcast);
  // Fixed interleaved gradient noise. Camera and clock held still
  // produce identical samples, including shots from within the plume.
  float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float maxSteps=quality==2?86.:quality==1?53.:28.;
  if(crest)maxSteps+=quality==2?38.:quality==1?25.:12.;
  float nominal=quality==2?.048:quality==1?.081:.14;
  float ds=lengthInMist/clamp(ceil(lengthInMist/nominal),3.,maxSteps);
  vec3 advect=vec3(windDir.x,.15,windDir.y)*(.24+.14*wind)*time;
  float T=1.,visible=0.;
  vec3 sum=vec3(0.);
  for(int i=0;i<124;i++){
    float along=(float(i)+jitter)*ds;
    if(along>=lengthInMist||T<.004)break;
    float t=a.x+along;
    if(t>=a.y)t+=gap;
    if(t>=end)t+=lastGap;
    vec3 p=eye+t*rd;
    float bow;
    float k=density(p,bow);
    if(k<.005 || insideBoat(p))continue;
    float sheet=bow/k;
    // Cloud Lab's three noise bands peel wisps from the atmospheric
    // envelope. Their scale is now centimetres to metres.
    // Chines shed thin shreds of water. Resolve finer, shallower
    // structures within them than in the tall, rolling stern plume.
    vec3 q=(p-advect)*mix(vec3(.136,.205,.136),vec3(.49,.76,.49),sheet);
    vec4 billows=noise3(.32*q);
    float detail=boundary(q+.20*(billows.rgb-.5),0.,quality>0);
    detail+=.19*cell(billows)+.10*(billows.r-.5);
    // Keep separated droplets legible inside the cloud. Larger
    // eddies open gaps through the thick core rather than producing a
    // uniformly opaque streamer. The finer lobes erode its boundaries.
    float clump=cell(noise3(q*.61+.024*(billows.brg-.5)));
    float breakup=smoothstep(-.095,.115,clump+.63*detail);
    float local=k*(.15+1.19*breakup)*clamp(.61+8.8*detail,.035,1.8)*smoothstep(.055,.54,t);
    local*=mix(1.,.72+.35*breakup,sheet);
    // Compact plumes resolve their optical path to the sun live. The
    // wider lobes include radiance from neighbouring droplets.
    float tau=.049*k+.16*density(p+.126*keyDir)+.29*density(p+.346*keyDir);
    if(quality>0)tau+=.55*density(p+.78*keyDir);
    if(quality==2)tau+=1.02*density(p+1.57*keyDir);
    #include <cloudlab_multiple>
    float openSky=exp(-.42*tau);
    // A dense curtain admits less direct sun than its fraying edge.
    // In the shadow of the jet, blue skylight fills the lower wash.
    vec3 fill=mix(vec3(.29,.49,.79),vec3(1.),openSky);
    vec3 light=direct*(.74*min(phase,4.2)*exp(-tau)+.70*multiple*(.39+.61*openSky))
      +ambient*fill*(.09+.84*openSky);
    light*=mix(vec3(1.),mix(vec3(.48,.67,.91),vec3(.91,.97,1.),openSky),sheet);
    float w=T*(1.-exp(-local*ds));
    // A ray may end in distant cloud or on a nearby hull. Only the
    // short camera-to-plume path attenuates this sample. Keep internal
    // mist extinction separate from the contrast lost in the air.
    float weight=w*sprayTransmission(eye,p,t);
    sum+=weight*light;
    visible+=weight;
    T-=w;
  }
  gl_FragColor=vec4(sum,visible);
}
