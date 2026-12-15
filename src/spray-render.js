import * as T from 'three';

// originSize      centre of a liquid parcel, diameter (m)
// velocityMist    ground velocity (m/s), 0 drop / 1 mist / 2 sheet
// opacitySeed     optical weight, stable random seed
// release         velocity of the emitting part of the hull (m/s), age (s)
// breakup         displacement of finer spray relative to the parcel (m),
//                 fraction of lifetime elapsed
const vertexShader=/* glsl */`
attribute vec4 originSize,velocityMist;
attribute vec2 opacitySeed;
#ifndef SPINDRIFT
  attribute vec4 release,breakup;
#endif
uniform float bufferHeight;
uniform bool volumeMist;
uniform vec3 tint,beam,lightDir;
varying vec2 coord;
varying vec4 style;
varying vec3 radiance;

vec3 random3(float seed){
  vec3 p=fract(vec3(seed)*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.xxy+p.yxx)*p.zyx);
}
void main(){
  vec3 centre=originSize.xyz;
  vec3 velocity=velocityMist.xyz;
  float diameter=originSize.w,mode=velocityMist.w;
  float seed=opacitySeed.y,alpha=opacitySeed.x,age=0.;
  // The axis of a stream is the velocity relative to its moving source.
  // Using ground speed here makes ribbons point forward through the bow.
  vec3 axis=velocity;
  #ifndef SPINDRIFT
    age=breakup.w;
    vec3 stream=velocity-release.xyz;
    if(mode>.5)axis=mix(stream,velocity,mode>1.5 ? 0. : smoothstep(.10,.74,age));
  #endif
  #ifdef FINES
    // Each copy samples a different fraction of the finer trajectory.
    // The tiny velocity spread widens the fan with flight time. All
    // variation is in world space and follows the simulation clock.
    vec3 h=random3(seed*179.+position.z*29.);
    vec3 kick=random3(seed*47.+position.z*101.)-.5;
    float spread=min(.62,release.w)*(.36+.14*min(16.,length(stream)));
    centre+=breakup.xyz*(.16+.84*h.z)+kick*spread;
    axis=velocity+kick*(spread/max(.01,release.w));
    diameter*=mode<.5 ? .24+.48*h.x : mode>1.5 ? .041+.080*h.x : .010+.020*h.x;
    alpha*=mode<.5 ? .62 : mode>1.5 ? .83 : 1.24;
    alpha*=.50+.67*h.z;
    seed=h.y;
    mode=0.;
  #endif
  #if !defined(FINES) && !defined(SPINDRIFT)
    // The volume takes over the mist. Leave resolved ribbons and
    // individual droplets in the main depth-tested geometry pass.
    if(volumeMist && mode>.5 && mode<1.5){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
  #endif
  vec4 p=modelViewMatrix*vec4(centre,1.);
  vec3 v=mat3(modelViewMatrix)*axis;
  vec2 flow=v.xy-p.xy*(v.z/min(-.1,p.z));
  float speed=length(flow);
  vec2 along=speed>.001 ? flow/speed : vec2(0.,1.);
  vec2 across=vec2(-along.y,along.x);
  float unitPerPx=max(.00001,-2.*p.z/(bufferHeight*projectionMatrix[1][1]));
  float width=max(1.38*unitPerPx,diameter);
  coord=2.*position.xy;
  float streak=min(3.9*width,speed*.0045);
  #ifdef SPINDRIFT
    if(mode>.5){
      streak=min(6.7*width,speed*.245);
      if(volumeMist)alpha*=.25+.75*smoothstep(20.,36.,distance(centre,cameraPosition));
    }
  #else
    if(mode>1.5){
      // Extend the strip in 3D along its local trajectory. Its near end
      // cannot reach upstream past the point of emission. The corners
      // retain separate depth values against the sea and the hull.
      float span=min(5.*width/max(.01,length(v)),.047+.027*seed);
      span*=1.-.84*smoothstep(.04,.44,release.w);
      float head=span*.38,tail=min(release.w,span*.62);
      p.xyz+=v*mix(-tail,head,.5+.5*coord.y);
      streak=0.;
    }else if(mode>.5){
      streak=min(1.86*width,speed*.059)*(1.-.73*smoothstep(.03,.46,release.w));
    }
    alpha*=smoothstep(.2,1.3,-p.z);
  #endif
  p.xy+=.5*(across*width*coord.x+along*(width+streak)*coord.y);
  float coverage=clamp(diameter/width,0.,1.);
  style=vec4(alpha*coverage,seed,mode,age);

  // Bright forward scattering when looking into the light, a cool sky
  // fill in shadow, and isolated sunlit facets on the heavy droplets.
  float mu=max(0.,dot(normalize(centre-cameraPosition),lightDir));
  float edge=mu*mu*mu*mu;
  float silver=edge*edge;
  float sparkle=mode<.5 ? 3.1*pow(seed,12.) : 0.;
  radiance=tint*(.73+.37*seed)+beam*(.34+.42*edge+1.65*silver+sparkle);
  gl_Position=projectionMatrix*p;
}`;

const fragmentShader=/* glsl */`
varying vec2 coord;
varying vec4 style;
varying vec3 radiance;
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise2(vec2 p){
  vec2 f=fract(p),k=floor(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(k),hash(k+vec2(1.,0.)),f.x),
             mix(hash(k+vec2(0.,1.)),hash(k+1.),f.x),f.y);
}
void main(){
  float r2=dot(coord,coord);
  if(r2>=1.)discard;
  float opacity;
  vec3 light=radiance;
  #ifndef FINES
  if(style.z>1.5){
    // Long wet ribs, holes in the leading edge and finer ligaments as
    // the sheet tears. Erosion moves through the material as it ages.
    float t=.5+.5*coord.y,age=style.w;
    float bend=(.21*coord.y+.28*(1.-coord.y*coord.y))*(style.y-.5);
    float x=(coord.x+bend)/(.42+.58*t);
    vec2 p=vec2(x*5.,t*1.6-age*.85)+style.y*61.;
    float rib=.67*noise2(p)+.33*noise2(p*2.7);
    float holes=noise2(p*vec2(2.7,5.4)+age);
    float wet=.60*rib+.40*holes+.15*(1.-t)-.29*age;
    float mask=(1.-smoothstep(.46,1.,abs(x)))*(1.-smoothstep(.42,1.,r2));
    opacity=mask*smoothstep(.30,.61,wet);
    light*=mix(vec3(.48,.75,.86),vec3(1.36),smoothstep(.32,.68,rib));
  }else if(style.z>.5){
    vec2 p=coord*3.1+style.y*177.;
    float cloud=.58*noise2(p)+.29*noise2(p*2.7)+.13*noise2(p*6.4);
    #ifdef SPINDRIFT
      float rib=coord.x/(.76+.24*coord.y);
      float filaments=noise2(vec2(rib*10.,coord.y*2.7)+style.y*40.);
      r2=min(1.,rib*rib+coord.y*coord.y);
      opacity=(1.-r2)*smoothstep(.31,.77,cloud*.58+.42*filaments);
    #else
      float rib=(coord.x+.23*(cloud-.5))/(.76+.23*coord.y);
      vec2 q=vec2(rib*12.,coord.y*2.3-style.w)+style.y*50.;
      float strands=.64*noise2(q)+.36*noise2(q*2.83);
      float mask=max(0.,1.-rib*rib-coord.y*coord.y);
      opacity=mask*smoothstep(.32,.75,.55*cloud+.45*strands);
      light*=.60+.68*strands;
    #endif
  }else
  #endif
  {
    // Smooth, short, tapered droplet highlights, with subpixel coverage
    // handled by the vertex shader. No thresholded sparkle or lens stars.
    opacity=(1.-smoothstep(.05,.96,r2))*(.80+.20*coord.y);
    light*=.80+.45*max(0.,1.-r2);
  }
  float a=opacity*style.x;
  if(a<.003)discard;
  gl_FragColor=vec4(light,min(a,1.));
  #include <colorspace_fragment>
}`;

// Both draws share all per-instance data. The fine spray adds four small
// quads per parcel without four more CPU pools or water-intersection tests.
export function makeSprayMesh(name,capacity,vessel){
  const dynamic=n=>new T.InstancedInterleavedBuffer(new Float32Array(capacity*n),n)
    .setUsage(T.DynamicDrawUsage);
  const buffer=dynamic(10),flight=vessel?dynamic(8):null;
  const uniforms={volumeMist:{value:false},tint:{value:new T.Vector3()},lightDir:{value:new T.Vector3(0,1,0)},
    beam:{value:new T.Vector3()},bufferHeight:{value:720}};
  function layer(copies){
    const geometry=new T.InstancedBufferGeometry();
    const positions=[],indices=[];
    for(let i=0;i<copies;i++){
      const n=4*i;
      positions.push(-.5,.5,i, .5,.5,i, -.5,-.5,i, .5,-.5,i);
      indices.push(n,n+2,n+1,n+2,n+3,n+1);
    }
    geometry.setIndex(indices);
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geometry.setAttribute('originSize',new T.InterleavedBufferAttribute(buffer,4,0));
    geometry.setAttribute('velocityMist',new T.InterleavedBufferAttribute(buffer,4,4));
    geometry.setAttribute('opacitySeed',new T.InterleavedBufferAttribute(buffer,2,8));
    if(flight){
      geometry.setAttribute('release',new T.InterleavedBufferAttribute(flight,4,0));
      geometry.setAttribute('breakup',new T.InterleavedBufferAttribute(flight,4,4));
    }
    geometry.instanceCount=0;
    const material=new T.ShaderMaterial({vertexShader,fragmentShader,uniforms,
      defines:copies>1?{FINES:1}:{},
      transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
      side:T.DoubleSide,forceSinglePass:true,
      // Preserve the motion classification stored in the scene alpha.
      blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
      blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor});
    const mesh=new T.Mesh(geometry,material);
    mesh.name=name+(copies>1?' droplets':'');
    mesh.frustumCulled=false;mesh.renderOrder=copies>1?6:5;
    return mesh;
  }
  const mesh=layer(1),fines=vessel?layer(4):null;
  if(fines)mesh.add(fines);
  return {mesh,fines,buffer,flight};
}
