// Windscreens, canopies and lenses. A pane absorbs a little light, more along
// a slanted path, and mirrors its surroundings, more at a glancing angle.
// Rain and spray stand on it as beads and run in streaks along the air flow.
import {MeshPhysicalMaterial,CustomBlending,OneFactor,OneMinusSrcAlphaFactor,ZeroFactor,FrontSide,AddEquation,Vector4} from 'three';
import {detail,layerIndex} from './detail-maps.js';

const U=value=>({value});
// Running water: distance travelled, streak 0..1, eye inside 0..1, direction.
export const flowState=()=>U(new Vector4(0,0,0,-1));
const still=flowState(),dry=U(new Vector4());

const declarations=/* glsl */`
uniform highp sampler2DArray detailMaps;
uniform float detailReady;
uniform vec4 keelWet,keelFlow;
varying vec2 keelUv;
float paneHash(vec2 q){vec3 p=fract(vec3(q.xyx)*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
// Slope and cover of the running drops. V runs up the pane.
vec3 runningDrops(vec2 at,float amount){
  vec3 sum=vec3(0.);
  for(int layer=0;layer<2;layer++){
    float width=layer==0?.026:.017,row=layer==0?.21:.13;
    vec2 q=vec2(at.x/width+float(layer)*.37,at.y);
    float column=floor(q.x),h=paneHash(vec2(column,3.+float(layer)));
    q.y=(q.y-keelFlow.x*(.55+.9*h))/row+h*7.;
    float cell=floor(q.y),k=paneHash(vec2(column,cell+17.));
    if(k>amount*.8)continue;
    vec2 p=vec2(fract(q.x)-.5,fract(q.y)-.5);
    float ahead=sign(keelFlow.w);
    // The path wanders and straightens at speed.
    p.x+=.24*(1.-.8*keelFlow.y)*sin(q.y*9.+h*6.)+.3*(k/amount-.5);
    vec2 m=vec2(p.x*width,p.y*row);
    float r=mix(.0021,.0034,h),longer=1.+4.*keelFlow.y;
    vec2 e=vec2(m.x/r,(m.y-ahead*.32*row)/(r*longer));
    float d=dot(e,e),drop=1.-smoothstep(.72,1.,d);
    sum.xy+=drop*-e*vec2(1.,1./longer);sum.z=max(sum.z,drop);
    // A thin wet track behind the drop, broken into beads.
    float behind=.32*row-ahead*m.y,fade=smoothstep(0.,.01,behind)*(1.-smoothstep(.25*row,.8*row,behind));
    float x=m.x/(r*.62),track=fade*(1.-smoothstep(.55,1.,abs(x)))*(.55+.45*sin(m.y*900.+k*40.));
    sum.x-=.55*track*x;sum.z=max(sum.z,.75*track);
  }
  return sum;
}
`;

const drops=/* glsl */`
#include <normal_fragment_maps>
vec2 paneSlope=vec2(0.);float paneDrop=0.;vec3 paneT=vec3(1.,0.,0.),paneB=vec3(0.,1.,0.);
#ifdef KEEL_DROPS
if(keelWet.y>.01&&detailReady>0.){
  vec3 px=dFdx(-vViewPosition),py=dFdy(-vViewPosition);
  vec2 gx=dFdx(keelUv),gy=dFdy(keelUv);
  vec3 a=cross(py,normal),b=cross(normal,px);
  paneT=a*gx.x+b*gy.x;paneB=a*gx.y+b*gy.y;
  paneT*=inversesqrt(max(dot(paneT,paneT),1e-20));paneB*=inversesqrt(max(dot(paneB,paneB),1e-20));
  vec3 run=runningDrops(keelUv,keelWet.y);
  vec4 bead=texture(detailMaps,vec3(keelUv*vec2(9.5,mix(9.5,5.5,keelFlow.y)),${layerIndex('drops')}.));
  float on=smoothstep(1.-.85*keelWet.y,1.05-.85*keelWet.y,bead.b)*bead.a*(1.-run.z);
  paneSlope=run.xy+on*(2.*bead.rg-1.);
  paneDrop=clamp(run.z+on,0.,1.);
  // Beads smaller than a pixel only dull the pane.
  float fine=1.-smoothstep(.0009,.004,max(length(gx),length(gy)));
  roughnessFactor=mix(roughnessFactor,.22,.6*keelWet.y*(1.-fine));
  paneSlope*=fine;paneDrop*=mix(.35,1.,fine);
  normal=normalize(normal-.9*(paneSlope.x*paneT+paneSlope.y*paneB));
}
#endif
`;

const finish=/* glsl */`
{
  float c=abs(dot(nonPerturbedNormal,geometryViewDir)),graze=pow(1.-saturate(c),5.);
  float through=pow(1.-diffuseColor.a,1./max(.5,c))*(1.-(.04+.9*graze));
  vec3 mirror=totalSpecular;
  #ifdef USE_ENVMAP
    // From inside, a leaning screen mirrors the top of the dash, not the sea.
    vec3 bounce=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
    float home=keelFlow.z*smoothstep(.25,-.05,bounce.y);
    vec3 dash=getIBLIrradiance((viewMatrix*vec4(0.,1.,0.,0.)).xyz)*.012;
    mirror=mix(mirror,reflectedLight.directSpecular*.4+dash*(.04+.9*graze),home);
  #endif
  outgoingLight=.4*totalDiffuse*diffuseColor.a+mirror;
  #if defined(KEEL_DROPS)&&defined(ENVMAP_TYPE_CUBE_UV)
  if(paneDrop>0.){
    // Each drop is a small lens: it shows sky and sea upside down.
    vec3 ray=normalize(-geometryViewDir+1.25*(paneSlope.x*paneT+paneSlope.y*paneB));
    vec3 seen=textureCubeUV(envMap,envMapRotation*inverseTransformDirection(ray,viewMatrix),.12).rgb*envMapIntensity;
    float cover=.88*paneDrop*smoothstep(.08,.5,length(paneSlope)+.25*paneDrop);
    outgoingLight=mix(outgoingLight,seen*.92+totalSpecular,cover);
    through*=1.-cover;
  }
  #endif
  diffuseColor.a=1.-through;
}
#include <opaque_fragment>
`;

export function glassMaterial(name,look,{color,opacity=.08,roughness=.03,side=FrontSide,weather=dry,flow=still,box=false}={}){
  const mat=new MeshPhysicalMaterial({color,name,side,transparent:true,depthWrite:false,
    opacity:look.smoke?Math.max(.5,opacity):Math.max(.02,Math.min(opacity,.35)),
    roughness:Math.max(.03,roughness),metalness:0,ior:look.ior,
    // Premultiplied: reflection plus what the pane lets through. The alpha of
    // the frame carries the surface tag for the temporal filter. Leave it.
    blending:CustomBlending,blendEquation:AddEquation,blendSrc:OneFactor,blendDst:OneMinusSrcAlphaFactor,blendSrcAlpha:ZeroFactor,blendDstAlpha:OneFactor});
  mat.forceSinglePass=true;
  mat.userData.surface='glass';
  if(!look.dry)mat.defines.KEEL_DROPS=1;
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{detailMaps:detail.map,detailReady:detail.ready,keelWet:weather,keelFlow:flow});
    // Panes of the older models have no UVs: height is the best guess for V.
    shader.vertexShader='varying vec2 keelUv;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nkeelUv='+
      (box?'vec2(abs(normal.x)>.7?position.z:position.x,position.y*1.4)':'uv')+';');
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>','#include <clipping_planes_pars_fragment>\n'+declarations)
      .replace('#include <normal_fragment_maps>',drops).replace('#include <opaque_fragment>',finish);
  };
  mat.customProgramCacheKey=()=>'keel-glass-2'+(look.dry?'-dry':'')+(box?'-box':'');
  return mat;
}

// Drops run along V, and exporters disagree about its sign. Make V rise with
// the height of the pane.
export function orientPane(geometry){
  const {position:p,uv}=geometry.attributes;
  if(!uv||p.count<3)return geometry;
  let y=0,v=0,sum=0;
  for(let i=0;i<p.count;i++){y+=p.getY(i);v+=uv.getY(i)}
  y/=p.count;v/=p.count;
  for(let i=0;i<p.count;i++)sum+=(p.getY(i)-y)*(uv.getY(i)-v);
  if(sum<0)for(let i=0;i<p.count;i++)uv.setY(i,-uv.getY(i));
  return geometry;
}
