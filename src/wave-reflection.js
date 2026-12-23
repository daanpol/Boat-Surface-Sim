// Geometrical-optics approximation to the first two surface interactions.
// See C. Mobley, Ocean Optics Web Book, Cox-Munk Sea Surface Slope
// Statistics, "Optical Differences in Sea Surfaces". The second facet is
// estimated locally, avoiding another search through the entire spectrum.
export const waveReflection=/* glsl */`
// For diffuse upwelling light, 2 mu dmu puts a fraction 1 - n^-2
// outside Snell's window. That part is totally internally reflected.
// Reciprocity maps the remaining cone to the air-side hemisphere.
// Linear fit to integral_0^1 2 mu F_air(mu) dmu over IOR 1.30 to 1.40.
float diffuseInternal(float ior){
  float cone=1./(ior*ior);
  return 1.-cone+cone*(.06113+.1568*(ior-1.30));
}

// Model a compressed crest as two planes that meet at a ridge 'rise'
// metres above the point of entry. Intersect the actual refracted view
// ray with the opposing face. A diverging ray stays in the water column.
float ridgeTravel(vec3 through,vec3 back,float rise){
  float approach=dot(through,back);
  return approach>0.?2.*rise*back.y/max(.00001,approach):1.e6;
}
vec3 crestReturn(vec3 column,vec3 upwelling,vec3 through,vec3 normal,
                 float ridge,float rise,float maxPath){
  vec3 back=vec3(-normal.x,normal.y,-normal.z);
  float path=ridgeTravel(through,back,rise);
  if(ridge<=0.||path>=maxPath)return column;
  float inside=waterReflectance(dot(through,back),waterIOR);
  vec3 bounce=reflect(through,back);
  // A downward return samples the diffuse source under the ridge.
  vec3 source=upwelling+column*(.5+.5*max(0.,-bounce.y));
  if(inside<1.){
    vec3 outRay=refract(through,-back,waterIOR);
    vec3 sky=skyColor(outRay);
    if(hasClouds&&!clearSky)sky=withClouds(sky,outRay,2.);
    sky=weatherLight(sky,outRay,2.);
    source=mix(mix(upwelling,sky,smoothstep(.0,.08,outRay.y)),source,inside);
  }
  float coverage=ridge*(1.-smoothstep(.55*maxPath,maxPath,path));
  return mix(column,source,coverage*exp(-extinction*path));
}

// Smith G1 for the portion of the reflected lobe with an open path
// above the surrounding waves. Blocked rays see another tilted facet.
// Return its reflected direction and the fraction returning as water
// radiance. Sample the expensive atmosphere once at the lobe centroid.
vec4 waveBounce(vec3 dir,float width){
  float mu=max(0.,dir.y);
  float projected=width*length(dir.xz);
  float open=2.*mu/max(1.e-6,mu+sqrt(mu*mu+projected*projected));
  // A blocking facet has a greater slope along the ray than its
  // elevation. Choose a representative facing slope from that tail.
  vec2 axis=dir.xz/max(.00001,length(dir.xz));
  vec2 slope=axis*(.68*width+mu/max(.00001,length(dir.xz)));
  vec3 wall=normalize(vec3(-slope.x,1.,-slope.y));
  float fresnel=waterReflectance(-dot(wall,dir),1./waterIOR);
  vec3 bounced=reflect(dir,wall);
  vec3 centre=open*dir+(1.-open)*fresnel*bounced;
  centre.y=max(.00001,centre.y);
  return vec4(normalize(centre),(1.-open)*(1.-fresnel));
}
`;
