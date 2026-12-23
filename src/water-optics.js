// Optics of a rough water surface from first principles. A pixel sees one mean
// facet, which the resolved waves tilt, and a cloud of smaller facets with a
// Gaussian slope distribution around it (Cox and Munk 1954). All angles, the
// Fresnel term and the sun's glitter follow from those slopes.

// Absorption and backscatter in 1/m for red, green and blue, and what else
// scatters light forward and blurs the view. Orders of magnitude after Pope and
// Fry (pure water), Morel (ocean), and lake surveys for the rest. The colour of
// deep water is the ratio of the two and needs no palette.
export const waterTypes={
  //            absorption          backscatter            haze
  atlantic:  {a:[.290,.0480,.0230],b:[.00110,.00210,.00330],haze:.12},
  coastal:   {a:[.330,.1150,.2100],b:[.00500,.00600,.00620],haze:.45},
  tropical:  {a:[.275,.0420,.0150],b:[.00100,.00190,.00320],haze:.06},
  lagoon:    {a:[.285,.0520,.0260],b:[.00200,.00260,.00340],haze:.07},
  nordic:    {a:[.340,.1050,.1300],b:[.00300,.00350,.00380],haze:.35},
  gulfstream:{a:[.270,.0420,.0140],b:[.00090,.00170,.00290],haze:.05},
  bay:       {a:[.320,.0900,.1200],b:[.00700,.00820,.00880],haze:.55},
  washington:{a:[.350,.1500,.3300],b:[.00300,.00360,.00380],haze:.50},
  como:      {a:[.310,.0830,.1050],b:[.00220,.00280,.00350],haze:.30},
  swamp:     {a:[.700,1.450,4.600],b:[.00500,.00480,.00440],haze:.70}
};

export const opticsGLSL=/* glsl */`
uniform float waterIOR;
// Dielectric Fresnel reflectance for unpolarised light. eta is the incident
// index divided by the destination index, in either direction.
float waterReflectance(float mu,float eta){
  mu=clamp(mu,0.,1.);
  float t2=1.-eta*eta*(1.-mu*mu);
  if(t2<=0.)return 1.;
  float t=sqrt(t2);
  float s=(eta*mu-t)/(eta*mu+t);
  float p=(mu-eta*t)/(mu+eta*t);
  return .5*(s*s+p*p);
}
// Normal distribution: density and cumulative share below x.
float bell(float x){return .39894228*exp(-.5*x*x);}
float below(float x){
  float t=1./(1.+.33267*abs(x)),q=bell(x)*t*(.4361836+t*(-.1201676+t*.937298));
  return x>0.?1.-q:q;
}
// Facets that lean towards the eye fill more of the picture, and those that
// lean away hide. At a grazing angle this is why a distant sea looks dark: it
// shows its near faces. "open" is the slope between the view ray and the mean
// facet. Returns the mean extra lean of the visible facets, and their spread.
vec2 visibleLean(float open,float sigma){
  float a=clamp(open/sigma,-4.,30.),share=below(a);
  float lean=share/max(1e-5,a*share+bell(a));
  return sigma*vec2(lean,sqrt(clamp(2.-a*lean-lean*lean,.2,1.)));
}
// Smith's shadowing for a Gaussian surface, view or light cosine and slope
// variance along its azimuth.
float hiding(float mu,float variance){
  float v=mu/sqrt(max(1e-9,(1.-mu*mu)*2.*variance));
  return v>1.8?0.:max(0.,(1.-1.259*v+.396*v*v)/(3.535*v+2.181*v*v+1e-5));
}
// Radiance of the sun's image for unit irradiance. n is the mean facet, u and c
// are the residual slope variances along the unit vector w and across it.
float sunGlitter(vec3 n,vec3 eye,vec3 light,vec2 w,vec2 variance){
  vec3 h=eye+light;
  if(h.y<=0.||light.y<=0.)return 0.;
  vec2 facet=-h.xz/h.y,mean=-n.xz/max(.05,n.y),d=facet-mean;
  vec2 along=vec2(dot(d,w),d.y*w.x-d.x*w.y);
  float p=exp(-.5*dot(along*along,1./variance))/(6.2831853*sqrt(variance.x*variance.y));
  float up=h.y/length(h),mu=max(.02,dot(n,eye)),ml=dot(n,light),s=.5*(variance.x+variance.y);
  float f=waterReflectance(dot(eye,h)/length(h),1./waterIOR);
  return step(0.,ml)*f*p*n.y/(4.*mu*up*up*up*up*(1.+hiding(mu,s)+hiding(max(.02,ml),s)));
}
// That is the mean. The real path is made of single images of the sun, one per
// curved facet that happens to look the right way. Their mean number in a pixel
// decides between a steady shine and a few sparks. (g+1) u^g has the mean one
// for every g, and is nearly always dark when g is large.
uvec3 scramble(uvec3 v){
  v=v*1664525u+1013904223u;
  v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;
  v^=v>>16u;
  v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;
  return v;
}
float sparks(vec2 q,vec2 dx,vec2 dy,float images,float clock){
  float g=min(48.,1./max(1e-4,images));
  if(g<.03)return 1.;
  // Cells about one pixel wide, planted in the water. Two sizes cross fade.
  float level=log2(max(1e-4,sqrt(length(dx)*length(dy)))),l=floor(level),t=level-l;
  float sum=0.;
  for(int i=0;i<2;i++){
    float size=exp2(l+float(i));
    ivec2 cell=ivec2(floor(q/size));
    uvec3 h=scramble(uvec3(uvec2(cell),uint(int(l)+i+64)));
    // Each spark flares up and dies within a fifth of a second.
    float beat=clock*5.+float(h.z>>8u)/16777216.,phase=fract(beat);
    uvec3 r=scramble(uvec3(h.xy,uint(floor(beat))));
    float u=float(r.x>>8u)/16777216.;
    sum+=(i==0?1.-t:t)*(g+1.)*pow(u,g)*2.*sin(3.14159*phase)*sin(3.14159*phase);
  }
  return sum;
}
`;

// Pure sea water. Everything above it is dissolved or suspended matter, and
// that is what the clarity setting thins out or adds.
const pure={a:[.265,.0485,.0105],b:[.0006,.0010,.0021]};
export function seaOptics(type,clarity=1){
  const t=waterTypes[type]??waterTypes.atlantic,load=1/Math.max(.25,Math.min(2,clarity));
  const mix=(from,to)=>from.map((v,i)=>v+(to[i]-v)*load);
  const absorb=mix(pure.a,t.a).map((v,i)=>Math.max(v,.5*pure.a[i]));
  const scatter=mix(pure.b,t.b).map((v,i)=>Math.max(v,.5*pure.b[i]));
  // Gordon's irradiance reflectance. A share .54 / 3.6 of the upward light
  // leaves through the surface towards one direction.
  const reflectance=absorb.map((a,i)=>.33*scatter[i]/(a+scatter[i]));
  return {absorb,scatter,reflectance,body:reflectance.map(r=>r*.54/3.6),
    extinction:absorb.map((a,i)=>a+scatter[i]+t.haze*load*.25)};
}
