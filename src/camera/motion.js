// Springs, noise and angles shared by every camera. All of them take a time
// step of any length and give the same path at 30 and at 240 frames per second.
import {MathUtils} from 'three';

export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
// Share of the way to a target that is covered in dt at a rate per second.
export const ease=(rate,dt)=>1-Math.exp(-rate*dt);
// Bend towards a limit without a corner.
export const soft=(x,limit)=>limit*Math.tanh(x/limit);

// Exact solution of a damped spring whose target moves at a steady speed
// during the step. `speed` is that speed, so a steady run leaves no lag.
export class Spring{
  constructor(x=0){this.set(x)}
  set(x,v=0){this.x=x;this.v=v;return this}
  step(target,dt,omega,speed=0,zeta=1){
    if(!(dt>0))return this.x;
    const y=this.x-(target-speed*dt),u=this.v-speed;
    if(zeta<1){
      const d=omega*Math.sqrt(1-zeta*zeta),e=Math.exp(-zeta*omega*dt),c=Math.cos(d*dt),s=Math.sin(d*dt),b=(u+zeta*omega*y)/d;
      this.x=target+e*(y*c+b*s);
      this.v=speed+e*(u*c-(zeta*omega*b+d*y)*s);
    }else{
      const e=Math.exp(-omega*dt),b=u+omega*y;
      this.x=target+e*(y+b*dt);
      this.v=speed+e*(u-omega*b*dt);
    }
    return this.x;
  }
  // The same on a circle.
  turn(target,dt,omega,speed=0,zeta=1){
    this.step(this.x+wrap(target-this.x),dt,omega,speed,zeta);
    return this.x=wrap(this.x);
  }
}

const hash=n=>{let h=Math.imul(n^0x9e3779b9,0x85ebca6b);h^=h>>>13;h=Math.imul(h,0xc2b2ae35);return ((h^h>>>16)>>>0)/2147483648-1};
// Smooth noise between -1 and 1 from time alone, so a pause holds it still.
export function noise(t,seed=0){
  const i=Math.floor(t),f=t-i,w=f*f*f*(f*(6*f-15)+10),k=seed*7919;
  return MathUtils.lerp(hash(i+k)*f,hash(i+1+k)*(f-1),w)*2;
}
// Two octaves, for a hand or a helicopter.
export const sway=(t,seed)=>.72*noise(t,seed)+.34*noise(2.7*t+11,seed+1);

export function randoms(seed){
  return ()=>(seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296;
}

// Downward tilt that puts the horizon at a share of the picture height,
// counted from the top. The lens angle is vertical, in degrees.
export const horizonTilt=(share,fov)=>Math.atan((1-2*share)*Math.tan(MathUtils.degToRad(fov)/2));
// Lens that keeps a length at a distance on a share of the picture width.
export const lensFor=(size,distance,share,aspect)=>MathUtils.radToDeg(2*Math.atan(size/(2*share*aspect*Math.max(.01,distance))));
