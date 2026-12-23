import {seaState} from './wave-settings.js';
import {Matrix4,Vector2} from 'three';
import {voxelHull} from './voxel.js';
import {setFinish} from './marine-finish.js';

// Sample the vessel in its own coordinate system. Positions, occupancy and
// albedo stay fixed as the boat pitches. Sun and ocean lighting rotate relative
// to the vessel. No previous frames or screen-space positions are needed.
const declarations=/* glsl */`
uniform highp sampler3D hullVolume;
uniform sampler2D marineWaves;
uniform vec2 marineWind;
uniform vec3 marineSpectrum;
uniform mat4 worldToHull;
uniform vec3 volumeCorner, volumeSize, marineSun, marineKey, marineTint;
uniform vec2 hullGains;
uniform float cellSize, marineDay, waterLevel, marineTime, marineEnergy;
varying vec3 marinePoint, marineWorld;

// Front-to-back transport, increasing the sampling footprint as the cone
// widens. Alpha in a coarse mip represents occupied volume fraction. The
// path length factor compensates for thinning of the surface at coarse LOD.
vec4 traceDeck(vec3 start,vec3 direction,vec3 toSun){
  vec4 sum=vec4(0.);
  vec3 inc=vec3(.20,.24,.31)+marineKey*(.10+.59*max(0.,-dot(direction,toSun)));
  for(int j=0;j<5;j++){
    float width=exp2(.94*float(j));
    vec3 loc=start+direction*(cellSize*1.35*width);
    vec3 uvw=(loc-volumeCorner)/volumeSize;
    if(any(lessThan(uvw,vec3(.0)))||any(greaterThan(uvw,vec3(1.))))break;
    vec4 v=textureLod(hullVolume,uvw,float(j)*.94);
    float hit=min(1.,v.a*(.89*width));
    float add=(1.-sum.a)*hit;
    float falloff=1./(1.+.043*width);
    sum.rgb+=add*falloff*inc*v.rgb/max(v.a,.0001);
    sum.a+=add*falloff;
    if(sum.a>.96)break;
  }
  return sum;
}

vec4 deckLight(vec3 p,vec3 n){
  // Use one axial cone and a ring of six oblique cones. Their common
  // origin is biased out of the occupied surface to avoid self-shadow.
  vec3 start=p+n*cellSize*.84;
  vec3 t=normalize(cross(abs(n.y)>.96?vec3(1.,0.,0.):vec3(0.,1.,0.),n));
  vec3 b=cross(n,t);
  vec3 s=normalize(mat3(worldToHull)*marineSun);
  vec4 hit=.22*traceDeck(start,n,s);
  vec2 rot=vec2(1.,0.);
  for(int i=0;i<6;i++){
    hit+=.13*traceDeck(start,.56*n+.82849*(rot.x*t+rot.y*b),s);
    rot=mat2(.5,.8660254,-.8660254,.5)*rot;
  }
  return hit;
}
`;

const indirect=/* glsl */`
  if(hullGains.x+hullGains.y>.0001){
    vec3 wn=normalize(inverseTransformDirection(normal,viewMatrix));
    vec3 bn=normalize(mat3(worldToHull)*wn);
    vec4 response=deckLight(marinePoint,bn);
    // Coarse cones share a footprint with the contact bake. Leave some
    // fill in a shaded cabin instead of extinguishing the same light twice.
    float dark=min(.72,.80*hullGains.x*response.a);
    reflectedLight.indirectDiffuse*=1.-dark;
    #if defined(STANDARD) && defined(USE_ENVMAP)
      reflectedLight.indirectSpecular*=computeSpecularOcclusion(
        saturate(dot(geometryNormal,geometryViewDir)),1.-.72*dark,material.roughness);
    #else
      reflectedLight.indirectSpecular*=1.-.83*dark;
    #endif
    #ifdef USE_CLEARCOAT
      clearcoatSpecularIndirect*=1.-dark;
    #endif
    #ifdef USE_SHEEN
      sheenSpecularIndirect*=1.-dark;
    #endif
    // Diffuse colour transfer and a broad blue-green return from the
    // sea. Focused light moves over the lower topsides in a running sea.
    float h=max(.0,marineWorld.y-waterLevel);
    float facing=clamp(.53-.55*wn.y,.0,1.)*exp(-h*.68);
    vec2 w=marineWorld.xz+wn.xz*h;
    float t=marineTime;
    float r=sin(dot(w,vec2(1.72,.87))-1.91*t)+
            .62*sin(dot(w,vec2(-1.36,3.54))-2.12*t+1.6)+
            .29*sin(dot(w,vec2(5.35,2.77))-4.11*t);
    float focus=1.+marineEnergy*(.24*r+.42*pow(max(0.,1.-abs(r)),5.));
    vec3 waterBounce=vec3(.017,.041,.048)+sqrt(marineTint)*vec3(.18,.61,.58);
    waterBounce*=facing*focus*(1.-response.a)*(.56+.44*max(.0,marineSun.y));
    // Split the sky fill from the warm sunlit colour bleed. A shaded
    // cockpit still picks up the sea tint and the nearby upholstery.
    vec3 bounced=response.rgb*(.43+.46*marineKey);
    vec3 returnLight=(bounced+waterBounce)*(.021+.979*marineDay);
    reflectedLight.indirectDiffuse+=hullGains.y*returnLight*material.diffuseColor;
    #ifdef STANDARD
      // Approximate the second reflection off the sea in glossy topsides.
      // Use the same wind-aligned Fourier texture as the visible ocean.
      vec3 sight=normalize(cameraPosition-marineWorld);
      vec3 ray=reflect(-sight,wn);
      float gloss=1.-smoothstep(.20,.64,material.roughness);
      vec3 fresnel=F_Schlick(material.specularColor,1.,saturate(dot(wn,sight)));
      // Metal has no diffuse lobe. Light from a nearby seat or the sea
      // still reaches the metal through its coloured specular response.
      reflectedLight.indirectSpecular+=hullGains.y*metalnessFactor*fresnel*returnLight*.64;
      if(ray.y<-.01 && gloss>.001 && hullGains.y>.001){
        vec2 point=marineWorld.xz+ray.xz*h/max(.045,-ray.y);
        vec2 axis=vec2(-marineWind.y,marineWind.x);
        vec2 coord=vec2(dot(point,marineWind),dot(point,axis))/41.;
        vec2 wave=(textureLod(marineWaves,coord,roughnessFactor*4.).rg-128./255.)*marineSpectrum.x;
        vec2 grad=marineWind*wave.x+axis*wave.y;
        vec3 reflectedSky=reflect(ray,normalize(vec3(-grad.x,1.,-grad.y)));
        float glimmer=pow(max(0.,dot(reflectedSky,marineSun)),54.);
        vec3 spark=vec3(.17,.34,.45)*max(.0,.56+wave.y*3.)+marineKey*glimmer*3.1;
        float coverage=smoothstep(.01,.19,-ray.y)*(1.-dark);
        reflectedLight.indirectSpecular+=hullGains.y*gloss*fresnel*spark*coverage*(.03+.97*marineDay);
      }
    #endif
  }
`;

export class HullLighting {
  constructor(sea){
    const u=sea.uniforms;
    this.uniforms={
      hullVolume:{value:null},worldToHull:{value:new Matrix4()},cellSize:{value:1},
      volumeCorner:{value:null},volumeSize:{value:null},hullGains:{value:new Vector2(1,1)},
      marineDay:u.day,marineKey:u.keyRGB,marineSun:u.keyDir,marineTint:u.seaTint,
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
          shader.fragmentShader=declarations+shader.fragmentShader.replace('#include <aomap_fragment>','#include <aomap_fragment>\n'+indirect);
        };
        mat.customProgramCacheKey=()=>prior+'-hull-voxel-v1';
        mat.needsUpdate=true;
      }
    });
  }
  update(env){
    this.root.updateWorldMatrix(true,false);
    const u=this.uniforms;
    u.worldToHull.value.copy(this.root.matrixWorld).invert();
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
