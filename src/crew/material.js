// Skin, cloth, helmets and visors. The GLB brings colour, roughness, metalness,
// occlusion and folds. What is finer than a texel is computed here: the weave,
// pores, the soft edge of light on skin and cloth that flutters in the wind.
import * as T from 'three';
import {tagSurface,tags} from '../surface-tag.js';

// Shared by everybody aboard. `crewWind` is the air over the boat in hull axes.
export const crewUniforms={
  crewTime:{value:0},crewWind:{value:new T.Vector3()},crewWet:{value:0},crewAccent:{value:new T.Color(1,1,1)}
};

const noise=/* glsl */`
float crewHash(vec2 q){vec3 p=fract(q.xyx*vec3(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float crewNoise(vec2 q){
  vec2 i=floor(q),p=fract(q);p*=p*(3.-2.*p);
  return mix(mix(crewHash(i),crewHash(i+vec2(1.,0.)),p.x),mix(crewHash(i+vec2(0.,1.)),crewHash(i+vec2(1.)),p.x),p.y)-.5;
}
// Tilt the normal by the slope of a height given in metres.
vec3 crewBump(vec3 n,float h){
  vec3 x=dFdx(-vViewPosition),y=dFdy(-vViewPosition),r1=cross(y,n),r2=cross(n,x);
  float det=dot(x,r1);
  vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2);
  return normalize(abs(det)*n-g);
}
`;

// Vertex data of the figures: r occlusion, g how freely the cloth moves, b how
// thin the body is there (ears, fingers), a strength of the weave. On headgear
// a says what is lacquered: the shell is, straps and rubber are not.
const vertexHead=/* glsl */`
attribute vec4 crewData;
varying vec4 vCrew;
uniform float crewTime;
uniform vec3 crewWind;
`;
const flutter=/* glsl */`
vCrew=crewData;
{
  // Loose cloth trembles faster and wider in a stronger wind. Waves run along
  // the flow, so a shirt ripples instead of breathing.
  float speed=length(crewWind),loose=crewData.g*smoothstep(3.,28.,speed);
  if(loose>.001){
    vec3 flow=crewWind/max(speed,.1),q=transformed*19.;
    float along=dot(transformed,flow),phase=crewTime*(14.+.55*speed);
    float wave=sin(38.*along-phase+2.*sin(q.y+q.x))+.55*sin(71.*along-1.7*phase+q.x*1.7)+.4*sin(23.*along-.61*phase+q.y*.8);
    transformed+=objectNormal*wave*loose*.0042+flow*loose*.004*(1.+.3*wave);
  }
}
`;

const clothDetail=/* glsl */`
{
  vec2 weave=vMapUv*CREW_METRES/.00085;
  float footprint=max(length(dFdx(weave)),length(dFdy(weave))),close=1.-smoothstep(.35,1.1,footprint);
  float over=step(.5,fract(.5*(floor(weave.x)+floor(weave.y))));
  vec2 t=fract(weave)-.5;
  float thread=mix(cos(3.1416*t.x)*(.75+.25*cos(6.2832*t.y)),cos(3.1416*t.y)*(.75+.25*cos(6.2832*t.x)),over);
  float cloth=vCrew.a;
  normal=crewBump(normal,cloth*close*thread*.00011);
  float mottle=crewNoise(vMapUv*CREW_METRES*210.)+.5*crewNoise(vMapUv*CREW_METRES*70.);
  diffuseColor.rgb*=1.+cloth*(.16*close*(thread-.62)+.07*mottle);
  roughnessFactor=clamp(roughnessFactor+.05*mottle*cloth,.05,1.);
}
`;
const skinDetail=/* glsl */`
{
  vec2 q=vMapUv*CREW_METRES;
  float footprint=max(length(dFdx(q)),length(dFdy(q))),close=1.-smoothstep(.00022,.0009,footprint);
  float pore=min(0.,crewNoise(q*2100.)+.12)+.5*crewNoise(q*1150.),blotch=crewNoise(q*58.)+.5*crewNoise(q*140.);
  normal=crewBump(normal,close*pore*.00009);
  diffuseColor.rgb*=1.+vec3(.05,.09,.08)*blotch;
  roughnessFactor=clamp(roughnessFactor+.10*close*pore+.07*blotch,.2,1.);
}
`;
const wetCloth=/* glsl */`
// Water darkens cloth and closes its surface.
diffuseColor.rgb*=1.-.38*crewWet;
roughnessFactor=mix(roughnessFactor,.30+.25*roughnessFactor,.8*crewWet);
`;
// Light enters skin and leaves a few millimetres further, red the farthest.
// Widen the edge of the light per colour and let thin parts glow against the sun.
const skinLight=/* glsl */`
void RE_Direct_Skin(const in IncidentLight directLight,const in vec3 geometryPosition,const in vec3 geometryNormal,
  const in vec3 geometryViewDir,const in vec3 geometryClearcoatNormal,const in PhysicalMaterial material,inout ReflectedLight reflectedLight){
  float nl=dot(geometryNormal,directLight.direction),lit=saturate(nl);
  const vec3 wrap=vec3(.30,.13,.08);
  vec3 soft=clamp((nl+wrap)/(1.+wrap),0.,1.);
  reflectedLight.directDiffuse+=soft*directLight.color*BRDF_Lambert(material.diffuseColor);
  float through=pow(saturate(dot(geometryViewDir,-normalize(directLight.direction+.35*geometryNormal))),3.)*vCrew.b;
  reflectedLight.directDiffuse+=through*directLight.color*vec3(.42,.10,.05)*RECIPROCAL_PI;
  // Oil on top: a broad and a tight highlight.
  PhysicalMaterial oil=material;
  oil.roughness=material.roughness*.55;
  reflectedLight.directSpecular+=lit*directLight.color*(.72*BRDF_GGX(directLight.direction,geometryViewDir,geometryNormal,material)
    +.28*BRDF_GGX(directLight.direction,geometryViewDir,geometryNormal,oil));
}
#undef RE_Direct
#define RE_Direct RE_Direct_Skin
`;

const kinds={skin:/^skin/,visor:/^visor/,helmet:/^helmet/,cloth:/./};
export const kindOf=name=>Object.keys(kinds).find(k=>kinds[k].test(name));

// The material of the GLB becomes the material of the crew. `metres` is the
// width of the whole texture on the body.
export function finishCrew(source){
  const kind=kindOf(source.name),{map,normalMap,roughnessMap,metalnessMap,aoMap}=source,metres=source.userData.metres??1.5;
  const base={name:'crew '+source.name,color:source.color,roughness:source.roughness,metalness:source.metalness,
    map,normalMap,roughnessMap,metalnessMap,aoMap,side:source.side};
  if(kind==='visor')return new T.MeshPhysicalMaterial({...base,transparent:true,opacity:source.opacity,depthWrite:false,
    roughness:Math.min(source.roughness,.06),clearcoat:1,clearcoatRoughness:.03});
  const material=new T.MeshPhysicalMaterial(kind==='helmet'?{...base,clearcoat:1,clearcoatRoughness:.05}:
    kind==='skin'?{...base,ior:1.4}:{...base,sheen:.45,sheenRoughness:.55,sheenColor:new T.Color(.22,.22,.23)});
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,crewUniforms);
    const insert=(chunk,code)=>{shader.fragmentShader=shader.fragmentShader.replace(`#include <${chunk}>`,`#include <${chunk}>\n${code}`)};
    shader.vertexShader=vertexHead+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n'+flutter);
    insert('normal_pars_fragment',noise);
    // Where the texture is transparent the boat adds its own colour.
    if(map)insert('map_fragment','diffuseColor.rgb*=mix(crewAccent,vec3(1.),sampledDiffuseColor.a);diffuseColor.a=1.;');
    insert('normal_fragment_maps',(map&&kind!=='helmet'?kind==='skin'?skinDetail:clothDetail:'')+(kind==='cloth'?wetCloth:''));
    if(kind==='skin')insert('lights_physical_pars_fragment',skinLight);
    if(kind==='helmet')insert('lights_physical_fragment','material.clearcoat*=vCrew.a;');
    insert('aomap_fragment','reflectedLight.indirectDiffuse*=vCrew.r;reflectedLight.indirectSpecular*=vCrew.r;');
    shader.fragmentShader=`varying vec4 vCrew;uniform float crewWet;uniform vec3 crewAccent;\n#define CREW_METRES ${metres.toFixed(4)}\n`+shader.fragmentShader;
  };
  material.customProgramCacheKey=()=>['crew',kind,!!map,metres].join();
  // Tells the temporal resolve to ask the crew for its motion.
  return tagSurface(material,tags.crew);
}

// Draft figures carry no vertex data: fully lit, stiff, solid.
export function crewAttributes(geometry){
  if(geometry.attributes.crewData)return;
  const {color,position}=geometry.attributes;
  geometry.setAttribute('crewData',color??new T.BufferAttribute(new Uint8Array(position.count*4).map((_,i)=>i%4===0||i%4===3?255:0),4,true));
  geometry.deleteAttribute('color');
}
