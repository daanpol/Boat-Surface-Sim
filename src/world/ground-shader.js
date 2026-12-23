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

const fragmentHead=/* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray groundColour,groundCover,groundRelief;
uniform sampler2D foamMap;
uniform float pageSize;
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
float near=1.-smoothstep(.03,.30,texel);
if(near>0.){
  vec4 a=texture(foamMap,groundAt.xz*.21),b=texture(foamMap,groundAt.zx*1.37+.31);
  albedo*=1.+near*(.5*(a.r-.5)+.45*(b.b-.5));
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
  const text=ShaderChunk.lights_fragment_begin,start='float shadedSun = 1.0;';
  if(!text.includes(start))throw Error('The sun shadow shader changed.');
  return text.replace(start,'float shadedSun = sunSelf;');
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
