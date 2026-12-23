// From fingers to the wheel. A key is all or nothing, so the wheel needs time
// to turn: a tap corrects, a held key reaches full lock in a third of a second.
// A stick is precise around the middle and complete at the edge.
import {MathUtils} from 'three';
import {ease} from './motion.js';
const {clamp}=MathUtils;

export const dead=(a,zone=.12)=>Math.abs(a)<zone?0:(Math.abs(a)-zone)*Math.sign(a)/(1-zone);
export const curve=x=>.38*x+.62*x*Math.abs(x)**1.1;

// wheel -1 to 1, keys -1, 0 or 1, stick -1 to 1, pace 0 to 1 of top speed.
export function steer(wheel,keys,stick,pace,dt){
  if(!keys)return wheel+(curve(stick)-wheel)*ease(stick?15:8.5,dt);
  const target=clamp(keys+curve(stick),-1,1);
  // Let go of the old side first, quickly.
  if(wheel*target<0)wheel*=1-ease(16,dt);
  const rate=(2.1+2.2*Math.abs(wheel))*(1-.3*clamp(pace,0,1));
  return wheel+clamp(target-wheel,-rate*dt,rate*dt);
}
