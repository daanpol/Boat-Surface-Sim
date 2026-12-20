// CDMX Eagle, nim442 (MIT). WebGL port of the convection pass,
// droplet scattering and sun-aligned measured upper sky. The dome is
// independent of camera heading so it also covers offscreen reflections.
uniform highp sampler3D condensate,eddy;
uniform sampler2D measured,air;
uniform vec3 sun,eye;
uniform float seconds,seed,coverage,samples;
varying vec2 vUV;
const float tau=6.28318530718;
float phase(float mu,float g){
  return .07957747*(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5);
}
vec2 dropletPhase(float mu){
  return vec2(.189*phase(mu,.618)+.752*phase(mu,.831)+.059*phase(mu,-.29),
              .621*phase(mu,.54)+.379*phase(mu,-.104));
}
vec3 rainSource(vec4 optical,vec2 lobes,float powder,float high,vec3 solar,float detail,float below){
  float t=optical.y,beam=t*t*mix(.479,1.,t);
  float sky=optical.w,rim=optical.z,crown=sky*sky;
  float single=lobes.x*beam;
  float twice=lobes.y*(.424*t+.144*beam+.056*rim*rim);
  float fill=.0213*rim*rim+.0111*t*rim+.0107*crown;
  float bounced=(twice+fill)*mix(.8,1.06,high);
  vec3 diffuse=mix(vec3(.289,.441,.819),vec3(.221,.431,.924),high);
  vec3 ambient=diffuse*((.098+.384*sky+.21*crown)*(.61+.73*detail));
  vec3 ground=mix(vec3(.11,.092,.106),vec3(.203,.194,.218),high);
  return ambient+ground*(.19+.163*below)+solar*(powder*(single*(.733+.56*detail)+bounced));
}
// Approximate insolation.wgsl's slanted and vertical columns at occupied
// samples. This avoids allocating a second pair of 384 x 384 x 48 volumes.
vec4 opticalField(vec3 p,float density){
  float up=max(.08,sun.y),remaining=1.-p.z;
  vec3 stepSun=vec3(sun.xz*(.125/up),1.)*remaining;
  float path=0.,over=0.;
  for(int j=0;j<6;j++){
    float u=(float(j)+.5)/6.;
    path+=textureLod(condensate,p+stepSun*u,0.).r;
    over+=textureLod(condensate,p+vec3(0.,0.,remaining*u),0.).r;
  }
  float scale=216.*.0768*remaining/6.;
  float slant=scale*path/up;
  return vec4(density,exp(-.417*slant),exp(-.147*slant),exp(-.268*over*scale));
}
vec3 measuredUpper(vec3 d){
  float h=length(sun.xz);
  vec2 heading=sun.xz/max(.0001,h);
  float a=seconds*.0038;
  vec2 wind=vec2(511.*sin(a),289.*(1.-cos(a)));
  vec2 shear=-wind/4580.;
  vec2 view=d.xz+d.y*smoothstep(.031,.247,length(d-sun))*shear;
  float front=dot(view,heading),left=dot(view,vec2(heading.y,-heading.x));
  vec2 q=vec2(h*front+sun.y*d.y,h*d.y-sun.y*front);
  float x=dot(q,vec2(.78975997,-.613416)),z=dot(q,vec2(.613416,.78975997));
  float latitude=atan(max(0.,z),max(.000001,length(vec2(x,left))));
  float longitude=atan(left,x+1.e-8);
  vec2 uv=vec2(fract(.5+(.625097171-longitude)/tau),2.*latitude/tau);
  vec3 v=textureLod(measured,(vec2(2.)+vec2(4096.,2048.)*uv)/vec2(4100.,1028.),0.).rgb;
  return 1.58*v/max(vec3(.046),1.-v);
}
void main(){
  float vHeight=fract(2.*vUV.y);
  float a=(vUV.x-.5)*tau,pitch=1.57079633*(.468*vHeight/(1.-.532*vHeight));
  float h=sin(pitch);
  vec3 d=vec3(sin(a)*cos(pitch),h,cos(a)*cos(pitch));
  float mu=clamp(dot(d,sun),-1.,1.);
  float high=smoothstep(.44,.67,sun.y);
  float cover=min(1.,coverage);
  vec3 balance=.47*mix(vec3(1.517,1.562,1.662),vec3(1.),smoothstep(.196,.6,sun.y));
  // Keep the high sky in its own half of the same sampler. Advecting
  // the low clouds must never drag the sun or upper dome with them.
  if(vUV.y>.5){
    vec3 v=textureLod(air,sqrt(vec2(.5-.5*mu,h)),0.).rgb;
    vec3 clear=v/max(vec3(.009),1.-v)*vec3(.721,.877,1.135);
    vec3 upper=measuredUpper(d)*2.76;
    vec3 sky=balance*mix(clear,upper,.912*high*cover*smoothstep(.018,.141,h));
    gl_FragColor=vec4(sky/(1.+sky),0.);
    return;
  }
  vec3 sky=vec3(0.);
  vec3 solar=mix(vec3(1.,.781,.492),vec3(1.,.96,.909),high)*mix(13.,20.,high);
  vec2 lobes=dropletPhase(mu);
  float fringe=pow(max(0.,mu),19.);
  float distanceToDeck=(339.-eye.y)/max(.018,h);
  float opacity=0.;
  if(h>.074&&distanceToDeck>0.&&distanceToDeck<5900.){
    vec2 first=(eye.xz+d.xz*distanceToDeck)/1728.+fract((seed-18.)*vec2(.43581,.74851));
    float steps=ceil(samples*(1.+1.48*(1.-smoothstep(.108,.59,h))));
    float interval=216./(h*steps);
    vec3 delta=vec3(d.xz*interval/1728.,1./steps);
    vec3 advect=vec3(-.000831,.00211,-.002431)*seconds;
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    vec3 q=vec3(first,0.)+delta*(.184+.632*jitter);
    vec3 light=vec3(0.);
    float remaining=1.;
    for(int i=0;i<96;i++){
      if(float(i)>=steps)break;
      float mass=textureLod(condensate,q,0.).r;
      jitter=fract(jitter+.7548777);
      if(mass>.009){
        vec4 swirl=textureLod(eddy,q*vec3(14.,14.,1.75)+advect,0.);
        vec4 small=textureLod(eddy,q*vec3(43.,43.,5.375)+vec3(swirl.ba*.068,swirl.x*.041)+advect*2.23,0.);
        float shape=dot(swirl.xy,vec2(.493,.241))+dot(small.xy,vec2(.186,.08));
        float edge=1.-smoothstep(.217,.636,mass);
        float density=max(0.,mass-.037+(shape-.472)*(.263+.387*edge)+.24*(coverage-1.));
        if(density>0.){
          vec4 medium=opticalField(q,mass);
          float powder=1.-.712*exp(-11.71*density);
          float slab=exp(-.0811*density*interval);
          float corona=fringe*medium.y*edge*.072*(.733+.611*small.x);
          vec3 incident=rainSource(medium,lobes,powder,high,solar,shape,1.-q.z)+solar*corona;
          light+=incident*(remaining*(1.-slab));
          remaining*=slab;
          if(remaining<.009)break;
        }
      }
      q+=delta*(.872+.256*jitter);
    }
    float gap=1.-remaining;
    float column=1.-exp(-distanceToDeck*mix(.000058,.000021,high));
    vec3 horizon=mix(vec3(.601,.683,.843),vec3(.507,.773,1.181),high);
    vec3 airLight=mix(light,gap*(horizon+solar*min(.22,phase(mu,.73)*.113)),column);
    float blend=mix(1.,.366,high)*smoothstep(.074,.164,h)*(1.-smoothstep(167.,339.,eye.y))*cover;
    opacity=blend*gap;
    sky=airLight*blend;
  }
  // Rational encoding preserves highlight headroom in an RGBA8 cache.
  sky*=balance;
  gl_FragColor=vec4(sky/(1.+sky),opacity);
}
