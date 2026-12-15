import {MeshPhysicalMaterial,MeshStandardMaterial} from 'three';

// Finish coordinates travel with the object in metres. Batched yard panels
// need neither an atlas nor an unwrapped UV channel. Surface is a uniform,
// so a change of timber or trim does not require another shader program.
const surfaces=['paint','carbon','teak','mahogany','leather','chrome','alloy','rubber','glass'];
const coats={paint:[.72,.13],carbon:[.56,.16],mahogany:[.84,.113],glass:[.64,.075]};
const parameters=/* glsl */`
varying vec3 yardPoint;
uniform int yardSurface;
${surfaces.map((s,i)=>'const int yard_'+s+'='+i+';').join('\n')}

// Smooth value noise. All patterns fade out as the pixel footprint grows
// past the feature spacing, including in the lower resolution mirror pass.
float yardHash(vec2 q){
  vec3 p=fract(q.xyx*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float yardNoise(vec2 q){
  vec2 i=floor(q),p=fract(q);
  p*=p*(3.-2.*p);
  return mix(mix(yardHash(i),yardHash(i+vec2(1.,0.)),p.x),
             mix(yardHash(i+vec2(0.,1.)),yardHash(i+vec2(1.)),p.x),p.y)-.5;
}
`;

const pattern=/* glsl */`
{
  vec3 dx=dFdx(yardPoint),dy=dFdy(yardPoint);
  float spot=max(length(dx),length(dy));
  float fine=1.-smoothstep(.00046,.0015,spot);
  float nearGrain=1.-smoothstep(.0016,.0048,spot);
  // Oblique projection avoids poles on the port/starboard and end faces.
  vec2 p=vec2(yardPoint.x+.81*yardPoint.y,yardPoint.z-.53*yardPoint.y);
  float relief=0.;
  if(yardSurface==yard_paint){
    float fleck=yardNoise(p*467.)*fine;
    float peel=yardNoise(p*114.)*nearGrain;
    diffuseColor.rgb*=1.+(.07+.60*metalnessFactor)*fleck;
    roughnessFactor+=.13*fleck+.041*peel;
    relief=.000076*fleck+.000062*peel;
  }else if(yardSurface==yard_carbon){
    // Two-over, two-under twill. The visible bundle alternates direction
    // and catches the light along its crown beneath a clear resin layer.
    vec2 weave=mat2(.944,-.33,.33,.944)*p/.0044;
    float warp=step(2.,mod(dot(floor(weave),vec2(1.,-1.)),4.));
    float bundle=fract(mix(weave.x,weave.y,warp));
    vec2 edge=.5-abs(fract(weave)-.5);
    float inner=smoothstep(.0,.11,min(edge.x,edge.y));
    float arc=sin(3.141593*bundle);
    float thread=cos(31.41593*bundle)*(1.-smoothstep(.00012,.00049,spot));
    float fibre=nearGrain*(inner*(arc+.49*(warp-.5)+.095*thread)-.57);
    diffuseColor.rgb*=1.+.56*fibre;
    roughnessFactor-=.088*fibre;
    relief=.000043*fibre;
  }else if(yardSurface==yard_teak||yardSurface==yard_mahogany){
    // Long bands run fore-and-aft on the deck and topsides, and
    // athwartships on the transom. Isolating the upright axis keeps
    // growth lines from cutting diagonally across curved topsides.
    vec3 face=abs(cross(dx,dy));
    float s=face.y>max(face.x,face.z)?yardPoint.x:yardPoint.y;
    float z=face.z>max(face.x,face.y)?yardPoint.x:yardPoint.z;
    s+=.014*yardNoise(vec2(s*5.,z*1.12))+.004*yardNoise(vec2(s*13.,z*3.1));
    float band=yardNoise(vec2(s*31.,z*.87))*(1.-smoothstep(.012,.036,spot));
    float line=yardNoise(vec2(s*104.,z*3.1))*(1.-smoothstep(.004,.012,spot));
    float pore=yardNoise(vec2(s*291.,z*27.3))*nearGrain;
    float fibre=yardNoise(vec2(s*822.,z*62.))*(1.-smoothstep(.0003,.0011,spot));
    float timber=.24*band+.27*line+.31*pore+.35*fibre-.39*max(0.,-.19-pore);
    diffuseColor.rgb*=1.+timber*vec3(.91,1.08,1.14);
    float openPore=yardSurface==yard_teak?1.:.28;
    roughnessFactor+=openPore*(.17*pore-.057*line);
    relief=.00014*openPore*(pore+.47*fibre);
  }else if(yardSurface==yard_leather||yardSurface==yard_rubber){
    float grain=yardNoise(p*363.)*fine;
    float pebble=(.19-abs(yardNoise(p*175.)))*nearGrain;
    float hide=yardSurface==yard_leather?1.:.45;
    diffuseColor.rgb*=1.+hide*(.11*grain+.19*pebble);
    roughnessFactor+=hide*(.17*grain-.14*pebble);
    relief=hide*(.00019*grain+.00036*pebble);
  }else if(yardSurface==yard_chrome||yardSurface==yard_alloy){
    float brush=yardNoise(p*vec2(421.,12.))*fine;
    float metal=yardSurface==yard_chrome?.27:1.;
    roughnessFactor+=metal*.21*brush;
    relief=.000077*metal*brush;
  }
  roughnessFactor=clamp(roughnessFactor,.0525,1.);
  // Surface gradient of the height in view metres. Keep the varnish's
  // smooth outer interface separate from relief in the substrate.
  vec3 x=-dFdx(vViewPosition),y=-dFdy(vViewPosition);
  vec3 tx=cross(y,normal),ty=cross(normal,x);
  float det=dot(x,tx);
  vec3 gradient=dFdx(relief)*tx+dFdy(relief)*ty;
  normal=normalize(normal-gradient*sign(det)/max(1.e-10,abs(det)));
}
`;

// The chooser has a hemisphere light but no environmental texture. Use
// its real sky and ground intensities and an analytic strip of soft studio
// light to give polished fittings a reflection even in this compact view.
// The sailing view already has a prefiltered horizon probe on float GPUs.
const studio=/* glsl */`
#if (NUM_HEMI_LIGHTS > 0) && !defined(USE_ENVMAP)
{
  vec3 ray=reflect(-geometryViewDir,normal);
  float h=dot(ray,hemisphereLights[0].direction);
  float blur=material.roughness*material.roughness;
  vec3 room=mix(.073*hemisphereLights[0].groundColor,.24*hemisphereLights[0].skyColor,
                smoothstep(-.03-blur,.03+blur,h));
  float panel=1.-smoothstep(.06,.099+.27*blur,abs(h-.29));
  room+=hemisphereLights[0].skyColor*panel*(.66-.62*blur);
  float nv=saturate(dot(normal,geometryViewDir));
  vec3 fresnel=F_Schlick(material.specularColor,1.,nv);
  reflectedLight.indirectSpecular+=room*fresnel*(1.-.86*blur);
}
#endif
`;

export function yardMaterial(color,roughness,metalness,{surface,...options}={}){
  const Material=Object.hasOwn(coats,surface)?MeshPhysicalMaterial:MeshStandardMaterial;
  return marineFinish(new Material({color,roughness,metalness,...options}),surface);
}

export function marineFinish(material,surface){
  if(!surface)return material;
  const id=surfaces.indexOf(surface);
  if(id<0)throw new RangeError('Unknown marine finish '+surface);
  if(material.isMeshPhysicalMaterial&&coats[surface]){
    [material.clearcoat,material.clearcoatRoughness]=coats[surface];
  }
  material.userData.surface=surface;
  const hook=material.onBeforeCompile,prior=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,renderer){
    hook.call(this,shader,renderer);
    shader.uniforms.yardSurface={value:id};
    shader.vertexShader='varying vec3 yardPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nyardPoint=transformed;');
    shader.fragmentShader=parameters+shader.fragmentShader
      .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+pattern)
      .replace('#include <lights_fragment_end>','#include <lights_fragment_end>\n'+studio);
  };
  material.customProgramCacheKey=()=>prior+'-marine-finish-v1';
  material.needsUpdate=true;
  return material;
}
