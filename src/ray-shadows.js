import * as T from 'three';
import {depthPlanes} from './scene-depth.js';

// Trace the static opaque surfaces in boat coordinates. The inverse hull
// transform moves the ray, so the tree stays valid through a turn or slam.
// Dynamic drives, alpha-tested leaves and larger CAD assemblies still have
// their raster shadow maps and visibility rays through the scene depth.
const maxFaces=160000;
// The shadow map already resolves a detailed hull. Medium adds rays only where a
// light model makes them nearly free.
export const lightTree=6000;
export const leafSize=4, row=1024;
// A model may bring its own low, closed meshes for tracing (userData.trace).
// Then only those are traced. They lie a few centimetres off the visible skin,
// so the skin itself takes its shadows from the shadow map.
export function hasProxy(root){
  let found=false;
  root?.traverse(mesh=>{if(mesh.isMesh&&mesh.userData.trace===true)found=true});
  return found;
}
function casterFaces(root,limit,proxies=hasProxy(root)){
  if(!root)return null;
  root.updateWorldMatrix(true,true);
  const inverse=root.matrixWorld.clone().invert();
  const parts=[];
  let faces=0;
  // A proxy is never drawn, so it may be hidden or live on its own layer.
  root[proxies?'traverse':'traverseVisible'](mesh=>{
    // An articulated canard must follow the live planar capture.
    if(mesh.userData?.canard||!mesh.isMesh||mesh.isSkinnedMesh||mesh.isBatchedMesh||faces>maxFaces)return;
    if(proxies?mesh.userData.trace!==true:!mesh.castShadow||mesh.userData.trace===false)return;
    const {index,attributes:{position},groups,drawRange}=mesh.geometry;
    if(!position)return;
    const count=mesh.isInstancedMesh?mesh.count:1;
    const matrix=new T.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld);
    function include(material,start,end){
      if(!material||!proxies&&(!material.visible||material.transparent||material.transmission>0||material.opacity<=0||material.alphaTest>0))return;
      start=Math.max(start,drawRange.start);
      end=Math.min(end,index?.count??position.count,drawRange.start+drawRange.count);
      const n=Math.floor((end-start)/3);
      if(n<1||count<1)return;
      faces+=n*count;
      parts.push({mesh,matrix,index,position,count,start,n,material});
    }
    if(Array.isArray(mesh.material)){
      for(const g of groups)include(mesh.material[g.materialIndex],g.start,g.start+g.count);
    }else include(mesh.material,0,Infinity);
  });
  // Never silently thin out a hull. A sparse subset leaks direct light.
  if(!faces||faces>limit)return null;
  const vertices=new Float32Array(9*faces),v=new T.Vector3(),m=new T.Matrix4(),instance=new T.Matrix4();
  const colours=new Float32Array(3*faces),tint=new T.Color(),paint=new T.Color(0,0,0),vertex=new T.Color();
  const reflectedMeshes=new Map();
  let at=0;
  for(const {mesh,matrix,index,position,count,start,n,material} of parts){
    if(!reflectedMeshes.has(mesh))reflectedMeshes.set(mesh,new Set());
    reflectedMeshes.get(mesh).add(material);
    const colour=material.vertexColors&&mesh.geometry.attributes.color;
    for(let i=0;i<count;i++){
      m.copy(matrix);
      tint.setRGB(1,1,1);
      if(mesh.isInstancedMesh){mesh.getMatrixAt(i,instance);m.multiply(instance)}
      if(mesh.isInstancedMesh&&mesh.instanceColor)mesh.getColorAt(i,tint);
      if(material.color)tint.multiply(material.color);
      for(let j=start;j<start+3*n;j++){
        const k=index?index.getX(j):j;
        if(colour)paint.add(vertex.fromBufferAttribute(colour,k));
        v.fromBufferAttribute(position,k).applyMatrix4(m);
        if(!Number.isFinite(v.x+v.y+v.z))return null;
        v.toArray(vertices,at);at+=3;
        if(at%9===0){
          if(colour){
            paint.multiplyScalar(1/3).multiply(tint).toArray(colours,at/3-3);
            paint.setRGB(0,0,0);
          }else tint.toArray(colours,at/3-3);
        }
      }
    }
  }
  // What the rays replace in the planar mirror: the traced meshes themselves
  // or everything rigid that their proxy stands for.
  if(proxies){
    reflectedMeshes.clear();
    root.traverse(mesh=>{
      if(!mesh.isMesh||mesh.userData.trace!==false)return;
      const solid=[mesh.material].flat().filter(m=>m&&!m.transparent);
      if(solid.length)reflectedMeshes.set(mesh,new Set(solid));
    });
  }
  return {vertices,colours,reflectedMeshes,proxies};
}

// Preorder stackless BVH. Each node stores bounds, primitive count and
// escape address in two RGBA texels. A leaf is followed by its triangles.
// A rejected branch skips the entire subtree, without a per-fragment stack.
export function buildShadowTree(root,limit=maxFaces){
  const source=casterFaces(root,limit);
  if(!source)return null;
  const {vertices:tri,colours,reflectedMeshes,proxies}=source;
  const n=tri.length/9,ids=new Uint32Array(n),centres=new Float32Array(n*3),triBounds=new Float32Array(n*6);
  for(let i=0;i<n;i++){
    ids[i]=i;
    for(let k=0;k<3;k++){
      const j=i*9+k;
      centres[i*3+k]=(tri[j]+tri[j+3]+tri[j+6])/3;
      triBounds[i*6+k]=Math.min(tri[j],tri[j+3],tri[j+6]);
      triBounds[i*6+k+3]=Math.max(tri[j],tri[j+3],tri[j+6]);
    }
  }
  const packed=new Float32Array((7*n-2)*4);
  let at=0;
  // Partition by surface-area cost instead of the longest edge alone.
  // Long deck triangles and small curved fittings often share an AABB,
  // and a balanced count can otherwise make every ray visit both sides.
  const bins=8,boxes=new Float64Array(6*(bins+1)),suffix=new Float64Array(bins),counts=new Uint32Array(bins);
  const cMin=new Float64Array(3),cMax=new Float64Array(3);
  function cost(index,n){
    const dx=boxes[index+3]-boxes[index],dy=boxes[index+4]-boxes[index+1],dz=boxes[index+5]-boxes[index+2];
    return n*(dx*dy+dx*dz+dy*dz);
  }
  function join(a,source,b){
    for(let k=0;k<3;k++){
      boxes[a+k]=Math.min(boxes[a+k],source[b+k]);
      boxes[a+k+3]=Math.max(boxes[a+k+3],source[b+k+3]);
    }
  }
  function split(start,end){
    const x=cMax[0]-cMin[0],y=cMax[1]-cMin[1],z=cMax[2]-cMin[2];
    let axis=x>y&&x>z?0:y>z?1:2;
    let threshold=.5*(cMin[axis]+cMax[axis]),best=Infinity;
    if(end-start>2*leafSize)for(let k=0;k<3;k++){
      if(cMax[k]<=cMin[k])continue;
      counts.fill(0);
      for(let j=0;j<bins*6;j+=6){
        boxes[j]=boxes[j+1]=boxes[j+2]=Infinity;
        boxes[j+3]=boxes[j+4]=boxes[j+5]=-Infinity;
      }
      const inv=bins/(cMax[k]-cMin[k]);
      for(let i=start;i<end;i++){
        const id=ids[i];
        const idx=Math.min(bins-1,Math.floor((centres[id*3+k]-cMin[k])*inv));
        counts[idx]++;
        join(idx*6,triBounds,id*6);
      }
      // The final box accumulates suffixes, then prefixes. A score is
      // the sum of child half-areas weighted by their triangle counts.
      let rightCount=0;
      const acc=bins*6;
      for(let j=bins-1;j>=1;j--){
        rightCount+=counts[j];
        if(j===bins-1)boxes.copyWithin(acc,j*6,acc);
        else join(acc,boxes,j*6);
        suffix[j]=cost(acc,rightCount);
      }
      let leftCount=0;
      for(let j=0;j<bins-1;j++){
        leftCount+=counts[j];
        if(j===0)boxes.copyWithin(acc,0,6);
        else join(acc,boxes,j*6);
        if(!counts[j]||Math.min(leftCount,end-start-leftCount)<(end-start)*.04)continue;
        const score=cost(acc,leftCount)+suffix[j+1];
        if(score<best){
          best=score;axis=k;threshold=cMin[k]+(j+1)/inv;
        }
      }
    }
    let mid=start;
    for(let i=start;i<end;i++){
      const id=ids[i];
      if(centres[3*id+axis]<threshold){ids[i]=ids[mid];ids[mid++]=id}
    }
    // Bound recursion even when many CAD faces share a centroid.
    return Math.min(mid-start,end-mid)<(end-start)*.04?(start+end)>>>1:mid;
  }
  function branch(start,end){
    cMin.fill(Infinity);cMax.fill(-Infinity);
    const base=at;
    at+=8;
    packed[base]=packed[base+1]=packed[base+2]=Infinity;
    packed[base+4]=packed[base+5]=packed[base+6]=-Infinity;
    for(let i=start;i<end;i++){
      const p=ids[i]*6;
      for(let k=0;k<3;k++){
        cMin[k]=Math.min(cMin[k],centres[ids[i]*3+k]);
        cMax[k]=Math.max(cMax[k],centres[ids[i]*3+k]);
        packed[base+k]=Math.min(packed[base+k],triBounds[p+k]);
        packed[base+k+4]=Math.max(packed[base+k+4],triBounds[p+k+3]);
      }
    }
    if(end-start<=leafSize){
      packed[base+3]=end-start;
      for(let i=start;i<end;i++){
        const p=ids[i]*9;
        for(let k=0;k<3;k++){
          packed[at+k]=tri[p+k];
          packed[at+4+k]=tri[p+3+k]-tri[p+k];
          packed[at+8+k]=tri[p+6+k]-tri[p+k];
          // Linear face albedo in the unused components of A, E1, E2.
          packed[at+4*k+3]=colours[ids[i]*3+k];
        }
        at+=12;
      }
    }else{
      const mid=split(start,end);
      branch(start,mid);branch(mid,end);
    }
    packed[base+7]=at/4;
  }
  branch(0,n);
  const height=Math.ceil(at/(row*4)),data=new Float32Array(row*height*4);
  data.set(packed.subarray(0,at));
  const map=new T.DataTexture(data,row,height,T.RGBAFormat,T.FloatType);
  map.needsUpdate=true;
  const span=Math.max(data[4]-data[0],data[5]-data[1],data[6]-data[2]);
  return {map,texels:at/4,faces:n,span,reflectedMeshes,proxies};
}

// Visibility of the sun for one opaque pixel: the traced hull and a short march
// through the depth buffer for everything that is on screen. The caller
// supplies `opaqueDepth` and the functions of scene-depth.js.
export const sunRayGLSL=/* glsl */`
uniform sampler2D nodes;
uniform int nodeEnd, contactSteps, budget;
uniform mat4 eyeToHull;
uniform vec3 sunView, lightHull, discU, discV;
uniform vec4 projection;
uniform vec2 planes;
uniform float reach;
uniform bool proxyTree;

vec4 node(int address){
  return texelFetch(nodes,ivec2(address % ${row},address / ${row}),0);
}
bool intersects(vec3 o,vec3 d,int index,float bias){
  vec3 p=o-node(index).xyz;
  vec3 a=node(index+1).xyz;
  vec3 b=node(index+2).xyz;
  vec3 h=cross(d,b);
  float det=dot(a,h);
  if(abs(det)<1e-10)return false;
  float u=dot(p,h)/det;
  if(u<0.||u>1.)return false;
  vec3 q=cross(p,a);
  float v=dot(d,q)/det;
  return v>=0.&&u+v<=1.&&dot(b,q)/det>bias;
}
float visibilityHit(vec3 origin,vec3 dir,float bias){
  vec3 inv=mix(vec3(-1.),vec3(1.),step(vec3(0.),dir))/max(abs(dir),vec3(1e-9));
  int id=0;
  for(int j=0;j<budget;j++){
    if(id>=nodeEnd)break;
    vec4 lo=node(id),hi=node(id+1);
    vec3 a=(lo.xyz-origin)*inv,b=(hi.xyz-origin)*inv;
    vec3 enter=min(a,b),leave=max(a,b);
    float t0=max(max(enter.x,enter.y),max(enter.z,bias));
    float t1=min(leave.x,min(leave.y,leave.z));
    if(t0>t1+1e-5){id=int(hi.w);continue;}
    id+=2;
    if(lo.w>0.){
      for(int k=0;k<${leafSize};k++){
        if(k>=int(lo.w))break;
        if(intersects(origin,dir,id+k*3,bias))return 1.;
      }
      id=int(hi.w);
    }
  }
  return 0.;
}
float eyeDepth(float depth){
  return planes.x/(nearness(depth)+planes.y);
}
vec3 eyePoint(vec2 uv,float distanceZ){
  return vec3((uv*2.-1.+projection.zw)/projection.xy,-1.)*distanceZ;
}

// A supplementary ray travels towards the sun in homogeneous screen
// coordinates. Test a finite slice behind each visible surface, with a
// depth-dependent bias and a fade at the edge of the viewport.
float contact(vec2 uv,float z,float pixel,float error,float phase){
  vec3 ray=vec3(uv*z,z);
  vec3 slope=vec3(.5*(projection.xy*sunView.xy+(projection.zw-1.)*sunView.z),-sunView.z);
  float bias=.45*pixel+error+.002;
  float thickness=clamp(.06+3.*pixel,.075,.46);
  float travel=clamp(pixel*115.,.55,5.);
  float hit=0.;
  for(int i=1;i<=contactSteps;i++){
    float q=(float(i)-phase)/float(contactSteps);
    vec3 h=ray+slope*(1.4*pixel+travel*q*q);
    if(h.z<=0.)break;
    vec2 sampleUV=h.xy/h.z;
    vec2 edge=min(sampleUV,1.-sampleUV);
    float border=min(edge.x,edge.y);
    if(border<=0.)break;
    float dz=h.z-eyeDepth(textureLod(opaqueDepth,sampleUV,0.).x)-bias;
    if(dz>0.&&dz<thickness){
      float visibility=smoothstep(0.,.04,border)*(1.-smoothstep(.52,1.,q));
      float blocker=smoothstep(0.,.012,dz)*(1.-smoothstep(.55*thickness,thickness,dz));
      hit=max(hit,visibility*blocker);
    }
  }
  return hit;
}

// view: eye-space point, n: its normal, nl: cosine to the sun. Returns the
// blocked share of the beam.
float sunBlocked(vec2 uv,vec3 view,vec3 n,float pixel,bool skin,float phase){
  float distanceZ=-view.z,geom=0.;
  // Account for reconstruction error of the depth buffer. Offset the ray
  // before tracing to avoid grazing self hits.
  float error=distanceZ*distanceZ*(1.2e-7/planes.x);
  float bias=max(.0006,error+.12*pixel);
  if(nodeEnd>0&&distanceZ<reach&&!(skin&&proxyTree)){
    vec3 origin=(eyeToHull*vec4(view+n*bias,1.)).xyz;
    if(contactSteps>10){
      // Three directions across the solar disc, fixed in world space.
      geom=(visibilityHit(origin,lightHull+discU,bias)+
            visibilityHit(origin,lightHull-.5*discU+.8660254*discV,bias)+
            visibilityHit(origin,lightHull-.5*discU-.8660254*discV,bias))/3.;
    }else geom=visibilityHit(origin,lightHull,bias);
    geom*=1.-smoothstep(.6*reach,reach,distanceZ);
  }
  float screen=distanceZ<165.?contact(uv,distanceZ,pixel,error,phase)*(1.-smoothstep(80.,165.,distanceZ)):0.;
  return max(geom,.78*screen);
}
`;

export class RayShadows{
  constructor(){
    const U=value=>({value});
    this.uniforms={nodes:U(null),nodeEnd:U(0),contactSteps:U(0),budget:U(0),proxyTree:U(false),
      eyeToHull:U(new T.Matrix4()),sunView:U(new T.Vector3()),lightHull:U(new T.Vector3()),
      discU:U(new T.Vector3()),discV:U(new T.Vector3()),projection:U(new T.Vector4()),
      planes:U(new T.Vector2()),reach:U(0)};
    this.worldToHull=new T.Matrix4();this.rotate=new T.Matrix3();
    this.clearHull();
  }
  clearHull(){
    this.tree?.map.dispose();
    this.root=null;this.tree=null;this.depthOnly=false;this.limit=0;
    this.uniforms.nodes.value=null;this.uniforms.nodeEnd.value=0;
  }
  // The tree of a hull, or null when it has more faces than the caller wants.
  // depthOnly: even the highest quality cannot trace this assembly.
  ensureHull(root,limit=maxFaces){
    if(root!==this.root||(!this.tree&&limit>this.limit))this.clearHull();
    if(!this.root&&root){
      this.root=root;this.limit=limit;this.tree=buildShadowTree(root,limit);
      this.depthOnly=!this.tree&&limit>=maxFaces;
    }
    return this.tree&&this.tree.faces<=limit?this.tree:null;
  }
  // Set the uniforms of sunRayGLSL. Returns the strength of the pass: zero when
  // the sun is down, under water or in the inspection view.
  prepare(sea,camera,root,quality){
    const light=sea.uniforms,u=this.uniforms,p=camera.projectionMatrix.elements;
    u.projection.value.set(p[0],p[5],p[8],p[9]);
    depthPlanes(camera,u.planes.value);
    if(root!==this.root)this.clearHull();
    if(quality!=='medium'&&quality!=='high'){
      if(this.root&&!this.reflectionActive)this.clearHull();
      return 0;
    }
    if(light.eyeDepth.value>0||light.sun.value.y<=0||sea.conditions?.xray)return 0;
    const tree=this.ensureHull(root,quality==='high'?maxFaces:lightTree);
    const sun=light.keyDir.value;
    u.nodes.value=tree?.map??null;
    u.nodeEnd.value=tree?.texels??0;
    u.proxyTree.value=!!tree?.proxies;
    u.contactSteps.value=quality==='high'?18:10;
    u.budget.value=quality==='high'?224:144;
    u.reach.value=Math.max(168,(tree?.span??0)*14);
    u.sunView.value.copy(sun).transformDirection(camera.matrixWorldInverse);
    if(tree){
      this.worldToHull.copy(root.matrixWorld).invert();
      this.rotate.setFromMatrix4(this.worldToHull);
      u.eyeToHull.value.multiplyMatrices(this.worldToHull,camera.matrixWorld);
      const a=u.discU.value,b=u.discV.value;
      a.set(sun.z,0,-sun.x).normalize().multiplyScalar(.0033);
      b.crossVectors(sun,a).applyMatrix3(this.rotate);
      a.applyMatrix3(this.rotate);
      u.lightHull.value.copy(sun).applyMatrix3(this.rotate);
    }
    return T.MathUtils.smoothstep(light.sun.value.y,0,.06)*(1-.9*light.overcast.value);
  }
  dispose(){this.clearHull()}
}
