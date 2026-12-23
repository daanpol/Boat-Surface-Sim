// Distant woods without a single tree: a relief of crowns that the ground
// shader walks into, pixel by pixel. Crowns hide each other, shade each other
// and leave dark gaps, from a few hundred metres to the horizon, at a fixed cost.
//
// The ground of a wood is lifted to the tops of the crowns by the map builder.
// From there the view ray sinks until it meets the crown relief. The relief is
// one tile of 256 m, drawn once at load. Its mean colour comes from the map.
import * as T from 'three';

const SIZE=2048,SPAN=256,CELLS=33;
export const canopyLift=11;                           // metres, as in tools/geo/como/cover.py

const quad=/* glsl */`
out vec2 at;
void main(){at=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(at*2.-1.,0.,1.);}
`;

// Crowns from above: domes of leaf clumps, no two alike. Height 0 is the soil,
// 1 the highest crown. Everything repeats after ${CELLS} cells.
const growCrowns=/* glsl */`
precision highp float;
in vec2 at;
out vec4 crown;
vec4 hash(ivec2 p,int n,int seed){
  p=ivec2((p.x%n+n)%n,(p.y%n+n)%n);
  uvec3 q=uvec3(p.x,p.y,seed)*uvec3(1597334673u,3812015801u,2798796415u);
  uint h=(q.x^q.y^q.z)*1597334673u;
  return vec4(h&255u,h>>8&255u,h>>16&255u,h>>24)/255.;
}
// Round lumps: distance to the nearest of jittered points, 1 in the middle.
float lumps(vec2 p,int n,int seed){
  vec2 q=p*float(n);ivec2 c=ivec2(floor(q));
  float best=9.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    ivec2 k=c+ivec2(i,j);
    vec4 h=hash(k,n,seed);
    best=min(best,distance(q,vec2(k)+.5+.8*(h.xy-.5))*(.85+.5*h.z));
  }
  return sqrt(max(0.,1.-best*best));
}
void main(){
  vec2 q=at*${CELLS}.;ivec2 c=ivec2(floor(q));
  // Bend the outlines so that no crown is a circle.
  vec2 bend=vec2(lumps(at+.37,${CELLS*3},7),lumps(at+.71,${CELLS*3},8))-.6;
  q+=.30*bend;
  float top=0.,id=0.,edge=0.;
  for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
    ivec2 k=c+ivec2(i,j);
    vec4 h=hash(k,${CELLS},1);
    float r=.50+.42*h.z*h.z+.10*h.w;
    vec2 d=q-(vec2(k)+.5+.86*(h.xy-.5));
    float u=length(d)/r;
    if(u>=1.)continue;
    float high=.52+.48*mix(h.z,h.w,.45);
    float dome=high-.62*r*(1.-sqrt(1.-u*u))-.10*u*u;
    if(dome>top){top=dome;id=h.w;edge=u;}
  }
  float clump=lumps(at,${CELLS*4},2),leaves=lumps(at,${CELLS*13},3);
  if(top>0.)top=max(.05,top-.115*(1.-clump)-.035*(1.-leaves));
  else top=.02+.03*clump;
  crown=vec4(top,id,edge,1.);
}
`;

// Slopes, openness to the sky and the random number of each crown.
const lookAround=/* glsl */`
precision highp float;
uniform sampler2D crowns;
in vec2 at;
out vec4 facts;
void main(){
  const float px=1./${SIZE}.,metre=1./${SPAN}.,lift=${canopyLift.toFixed(1)};
  float h=texture(crowns,at).r;
  vec2 slope=vec2(texture(crowns,at+vec2(px,0.)).r-texture(crowns,at-vec2(px,0.)).r,
    texture(crowns,at+vec2(0.,px)).r-texture(crowns,at-vec2(0.,px)).r)*lift/(2.*${(SPAN/SIZE).toFixed(4)});
  float open=0.;
  for(int i=0;i<12;i++){
    float a=6.2831853*(float(i)+.5)/12.,rise=0.;
    vec2 d=vec2(cos(a),sin(a));
    for(int k=0;k<6;k++){
      float r=.35*pow(1.9,float(k));
      rise=max(rise,(textureLod(crowns,at+d*r*metre,float(k)*.7).r-h)*lift/r);
    }
    open+=1.-rise/sqrt(1.+rise*rise);
  }
  facts=vec4(.5+.5*slope/(1.+abs(slope)),open/12.,texture(crowns,at).g);
}
`;

function picture(renderer,shader,uniforms,name){
  const target=new T.WebGLRenderTarget(SIZE,SIZE,{depthBuffer:false,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter,
    magFilter:T.LinearFilter,wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping});
  target.texture.name=name;target.texture.anisotropy=8;
  const material=new T.RawShaderMaterial({glslVersion:T.GLSL3,vertexShader:quad,fragmentShader:shader,uniforms,depthTest:false,depthWrite:false});
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(9),3));
  const mesh=new T.Mesh(geometry,material),old=renderer.getRenderTarget(),clear=renderer.autoClear;
  mesh.frustumCulled=false;
  renderer.autoClear=false;
  renderer.setRenderTarget(target);
  renderer.render(mesh,new T.Camera());
  renderer.setRenderTarget(old);renderer.autoClear=clear;
  material.dispose();geometry.dispose();
  return target;
}

const pars=/* glsl */`
uniform sampler2D crownMap,crownFacts;
const float crownSpan=${SPAN}.,crownLift=${canopyLift.toFixed(1)};
float crownAt(vec2 p,float lod){return textureLod(crownMap,p/crownSpan,lod).r;}
`;

// Names of the ground shader: groundAt, viewRay, meshN, texel are given;
// groundN, albedo, cover, skyOpen, sunSelf, groundRough and glow are results.
const colour=/* glsl */`
#if NUM_DIR_LIGHTS > 0
if(cover.a>.03){
  float high=crownLift*cover.a;                       // the wood thins out towards its edge
  vec2 rise=-meshN.xz/max(meshN.y,.12);
  float sink=dot(rise,viewRay.xz)-viewRay.y;          // metres below the crown tops per metre of ray
  float level=max(0.,log2(texel/${(SPAN/SIZE).toFixed(4)})-.6),far=smoothstep(1.2,5.,texel);
  // Over the ridge the ray leaves the wood again: the sky shows between the tops.
  float reach=min(high/max(sink,.02),46./max(.2,length(viewRay.xz))),t=0.,last=0.,over=0.,before=0.;
  int steps=far>.99?1:int(mix(13.,5.,far));
  bool hit=false;
  for(int i=1;i<=steps;i++){
    t=reach*float(i)/float(steps);
    over=sink*t-(1.-crownAt(groundAt.xz+viewRay.xz*t,level))*high;
    if(over>0.){hit=true;break;}
    last=t;before=over;
  }
  if(!hit&&sink<.10&&far<.5)discard;
  if(hit){
    for(int i=0;i<3;i++){
      float m=mix(last,t,clamp(before/(before-over),.08,.92));
      float o=sink*m-(1.-crownAt(groundAt.xz+viewRay.xz*m,level))*high;
      if(o>0.){t=m;over=o;}else{last=m;before=o;}
    }
  }
  vec2 spot=groundAt.xz+viewRay.xz*t;
  vec4 facts=textureLod(crownFacts,spot/crownSpan,level);
  float height=crownAt(spot,level);
  vec2 bend=facts.rg*2.-1.;
  bend/=max(1.-abs(bend),vec2(.06));
  vec2 tilt=rise+bend*cover.a;
  // Leaves are small and turned every way: soften the relief of a crown.
  vec3 leaf=normalize(vec3(-tilt.x,1.25,-tilt.y));
  vec3 sunDir=normalize((vec4(directionalLights[0].direction,0.)*viewMatrix).xyz);
  vec2 course=sunDir.xz/max(.02,length(sunDir.xz));
  float climb=sunDir.y/max(.02,length(sunDir.xz))-dot(rise,course),shade=0.;
  if(far<.99)for(int i=0;i<6;i++){
    float x=.9*pow(1.75,float(i));
    float above=(crownAt(spot+course*x,level+.4*float(i))-height)*high-climb*x;
    shade=max(shade,above/(.5+.16*x));
  }
  // Seen from far away: the share of a wood that the sun reaches.
  float open=clamp(1.-shade,0.,1.),usual=clamp(.40+.42*climb,.12,.80);
  sunSelf=mix(open,usual,far)*mix(1.,smoothstep(.02,.45,height),1.-far);
  skyOpen=mix(1.,1.15*facts.b*(.55+.45*smoothstep(.1,.7,height)),cover.a);
  vec2 odd=fract(facts.a*vec2(17.31,41.77))-.5;
  vec3 tone=exp(.42*(facts.a-.5)+.36*odd.x)*vec3(1.+.42*odd.y,1.+.06*odd.y,1.-.34*odd.y);
  albedo*=mix(tone,vec3(1.),.5*far)*mix(vec3(.55,.50,.55),vec3(1.),smoothstep(.10,.34,height));
  groundN=normalize(mix(leaf,meshN,.35*far));
  groundRough=.88;
  // Light through and between the leaves, as in the plants of plant-shaders.js.
  float facing=dot(groundN,sunDir),ahead=max(0.,dot(viewRay,sunDir));
  vec3 through=albedo*vec3(1.42,1.22,.42)*.58;
  glow=directionalLights[0].color*RECIPROCAL_PI*(albedo*(mix(max(facing,0.),.42,.30)-max(facing,0.))
    +through*mix(max(-facing,0.),.42,.30)*(1.+1.9*pow(ahead,5.)));
}
#endif
`;

export function makeCanopy(renderer){
  const crowns=picture(renderer,growCrowns,{},'crown relief');
  const facts=picture(renderer,lookAround,{crowns:{value:crowns.texture}},'crown slopes');
  return {pars,colour,uniforms:{crownMap:{value:crowns.texture},crownFacts:{value:facts.texture}},
    dispose(){crowns.dispose();facts.dispose()}};
}
