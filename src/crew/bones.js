// The skeleton of skeleton.js as vectors and rotations, shared by everybody.
import {Vector3,Quaternion,Matrix4} from 'three';
import {rest,parents,eyePoint} from './skeleton.js';

export const names=Object.keys(rest);
export const indexOf=Object.fromEntries(names.map((n,i)=>[n,i]));
export const parentOf=names.map(n=>parents[n]===null?-1:indexOf[parents[n]]);
export const fingers=['thumb','index','middle','ring','pinky'];

// Rest pose in hull axes, the figure upright with his soles at y = 0.
export const bones=Object.fromEntries(names.map((name,i)=>{
  const [x,y,z,qx,qy,qz,qw,length]=rest[name];
  return [name,{name,index:i,at:new Vector3(x,y,z),turn:new Quaternion(qx,qy,qz,qw).normalize(),length}];
}));
export const eyes=new Vector3().fromArray(eyePoint);
export const hipPoint=new Vector3().addVectors(bones.thigh_L.at,bones.thigh_R.at).multiplyScalar(.5);

// Rotation of a joint from the direction of the bone and the side it bends to.
const x=new Vector3(),y=new Vector3(),z=new Vector3(),m=new Matrix4();
export function boneFrame(along,bend,out=new Quaternion()){
  y.copy(along).normalize();
  z.copy(bend).addScaledVector(y,-bend.dot(y));
  if(z.lengthSq()<1e-12)z.set(y.z,y.x,y.y).addScaledVector(y,-(y.z*y.x+y.x*y.y+y.y*y.z));
  z.normalize();x.crossVectors(y,z);
  return out.setFromRotationMatrix(m.makeBasis(x,y,z));
}
// Angle of the part of a rotation that turns about the local Y axis, in -pi..pi.
export function twistAngle(q){
  const a=2*Math.atan2(q.y,q.w);
  return a>Math.PI?a-2*Math.PI:a<-Math.PI?a+2*Math.PI:a;
}
