// Shared by the ballistic drops, atomised spray, and beads shedding from
// the moving sheets. The drop is a sphere seen through a short exposure.
// Integrate unresolved glints into the pixel instead of sampling a tiny
// specular lobe which would blink as it crosses the pixel grid.
export const dropVertexGLSL=/* glsl */`
varying vec4 lens; // projected sun half-vector, resolved fraction, edge width
varying vec2 zenith;
varying float sunThroughSpray;
uniform bool volumeMist;
uniform highp sampler3D dropDensity;
uniform vec3 dropMin,dropExtent;

// Use the same extinction as the volumetric pass. The field has an
// empty border and clamps at the edge, so rays leaving it see clear air.
// Evaluate on the vertices, independent of screen coverage and overdraw.
float dropSun(vec3 centre){
  if(!volumeMist||sprayAir.x<0.)return 1.;
  vec3 q=(centre-dropMin)/dropExtent;
  vec3 ray=lightDir/dropExtent;
  float tau=.28*textureLod(dropDensity,q+.14*ray,0.).r
           +.75*textureLod(dropDensity,q+.65*ray,0.).r;
  return exp(-8.*tau);
}

void projectDrop(vec3 centre,vec3 velocity,float diameter,float seed,vec2 corner,
                 float alpha,out float opacity,out vec3 light){
  vec4 p=modelViewMatrix*vec4(centre,1.);
  float mpp=max(.00001,-2.*p.z/(bufferHeight*projectionMatrix[1][1]));
  float px=diameter/mpp;
  float width=sqrt(px*px+2.56);
  vec2 motion=vec2(0.);
  if(dropExposure.x>0.)motion=dropTravel(centre,velocity,p)/mpp;
  float span=length(motion);
  vec2 along=span>.0001?motion/span:vec2(0.,1.);
  vec2 across=vec2(-along.y,along.x);
  // Glints on a moving bead only face the camera for part of the shutter.
  // Keep the longer exposure of the carrier sheet separate from the bead.
  float trail=min((.40+.94*seed)*width,min(7.,span*(.17+.38*seed)));
  vec2 offset=across*width*corner.x+along*(width+trail)*corner.y;
  float distanceToEye=length(p.xyz);
  p.xy+=.5*mpp*offset;
  gl_Position=projectSpray(p);
  dropTransmission=sprayAir.x<0.?-1.:sprayTransmission(cameraPosition,centre,distanceToEye);
  opacity=alpha*smoothstep(.22,1.22,-p.z)*px/(width+.47*trail);

  vec3 ray=normalize(centre-cameraPosition);
  float mu=clamp(dot(ray,lightDir),0.,1.);
  float forward=mu*mu*mu*mu;
  float glint=seed*seed;glint*=glint;glint*=glint;
  float resolved=smoothstep(1.25,4.2,px);
  vec3 halfSun=lightDir-ray;
  halfSun*=inversesqrt(max(dot(halfSun,halfSun),.00001));
  vec2 spec=(mat3(viewMatrix)*halfSun).xy;
  lens=vec4(dot(spec,across),dot(spec,along),resolved,1.45/width);
  vec2 up=vec2(viewMatrix[1].x,viewMatrix[1].y);
  zenith=vec2(dot(up,across),dot(up,along));
  // Dark refracted water, soft sky fill and a few very bright sun facets.
  sunThroughSpray=dropSun(centre);
  light=tint*vec3(.69,.86,1.)*(.22+.88*seed)*(.64+.36*sunThroughSpray)
       +beam*sunThroughSpray*(.09+.34*seed+forward*(.37+1.52*forward)+glint*(2.45-2.1*resolved));
}`;

export const dropFragmentGLSL=/* glsl */`
varying vec4 lens;
varying vec2 zenith;
varying float sunThroughSpray;
uniform vec3 beam;
float dropSurface(vec2 q,inout vec3 light){
  float r2=dot(q,q);
  float cover=1.-smoothstep(max(.0,.84-lens.w),1.,r2);
  if(lens.z>.0){
    // A refracted, inverted horizon below the sun reflection and a thin
    // Fresnel rim. Widen the highlights to a pixel for intermediate sizes.
    float rim=smoothstep(.46,.93,r2);
    float sky=1.-smoothstep(-.48,.21,dot(q,zenith));
    vec2 delta=q-lens.xy;
    float glint=1.-smoothstep(.0,.052+.74*lens.w*lens.w,dot(delta,delta));
    vec2 focus=q+.63*lens.xy;
    float caustic=1.-smoothstep(.0,.14+.37*lens.w,dot(focus,focus));
    vec3 glass=light*(.23+.82*sky+.83*rim)+beam*sunThroughSpray*(3.8*glint+.78*caustic);
    light=mix(light,glass,lens.z);
    cover*=mix(1.,.51+.39*max(rim,sky)+.25*glint,lens.z);
  }
  return cover;
}`;
