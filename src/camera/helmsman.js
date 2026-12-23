// Drives a boat round a course for the attract mode and for test runs: looks
// at a point ahead on the line, slows down for bends. Uses the same inputs as
// a player, never touches the physics.
import {MathUtils} from 'three';
import {routeOf} from './route.js';
import {rigOf} from './rigs.js';
import {wrap} from './motion.js';
const {clamp}=MathUtils,aim={};

export function helmsman(body,boat,trial){
  const {q,v}=body,speed=Math.hypot(v.x,v.z),pace=rigOf(boat).pace;
  const heading=Math.atan2(-2*(q.x*q.z+q.w*q.y),1-2*(q.x*q.x+q.y*q.y)),turn=-(body.omega?.y??0);
  const route=routeOf(trial?.course);
  if(!route)return {throttle:1,steer:clamp(-1.2*turn,-.3,.3)};
  const s=route.locate(body.pos.x,body.pos.z);
  route.point(s+Math.max(1.4*boat.length,.95*speed)+.5*Math.min(60,route.off),aim);
  const off=wrap(Math.atan2(aim.x-body.pos.x,body.pos.z-aim.z)-heading);
  // The tightest bend within braking distance sets the speed.
  let limit=Math.min(pace,trial.course.pace?1.15*trial.course.pace:pace);
  for(let d=0;d<1.6*speed+30;d+=12){
    const bend=Math.abs(route.bend(s+d,22));
    limit=Math.min(limit,Math.sqrt(5.5/Math.max(1e-4,bend))+.05*d);
  }
  return {steer:clamp(1.9*off-.45*turn,-1,1),throttle:clamp(.55+.22*(limit-speed),speed<4?.35:0,1)};
}
