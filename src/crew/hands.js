// Where the hands are and when one of them lets go. Pure logic at 60 Hz.
//
// Angles on the rim are measured as the driver sees them, counterclockwise from
// three o'clock. The wheel angle is positive to port, so a held hand rises on
// the starboard side when the boat turns to port.
import {MathUtils} from 'three';

const {clamp,degToRad}=MathUtils;
const rad=(...a)=>a.map(degToRad);
export const fastestWheel=9;      // Nobody spins a wheel faster, radians per second.
const reach={R:rad(-58,94),L:rad(86,238)}; // Five o'clock to just past twelve, and its mirror.
const restBoth={R:degToRad(10),L:degToRad(170)},restOne={R:degToRad(28),L:degToRad(152)};
const margin=degToRad(14);
const regrip=.18,travel=.32,tidy=.34;
const other={L:'R',R:'L'};

// The wheel as the driver turns it: it follows the helm but never faster than
// hands can go. The physics of the boat keeps its own steering.
export function turnWheel(now,goal,dt){return now+clamp(goal-now,-fastestWheel*dt,fastestWheel*dt)}

export class Helmsman{
  constructor({wheel,levers=[]}){
    this.wheelTravel=wheel?.turns??0;
    this.fixed=!wheel||wheel.type!=='round';
    // On a race boat the second man works the throttles.
    this.lever=levers.find(l=>!l.crew)??null;
    this.reset();
  }
  reset(){
    this.wheel=this.goal=0;this.throttle=0;
    this.still=this.steady=9;this.press=0;this.trim=null;
    const rest=this.rests();
    this.hands=Object.fromEntries(['L','R'].map(side=>[side,
      {place:this.lever?.hand===side&&!this.fixed?'lever':this.fixed?'grip':'wheel',rim:rest[side],from:null,t:1,time:regrip}]));
  }
  rests(){return this.lever?restOne:restBoth}
  // Angle of a hand on the rim for the current or a given wheel angle.
  angle(side,wheel=this.wheel){const h=this.hands[side];return h.aim??h.rim+wheel}
  holds(side,place){const h=this.hands[side];return h.t>=1&&(!place||h.place===place)}

  step(dt,{steer=0,throttle=0,trim=0,wheel}={}){
    if(!(dt>0))return;
    this.goal=-steer*this.wheelTravel;
    const before=this.wheel;
    this.wheel=wheel??turnWheel(this.wheel,this.goal,dt);
    const spin=(this.wheel-before)/dt;
    const change=Math.abs(throttle-this.throttle)/dt;
    this.throttle=throttle;
    this.still=change>.12?0:this.still+dt;
    this.steady=Math.abs(this.goal)>.6||Math.abs(this.wheel)>.6?0:this.steady+dt;
    // A thumb on the trim switch.
    if(this.trim!==null&&Math.abs(trim-this.trim)>1e-4)this.press=.2;
    this.trim=trim;this.press=Math.max(0,this.press-dt);
    if(this.fixed)return;
    for(const side of ['L','R'])this.arrive(side,dt);
    if(this.lever)this.chooseLever();
    for(const side of ['L','R'])if(this.hands[side].place==='wheel')this.steer(side,spin);
    this.settle();
  }

  // Move a hand on its way. It joins the turning rim when it lands.
  arrive(side,dt){
    const h=this.hands[side];
    if(h.t>=1)return;
    h.t=Math.min(1,h.t+dt/h.time);
    if(h.t<1)return;
    h.from=null;
    if(h.place==='wheel'){h.rim=h.aim-this.wheel;h.aim=undefined}
  }
  send(side,place,time,aim){
    const h=this.hands[side];
    h.from=h.place==='wheel'?{place:'wheel',aim:this.angle(side)}:{place:h.place};
    Object.assign(h,{place,t:0,time,aim});
  }

  // One hand belongs to the throttle. It comes to the wheel for a big turn and
  // goes back as soon as the throttle or a straight course asks for it.
  chooseLever(){
    const side=this.lever.hand,h=this.hands[side],mate=other[side];
    if(h.t<1||!this.holds(mate,'wheel'))return;
    const big=Math.abs(this.goal)>1.5||Math.abs(this.wheel)>1.9;
    if(h.place==='lever'&&big&&this.still>.3)this.send(side,'wheel',travel,this.landing(side));
    else if(h.place==='wheel'&&(this.still===0||this.steady>.5))this.send(side,'lever',travel);
  }

  // The place to take the rim next. The last grip of a turn ends at rest.
  landing(side){
    const [low,high]=reach[side],left=this.goal-this.wheel;
    return clamp(this.rests()[side]-left,low+margin,high-margin);
  }
  steer(side,spin){
    const h=this.hands[side],[low,high]=reach[side],mate=this.hands[other[side]];
    if(h.t<1)return;
    const angle=h.rim+this.wheel;
    if(angle>=low&&angle<=high)return;
    // Never let go while the other hand is away. The rim slips through instead.
    if(mate.t>=1&&mate.place==='wheel'&&Math.abs(spin)>.05)this.send(side,'wheel',regrip,this.landing(side));
    h.rim=clamp(angle,low,high)-this.wheel;
  }
  // After a turn the hands go back to their usual places, one after the other.
  settle(){
    if(Math.abs(this.goal-this.wheel)>.05){this.quiet=0;return}
    this.quiet=(this.quiet??0)+1;
    if(this.quiet<24)return;
    for(const side of ['L','R']){
      const h=this.hands[side],mate=this.hands[other[side]],rest=this.rests()[side];
      if(h.place!=='wheel'||h.t<1||mate.t<1||mate.place!=='wheel')continue;
      if(Math.abs(this.angle(side)-rest)<degToRad(26))continue;
      this.send(side,'wheel',tidy,rest);
      this.quiet=0;
      return;
    }
  }
}
