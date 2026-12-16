import {DoubleSide,ShaderMaterial} from 'three';
import {skyGLSL} from './atmosphere.js';
import {cloudLight} from './cloud-light.js';
import {weatherSky} from './weather.js';
import {bankGLSL} from './sandbanks.js';
import {hullReflectionGLSL} from './ray-reflections.js';
import {waveReflection} from './wave-reflection.js';
import {spectralDomain} from './sea-distance.js';

const vertex=/* glsl */`
attribute vec4 rollData;
varying vec3 world,face;
varying vec2 sheet;
varying vec4 roll;
void main(){
  world=position;
  face=normal;
  sheet=uv;
  roll=rollData;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;

// Both walls of the plunging sheet write depth. The open barrel is air
// between those walls and the sea. Estimate the short transmission path
// through the water film locally, leaving the background depth intact.
const fragment=/* glsl */`
varying vec3 world,face;
varying vec2 sheet;
varying vec4 roll;
uniform vec3 sun,keyDir,keyRGB,seaTint,crestTint,attenuation,foamScale,spectrumGain;
uniform float normalIntensity;
uniform float time,wind,day,dusk,night,capStrength,waveHeight;
uniform vec2 windDir;
uniform bool inspectMode;
uniform sampler2D swellMap,windMap,capillaryMap;
${skyGLSL}
${cloudLight}
${weatherSky}
${bankGLSL}
${waveReflection}
${hullReflectionGLSL}
${spectralDomain}

void main(){
  if(inspectMode)discard;
  float energy=clamp(roll.x,0.,1.);
  float phase=roll.y;
  float radius=max(.04,roll.z);
  float arc=clamp(sheet.y,0.,1.);
  float curl=smoothstep(.18,.68,phase)*smoothstep(.06,.68,energy);
  float impact=smoothstep(.76,1.14,phase);
  vec3 eye=normalize(cameraPosition-world);
  vec3 base=dot(face,face)>1.e-8?normalize(face):vec3(0.,1.,0.);
  if(dot(base,eye)<0.)base=-base;

  // Carry the foam with the lip, using the distance along the arc so the
  // pattern continues around the fold instead of stretching vertically.
  vec2 seed=vec2(roll.w,.73-1.73*roll.w);
  vec2 flow=vec2(.96*sheet.x,.43*arc-.31*phase)+seed;
  vec3 eddy=texture2D(foamMap,.37*flow).rgb;
  vec2 laceUV=flow+.081*(eddy.rb-.5);
  vec3 lace=texture2D(foamMap,laceUV).rgb;
  vec3 beads=texture2D(foamMap,laceUV*3.7+.054*lace.rb).rgb;
  vec3 froth=texture2D(foamMap,flow*11.7+.17*beads.rb).rgb;
  float pockets=dot(vec4(eddy.rb,lace.r,beads.b)-.5,vec4(.43,.64,.65,.38));
  float rims=.74*lace.g+.26*beads.g;
  float front=arc+.26*pockets+.12*(lace.b-.5);
  float lip=smoothstep(.74-.39*impact,.94-.23*impact,front);
  float cover=curl*capStrength*foamScale.x;
  float cells=smoothstep(.31,.67,.56*lace.b+.28*beads.r+.16*beads.b+.37*(rims-.37)+.33*pockets);
  // Wind tears smaller streaks off the crown. Leave gaps on the
  // shoulder and keep most of the underside clear until the impact.
  float streak=smoothstep(.15,.43,arc+.21*pockets)*smoothstep(.15,.92,base.y);
  float patches=smoothstep(.22,.62,pockets+.66*beads.b+.32*(froth.r-.5));
  float torn=.42*streak*patches*(.48+.38*cells+.37*rims);
  float head=lip*(.24+.52*cells+.32*rims+.20*froth.g+.29*impact);
  float foam=clamp(cover*max(torn,head),0.,1.);

  // The foot samples the same wind textures as the sea. Blend into
  // moving, fine sheet detail at the crown and on the vertical faces.
  vec2 crossWind=vec2(-windDir.y,windDir.x);
  vec4 domain=windDomain(vec2(dot(world.xz,windDir),dot(world.xz,crossWind)));
  vec2 bias=vec2(.5*(1./float(textureSize(swellMap,0).x)-1./128.));
  vec2 longWave=texture2D(swellMap,domain.xy/41.+bias).rg-128./255.;
  vec2 midWave=texture2D(windMap,domain.xy/8.3+.063*longWave+bias).rg-128./255.;
  vec2 ripple=texture2D(capillaryMap,domain.xy/1.57+.239*longWave+.059*midWave+bias).rg-128./255.;
  vec2 slope=windGradient(longWave*spectrumGain.x+midWave*spectrumGain.y+ripple*spectrumGain.z,domain.zw);
  // Carry variations in the slope into the vertical walls of the fold.
  vec2 dx=normalIntensity*(windDir*slope.x+crossWind*slope.y);
  vec3 perturb=vec3(dx.x,-dot(dx,base.xz),dx.y);
  vec3 fine=vec3(lace.r,beads.b,lace.b)-.5+.47*(froth.rbg-.5);
  perturb=mix(1.42*perturb,1.14*perturb+.59*fine,arc);
  vec3 n=normalize(base-perturb+base*dot(base,perturb));
  float nv=dot(n,eye);
  n=normalize(n+eye*max(.0,.018-nv));
  float facing=clamp(dot(n,eye),.0,1.);
  float nl=max(0.,dot(n,keyDir));
  float cavity=curl*(1.-smoothstep(-.55,.47,base.y));
  // The barrel intercepts downwelling light. A moving, blue-green
  // caustic near the open edge breaks up the wall below the lip.
  float band=smoothstep(.25,.58,arc+.18*pockets);
  float caustic=.45*band*cavity*clamp(.24+1.6*pockets+.38*rims,.0,1.);
  float openSky=1.-.78*cavity;
  float daylight=.057+.943*day;
  float lit=(1.-.86*overcast)*openSky;
  float exposure=daylight*(.29+.71*lit);
  float back=pow(max(.0,dot(-eye,keyDir)),4.);
  float ridge=smoothstep(.28,.99,.47+world.y/(.08+waveHeight));
  float thin=curl*smoothstep(.07,.82,arc);
  float path=mix(1.7,.12,thin)*radius+.10;
  vec3 transmit=exp(-attenuation*path);
  vec3 tint=vec3(1.,1.-.17*dusk,1.-.21*dusk);
  float focus=clamp(.65+.49*eddy.r+.72*pockets-.48*dot(perturb,eye)+.13*rims,.26,1.56);
  vec3 column=seaTint*(.19+.78*nl+.70*ridge);
  column+=crestTint*(.09*ridge+.085*energy+.22*thin)*(.32+.73*(1.-nl)+back)*focus;
  column+=transmit*thin*(.06+.81*back)*vec3(.11,.39,.33)*focus;
  // A small diffuse return keeps the inside of a barrel blue in shadow.
  column+=crestTint*diffuseInternal(waterIOR)*exp(-extinction*(1.+radius))*(.12+.32*cavity);
  column+=crestTint*caustic;
  column*=exposure*tint*(.37+.65*focus)*(.77+.23*nl);
  column*=mix(vec3(1.),vec3(.62,.67,.91),cavity);

  float width=min(.29,.067*normalIntensity*length(spectrumGain)+.11*foam);
  vec3 ray=reflect(-eye,n);
  vec4 lobe=waveBounce(ray,width);
  vec3 sky=skyColor(lobe.xyz);
  if(hasClouds&&!clearSky)sky=withClouds(sky,lobe.xyz,1.+7.*width);
  sky=weatherLight(sky,lobe.xyz,1.+6.*width);
  vec3 reflected=mix(sky,column*.73,max(cavity,lobe.w));
  #ifdef KEEL_WATER_RAYS
    vec4 hullRay=reflectHull(world,ray,.14*width,false);
    float open=1.-cavity;
    reflected=reflected*(1.-open*hullRay.a)+open*hullRay.rgb;
  #endif
  float spec=waterReflectance(facing,1./waterIOR);
  vec3 color=mix(column,reflected,spec);

  // Widen unresolved glints as the mesh recedes, before tone mapping.
  vec3 h=normalize(eye+keyDir);
  float nh=max(.0,dot(n,h));
  float alpha=clamp(.015+.28*width+.12*fwidth(nh),.03,.22);
  float a2=alpha*alpha,d=1.-nh*nh*(1.-a2);
  float spot=a2/max(1.e-7,3.141593*d*d);
  float smith=.5/max(.001,nl*sqrt(facing*facing*(1.-a2)+a2)+facing*sqrt(nl*nl*(1.-a2)+a2));
  color+=keyRGB*lit*daylight*min(12.,spot*waterReflectance(dot(eye,h),1./waterIOR)*nl*smith);
  vec3 bubbles=vec3(.86,.95,1.)*vec3(1.,1.-.25*dusk,1.-.39*dusk);
  bubbles*=daylight*(.57+.43*lit)*(.72+.28*nl)*(.42+.35*beads.r+.23*rims+.09*lace.r+.32*froth.r+.11*froth.g);
  float air=clamp(cover*smoothstep(.44-.34*impact,.94,front+.18*pockets),.0,1.);
  color=mix(color,crestTint*daylight*(.64+.59*lit),.33*air*cells);
  color=mix(color,bubbles,foam);
  color+=flash*vec3(.11,.18,.28)*(.46+.62*foam);
  if(hullRect.z>0.){
    vec2 uv=(world.xz-hullRect.xy)*hullRect.z+.5;
    if(max(abs(uv.x-.5),abs(uv.y-.5))<.5&&textureLod(hullMask,uv,0.).r>.65)discard;
  }
  // Match the ocean class tag used by shadow rays, TAA and motion blur.
  gl_FragColor=vec4(max(vec3(0.),color),.25);
  #include <colorspace_fragment>
}`;

export function breakerMaterial(shared){
  return new ShaderMaterial({
    name:'Plunging crest',uniforms:shared,
    vertexShader:vertex,fragmentShader:fragment,
    side:DoubleSide,depthWrite:true,toneMapped:false
  });
}
