// The eyes of the driver. The neck model gives the place and the attitude of
// the head. This adds the seat's own line of sight, calm eyes on fast shaking,
// and quick glances.
import {MathUtils,Euler,Quaternion,Vector3} from 'three';
import {helmEye} from '../neck.js';
import {ease,Spring} from './motion.js';

const {clamp,lerp,degToRad}=MathUtils;
// Resting line of sight and lens per seat, from the dossiers of the boats.
// The horizon lies at about a third of the picture, wheel and hands below it.
const seats={
  aster:{pitch:-15,fov:66},warpath:{pitch:-18,fov:70},b24:{pitch:-8,fov:72},aquarama:{pitch:-13,fov:64},
  sport:{pitch:-15,fov:66},pwc:{pitch:-15,fov:67},offshore:{pitch:-15,fov:74},cat:{pitch:-13,fov:67},
  unlimited:{pitch:-8,fov:66},f1:{pitch:-9,fov:64}
};
export const seatOf=boat=>seats[boat.fleetId]??{pitch:0,fov:72};

const euler=new Euler(),turned=new Quaternion(),off=new Vector3(),neckToEye=new Vector3(0,.03,-.10);

// The eye holds the horizon through quick shocks better than any neck. Slow
// pitch and roll stay as the levelling settings leave them.
function calm(s,q,dt,steady){
  euler.setFromQuaternion(q,'YXZ');
  if(!s.steady||!Number.isFinite(dt)){s.steady={x:euler.x,z:euler.z};return}
  const k=ease(6.5,dt),gap=euler.z-s.steady.z;
  s.steady.x+=(euler.x-s.steady.x)*k;
  s.steady.z+=Math.atan2(Math.sin(gap),Math.cos(gap))*k;
  // Upside down there is no horizon to hold.
  if(Math.abs(euler.z)>1.2||Math.abs(euler.x)>1.2){s.steady.x=euler.x;s.steady.z=euler.z;return}
  euler.x=lerp(euler.x,s.steady.x,steady);euler.z=lerp(euler.z,s.steady.z,steady);
  q.setFromEuler(euler);
}

export function helm(pilot,camera,group,body,boat,env,wall){
  const {here,track}=pilot,head=pilot.headRotation??=new Quaternion(),seat=seatOf(boat);
  if(body.neck)body.neck.pose(body,env,here,head);
  else{helmEye(boat,here);head.identity()}
  const s=pilot.sight??={yaw:new Spring(),pitch:new Spring(),lens:new Spring(1)};
  if(track.cut||pilot.snap)s.steady=null;
  // Compose the free look after the physical pose of the head.
  head.premultiply(body.q);
  if(env.headMotion!==false&&Number.isFinite(track.time))calm(s,head,track.cut?NaN:track.dt,env.headSteady??.5);

  // A glance runs on the clock of the player, also while the trial is frozen.
  const side=pilot.down('lookRight')-pilot.down('lookLeft'),gauges=pilot.down('lookGauges'),back=pilot.down('lookBack');
  const yaw=s.yaw.step(back?-2.45:-side*.95+(pilot.stick?.x??0)*1.5,wall,13);
  const pitch=s.pitch.step(gauges?-.27:back?.12:(pilot.stick?.y??0)*.55,wall,13);
  const lens=s.lens.step(gauges?.78:1,wall,9);
  const turn=clamp(pilot.yaw+yaw,-2.7,2.7),nod=clamp(degToRad(seat.pitch)+pilot.pitch+pitch,-1.15,.9);

  // The eyes sit in front of the point the head turns on.
  turned.setFromEuler(euler.set(0,turn,0,'YXZ'));
  off.copy(neckToEye).applyQuaternion(turned).sub(neckToEye).multiplyScalar(Math.min(1,Math.abs(turn)*2));
  camera.position.copy(here.applyQuaternion(body.q).add(group.position));
  camera.up.set(0,1,0).applyQuaternion(head);
  camera.quaternion.copy(head);
  if(turn)camera.position.add(off.applyQuaternion(head));
  camera.rotateY(turn);camera.rotateX(nod);
  return clamp(seat.fov*pilot.distance*lens,28,95);
}
