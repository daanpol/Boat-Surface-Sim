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

export const crestGLSL=/* glsl */`
uniform float crestBias;
// Retain the previous profile on offshore display bands and distant shoals.
vec2 crestProfile(float c,float s,float phaseSpan){
  float b=crestBias*(1.-smoothstep(.38,1.34,phaseSpan));
  float power=1.-b*b;
  float inv=1./(1.+b*b-2.*b*c);
  return sqrt(power)*inv*vec2(c-b,s*power*inv);
}
`;

export const localCrestGLSL=/* glsl */`
uniform vec4 nearCrest;
vec4 crestAt(float range){
  float w=1.-smoothstep(48.,160.,range);
  return mix(vec4(crestBias,0.,0.,1.),nearCrest,w);
}
// (height, -dh/dtheta, horizontal orbit, d orbit/dtheta). Keep the
// displacement, its Jacobian, the normal and the motion tag in phase.
vec4 pairedProfile(float c,float s,float span,vec2 shape){
  // Some mobile/software ALUs approximate sine and cosine separately.
  // A small radius error is strongly amplified at the tip of the orbit.
  float radius=mix(1.,inversesqrt(max(.5,c*c+s*s)),smoothstep(.0,.08,shape.x-crestBias));
  c*=radius;s*=radius;
  float b=shape.x*(1.-smoothstep(.38,1.34,span));
  float power=1.-b*b,inv=1./(1.+b*b-2.*b*c);
  float scale=sqrt(power)*inv;
  return vec4(scale*vec2(c-b,s*power*inv),
    mix(vec2(s,c),scale*vec2(s,((1.+b*b)*c-2.*b)*inv),shape.y));
}
// The two larger FFT tiles have RMS height ~0.125 in texture units.
// A centred, soft quadratic gives them broad troughs and steeper tops.
// The derivative stays positive and bounded even at the texture limits.
// Use it on the primary slopes before adding the independent cross-ripples.
vec2 windCrest(float h,float strength){
  float radius=sqrt(h*h+.0144);
  return vec2(h+strength*(radius-.164),1.+strength*h/radius);
}
float windFocus(float range,float elevation,float hs){
  float local=1.-smoothstep(48.,160.,range);
  float exposed=smoothstep(-.24,.50,elevation/max(.06,hs));
  return local*min(.92,1.97*nearCrest.x)*(.68+.32*exposed);
}
// Vectors store height, material gradient and vertical velocity.
// Subtract the individual squares, including their derivatives.
vec4 crestProducts(vec4 line){
  return line.x*vec4(line.x,2.*line.yzw);
}
vec4 concentrate(vec4 sea,vec4 selfTerms,vec2 fit){
  return fit.y*(sea+fit.x*(crestProducts(sea)-selfTerms));
}
`;
