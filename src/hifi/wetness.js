// How wet the boat is: a film that darkens cloth and teak, beads on paint and
// glass, and the way they run. Pure numbers, one record per boat.
const {exp,max,min,hypot}=Math;
const unit=x=>max(0,min(1,x));

// Share of heavy spray that reaches the crew. A slam throws a sheet, a fast
// run into waves carries a steady mist.
export function sprayOnBoard({impact=0,speed=0,wave=0,headwind=0}){
  return unit(1.3*impact+.012*max(0,speed-6)*min(1.5,wave)*(1+.04*max(0,headwind)));
}

export class Wetness{
  constructor(){this.reset()}
  reset(film=0,beads=0){this.film=film;this.beads=beads;this.run=0;this.streak=0;this.slide=0}
  // rain and spray 0..1, air is the speed of the air over the screen in m/s.
  step(dt,{rain=0,spray=0,air=0,sun=1}={}){
    const pour=rain*.55+spray*1.6,wind=air/20;
    // Equilibrium between what lands and what the wind and the sun take away.
    const dry=.004+.012*wind+.006*sun;
    this.film+=(pour/(pour+.25*dry+1e-6)-this.film)*(1-exp(-dt*(pour*.35+dry)));
    // Wind blows large beads off, small ones stay.
    const most=1-.45*unit(wind-.6),shed=.01+.03*wind;
    this.beads+=(most*pour/(pour+.2*shed+1e-6)-this.beads)*(1-exp(-dt*(pour*.7+shed)));
    // Drops slide down a screen at rest and climb it above about 8 m/s.
    this.slide=.011*max(0,air-3)*min(1,air/9)-.045*max(0,1-air/8);
    this.run=(this.run+dt*this.slide)%64;
    this.streak=unit((air-9)/16);
    return this;
  }
}
export const airOver=(vx,vz,wind,bearing)=>{
  const a=bearing*Math.PI/180;
  return hypot(vx-wind*Math.sin(a),vz+wind*Math.cos(a));
};
