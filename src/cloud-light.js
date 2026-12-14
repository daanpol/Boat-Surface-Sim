// The same sky model shades direct views, the rough-water reflection
// probe and directions refracted through the underside of the surface.
export const cloudLight=/* glsl */`
uniform bool hasClouds, clearSky, cloudDeck;
uniform sampler2D cloudLayer, foamMap;
uniform float cloudCover;
uniform int cloudDetail;

// Arrange several angular scales around the horizon. Integer sector
// counts and cyclic indices keep the antimeridian continuous.
vec4 cloudBand(vec2 skyUV,float count,float offset,float base,float extent,float lod){
  float k=skyUV.x*count+offset;
  float cell=mod(floor(k),count);
  vec3 variation=fract((cell+offset)*vec3(.618,.413,.753)+vec3(.18,.37,.31));
  float width=(.76+.24*variation.y)*mix(.57,1.08,smoothstep(0.,1.5,cloudCover));
  float x=(fract(k)-.5)/width+.5;
  float y=(skyUV.y-base*(.72+.61*variation.z))/(extent*(.60+.56*variation.x))+.16;
  if(x<=.0||x>=1.||y<=.0||y>=1.)return vec4(0.);
  float tile=floor(variation.z*3.);
  vec2 uv=vec2((tile+x)/3.,y);
  vec4 cloud=textureLod(cloudLayer,uv,lod);
  // Trim only the outer guard band, including the wide cirrus volume.
  float fade=smoothstep(.0,.072,min(min(x,1.-x),min(y,1.-y)));
  return cloud*fade;
}

// R is single-scatter visibility, G is multiple scattering and B the
// diffuse sky and sea fill. All are premultiplied by cloud opacity.
vec3 lightVolume(vec3 sky,vec4 cloud,vec3 ray,float visibility,inout float transmission){
  float mu=dot(ray,keyDir),facing=max(0.,mu);
  float phase=.23+.095/pow(max(.065,1.38-1.23*mu),1.5)+3.6*pow(facing,96.);
  vec3 beam=keyRGB*mix(2.38,.42,night);
  vec3 ambient=mix(vec3(.016,.034,.081),vec3(.49,.70,1.05),day);
  ambient=mix(ambient,vec3(.38,.275,.396),dusk*.68);
  vec3 fill=vec3(.083,.136,.214)*(.041+.959*day);
  fill=mix(fill,vec3(.085,.044,.059),dusk);
  vec3 lit=beam*(cloud.r*phase+cloud.g)+ambient*cloud.b+fill*cloud.a;
  float alpha=visibility*min(1.,cloudCover);
  transmission*=1.-alpha*cloud.a;
  return sky*(1.-alpha*cloud.a)+alpha*lit;
}

vec3 traceClouds(vec3 sky,vec3 ray,float lod,out float transmission){
  transmission=1.;
  if(ray.y<=0.||cloudCover<=0.)return sky;
  float t=time*wind;
  float y=ray.y;
  // Advect with the wind, giving the nearest clouds more parallax. Slow
  // eddies change the outlines without moving the observer's horizon.
  vec2 plane=ray.xz/(.12+y);
  vec2 flow=vec2(dot(plane,windDir),dot(plane,vec2(-windDir.y,windDir.x)));
  vec2 highUV=flow*vec2(.047,.105)-vec2(t*.000078,0.);
  vec2 vapour=textureLod(foamMap,highUV,lod+1.).rb-.5;
  float veil=smoothstep(-.10,.36,.63*vapour.x+.37*vapour.y);
  if(cloudDetail>0){
    vec2 swept=highUV*vec2(2.4,4.1)+.14*vapour;
    vec2 wisps=textureLod(foamMap,swept,lod).rb;
    veil*=.33+1.24*wisps.x*wisps.y;
  }
  vec3 pale=mix(vec3(.022,.038,.079),vec3(1.,1.12,1.25),day);
  pale=mix(pale,vec3(1.38,.63,.36),dusk*.84);
  float veilOpacity=veil*smoothstep(.015,.16,y)*(.26+.12*smoothstep(7.,23.,wind))*cloudCover;
  transmission*=1.-veilOpacity;
  sky=mix(sky,pale,veilOpacity);

  vec2 axis=ray.xz-1.75*windDir*max(y,.09)*sin(t*.00033);
  float azimuth=atan(axis.x,axis.y)/6.28318530718+.5;
  float mip=lod+(cloudDetail==0?1.9:cloudDetail==1?.38:0.);
  float edge=smoothstep(.002,.032,y);
  if(cloudDeck){
    vec2 uv=vec2(azimuth,sqrt(y*inversesqrt(dot(axis,axis)+y*y)));
    return lightVolume(sky,textureLod(cloudLayer,uv,mip),ray,edge,transmission);
  }
  if(y>.68)return sky;

  vec2 coord=vec2(azimuth+.098,y);
  vec2 turbulence=vec2(0.);
  if(cloudDetail>0){
    // Use the unwrapped ray for the noise vectors, including across north.
    vec2 q=ray.xz*.87+vec2(.46,2.1)*y-t*vec2(.000051,.000018);
    turbulence=textureLod(foamMap,q,lod+.3).rb-.5;
    if(cloudDetail==2)turbulence+=.34*(textureLod(foamMap,q*3.13+.14*turbulence,lod).rb-.5);
    coord+=turbulence*vec2(.006,.021)*smoothstep(.0,.09,y);
  }
  if(y<.17){
    vec4 farBank=cloudBand(coord,23.,.29,.004,.123,mip+1.);
    sky=lightVolume(sky,farBank,ray,edge*.49,transmission);
  }
  if(y<.34){
    vec4 middle=cloudBand(coord,12.,.81,.024,.263,mip+.67);
    sky=lightVolume(sky,middle,ray,edge*.76,transmission);
  }
  vec4 nearBank=cloudBand(coord,7.,.55,.055,.52,mip);
  sky=lightVolume(sky,nearBank,ray,edge*(.77+.22*smoothstep(.035,.18,y)),transmission);
  // A second line of towers enters the clear gaps as coverage increases.
  if(cloudCover>1.){
    vec4 towers=cloudBand(coord,5.,.226,.075,.65,mip);
    sky=lightVolume(sky,towers,ray,edge*smoothstep(1.,1.5,cloudCover)*(1.-smoothstep(.59,.68,y)),transmission);
    // Wind frays the underside of a broken low deck. Use the same holes
    // for the sunlight entering the air volume and the visible cloud edge.
    vec2 p=plane*vec2(.302,.45)-windDir*t*.00020;
    vec2 strata=textureLod(foamMap,p,lod+1.).rb;
    vec2 detail=textureLod(foamMap,p*2.9+strata*.056,lod+.5).rb;
    float density=dot(vec4(strata,detail),vec4(.38,.31,.20,.11));
    float low=smoothstep(.03,.11,y)*(1.-smoothstep(.24,.57,y))*smoothstep(1.,1.24,cloudCover);
    float amount=low*smoothstep(.49,.59,density);
    vec3 fill=mix(vec3(.022,.035,.067),vec3(.28,.37,.52),day);
    float facing=pow(max(0.,dot(ray,keyDir)),12.);
    vec3 silver=keyRGB*(.26+1.5*facing)*(1.-smoothstep(.47,.69,density));
    sky=mix(sky,fill*(1.9-1.6*density)+silver,amount);
    transmission*=1.-amount;
  }
  return sky;
}

vec3 withClouds(vec3 sky,vec3 ray,float lod){
  float transmission;
  return traceClouds(sky,ray,lod,transmission);
}
`;
