// Floats of stone crab and lobster pots, strung out in rows beside the course.
// Only the ones near the camera move, further away nobody could tell.
import * as T from 'three';
import {tags,tagSurface} from '../surface-tag.js';
import {WaterPoints,sampleSea} from '../wave-query.js';

const near=170,most=24,paints=[0xe9e6dc,0xdf5b22,0xe9e6dc,0xd9c43a,0x3a6fae];

// rows: [{x,z,heading,count,spacing}]. clear(x,z) says where a float may lie.
export class CrabPots{
  constructor(rows,clear=()=>true){
    this.at=[];
    rows.forEach((r,j)=>{
      for(let i=0;i<r.count;i++){
        const s=(i-.5*r.count)*r.spacing,bend=6*Math.sin(i*2.3+j);
        const x=r.x+s*Math.sin(r.heading)+bend,z=r.z-s*Math.cos(r.heading)+bend;
        if(clear(x,z))this.at.push({x,z,row:j});
      }
    });
    const n=this.at.length,ball=new T.CapsuleGeometry(.115,.13,5,12),m=new T.Matrix4();
    this.mesh=new T.InstancedMesh(ball,tagSurface(new T.MeshStandardMaterial({roughness:.75}),tags.land),n);
    this.mesh.name='Crab pots';this.mesh.frustumCulled=false;this.mesh.castShadow=false;this.mesh.receiveShadow=true;
    this.mesh.userData.mirror=false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    const colour=new T.Color();
    this.at.forEach((p,i)=>{
      this.mesh.setMatrixAt(i,m.makeTranslation(p.x,0,p.z));
      this.mesh.setColorAt(i,colour.set(paints[p.row%paints.length]));
    });
    this.points=new WaterPoints(2*most);
    this.root=this.mesh;
    this.m=m;this.q=new T.Quaternion();this.up=new T.Vector3(0,1,0);this.axis=new T.Vector3();this.p=new T.Vector3();this.one=new T.Vector3(1,1,1);
  }
  update(trial,sea,camera){
    const eye=camera.position,list=[];
    for(let i=0;i<this.at.length&&list.length<most;i++)
      if(Math.hypot(this.at[i].x-eye.x,this.at[i].z-eye.z)<near)list.push(i);
    if(!list.length)return;
    const {points}=this;
    list.forEach((i,k)=>{
      const {x,z}=this.at[i];
      points.x[2*k]=x;points.z[2*k]=z;points.x[2*k+1]=x+.5;points.z[2*k+1]=z+.5;
    });
    sampleSea(sea,points,2*list.length,0);
    list.forEach((i,k)=>{
      const {x,z}=this.at[i],h=points.h[2*k],slope=(points.h[2*k+1]-h)*1.4;
      this.axis.set(-slope+.35*Math.sin(sea.time*1.7+i),1,-slope+.3).normalize();
      this.m.compose(this.p.set(x,h+.03,z),this.q.setFromUnitVectors(this.up,this.axis),this.one);
      this.mesh.setMatrixAt(i,this.m);
    });
    this.mesh.instanceMatrix.needsUpdate=true;
  }
  dispose(){this.mesh.geometry.dispose();this.mesh.material.dispose();this.mesh.dispose()}
}
