import {seaState} from './wave-settings.js';
import {Matrix4,Vector2,Vector3} from 'three';
import {voxelHull} from './voxel.js';
import {setFinish} from './marine-finish.js';
import {sunFieldGLSL} from './sun-field.js';
import {tagSurface,tags} from './surface-tag.js';

// Sample the vessel in its own coordinate system. Positions, occupancy and
// albedo stay fixed as the boat pitches. Sun and ocean lighting rotate relative
// to the vessel. No previous frames or screen-space positions are needed.
//
// All light here is in the units of the scene: irradiance of the sun at normal
// incidence, irradiance of the sky on a level surface and the radiance that
// leaves the water. See daylight.js.
const declarations=/* glsl */`
${sunFieldGLSL}
uniform highp sampler3D hullVolume;
uniform sampler2D marineWaves;
uniform vec2 marineWind;
uniform vec3 marineSpectrum;
uniform mat4 worldToHull;
uniform vec3 volumeCorner, volumeSize, marineSun, marineBeam, marineDome, marineBody;
uniform vec2 hullGains;
uniform float cellSize, waterLevel, marineTime, marineEnergy;
varying vec3 marinePoint, marineWorld;

vec4 deckCell(vec3 loc,float mip){
  vec3 uvw=(loc-volumeCorner)/volumeSize;
  if(any(lessThan(uvw,vec3(.0)))||any(greaterThan(uvw,vec3(1.))))return vec4(-1.);
  return textureLod(hullVolume,uvw,mip);
}
// Clouds and ridges in front of the sun at this point. Set once per pixel.
float sunHere=1.;
// Light on a surface that faces against the ray.
vec3 deckIncident(vec3 direction,vec3 toSun){
  return .3183*(marineDome*(.62-.34*direction.y)+marineBeam*(.62*sunHere*max(0.,-dot(direction,toSun))));
}
// Front-to-back transport, increasing the sampling footprint as the cone
// widens. Alpha in a coarse mip represents occupied volume fraction. The
// path length factor compensates for thinning of the surface at coarse LOD.
vec4 traceDeck(vec3 start,vec3 direction,vec3 toSun){
  vec4 sum=vec4(0.);
  vec3 inc=deckIncident(direction,toSun);
  for(int j=0;j<5;j++){
    float width=exp2(.94*float(j));
    vec4 v=deckCell(start+direction*(cellSize*1.35*width),float(j)*.94);
    if(v.a<0.)break;
    float hit=min(1.,v.a*(.89*width));
    float add=(1.-sum.a)*hit;
    float falloff=1./(1.+.043*width);
    sum.rgb+=add*falloff*inc*v.rgb/max(v.a,.0001);
    sum.a+=add*falloff;
    if(sum.a>.96)break;
  }
  return sum;
}

// Share of the beam that the boat itself leaves for the surfaces around p.
float deckSun(vec3 p,vec3 n,vec3 s){
  float blocked=0.;
  vec3 start=p+n*cellSize*1.2;
  for(int j=0;j<5;j++){
    float width=exp2(.8*float(j));
    vec4 v=deckCell(start+s*(cellSize*1.6*width),float(j)*.8);
    if(v.a<0.)break;
    blocked+=(1.-blocked)*min(1.,v.a*width);
  }
  return 1.-blocked;
}

vec4 deckLight(vec3 p,vec3 n,vec3 s){
  // Use one axial cone and a ring of six oblique cones. Their common
  // origin is biased out of the occupied surface to avoid self-shadow.
  vec3 start=p+n*cellSize*.84;
  vec3 t=normalize(cross(abs(n.y)>.96?vec3(1.,0.,0.):vec3(0.,1.,0.),n));
  vec3 b=cross(n,t);
  vec4 hit=.22*traceDeck(start,n,s);
  vec2 rot=vec2(1.,0.);
  for(int i=0;i<6;i++){
    hit+=.13*traceDeck(start,.56*n+.82849*(rot.x*t+rot.y*b),s);
    rot=mat2(.5,.8660254,-.8660254,.5)*rot;
  }
  return hit;
}
// What a polished part mirrors of the boat itself. A narrow cone, so chrome
// in the cockpit shows the dark liner and not the open sky.
vec4 mirrorDeck(vec3 p,vec3 n,vec3 ray,vec3 s,float rough){
  vec3 start=p+n*cellSize*.8+ray*cellSize*.5;
  vec3 inc=deckIncident(ray,s);
  vec4 sum=vec4(0.);
  float t=cellSize*1.1,spread=.09+1.1*rough;
  for(int j=0;j<14;j++){
    float w=max(cellSize*.75,t*spread);
    vec4 v=deckCell(start+ray*t,max(0.,log2(w/cellSize)));
    if(v.a<0.)break;
    float add=(1.-sum.a)*min(1.,v.a*1.25);
    sum.rgb+=add*inc*v.rgb/max(v.a,.0001);
    sum.a+=add;
    if(sum.a>.97)break;
    t+=max(cellSize*.8,.62*w);
  }
  return sum;
}
#if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
// The probe holds an average sea. A glossy topside close to the water mirrors
// the waves next to it: the same wind sea as the visible surface, turned back
// up into the sky.
vec3 seaMirror(vec3 point,vec3 ray,float rough,vec3 average){
  float down=-ray.y;
  if(down<.012)return average;
  float h=max(.03,point.y-waterLevel),travel=h/down;
  float live=smoothstep(.012,.10,down)*(1.-smoothstep(9.,55.,travel))*(1.-smoothstep(.22,.55,rough));
  if(live<.01)return average;
  vec2 hit=point.xz+ray.xz*travel,axis=vec2(-marineWind.y,marineWind.x);
  vec2 along=vec2(dot(hit,marineWind),dot(hit,axis));
  float mip=log2(1.+travel*(.6+9.*rough));
  vec4 swell=textureLod(marineWaves,along/41.,mip)-128./255.;
  vec4 chop=textureLod(marineWaves,along.yx*vec2(-1.,1.)/11.3+.37,mip+1.)-128./255.;
  vec2 g=(swell.rg*1.+chop.rg*.8)*marineSpectrum.x;
  g=marineWind*g.x+axis*g.y;
  vec3 n=normalize(vec3(-g.x,1.,-g.y)),up=reflect(ray,n);
  up.y=abs(up.y)+.02;
  float f=.02+.98*pow(1.-clamp(dot(-ray,n),0.,1.),5.);
  vec3 colour=mix(marineBody*(1.+1.6*swell.b*marineSpectrum.x),textureCubeUV(envMap,up,max(.11,rough)).rgb,f);
  float a=.08+rough,nh=max(0.,dot(normalize(up),marineSun)),d=nh*nh>.5?nh:0.;
  colour+=marineBeam*sunHere*f*min(6.,.5*pow(d,2./(a*a))/(a*a));
  return mix(average,colour,live);
}
#endif
`;

// The two reflections take their light before three weighs it with Fresnel.
const mirrors=/* glsl */`
  #if defined(STANDARD) && defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
  sunHere=sunOpen(marineWorld);
  if(hullGains.x+hullGains.y>.0001){
    vec3 toEye=normalize(cameraPosition-marineWorld);
    vec3 toSun=normalize(mat3(worldToHull)*marineSun);
    // What surrounds a shaded corner is mostly in the shade as well.
    sunHere*=mix(.22,1.,deckSun(marinePoint,normalize(mat3(worldToHull)*inverseTransformDirection(normal,viewMatrix)),toSun));
    #define KEEL_MIRROR(light,facing,rough) {\\
      vec3 wn=normalize(inverseTransformDirection(facing,viewMatrix)),ray=reflect(-toEye,wn);\\
      light=seaMirror(marineWorld,ray,rough,light);\\
      vec4 own=mirrorDeck(marinePoint,normalize(mat3(worldToHull)*wn),normalize(mat3(worldToHull)*ray),toSun,rough);\\
      light=light*(1.-min(.97,own.a*hullGains.x))+own.rgb*hullGains.y;}
    KEEL_MIRROR(radiance,geometryNormal,material.roughness)
    #ifdef USE_CLEARCOAT
      KEEL_MIRROR(clearcoatRadiance,geometryClearcoatNormal,material.clearcoatRoughness)
    #endif
  }
  #endif
`;

const indirect=/* glsl */`
  if(hullGains.x+hullGains.y>.0001){
    vec3 wn=normalize(inverseTransformDirection(normal,viewMatrix));
    vec3 toSun=normalize(mat3(worldToHull)*marineSun);
    vec4 response=deckLight(marinePoint,normalize(mat3(worldToHull)*wn),toSun);
    // Under a closed deck next to nothing of the sky is left.
    float dark=min(.97,1.04*hullGains.x*response.a);
    reflectedLight.indirectDiffuse*=1.-dark;
    #ifdef USE_SHEEN
      sheenSpecularIndirect*=1.-dark;
    #endif
    #if !defined(USE_ENVMAP)
      reflectedLight.indirectSpecular*=1.-.83*dark;
    #endif
    // Colour from the neighbouring surfaces, and sunlight that the waves throw
    // up in moving bands onto the topsides.
    float h=max(.0,marineWorld.y-waterLevel);
    float facing=clamp(.5-.6*wn.y,.0,1.)*exp(-h*.55)*(1.-response.a);
    // The light net comes from the small waves next to the hull, seen along
    // the surface. Two drifting copies of the wind sea fold into caustic lines.
    vec2 w=marineWorld.xz*vec2(1.,1.)+wn.zx*vec2(-1.,1.)*marineWorld.y*1.9;
    float t=marineTime;
    float c0=textureLod(marineWaves,w/9.7+vec2(.021,-.013)*t,1.).b-textureLod(marineWaves,w.yx/7.1-vec2(.017,.024)*t,1.).b;
    float c1=textureLod(marineWaves,w/3.9-vec2(.031,.027)*t,1.).b-textureLod(marineWaves,w.yx/5.3+vec2(.028,-.019)*t,1.).b;
    float focus=marineEnergy*(1.5*pow(max(0.,1.-16.*abs(c0)),2.)+pow(max(0.,1.-18.*abs(c1)),2.))+.30;
    float bounceF=.02+.98*pow(1.-clamp(marineSun.y,0.,1.),5.);
    vec3 band=marineBeam*(sunHere*.42*bounceF*facing*focus*clamp(marineSun.y*4.,0.,1.));
    vec3 returned=hullGains.y*(3.141593*response.rgb+band);
    reflectedLight.indirectDiffuse+=returned*BRDF_Lambert(material.diffuseColor);
    #ifdef STANDARD
      // Metal has no diffuse lobe. Rough metal still picks up the colour of a
      // nearby seat through its specular response.
      reflectedLight.indirectSpecular+=returned*.3183*metalnessFactor*material.specularColor*material.roughness;
    #endif
  }
`;

export class HullLighting {
  constructor(sea){
    const u=sea.uniforms;
    this.sea=sea;
    this.uniforms={
      hullVolume:{value:null},worldToHull:{value:new Matrix4()},cellSize:{value:1},
      volumeCorner:{value:null},volumeSize:{value:null},hullGains:{value:new Vector2(1,1)},
      marineSun:u.keyDir,marineBeam:{value:new Vector3(3,3,3)},marineDome:{value:new Vector3(1,1,1)},marineBody:{value:new Vector3(.01,.05,.08)},
      marineWaves:u.swellMap,marineWind:u.windDir,marineSpectrum:u.spectrumGain,
      marineTime:u.time,waterLevel:u.mirrorLevel,marineEnergy:{value:0}
    };
  }
  install(root,hardware={}){
    const uniforms=this.uniforms;
    const {texture,origin,size,cell}=voxelHull(root);
    uniforms.hullVolume.value?.dispose();
    uniforms.hullVolume.value=texture;
    uniforms.volumeCorner.value=origin;
    uniforms.volumeSize.value=size;
    uniforms.cellSize.value=cell;
    this.root=root;
    const installed=new Set();
    this.finishes=new Set(Object.values(hardware));
    this.lastProfiles=null;
    root.traverse(mesh=>{
      if(!mesh.isMesh)return;
      for(const mat of [mesh.material].flat()){
        if(mat?.userData?.surface)this.finishes.add(mat);
        if(!mat||installed.has(mat)||mat.transparent||!(mat.isMeshStandardMaterial||mat.isMeshPhongMaterial||mat.isMeshLambertMaterial))continue;
        installed.add(mat);
        const hook=mat.onBeforeCompile,prior=mat.customProgramCacheKey();
        mat.onBeforeCompile=function(shader,renderer){
          hook.call(this,shader,renderer);
          Object.assign(shader.uniforms,uniforms);
          shader.vertexShader='uniform mat4 worldToHull; varying vec3 marinePoint,marineWorld;\n'+shader.vertexShader.replace(
            '#include <project_vertex>',`
            #include <project_vertex>
            vec4 deckPos=vec4(transformed,1.);
            #ifdef USE_BATCHING
              deckPos=batchingMatrix*deckPos;
            #endif
            #ifdef USE_INSTANCING
              deckPos=instanceMatrix*deckPos;
            #endif
            deckPos=modelMatrix*deckPos;
            marinePoint=(worldToHull*deckPos).xyz;
            marineWorld=deckPos.xyz;`);
          shader.fragmentShader=declarations.replace('#if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)','#include <cube_uv_reflection_fragment>\n#include <envmap_common_pars_fragment>\n#if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)')
            +shader.fragmentShader.replace('#include <cube_uv_reflection_fragment>','').replace('#include <envmap_common_pars_fragment>','')
            .replace('#include <lights_fragment_maps>','#include <lights_fragment_maps>\n'+mirrors)
            .replace('#include <aomap_fragment>','#include <aomap_fragment>\n'+indirect);
        };
        mat.customProgramCacheKey=()=>prior+'-hull-voxel-v2';
        mat.needsUpdate=true;
        // Materials that already carry a tag (crew, spinning parts) keep it.
        if(mat.userData.surfaceTag===undefined)tagSurface(mat,tags.hull);
      }
    });
  }
  update(env){
    this.root.updateWorldMatrix(true,false);
    const u=this.uniforms;
    u.worldToHull.value.copy(this.root.matrixWorld).invert();
    const light=this.sea.daylight;
    if(light){u.marineBeam.value=light.sun;u.marineDome.value=light.sky;u.marineBody.value=light.body}
    const contact=env.xray?0:(env.ao??1)*(env.contactAO??1);
    if(this.lastProfiles!==env.finishes||this.lastContact!==contact){
      for(const m of this.finishes)setFinish(m,env);
      this.lastProfiles=env.finishes;this.lastContact=contact;
    }
    u.hullGains.value.set(env.xray?0:env.ao,env.xray?0:env.gi);
    u.marineEnergy.value=Math.min(1,env.wind*.12+seaState(env).wave*.47);
  }
  dispose(){
    this.uniforms.hullVolume.value?.dispose();
    this.uniforms.hullVolume.value=null;
  }
}
