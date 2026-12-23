import * as T from 'three';
import {leafSize,row} from './ray-shadows.js';
import {airUniforms} from './atmosphere.js';

// Keep the edge fade outside the screen, with five percent of the
// original image on each side for normal-map distortion to sample.
export const mirrorScale=1.10;
export const mirrorProjection=new T.Matrix4().makeScale(1/mirrorScale,1/mirrorScale,1);

// Omit only the groups traced in the BVH. A ray that misses the boat must
// see the island or sky behind it, not a second, flat image of the boat.
// Layers exclude a mesh without hiding its children. The refraction pass
// and main scene always get the original layers and materials back.
function planarParts(meshes){
  return Array.from(meshes,([mesh,materials])=>{
    const exclude=Array.isArray(mesh.material)
      ?mesh.material.map(m=>materials.has(m)?null:m):null;
    return {mesh,exclude,original:null};
  });
}
export function renderPlanar(scene,renderer,camera,parts){
  if(!parts)return renderer.render(scene,camera);
  try{
    for(const part of parts){
      const {mesh,exclude}=part;
      if(exclude){
        part.original=mesh.material;
        mesh.material=exclude;
      }else{
        part.original=mesh.layers.mask;
        mesh.layers.mask=0;
      }
    }
    renderer.render(scene,camera);
  }finally{
    for(const {mesh,exclude,original} of parts){
      if(exclude)mesh.material=original;
      else mesh.layers.mask=original;
    }
  }
}

function rayMode(mat,enabled){
  if(!mat||enabled===!!mat.defines.KEEL_WATER_RAYS)return;
  if(enabled)mat.defines.KEEL_WATER_RAYS=1;
  else delete mat.defines.KEEL_WATER_RAYS;
  mat.needsUpdate=true;
}

// Tracing a detailed hull from every pixel of the sea costs five milliseconds
// at 2560 x 1440 on a fast card, the planar mirror a fifth of one. Medium
// traces only light trees, such as the proxies of the high precision boats.
export const lightTree=6000;
export function prepareReflections(sea,root,shadows){
  const quality=sea.conditions.waterReflections;
  const enabled=!sea.conditions.xray&&!!root&&(quality==='medium'||quality==='high');
  shadows.reflectionActive=enabled;
  const built=enabled?shadows.ensureHull(root):null;
  const tree=built&&(quality==='high'||built.faces<=lightTree)?built:null;
  const mat=sea.water.material,u=mat.uniforms;
  rayMode(mat,!!tree);
  if(!tree){
    if(u.hullNodes)u.hullNodes.value=null;
    sea.planarParts=null;
    return;
  }
  if(!u.hullNodes){
    const U=value=>({value});
    const uniforms={hullNodes:U(null),hullNodeEnd:U(0),hullToLocal:U(new T.Matrix4()),
      hullSpread:U(0),hullSphere:U(new T.Vector4()),
      hullMin:U(new T.Vector3()),hullMax:U(new T.Vector3()),hullRayCount:U(1),hullNodeBudget:U(0)};
    Object.assign(u,uniforms);
  }
  if(u.hullNodes.value!==tree.map){
    u.hullNodes.value=tree.map;
    u.hullNodeEnd.value=tree.texels;
    u.hullMin.value.fromArray(tree.map.image.data);
    u.hullMax.value.fromArray(tree.map.image.data,4);
    sea.planarParts=planarParts(tree.reflectedMeshes);
    sea.hullBounds=new T.Box3(u.hullMin.value,u.hullMax.value).getBoundingSphere(new T.Sphere());
  }
  root.updateWorldMatrix(true,false);
  u.hullToLocal.value.copy(root.matrixWorld).invert();
  const rough=T.MathUtils.clamp(sea.conditions.reflectionRoughness??0,0,1);
  u.hullSpread.value=.24*rough*rough;
  u.hullRayCount.value=rough>0?(quality==='high'?13:5):(quality==='high'?3:1);
  if(rough>0){
    const bounds=sea.hullBounds,m=root.matrixWorld;
    u.hullSphere.value.copy(bounds.center).applyMatrix4(m);
    u.hullSphere.value.w=bounds.radius*m.getMaxScaleOnAxis();
  }
  u.hullNodeBudget.value=quality==='high'?768:512;
}

export const hullReflectionGLSL=/* glsl */`
#ifdef KEEL_WATER_RAYS
${airUniforms}
uniform highp sampler2D hullNodes;
uniform mat4 hullToLocal;
uniform vec3 hullMin,hullMax;
uniform int hullNodeEnd,hullRayCount,hullNodeBudget;
uniform float mirrorLevel,hullSpread;
uniform vec4 hullSphere;

vec4 hullTexel(int address){
  return texelFetch(hullNodes,ivec2(address % ${row},address / ${row}),0);
}
bool inHullBox(vec3 origin,vec3 inv,vec3 lo,vec3 hi,float nearest){
  vec3 a=(lo-origin)*inv,b=(hi-origin)*inv;
  vec3 t0=min(a,b),t1=max(a,b);
  float nearT=max(max(t0.x,t0.y),max(t0.z,.003));
  float farT=min(min(t1.x,t1.y),min(t1.z,nearest));
  return nearT<=farT+1e-5;
}

// Retain the nearest positive intersection across both children. Shadow
// traversal can return at the first blocker, which would expose the wrong
// side of a hull when viewing it from the opposite direction.
vec4 hullHit(vec3 origin,vec3 reflected,bool submerged,float surfaceY){
  vec3 dir=mat3(hullToLocal)*reflected; // unnormalised, so t is in world metres
  vec3 inv=mix(vec3(-1.),vec3(1.),step(vec3(0.),dir))/max(abs(dir),vec3(1e-9));
  float nearest=1.e7;
  if(!inHullBox(origin,inv,hullMin,hullMax,nearest))return vec4(0.);
  int id=0;
  vec3 colour=vec3(0.),normal=vec3(0.);
  for(int j=0;j<hullNodeBudget;j++){
    if(id>=hullNodeEnd)break;
    vec4 lo=hullTexel(id),hi=hullTexel(id+1);
    if(!inHullBox(origin,inv,lo.xyz,hi.xyz,nearest)){id=int(hi.w);continue;}
    id+=2;
    if(lo.w==0.)continue;
    for(int k=0;k<${leafSize};k++){
      if(k>=int(lo.w))break;
      int address=id+3*k;
      vec4 a=hullTexel(address),b=hullTexel(address+1),c=hullTexel(address+2);
      vec3 h=cross(dir,c.xyz),p=origin-a.xyz;
      float det=dot(b.xyz,h);
      if(abs(det)<1e-10)continue;
      float u=dot(p,h)/det;
      if(u<0.||u>1.)continue;
      vec3 q=cross(p,b.xyz);
      float v=dot(dir,q)/det;
      if(v<0.||u+v>1.)continue;
      float t=dot(c.xyz,q)/det;
      if(t<=.003||t>=nearest)continue;
      nearest=t;
      normal=cross(b.xyz,c.xyz)*sign(det);
      colour=vec3(a.w,b.w,c.w);
    }
    id=int(hi.w);
  }
  if(id<hullNodeEnd||nearest>=1.e7)return vec4(0.);

  // A steep facet can direct a ray back across the waterline. Fade to
  // the existing wave bounce there instead of showing the submerged keel
  // in the air. Use the local surface when it lies inside a trough.
  float side=submerged?-1.:1.;
  float clearance=max(0.,side*(surfaceY-mirrorLevel))+side*nearest*reflected.y;
  float open=smoothstep(-.19,-.015,clearance);
  // Approximate the linear diffuse radiance from the same sun, sky and sea
  // as the opaque scene. Inverse transpose preserves triangle normals for
  // scaled imported models.
  vec3 n=normalize(normal*mat3(hullToLocal));
  vec3 ambient=mix(3.141593*airBody+.06*airSky,airSky,.5+.5*n.y);
  vec3 radiance=colour*(ambient+airSun*max(dot(keyDir,n),0.))*.318309886;
  if(submerged){
    vec3 tr=exp(-extinction*nearest);
    return open*vec4(radiance*vec3(.39,.75,.81)*tr,max(tr.r,max(tr.g,tr.b)));
  }
  return open*vec4(radiance,1.);
}

// Deterministic angular samples avoid introducing temporal noise into the
// moving wake. Premultiplied coverage retains the background between hits.
vec4 reflectHull(vec3 point,vec3 reflected,float width,bool submerged){
  vec3 origin=(hullToLocal*vec4(point,1.)).xyz;
  // Reject the whole cone far from the boat, including rays whose
  // centre misses the hull but whose outer samples can still reach it.
  float radius=clamp(width,.0006,.044)+hullSpread;
  if(hullSpread>0.){
    vec3 delta=hullSphere.xyz-point;
    float along=dot(delta,reflected);
    float reach=hullSphere.w+radius*(max(along,0.)+hullSphere.w);
    vec3 perp=delta-along*reflected;
    if(along < -hullSphere.w || dot(perp,perp)>reach*reach)return vec4(0.);
  }
  vec3 axis=abs(reflected.y)<.98?vec3(0.,1.,0.):vec3(1.,0.,0.);
  vec3 side=normalize(cross(axis,reflected));
  vec3 up=cross(reflected,side);
  vec2 dir=vec2(.8,.6);
  if(hullSpread>0.){
    float phase=6.2831853*fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
    dir=vec2(cos(phase),sin(phase));
  }
  // One traversal call site keeps the compiled shader small. At zero
  // roughness retain the original one- or three-ray reflection. For a
  // rough surface, distribute all samples over a disk in angular space
  // so a sharp central ray cannot leave a second reflection.
  vec4 sum=vec4(0.);
  for(int i=0;i<hullRayCount;i++){
    vec3 ray=reflected;
    if(hullSpread>0.){
      float r=radius*sqrt((float(i)+.5)/float(hullRayCount));
      ray=normalize(ray+r*(side*dir.x+up*dir.y));
      dir=mat2(-.7373689,.6754903,-.6754903,-.7373689)*dir;
    }else if(i>0){
      vec3 offset=(side*.8+up*.6)*radius;
      ray=normalize(i==1?ray+offset:ray-offset);
    }
    sum+=hullHit(origin,ray,submerged,point.y);
  }
  return sum/float(hullRayCount);
}
#endif
`;
