// The alpha channel of the scene buffer says how a surface moves and how much
// of its light comes straight from the sun. The temporal resolve, the motion
// blur, the ambient occlusion and the contact shadows all read this one tag.
//
//   0          sky
//   .05 - .45  sea, vertical speed (seaTag in water-light.js)
//   .50        fixed land, share of direct light unknown
//   .505 - .54 fixed land with its share of direct light
//   .56        leaves and reeds that sway in the wind
//   .68 - .72  the crew, share of direct light in the last .04. Its motion
//              comes from a texture of its own
//   .75        spinning or flickering parts, no history
//   .80 - .99  the boat, share of direct light in the last .19
//   1          anything without a tag: rigid with the boat inside its bounds,
//              fixed to the world outside
export const tags={land:.5,leaf:.56,crew:.68,live:.75,hull:.8};
const span={[tags.land]:[.505,.035],[tags.crew]:[.68,.04],[tags.hull]:[.8,.19]};

// Mirror and probe views need plain coverage in alpha. The pipeline raises
// this shared uniform only while it draws the main view.
export const mainView={value:false};

export const tagGLSL=/* glsl */`
bool isSea(float tag){return tag>.015&&tag<.47;}
bool isLand(float tag){return tag>=.47&&tag<.62;}
bool isLeaf(float tag){return tag>.55&&tag<.62;}
bool isCrew(float tag){return tag>.66&&tag<.735;}
bool isLive(float tag){return tag>=.735&&tag<.79;}
bool isHull(float tag){return tag>=.79;}
// Share of the radiance that ambient occlusion must leave alone.
float directShare(float tag){
  if(tag>.995)return .6;
  if(tag>=.79)return clamp((tag-.8)/.19,0.,1.);
  if(tag>=.503&&tag<.545)return clamp((tag-.505)/.035,0.,1.);
  if(isCrew(tag))return clamp((tag-.68)/.04,0.,1.);
  return .6;
}
`;

const luma='vec3(.2126,.7152,.0722)';
// Polished surfaces mirror a direction, not the whole sky. Leave most of the
// reflected light of a smooth surface to the reflection's own occlusion.
const share=/* glsl */`
  vec3 straight=vec3(0.);
  #ifdef RE_Direct
    straight=reflectedLight.directDiffuse+reflectedLight.directSpecular;
    #if defined(STANDARD)
      straight+=reflectedLight.indirectSpecular*(1.-.85*roughnessFactor)+totalEmissiveRadiance;
    #endif
    #ifdef USE_CLEARCOAT
      straight+=(clearcoatSpecularDirect+.8*clearcoatSpecularIndirect)*material.clearcoat;
    #endif
  #endif
  float straightShare=clamp(dot(straight,${luma})/max(1.e-5,dot(outgoingLight,${luma})),0.,1.);`;

// Give a built-in material its tag. The share of direct light is measured in
// the shader where the material is lit by three's lights.
export function tagSurface(material,tag){
  if(material.userData.surfaceTag===tag)return material;
  if(material.userData.surfaceTag!==undefined)throw Error('Surface already tagged.');
  material.userData.surfaceTag=tag;
  const hook=material.onBeforeCompile,prior=material.customProgramCacheKey();
  const width=span[tag];
  const lit=width&&(material.isMeshStandardMaterial||material.isMeshLambertMaterial||material.isMeshPhongMaterial);
  material.onBeforeCompile=function(shader,renderer){
    hook.call(this,shader,renderer);
    shader.uniforms.mainView=mainView;
    shader.fragmentShader='uniform bool mainView;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',
      `#include <opaque_fragment>
      if(mainView){
        ${lit?share:''}
        gl_FragColor.a=${lit?`${width[0].toFixed(3)}+${width[1].toFixed(3)}*straightShare`:tag.toFixed(3)};
      }`);
  };
  material.customProgramCacheKey=()=>prior+'-tag'+tag;
  material.needsUpdate=true;
  return material;
}
