// Marine cloud survey. The lower 3/4 stores premultiplied direct light,
// diffuse openness, aerial perspective and opacity. The upper quarter
// holds optically thin ice clouds. No display transform or sky background
// is baked here. All views light these coefficients at the current hour.
uniform highp sampler3D condensate,eddy;
uniform vec3 sun,eye;
uniform vec2 offset;
uniform float seconds,coverage,samples,depth,storm,haze;
varying vec2 vUV;

const float width=11200.;
const float base=550.;
const float tau=6.28318530718;
vec4 noise3d(vec3 p){return textureLod(eddy,p,0.);}

// Shear several bands of turbulence into long, fine ice-crystal trails.
// Curving their fall lines keeps the threads aligned within a cloud bank.
float cirrus(vec3 view){
  vec2 p=(eye.xz+view.xz*(8200.-eye.y)/max(.028,view.y))/58000.+offset;
  p=mat2(.8,-.6,.6,.8)*p;
  vec3 q=vec3(p*vec2(.73,1.17),.7);
  vec4 bank=noise3d(q*.59);
  q.y+=.32*(bank.b-.5)+.042*sin(15.*q.x+5.*bank.a)+.014*(bank.g-.5);
  vec4 w=noise3d(q*vec3(1.65,2.1,1.));
  q.y+=.095*(w.a-.5)+.027*(w.r-.5)+.008*(w.g-.5);
  vec4 tufts=noise3d(q*vec3(3.7,6.2,1.));
  vec4 threads=noise3d(q*vec3(11.9,21.,1.)+.25*tufts.z);
  float mask=smoothstep(.41,.68,bank.x*.61+bank.y*.39);
  float fibre=dot(vec4(w.x,tufts.xy,threads.x),vec4(.32,.23,.17,.28));
  return smoothstep(.04,.21,view.y)*mask*smoothstep(.42,.76,fibre);
}

// Coordinates in the convection volume use xy for the horizontal plane
// and z for altitude. Support both isolated towers and low continuous scud.
float core(vec3 p){
  float mass=textureLod(condensate,p,0.).r;
  if(storm>.001){
    vec4 n=noise3d(p*vec3(1.23,1.23,.6));
    float layer=smoothstep(.07,.24,p.z+.10*(n.r-.5)+.16*(n.a-.5))*
      (1.-smoothstep(.41,.89,p.z+.28*(n.b-.5)));
    mass+=storm*layer*max(0.,.22+.55*(n.g-.5)+.78*(n.b-.46)+.34*(storm-1.));
  }
  return mass;
}

// Short sunward cone, denser near the sample. Evaluate the broad shadow
// in the parent volume and the first few metres in the eroded surface.
float shadow(vec3 p,vec3 axis,float local,float cut){
  float optical=local*16.;
  float t=0.;
  float ds=38.;
  for(int j=0;j<6;j++){
    if(p.z+axis.z*(t+.5*ds)>.98)break;
    float m=core(p+axis*(t+.5*ds));
    optical+=max(0.,m-cut)*ds;
    t+=ds;
    ds*=1.68;
  }
  return optical;
}
void main(){
  bool ice=vUV.y>.75;
  float u=ice?(vUV.y-.75)*4.:vUV.y/.75;
  float a=(vUV.x-.5)*tau,pitch=1.57079633*(.46*u/(1.-.54*u));
  float h=sin(pitch);
  vec3 view=vec3(sin(a)*cos(pitch),h,cos(a)*cos(pitch));
  if(ice){
    gl_FragColor=vec4(cirrus(view),0.,0.,0.);
    return;
  }
  // Truncate at the marine visibility limit, also for very shallow rays.
  float start=max(0.,(base-eye.y)/max(.0001,h));
  float end=min(23700.,(base+.93*depth-eye.y)/max(.0001,h));
  if(start>=end){gl_FragColor=vec4(0.);return;}
  vec3 scale=vec3(1./width,1./width,1./depth);
  vec3 ray=view.xzy*scale;
  vec3 origin=vec3(eye.xz/width+offset,(eye.y-base)/depth+.06);
  vec3 axis=sun.xzy*scale;
  float steps=ceil(min(samples*(1.+1.65*(1.-smoothstep(.08,.51,h))),(end-start)/16.));
  float ds=(end-start)/steps;
  vec3 rng=fract(gl_FragCoord.xyx*vec3(.1031,.1030,.0973));
  rng+=dot(rng,rng.yzx+33.33);
  float jitter=fract((rng.x+rng.y)*rng.z);
  float cut=.273+(1.-coverage)*.55;
  vec3 drift=vec3(-.00043,.00061,-.00039)*seconds;
  float extinction=.019*(.6+.4*coverage);
  float T=1.;
  vec3 sum=vec3(0.);
  for(int i=0;i<184;i++){
    if(float(i)>=steps)break;
    float distanceM=start+ds*(float(i)+.08+.84*jitter);
    vec3 p=origin+ray*distanceM;
    jitter=fract(jitter+.618034);
    // Displace entire lobes together, then erode their edges at two
    // shorter wavelengths. Avoid resampling the fine field in empty air.
    vec3 pos=p/scale/width;
    vec4 large=noise3d(pos*.87+drift);
    p.xy+=(large.ba-.5)*.22;
    p.z+=(large.r-.5)*.034;
    float family=smoothstep(.265,.685,large.b*.68+large.a*.32);
    float threshold=mix(cut+.33*(.59-family),.078,storm);
    float raw=core(p);
    if(raw<max(.008,threshold-.17))continue;
    vec4 billow=noise3d(pos*4.8+drift*2.);
    vec4 fine=noise3d(pos*18.7+billow.baa*.135+drift*4.);
    float detail=dot(vec4(billow.rg,fine.rg)-.51,vec4(.41,.19,.16,.085));
    float density=max(0.,raw-threshold+detail+.16*(large.g-.5));
    density*=smoothstep(.0,.14,density);
    if(density<=0.)continue;
    float path=shadow(p,axis,density,threshold*.55)*extinction;
    float direct=.73*exp(-1.5*path)+.27*exp(-.27*path);
    float openSky=exp(-3.8*core(p+vec3(0.,0.,.155))-2.3*core(p+vec3(0.,0.,.31)));
    float fill=.105+.44*openSky+.38*p.z;
    // Detail within the bright surface and soft extinction into the horizon.
    float soft=smoothstep(0.,.15,density);
    float vis=exp(-distanceM*(.000042+.000027*haze))*(1.-smoothstep(11000.,23700.,distanceM));
    float weight=T*(1.-exp(-density*extinction*ds));
    sum+=weight*vec3(direct*(.56+.44*soft),fill,1.-vis);
    T-=weight;
    if(T<.006)break;
  }
  gl_FragColor=vec4(sum,(1.-T))*smoothstep(0.,.22,coverage);
}
