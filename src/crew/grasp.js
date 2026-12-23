// How a hand closes around a tube. Everything is in the frame of the hand:
// origin at the wrist, +Y to the knuckles, +Z out of the palm, metres.
// Solved once per grip when a boat is installed, never per frame.
import {Vector3,Quaternion,MathUtils} from 'three';
import {bones,fingers} from './bones.js';
import {fingerRadius,palmDepth} from './skeleton.js';

const {clamp,degToRad,lerp}=MathUtils;
const X=new Vector3(1,0,0),Y=new Vector3(0,1,0),Z=new Vector3(0,0,1);
const long=fingers.slice(1);
const turn=(axis,angle)=>new Quaternion().setFromAxisAngle(axis,angle);
// Knuckle, middle and end joint. Thumb: across the palm, sideways, two hinges.
const fingerLimits=[[-.25,1.65],[0,1.92],[0,1.31]];
const thumbLimits=[[-.35,.95],[-.75,.65],[-.2,1.0],[-.15,1.1]];
export const obliquity=degToRad(11); // A bar crosses the palm slightly on the skew.

// Depth of the skin of the palm below the axis of the hand.
export function palmAt(y){
  const rows=palmDepth,i=Math.max(1,rows.findIndex(r=>r[0]>=y));
  const a=rows[(y>rows.at(-1)[0]?rows.length:i)-(y>rows.at(-1)[0]?2:1)],b=y>rows.at(-1)[0]?rows.at(-1):rows[i];
  return a[1]+(b[1]-a[1])*clamp((y-a[0])/(b[0]-a[0]),0,1.3);
}

export class Hand{
  // `glove` is the thickness of the material between skin and tube.
  constructor(side,glove=0){
    this.side=side;this.sign=side==='R'?1:-1;this.glove=glove;
    const hand=bones['hand_'+side],back=hand.turn.clone().invert();
    const local=(name,i)=>{
      const b=bones[name+i+'_'+side];
      return {at:b.at.clone().sub(hand.at).applyQuaternion(back),turn:back.clone().multiply(b.turn),
        length:b.length,radius:fingerRadius[name][i-1]+glove};
    };
    this.fingers=Object.fromEntries(long.map(name=>[name,this.hinges([1,2,3].map(i=>local(name,i)))]));
    this.thumb=[1,2,3].map(i=>local('thumb',i));
    this.thumb[0].radius=fingerRadius.thumb[1]+glove;
  }
  // A finger is a chain of three plain hinges in one plane. What the rest pose
  // of the mesh deviates from that is kept as a fixed offset per bone.
  hinges(chain){
    const along=chain.map(b=>Y.clone().applyQuaternion(b.turn));
    const spread=Math.atan2(along[0].x,along[0].y),ahead=new Vector3(Math.sin(spread),Math.cos(spread),0);
    const sum=along.map(d=>Math.atan2(d.z,d.dot(ahead)));
    const offset=chain.map((b,i)=>turn(Z,-spread).multiply(turn(X,sum[i])).invert().multiply(b.turn));
    return {root:chain[0].at,spread,rest:[sum[0],sum[1]-sum[0],sum[2]-sum[1]],offset,
      length:chain.map(b=>b.length),radius:chain.map(b=>b.radius)};
  }
  // Rotations of the three bones for given joint angles, relative to the hand.
  bend(name,angles,spread=this.fingers[name].spread){
    const f=this.fingers[name];
    let sum=0;
    return angles.map((a,i)=>turn(Z,-spread).multiply(turn(X,sum+=a)).multiply(f.offset[i]));
  }

  // The place of a tube in the closed hand: how far from the wrist its axis
  // crosses the middle of the palm, how deep it lies there, and in which
  // direction it runs, towards the index finger. On the skew it rests on the
  // thicker heel of the hand.
  seatAt(radius){return .084-.25*radius}
  seatDepth(radius,skew){return palmAt(this.seatAt(radius)-.014*Math.tan(skew))+radius+this.glove}
  seat(radius,skew=obliquity){
    return {at:new Vector3(0,this.seatAt(radius),this.seatDepth(radius,skew)),radius,
      along:new Vector3(this.sign*Math.cos(skew),Math.sin(skew),0)};
  }

  // Close all fingers around a tube. Returns absolute bone rotations.
  wrap(tube){
    const pose={};
    for(const name of long){
      const angles=this.wrapFinger(name,tube);
      this.bend(name,angles,this.fingers[name].spread*.22).forEach((q,i)=>pose[name+(i+1)]=q);
    }
    this.wrapThumb(tube).forEach((q,i)=>pose['thumb'+(i+1)]=q);
    return pose;
  }
  // Turn the three joints together until every bone lies on the tube. The end
  // joint follows the middle one, as tendons do, unless the tube stops it.
  wrapFinger(name,tube){
    const f=this.fingers[name],spread=f.spread*.22;
    const cost=angles=>{
      const p=f.root.clone(),turns=this.bend(name,angles,spread);
      let sum=.4*(angles[2]-.45*angles[1])**2+.05*(angles[0]-1.05)**2;
      turns.forEach((q,i)=>{
        const along=Y.clone().applyQuaternion(q);
        let least=Infinity;
        for(let t=.1;t<=1;t+=.15)least=Math.min(least,gap(probe.copy(p).addScaledVector(along,t*f.length[i]),f.radius[i],tube));
        sum+=touch(least);
        p.addScaledVector(along,f.length[i]);
      });
      return sum;
    };
    // Start curled, and nearly straight for a tube that lies far ahead.
    return best(cost,[[1.0,1.5,.5],[.1,1.2,.6]],fingerLimits);
  }

  // The thumb has a saddle joint and two hinges. Search the pose that lays its
  // pad on the tube, pointing along it, without going through it.
  thumbBones([flex,swing,middle,end]){
    const [a,b,c]=this.thumb;
    const q1=a.turn.clone().multiply(turn(Z,this.sign*swing)).multiply(turn(X,flex));
    const q2=q1.clone().multiply(a.turn.clone().invert().multiply(b.turn)).multiply(turn(X,middle));
    const q3=q2.clone().multiply(b.turn.clone().invert().multiply(c.turn)).multiply(turn(X,end));
    return [q1,q2,q3];
  }
  thumbPoints(turns){
    const p=this.thumb[0].at.clone(),out=[];
    turns.forEach((q,i)=>{
      const along=Y.clone().applyQuaternion(q),{length,radius}=this.thumb[i];
      for(const t of i?[.35,.7,1]:[.8])out.push({at:p.clone().addScaledVector(along,t*length),radius:i===2&&t===1?.8*radius:radius,bone:i});
      p.addScaledVector(along,length);
    });
    return out;
  }
  wrapThumb(tube,parallel=.6){
    const cost=angles=>{
      const turns=this.thumbBones(angles);
      let sum=0;
      for(const p of this.thumbPoints(turns)){
        const g=gap(p.at,p.radius,tube);
        sum+=(g<0||p.bone===2?1:.15)*touch(g);
      }
      const lean=1-Y.clone().applyQuaternion(turns[2]).dot(tube.along);
      return sum+parallel*60*lean*lean+4*angles.reduce((t,a)=>t+a*a,0);
    };
    // The saddle joint makes several valleys. Start in each of them.
    return this.thumbBones(best(cost,[[.2,0,.3,.3],[-.2,-.5,.1,.2],[.2,-.6,.1,.1],[.5,.4,.2,.2]],thumbLimits));
  }
}

const probe=new Vector3();
// Distance in millimetres between a round bone and the surface of a tube.
export function gap(point,radius,{at,along,radius:tube}){
  const d=probe.copy(point).sub(at);
  return 1000*(d.addScaledVector(along,-d.dot(along)).length()-tube-radius);
}
// Light contact is the goal. Going through costs far more than hovering.
const touch=g=>g<0?6*g*g:g*g;

const best=(cost,starts,limits)=>starts.map(start=>search(cost,start,limits)).reduce((a,b)=>cost(b)<cost(a)?b:a);
// Pattern search in a small box: try both ways along every axis, then halve.
function search(cost,start,limits){
  let best=start.slice(),value=cost(best);
  for(let step=.32;step>.004;step*=.5)for(let again=0;again<8;again++){
    let better=false;
    for(let i=0;i<best.length;i++)for(const sign of [1,-1]){
      const next=best.slice();
      next[i]=clamp(next[i]+sign*step,...limits[i]);
      const v=cost(next);
      if(v<value){best=next;value=v;better=true}
    }
    if(!better)break;
  }
  return best;
}

// Hands that hold nothing. Joint angles in degrees: knuckle, middle, end.
const free={
  open:{index:[8,14,8],middle:[12,17,10],ring:[15,20,12],pinky:[16,22,14],thumb:[-8,-20,6,6],spread:.75},
  relaxed:{index:[26,30,16],middle:[33,36,20],ring:[38,40,22],pinky:[40,42,24],thumb:[8,-8,16,18],spread:.5}
};
export function freePose(hand,name){
  const p=free[name],pose={};
  for(const f of long)hand.bend(f,p[f].map(degToRad),hand.fingers[f].spread*p.spread).forEach((q,i)=>pose[f+(i+1)]=q);
  hand.thumbBones(p.thumb.map(degToRad)).forEach((q,i)=>pose['thumb'+(i+1)]=q);
  return pose;
}
// The finger on a trigger: `pull` from 0 to 1 curls it from reaching to closed.
export function triggerFinger(hand,pull,name='index'){
  const angles=[lerp(20,46,pull),lerp(34,66,pull),lerp(18,38,pull)].map(degToRad);
  return hand.bend(name,angles,hand.fingers[name].spread*.4);
}
