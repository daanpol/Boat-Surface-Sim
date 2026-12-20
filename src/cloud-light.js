// The same sky model shades direct views, the rough-water reflection
// probe and directions refracted through the underside of the surface.
export const cloudLight=/* glsl */`
uniform bool hasClouds, clearSky, cloudDeck;
uniform sampler2D cloudLayer, foamMap;
uniform float cloudCover;
uniform int cloudDetail;

uniform vec3 cloudEye;
uniform bool eagleDome;
uniform vec4 eagleOrigin;

// All three views share a cloud base. The centre view looks up farther
// and includes more of the underside in the atlas.
vec4 cloudPuff(float tile,float side,float height,float width,float aspect,float mip){
  float x=.5+side/width;
  float y=(tile==1.?.118:.187)+height/(width*aspect*(tile==1.?.82:1.));
  float margin=min(min(x,1.-x),min(y,1.-y));
  if(margin<=0.)return vec4(0.);
  return smoothstep(.0,.06,margin)*textureLod(cloudLayer,vec2((tile+x)/3.,y),mip);
}

// Cloud Lab's three views are orthographic. Stand each one upright in
// a square of the moving cloud field, with its bottom near 550 m. Project
// by intersecting the viewing ray with the vertical plane at its centre.
// Wind and camera travel now translate the *whole* cloud. In particular,
// a crosswind cannot shear the top relative to the base.
vec4 cloudBanks(vec3 ray,vec2 origin,float mip){
  const float cellSize=5600.;
  vec2 start=origin/cellSize+vec2(.31,.67);
  vec2 cell=floor(start),stride=sign(ray.xz);
  vec2 stepT=1./max(abs(ray.xz),vec2(1e-7));
  vec2 nextT=(.5+stride*(cell+.5-start))*stepT;
  vec4 sum=vec4(0.);
  // Visit cells front to back. At most ten intersections over 5.4
  // grid intervals even along a diagonal. The whole cloud lies inside
  // its cell, so no change of tile occurs across its silhouette.
  for(int i=0;i<10;i++){
    vec3 hash=fract(cell.xyx*vec3(.1031,.1030,.0973));
    hash+=dot(hash,hash.yzx+33.33);
    vec3 seed=fract((hash.xxy+hash.yxx)*hash.zyx);
    vec2 delta=cell+.5-start+.07*(seed.xy-.5);
    float r2=dot(delta,delta);
    float along=dot(ray.xz,delta);
    if(along>0. && r2>.49 && r2<24.01){
      float t=r2/along;
      float r=sqrt(r2);
      float side=(ray.x*delta.y-ray.z*delta.x)*r/along;
      float height=t*ray.y+(cloudEye.y-550.)/cellSize;
      if(abs(side)<.465 && height<.60){
        float width=(.64+.28*seed.y)*mix(.72,1.,smoothstep(.0,1.3,cloudCover));
        float tile=floor(seed.z*3.);
        float level=mip+log2(max(1.,r));
        vec4 cloud=cloudPuff(tile,side,height,width,.37+.34*seed.x,level);
        // Stagger a second tower along the same base to break up recurring
        // silhouettes. Even the widest pair fits inside the grid square.
        float offset=fract(3.*seed.z)-.5;
        if(seed.x>.22){
          float extra=.42+.31*seed.y;
          vec4 puff=cloudPuff(mod(tile+1.,3.),side+offset*(.92-extra),height,
                              extra,.42+.31*(1.-seed.x),level+.4);
          cloud=puff+(1.-puff.a)*cloud;
        }
        float haze=smoothstep(.70,1.13,r)*(1.-smoothstep(1.7,4.90,r));
        sum+=(1.-sum.a)*haze*cloud;
      }
    }
    if(sum.a>.997 || min(nextT.x,nextT.y)>5.4)break;
    if(nextT.x<nextT.y){
      cell.x+=stride.x;nextT.x+=stepT.x;
    }else{
      cell.y+=stride.y;nextT.y+=stepT.y;
    }
  }
  return sum;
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
  vec2 origin=cloudEye.xz-windDir*t;
  if(eagleDome){
    vec2 shift=origin-eagleOrigin.xz;
    float base=max(30.,407.-cloudEye.y);
    vec2 axis=ray.xz*(1.+(eagleOrigin.y-cloudEye.y)/max(30.,407.-eagleOrigin.y))+
              shift*y/base;
    float azimuth=atan(axis.x,axis.y+1.e-8)/6.28318530718+.5;
    float h=atan(y,max(1.e-7,length(axis)))*.63661977;
    float border=min(.24,exp2(lod)/float(textureSize(cloudLayer,0).y));
    vec4 field=textureLod(cloudLayer,vec2(azimuth,min(.5-border,.5*h/(.468+.532*h))),lod);
    transmission=1.-field.a;
    if(length(sky)==0.)return sky;
    float highAngle=atan(ray.x,ray.z+1.e-8)/6.28318530718+.5;
    float pitch=asin(min(1.,y))*.63661977;
    vec2 highUV=vec2(highAngle,.5+max(border,.5*pitch/(.468+.532*pitch)));
    vec3 upper=textureLod(cloudLayer,highUV,lod).rgb;
    vec3 surface=field.rgb/max(vec3(.016),1.-field.rgb)+transmission*upper/max(vec3(.016),1.-upper);
    float horizon=smoothstep(.0,.13,y);
    float lit=day*(1.-.7*dusk);
    vec3 twilight=sky*transmission+vec3(.014,.023,.049)*field.a;
    return mix(twilight,surface,horizon*lit);
  }
  // Advect with the wind, giving the nearest clouds more parallax. Slow
  // eddies change the outlines without moving the observer's horizon.
  vec2 plane=ray.xz/(.12+y);
  vec2 upper=plane+origin/7000.;
  vec2 flow=vec2(dot(upper,windDir),dot(upper,vec2(-windDir.y,windDir.x)));
  vec2 highUV=flow*vec2(.047,.105);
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

  float mip=lod+(cloudDetail==0?1.9:cloudDetail==1?.38:0.);
  float edge=smoothstep(.002,.032,y);
  if(cloudDeck){
    // Continuous decks use a hemisphere rather than three cutouts.
    // Re-project a horizontal layer without moving the observer's horizon.
    // Bound parallax on long passages to stay within this one hemisphere.
    vec2 drift=origin/sqrt(1800.*1800.+dot(origin,origin)*4.);
    vec2 axis=ray.xz*(1.-cloudEye.y/1800.)+y*drift;
    float azimuth=dot(axis,axis)<1e-12?.5:atan(axis.x,axis.y)/6.28318530718+.5;
    vec2 uv=vec2(azimuth,sqrt(y*inversesqrt(dot(axis,axis)+y*y)));
    return lightVolume(sky,textureLod(cloudLayer,uv,mip),ray,edge,transmission);
  }
  if(y>.80)return sky;
  sky=lightVolume(sky,cloudBanks(ray,origin,mip),ray,edge,transmission);
  if(cloudCover>1.){
    // Wind frays the underside of a broken low deck. Use the same holes
    // for the sunlight entering the air volume and the visible cloud edge.
    vec2 p=(plane+origin/1400.)*vec2(.302,.45);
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
