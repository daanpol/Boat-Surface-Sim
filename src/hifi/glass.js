// Windscreens, canopies and lenses. A pane absorbs a little light and mirrors
// the sky, more at a glancing angle. The colour behind it is multiplied once,
// whatever the pane is made of, and the mirror image is added on top.
import {MeshPhysicalMaterial,CustomBlending,OneFactor,OneMinusSrcAlphaFactor,ZeroFactor,FrontSide,AddEquation} from 'three';

export function glassMaterial(name,look,{color,opacity=.08,roughness=.03,side=FrontSide}={}){
  const mat=new MeshPhysicalMaterial({color,name,side,transparent:true,depthWrite:false,
    opacity:look.smoke?Math.max(.62,opacity):Math.max(.03,Math.min(opacity,.35)),
    roughness:Math.max(.03,roughness),metalness:0,ior:look.ior,
    // Premultiplied: reflection plus what the pane lets through. The alpha of
    // the frame carries the surface tag for the temporal filter. Leave it.
    blending:CustomBlending,blendEquation:AddEquation,blendSrc:OneFactor,blendDst:OneMinusSrcAlphaFactor,blendSrcAlpha:ZeroFactor,blendDstAlpha:OneFactor});
  mat.forceSinglePass=true;
  mat.userData.surface='glass';
  mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      // Diffuse light on dust and tint, mirror light in full.
      outgoingLight=totalDiffuse*diffuseColor.a+totalSpecular;
      float graze=pow(1.-saturate(abs(dot(normal,geometryViewDir))),5.);
      diffuseColor.a+=(1.-diffuseColor.a)*min(.9,.04+.86*graze);
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey=()=>'keel-glass-1';
  return mat;
}
