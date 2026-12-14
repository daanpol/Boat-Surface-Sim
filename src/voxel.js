import {Box3, Color, Data3DTexture, LinearFilter, LinearMipmapLinearFilter, Matrix4, Vector3} from 'three';

// A static surface cache for indirect light. Keep the pressure shell, glass,
// hidden geometry and the independently moving drives out of the texture.
function opaqueParts(root) {
  root.updateWorldMatrix(true,true);
  const inverse=root.matrixWorld.clone().invert();
  const parts=[];
  let faces=0;
  root.traverseVisible(mesh=>{
    if(!mesh.isMesh)return;
    const {index,attributes:{position,color},groups,drawRange}=mesh.geometry;
    if(!position)return;
    const limit=Math.min(index?.count??position.count,drawRange.start+drawRange.count);
    const count=mesh.isInstancedMesh?mesh.count:1;
    const matrix=new Matrix4().multiplyMatrices(inverse,mesh.matrixWorld);
    function include(material,start,end) {
      if(!material?.visible || material.transmission>0 || material.opacity<=0 ||
         (material.transparent && material.opacity<1))return;
      start=Math.max(start,drawRange.start);
      const n=Math.floor((Math.min(end,limit)-start)/3);
      if(n<1||count<1)return;
      parts.push({mesh,index,position,color:material.vertexColors?color:null,
        matrix,count,paint:material.color??new Color(),start,n,first:faces});
      faces+=n*count;
    }
    if(Array.isArray(mesh.material)){
      for(const g of groups)include(mesh.material[g.materialIndex],g.start,g.start+g.count);
    }else include(mesh.material,0,limit);
  });

  // Imported display assemblies can be larger than the selected analysis
  // mesh. Bound traversal even for an instanced assembly with millions of faces.
  const stride=Math.max(1,faces/1200000);
  const transform=new Matrix4(),instance=new Matrix4(),paint=new Color();
  const a=new Vector3(),b=new Vector3(),c=new Vector3();
  return visit=>{
    for(const {mesh,index,position,color,matrix,count,paint:base,start,n,first} of parts){
      let last=-1;
      for(let j=Math.ceil(first/stride);j*stride<first+n*count;j++) {
        const face=Math.floor(j*stride)-first;
        const id=Math.floor(face/n);
        if(id!==last){
          last=id;
          transform.copy(matrix);paint.copy(base);
          if(mesh.isInstancedMesh){
            mesh.getMatrixAt(id,instance);
            transform.multiply(instance);
            if(mesh.instanceColor){mesh.getColorAt(id,paint);paint.multiply(base)}
          }
        }
        const at=start+3*(face%n);
        const ia=index?index.getX(at):at,ib=index?index.getX(at+1):at+1,ic=index?index.getX(at+2):at+2;
        a.fromBufferAttribute(position,ia).applyMatrix4(transform);
        b.fromBufferAttribute(position,ib).applyMatrix4(transform);
        c.fromBufferAttribute(position,ic).applyMatrix4(transform);
        if(Number.isFinite(a.x+a.y+a.z+b.x+b.y+b.z+c.x+c.y+c.z))
          visit(a,b,c,paint,color,ia,ib,ic);
      }
    }
  };
}

export function voxelHull(group) {
  const triangles=opaqueParts(group),bounds=new Box3();
  triangles((a,b,c)=>bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c));
  const span=bounds.getSize(new Vector3());
  let cell=Math.max(span.x,span.y,span.z)/180 || 1;
  let width,height,depth;
  // Pad both ends so clamp-to-edge addressing samples empty space. Multiple
  // of eight dimensions keep the first three mip reductions isotropic.
  const cells=m=>Math.ceil((m/cell+9)/8)*8;
  do{
    width=cells(span.x);height=cells(span.y);depth=cells(span.z);
    if(width*height*depth<=2400000)break;
    cell*=1.1;
  }while(true);
  const size=new Vector3(width,height,depth).multiplyScalar(cell);
  const origin=bounds.getCenter(new Vector3()).addScaledVector(size,-.5);
  const sum=new Float32Array(4*width*height*depth);
  let budget=4000000;
  function put(x,y,z,w,r,g,b){
    const i=4*(Math.floor(x)+width*(Math.floor(y)+height*Math.floor(z)));
    sum[i]+=w*r;sum[i+1]+=w*g;sum[i+2]+=w*b;sum[i+3]+=w;
  }
  triangles((a,b,c,paint,color,i,j,k)=>{
    let r=paint.r,g=paint.g,blue=paint.b;
    if(color){
      r*=(color.getX(i)+color.getX(j)+color.getX(k))/3;
      g*=(color.getY(i)+color.getY(j)+color.getY(k))/3;
      blue*=(color.getZ(i)+color.getZ(j)+color.getZ(k))/3;
    }
    // Scan perpendicular to the longest edge in 3D. A long needle-shaped
    // triangle costs roughly its length, rather than its bounding box area.
    const ab=a.distanceToSquared(b),bc=b.distanceToSquared(c),ac=a.distanceToSquared(c);
    if(bc>ab && bc>=ac){const t=a;a=c;c=t}
    else if(ac>ab){const t=b;b=c;c=t}
    b.sub(a).divideScalar(cell);c.sub(a).divideScalar(cell);
    a.sub(origin).divideScalar(cell);
    const len=b.length();
    if(!(len>1e-8))return;
    const u=c.dot(b)/(len*len);
    c.addScaledVector(b,-u);
    const altitude=c.length();
    if(!(altitude>1e-8))return;
    if(len<.78 || budget<=0){
      a.addScaledVector(b,(1+u)/3).addScaledVector(c,1/3);
      put(a.x,a.y,a.z,.5*len*altitude,r,g,blue);
      return;
    }
    const rows=Math.ceil(len*1.7);
    for(let row=0;row<rows;row++){
      const t=(row+.5)/rows;
      const f=t<u?t/u:(1-t)/(1-u);
      const n=Math.ceil(f*altitude*1.7), step=f/n;
      const w=step*altitude*len/rows;
      const x=a.x+b.x*t,y=a.y+b.y*t,z=a.z+b.z*t;
      for(let h=0;h<n;h++){
        const s=(h+.5)*step;
        put(x+s*c.x,y+s*c.y,z+s*c.z,w,r,g,blue);
      }
      budget-=n;
    }
  });
  // Average by sampled area, avoiding a colour bias toward tiny fittings.
  // Empty voxels are black with alpha zero. Filtered RGB is therefore
  // premultiplied by the same surface occupancy as the filtered alpha.
  const data=new Uint8ClampedArray(sum.length);
  for(let i=0;i<sum.length;i+=4){
    const w=sum[i+3];
    if(!w)continue;
    data[i]=255*sum[i]/w;data[i+1]=255*sum[i+1]/w;data[i+2]=255*sum[i+2]/w;
    data[i+3]=255;
  }
  const texture=new Data3DTexture(new Uint8Array(data.buffer),width,height,depth);
  texture.name='Hull surface albedo and occupancy';
  texture.minFilter=LinearMipmapLinearFilter;
  texture.magFilter=LinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return {texture,origin,size,cell};
}
