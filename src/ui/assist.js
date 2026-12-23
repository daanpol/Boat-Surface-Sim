// Driving help. Pure rules: numbers in, a lever position out.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// The front flap follows the player until the nose rises. pitch in degrees,
// rate in degrees per second.
export const guardedFlap=(wish,pitch,rate)=>clamp(wish-clamp(3.4*(pitch-2.6)+.5*Math.max(0,rate),0,24),-15,15);
// Drives in while the hull climbs over its own wave, then out for speed. The
// lever moves as fast as a real trim pump.
export function trimFor(now,speed,top,dt){
  const f=clamp((speed/top-.3)/.45,0,1),want=-7*f;
  return now+clamp(want-now,-4*dt,4*dt);
}
export class AutoTrim{
  constructor(){this.reset()}
  reset(){this.last=null;this.off=false}
  // The player touched the trim: from then on it is theirs.
  step(input,speed,top,dt){
    if(this.last!==null&&Math.abs(input.trim-this.last)>1e-6)this.off=true;
    if(!this.off)this.last=input.trim=trimFor(input.trim,speed,top,dt);
  }
}
