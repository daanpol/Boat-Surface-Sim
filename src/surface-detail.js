// The near and far bands are solved FFTs. Add three more samples of each
// at different bearings, scales and drift rates in material space. Rotate
// slopes back before blending. Neither height nor breaking history is
// duplicated. Texture coordinates are in metres, independent of mesh LOD.
export const surfaceDetail=/* glsl */`
uniform float crossRipples,shoreFoam,peakPeriod;

vec2 obliqueSlope(sampler2D band,vec2 q,vec2 origin,float lod,
                  vec2 rotation,float rate,vec2 drift,vec2 seed){
  mat2 r=mat2(rotation.x,rotation.y,-rotation.y,rotation.x);
  vec2 uv=(r*q)*rate+seed+drift+origin;
  vec2 g=textureLod(band,uv,max(0.,lod+log2(rate))).rg-128./255.;
  // Keep the RMS slope when changing the size of the pattern.
  return g*r;
}
vec2 crossBand(sampler2D band,vec2 first,vec2 q,vec2 origin,float lod,
               float strength,float advect){
  if(strength<.001)return first;
  vec2 a=obliqueSlope(band,q,origin,lod,vec2(.91355,.40674),.731,
                      vec2(-.73,.19)*advect,vec2(.351,.074));
  vec2 b=obliqueSlope(band,q,origin,lod,vec2(.77715,-.62932),1.163,
                      vec2(.23,-.27)*advect,vec2(.183,.791));
  vec2 c=obliqueSlope(band,q,origin,lod,vec2(.29237,.95630),.493,
                      vec2(-.12,.53)*advect,vec2(.892,.467));
  vec3 w=strength*vec3(.69,.54,.41);
  return (first+a*w.x+b*w.y+c*w.z)*inversesqrt(1.+dot(w,w));
}

// Short ripples live in the tangent frame of the large wave face. Rotate
// the horizontal basis onto that face by the shortest arc from world up.
// This preserves a tilted face when the local slope is zero.
vec3 facetNormal(vec2 largeSlope,vec2 localSlope){
  vec3 parent=normalize(vec3(-largeSlope.x,1.,-largeSlope.y));
  float proj=dot(parent.xz,localSlope);
  vec2 tilted=parent.xz-localSlope+parent.xz*proj/(1.+parent.y);
  return normalize(vec3(tilted.x,max(.035,parent.y+proj),tilted.y));
}

// Measured exterior distance comes from the current clipped pressure
// shell. Restrict foam to moving contacts, then let the wake mask carry
// the aerated water away. Do not outline a motionless, dry hull.
float hullFroth(float proximity,float incline,float rise,float pixel){
  float incoming=smoothstep(.03,.41,incline+.38*max(0.,rise));
  if(proximity*incoming<.002)return 0.;
  float mip=log2(max(.001,152.*pixel));
  vec4 cells=textureLod(foamMap,world.xz*.274+vec2(.016,-.024)*time,max(0.,mip));
  vec4 detail=textureLod(foamMap,world.zx*1.41+.055*cells.rb+vec2(-.041,.018)*time,max(0.,mip+2.35));
  float fringe=proximity+.44*(cells.r-.5)+.28*(detail.b-.5);
  float heads=smoothstep(.16,.88,fringe);
  float fine=detail.g*smoothstep(.01,.58,fringe);
  float cavity=1.-.84*smoothstep(.08,.57,-rise);
  return incoming*cavity*clamp(.65*heads+.48*fine,0.,.92);
}

// Depth controls the breaking zone. The local bottom gradient converts
// depth into approximate distance along the beach normal. Each crest
// travels shoreward and unravels into patches of thin draining foam.
float swash(float depth,float pixel,float dist,float squeeze,float peak){
  float energy=smoothstep(.002,.17,waveHeight+.009*wind);
  float amp=clamp(waveHeight,.04,1.3);
  float limit=.22+.68*amp;
  if(depth>limit||dist>385.||shoreFoam*energy<.001)return 0.;
  vec2 uv=world.xz;
  vec4 bed=textureLod(bankMap,bedUV(uv),0.);
  vec2 downhill=depthGradient(uv,bed);
  float grade=max(.065,length(downhill));
  vec2 run=downhill/grade;
  float path=depth/grade;
  float softness=clamp(pixel*grade,.006,.064);
  float clock=time*(6.283185/max(1.5,peakPeriod));
  float lod=log2(max(.001,pixel*81.));
  vec4 drift=textureLod(foamMap,uv*.116+vec2(.0053,-.011)*time,max(0.,lod-.42));
  float phase=clock+path*(1.73-.63*amp)+1.62*(drift.r-.5);
  vec2 flow=uv+run*(.18*sin(phase)+.05*sin(clock))+(.24*drift.rb-.12);
  vec4 web=textureLod(foamMap,flow*.429+vec2(.011,.005)*time,max(0.,lod+1.43));
  vec4 lace=textureLod(foamMap,flow.yx*1.14+.069*web.rb,max(0.,lod+2.82));
  float tear=dot(vec3(drift.r,web.b,lace.r)-.5,vec3(.62,.54,.37));
  float line=depth+.058*tear;
  float activeDepth=.048+.108*amp+.032*sin(phase);
  float edge=1.-smoothstep(.0,activeDepth+softness,line);
  float film=1.-smoothstep(.02+.14*amp,limit,depth);
  float curl=smoothstep(.38,.98,cos(phase)+.38*tear+.31*squeeze);
  float bubbles=smoothstep(.24,.74,.51*web.r+.49*lace.b+.28*(web.g-.25)+.38*tear);
  float lacy=mix(.13,.82,bubbles)+.34*web.g+.16*lace.g;
  float white=edge*(.43+.64*lacy)+film*(.14+.78*curl)*lacy*(.68+.46*peak);
  return min(.93,white*shoreFoam*energy*(1.-smoothstep(185.,385.,dist)));
}
`;
