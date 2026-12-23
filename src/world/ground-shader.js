// Shading of the ground. Real colour from the air for the large forms, close-up
// structure by land cover, a wet band that follows the waves at the shore.
import {ShaderChunk} from 'three';
import {crestGLSL} from '../crest-shape.js';

const vertexHead=waves=>/* glsl */`
${crestGLSL}
attribute vec4 tile;
uniform vec2 pageFit,reliefFit;
uniform vec4 harmonics[${waves}];
uniform vec2 orbital[${waves}];
uniform int waveCount;
uniform float localHs;
uniform sampler2D bedMap;
uniform vec4 bedRect;
varying vec4 pageAt;
varying vec2 reliefAt;
varying vec3 groundAt;
varying vec2 runup;
`;

// The water itself has no height left at the beach. Follow the incoming sea at
// each vertex instead. The thin film retreats faster than the soaked sand dries.
const vertexBody=waves=>/* glsl */`
#include <begin_vertex>
float tileSize=64.*exp2(tile.y);
vec2 within=position.xz/tileSize;
pageAt=vec4(pageFit.x+pageFit.y*within,tile.x,tile.z);
reliefAt=reliefFit.x+reliefFit.y*within;
groundAt=(modelMatrix*vec4(position,1.)).xyz;
vec2 wetLine=vec2(0.);
float share=0.;
if(groundAt.y<1.6&&groundAt.y>-.6&&localHs>0.){
  share=bedRect.z>0.?textureLod(bedMap,(groundAt.xz-bedRect.xy)*bedRect.z+.5,0.).g:1.;
  share*=min(1.,.28/max(.01,localHs*share));
  for(int i=0;i<${waves};i++){
    if(i>=waveCount)break;
    vec4 k=harmonics[i];
    float bend=length(k.xy),a=share*k.z*(1.-smoothstep(.6,2.2,bend));
    if(a<.002)continue;
    float phase=dot(groundAt.xz,k.xy)+k.w;
    vec2 at=cos(vec2(phase,phase+.9*orbital[i].y));
    wetLine+=a*vec2(crestProfile(at.x,0.,bend).x,crestProfile(at.y,0.,bend).x);
  }
}
float hs=localHs*share;
runup=vec2(clamp(.03+.35*hs+1.3*wetLine.x,.005,.6),0.);
runup.y=max(runup.x+.06,clamp(.12+.8*hs+.7*max(wetLine.y,wetLine.x),.1,.8));
`;

// Layers of assets/world/ground/detail.webp with their width in metres and the
// roughness of the material. Written by tools/geo/ground_textures.py.
export const layers={grass:[1.9,.95],litter:[1.7,.95],asphalt:[2.6,.82],sand:[2.3,.93],mud:[2.4,.6],limestone:[4.2,.88],coral:[3.1,.9],gravel:[2.2,.94]};
const names=Object.keys(layers);
// The seven materials of a place: base, four cover channels, steep, shore.
export function materialTable({base='grass',cover=[],steep='limestone',shore='sand'}={}){
  return [base,...[0,1,2,3].map(i=>cover[i]),steep,shore].map(name=>{
    const i=names.indexOf(name);
    // A channel can carry a meaning without a material of its own.
    return i<0?[-1,1,.95]:[i,1/layers[name][0],layers[name][1]];
  });
}

const fragmentHead=/* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray groundColour,groundCover,groundRelief,groundDetail;
uniform vec3 groundMaterials[7];
// Slope and relative brightness of a close-up material at a point.
vec3 closeUp(int k,vec2 p){
  vec3 m=groundMaterials[k];
  if(m.x<0.)return vec3(0.,0.,1.);
  vec3 a=texture(groundDetail,vec3(p*m.y,m.x)).rgb,b=texture(groundDetail,vec3(mat2(.8,.6,-.6,.8)*p*m.y*.173+.37,m.x)).rgb;
  return vec3(2.*a.rg-1.+.5*(2.*b.rg-1.),2.4*a.b*(.45+.55*2.4*b.b));
}
uniform sampler2D foamMap;
varying vec4 pageAt;
varying vec2 reliefAt;
varying vec3 groundAt;
varying vec2 runup;
`;

const surface=canopy=>/* glsl */`
vec3 viewRay=normalize(groundAt-cameraPosition);
float texel=max(length(dFdx(groundAt)),length(dFdy(groundAt)));
int tileFlags=int(pageAt.w+.5);
vec3 albedo=texture(groundColour,pageAt.xyz).rgb;
vec4 cover=texture(groundCover,pageAt.xyz);
vec2 slope=texture(groundRelief,vec3(reliefAt,pageAt.z)).rg;
vec3 meshN=normalize(vec3(-slope.x,1.,-slope.y)),groundN=meshN,glow=vec3(0.);
float skyOpen=1.-.55*cover.r,sunSelf=1.,groundRough=.95;
${canopy}
// Structure finer than the photo, fading into its mean.
float near=1.-smoothstep(.04,.34,texel);
if(near>0.){
  float steep=smoothstep(.42,.75,length(slope)),shore=1.-smoothstep(.35,.9,abs(groundAt.y-.1)+.4*cover.b);
  float w[7];
  w[0]=max(0.,1.-dot(cover,vec4(1.)));w[1]=cover.r;w[2]=cover.g;w[3]=cover.b;w[4]=cover.a;w[5]=0.;w[6]=0.;
  for(int k=0;k<5;k++)w[k]*=(1.-steep)*(1.-shore*(1.-cover.g));
  w[5]=steep;w[6]=(1.-steep)*shore*(1.-cover.g);
  vec3 sum=vec3(0.);float total=0.,rough=0.;
  for(int k=0;k<7;k++){
    if(w[k]<.05)continue;
    vec3 d;
    if(k==5){
      // On a face the picture hangs from above, on the nearer of two walls.
      vec2 side=abs(meshN.x)>abs(meshN.z)?groundAt.zy:groundAt.xy;
      d=closeUp(5,vec2(side.x,-side.y));
      d.xy*=.6;
    }else d=closeUp(k,groundAt.xz);
    // The higher grain wins at a border, so sand lies between the grass.
    float v=w[k]*(.35+d.z);
    sum+=v*d;rough+=v*groundMaterials[k].z;total+=v;
  }
  if(total>0.){
    sum/=total;
    albedo*=mix(1.,clamp(sum.z,.25,2.1),.8*near);
    groundN=normalize(groundN+near*.75*vec3(sum.x,0.,-sum.y));
    groundRough=mix(groundRough,rough/total,near);
    skyOpen*=mix(1.,.72+.28*min(1.,sum.z),near);
  }
}
// Wet sand under the swash, a glassy film at its edge, lace where it ends.
if(groundAt.y<1.1){
  vec4 lace=texture(foamMap,groundAt.xz*.43);
  float edge=groundAt.y+.03*(lace.r-.5),width=.012+.5*fwidth(groundAt.y);
  float film=1.-smoothstep(runup.x-width,runup.x+width,edge);
  float damp=1.-smoothstep(runup.y-.1-width,runup.y+width,edge);
  albedo*=mix(vec3(1.),vec3(.56,.52,.47),damp*step(-.02,groundAt.y+width));
  groundRough=mix(mix(groundRough,.55,damp),.12,film);
  groundN=normalize(mix(groundN,vec3(0.,1.,0.),.8*film));
  float foam=exp(-pow((edge-runup.x+.015)/(.018+width),2.))*smoothstep(.38,.62,lace.b)*smoothstep(-.01,.03,groundAt.y);
  albedo=mix(albedo,vec3(.8),.75*foam);
  groundRough=mix(groundRough,.9,foam);
}
diffuseColor.rgb=max(albedo,vec3(.002));
`;

// Shade that the canopy chunk finds in its own crowns joins the coast shadow.
const lights=()=>{
  const text=ShaderChunk.lights_fragment_begin,start='float shadedSun = ';
  if(!text.includes(start))throw Error('The sun shadow shader changed.');
  return text.replace(start,start+'sunSelf * ');
};

// canopy: optional {pars, colour, uniforms}, GLSL that draws distant woods. It
// may read groundAt, viewRay, meshN, texel, tileFlags and change groundN,
// albedo, cover, skyOpen, sunSelf, groundRough and glow, or discard.
export function groundShader(material,uniforms,sea,canopy){
  const waves=sea.uniforms.harmonics.value.length/4;
  material.onBeforeCompile=shader=>{
    const u=sea.uniforms;
    Object.assign(shader.uniforms,uniforms,canopy?.uniforms,{crestBias:u.crestBias,harmonics:u.harmonics,orbital:u.orbital,
      waveCount:u.waveCount,localHs:u.localHs,bedMap:u.bedMap,bedRect:u.bedRect,foamMap:u.foamMap});
    shader.vertexShader=vertexHead(waves)+shader.vertexShader
      .replace('#include <beginnormal_vertex>','vec3 objectNormal=vec3(0.,1.,0.);')
      .replace('#include <begin_vertex>',vertexBody(waves));
    shader.fragmentShader=fragmentHead+(canopy?.pars??'')+shader.fragmentShader
      .replace('#include <map_fragment>',surface(canopy?.colour??''))
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=groundRough;')
      .replace('#include <normal_fragment_begin>',`float faceDirection=1.;
        vec3 normal=normalize((viewMatrix*vec4(groundN,0.)).xyz);
        vec3 nonPerturbedNormal=normal;`)
      .replace('#include <normal_fragment_maps>','')
      .replace('#include <lights_fragment_begin>',lights())
      .replace('#include <aomap_fragment>',`#include <aomap_fragment>
        reflectedLight.indirectDiffuse*=skyOpen;reflectedLight.indirectSpecular*=skyOpen;`)
      .replace('#include <opaque_fragment>','outgoingLight+=glow*shadedSun;\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey=()=>'world-ground-'+waves+(canopy?'-canopy':'');
}
