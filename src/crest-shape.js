// The real and imaginary parts of z/(1-bz), z=exp(i theta), sum
// phase-locked Gerstner harmonics. sqrt(1-b²) preserves each line's
// variance. The maximum horizontal derivative is at theta=0.
export function fitCrests(lines,sharp,choppiness,chop,out){
  const normal=.394+.078*choppiness;
  const b=normal*Math.min(1,sharp)+(.555-normal)*Math.max(0,sharp-1);
  const scale=Math.sqrt(1-b*b),limit=scale/((1-b)*(1-b));
  let variance=0,pairs=0,budget=0,trough=0;
  for(const c of lines){
    const v=.5*c.a*c.a;
    pairs+=v*variance;
    variance+=v;
    budget+=chop*c.orbit*c.k*c.a;
    trough+=c.a*scale/(1+b);
  }
  // Interpolate the sine displacement towards its harmonic partner only
  // as far as the summed worst-case derivative permits. The two principal
  // stretches remain positive even if every crest coincides.
  const pack=budget>0&&limit>1?Math.min(1,(.89/budget-1)/(limit-1)):0;

  // A bounded second-order interaction. H² - sum(h_i²) contains only
  // products of DIFFERENT waves. This concentrates their intersections
  // without reshaping an isolated wave twice. For independent phases its
  // mean and covariance with H are zero and its variance is 4*pairs.
  // Limit the gain so raising any one component still raises the surface.
  const gain=variance>0?Math.min(.086*sharp/Math.sqrt(variance),.42/trough):0;
  const norm=variance>0?1/Math.sqrt(1+4*gain*gain*pairs/variance):1;
  return out.set(b,pack,gain,norm);
}

// The plain profile, still used for the run-up on beaches.
export const crestGLSL=/* glsl */`
uniform float crestBias;
vec2 crestProfile(float c,float s,float phaseSpan){
  float b=crestBias*(1.-smoothstep(.38,1.34,phaseSpan));
  float power=1.-b*b;
  float inv=1./(1.+b*b-2.*b*c);
  return sqrt(power)*inv*vec2(c-b,s*power*inv);
}
`;

// The sum of the user's Gerstner layers at a material point, exactly as
// Ocean.sample() inverts it. Waves shorter than a few grid steps fade out.
// The far field, the foam history and the mesh all use this one function.
export const swellGLSL=count=>/* glsl */`
uniform vec4 harmonics[${count}];
uniform vec2 orbital[${count}];
uniform int waveCount;
uniform float chop;
uniform vec4 nearCrest;
// (height, -dh/dtheta, horizontal orbit, d orbit/dtheta). Keep the
// displacement, its Jacobian, the normal and the motion tag in phase.
vec4 pairedProfile(float c,float s,float span,vec2 shape){
  // Some mobile/software ALUs approximate sine and cosine separately.
  // A small radius error is strongly amplified at the tip of the orbit.
  float radius=inversesqrt(max(.5,c*c+s*s));
  c*=radius;s*=radius;
  float b=shape.x*(1.-smoothstep(.38,1.34,span));
  float power=1.-b*b,inv=1./(1.+b*b-2.*b*c);
  float scale=sqrt(power)*inv;
  return vec4(scale*vec2(c-b,s*power*inv),
    mix(vec2(s,c),scale*vec2(s,((1.+b*b)*c-2.*b)*inv),shape.y));
}
struct Swell{float height,rise;vec2 slope,offset,flow;vec3 pull;};
Swell sumSwell(vec2 q,float pitch){
  vec4 sea=vec4(0.),own=vec4(0.);
  vec2 offset=vec2(0.),flow=vec2(0.);
  vec3 pull=vec3(0.);
  for(int i=0;i<${count};i++){
    if(i>=waveCount)break;
    vec4 k=harmonics[i];
    float freq=length(k.xy),span=freq*pitch;
    if(span>=2.7||k.z==0.)continue;
    float theta=dot(q,k.xy)+k.w;
    vec4 shape=k.z*(1.-smoothstep(.72,2.7,span))*pairedProfile(cos(theta),sin(theta),span,nearCrest.xy);
    // Height, material gradient and vertical velocity of this line.
    vec4 line=vec4(shape.x,-k.xy*shape.y,orbital[i].y*shape.y);
    sea+=line;
    own+=line.x*vec4(line.x,2.*line.yzw);
    vec2 d=k.xy/freq;
    float a=chop*orbital[i].x;
    offset-=d*(a*shape.z);
    flow+=d*(a*shape.w*orbital[i].y);
    pull+=vec3(k.x*d.x,k.x*d.y,k.y*d.y)*(a*shape.w);
  }
  sea=nearCrest.w*(sea+nearCrest.z*(sea.x*vec4(sea.x,2.*sea.yzw)-own));
  return Swell(sea.x,sea.w,sea.yz,offset,flow,pull);
}
// Slope in the world after the water has moved sideways by 'share' of its
// orbit, and how much the surface is squeezed there.
vec3 worldSlope(Swell w,float share){
  vec3 j=vec3(1.,0.,1.)-share*w.pull;
  float area=j.x*j.z-j.y*j.y;
  return vec3(mat2(j.z,-j.y,-j.y,j.x)*w.slope*(share/area),1.-area);
}
`;
