// Motion of a dial needle and of a compass card. A movement has inertia, a
// hair spring or magnet, and damping oil. It lags, overshoots a little, hits
// its stops and trembles with the panel. Pure numbers, one object per dial.
const {PI,abs,max,min,sin,ceil}=Math;
const clamp=(x,lo,hi)=>max(lo,min(hi,x));

// Printed scales are often uneven (pitot speedometers, vacuum and boost).
// marks: [[value,fraction of the sweep],...] in rising order of value.
export function scaleFraction(value,{min:lo=0,max:hi=1,marks}={}){
  if(!Number.isFinite(value))return 0;
  if(marks?.length>1){
    if(value<=marks[0][0])return marks[0][1];
    for(let i=1;i<marks.length;i++){
      const [a,p]=marks[i-1],[b,q]=marks[i];
      if(value<=b)return p+(q-p)*(value-a)/(b-a);
    }
    return marks.at(-1)[1];
  }
  return hi===lo?0:(value-lo)/(hi-lo);
}

// A repeatable tremble. Two incommensurate tones above the display rate look
// like vibration and never settle into a visible beat.
export const tremble=(t,seed)=>.62*sin(t*131.7+seed*5.1)+.38*sin(t*83.3+seed*11.7);

const step=1/240;
export class Needle{
  // frequency in Hz of the undamped movement. Electric air core gauges sit
  // near 2 Hz and are well damped. A pitot or cable speedometer is livelier.
  constructor(scale={},{frequency=2.1,damping=.78,play=.018,seed=0}={}){
    this.scale=scale;this.w=2*PI*frequency;this.damping=damping;this.play=play;this.seed=seed;
    this.start=scale.start??-2.36;this.sweep=scale.sweep??4.71;
    this.reset();
  }
  reset(){this.at=0;this.rate=0;this.fresh=true;this.time=0}
  // Advance by dt seconds towards a value in scale units. shake is 0..1.
  step(dt,value,shake=0){
    const goal=clamp(scaleFraction(value,this.scale),-this.play,1+this.play);
    if(this.fresh){this.fresh=false;this.at=goal;this.rate=0}
    this.time+=dt;
    const n=clamp(ceil(dt/step),0,60),h=n?dt/n:0;
    for(let i=0;i<n;i++){
      this.rate+=h*(this.w*this.w*(goal-this.at)-2*this.damping*this.w*this.rate);
      this.at+=h*this.rate;
      // Stop pins return a fifth of the speed.
      if(this.at<-this.play){this.at=-this.play;if(this.rate<0)this.rate*=-.2}
      else if(this.at>1+this.play){this.at=1+this.play;if(this.rate>0)this.rate*=-.2}
    }
    // Vibration in radians: half a degree on a hard run, a few on a slam.
    this.shake=shake*.055*tremble(this.time,this.seed);
    return this.angle;
  }
  // Clockwise from straight up, radians.
  get angle(){return this.start+this.sweep*this.at+(this.shake??0)}
}

const wrap=a=>a-2*PI*Math.round(a/(2*PI));

// A dome compass. The card points north through a viscous fluid: it lags in a
// turn, swings past and settles. It hangs like a pendulum, so it leans outward
// in a turn and against the pitch of the boat, up to the limit of its gimbal.
export class CompassCard{
  constructor({frequency=.24,damping=.52,tilt=1.15,limit=.44}={}){
    this.w=2*PI*frequency;this.damping=damping;this.wt=2*PI*tilt;this.limit=limit;
    this.reset();
  }
  reset(){this.card=0;this.rate=0;this.pitch=0;this.roll=0;this.pitchRate=0;this.rollRate=0;this.fresh=true}
  // heading in radians clockwise from north. pitchGoal and rollGoal are the
  // angles in hull axes at which the apparent vertical crosses the bowl.
  step(dt,heading,pitchGoal,rollGoal){
    if(this.fresh){
      this.fresh=false;this.card=heading;this.rate=0;
      this.pitch=clamp(pitchGoal,-this.limit,this.limit);this.roll=clamp(rollGoal,-this.limit,this.limit);
      this.pitchRate=this.rollRate=0;
    }
    const n=clamp(ceil(dt/step),0,60),h=n?dt/n:0;
    for(let i=0;i<n;i++){
      this.rate+=h*(this.w*this.w*wrap(heading-this.card)-2*this.damping*this.w*this.rate);
      this.card=wrap(this.card+h*this.rate);
      this.pitchRate+=h*(this.wt*this.wt*(pitchGoal-this.pitch)-1.1*this.wt*this.pitchRate);
      this.rollRate+=h*(this.wt*this.wt*(rollGoal-this.roll)-1.1*this.wt*this.rollRate);
      this.pitch+=h*this.pitchRate;this.roll+=h*this.rollRate;
      if(abs(this.pitch)>this.limit){this.pitch=clamp(this.pitch,-this.limit,this.limit);this.pitchRate=0}
      if(abs(this.roll)>this.limit){this.roll=clamp(this.roll,-this.limit,this.limit);this.rollRate=0}
    }
    return this;
  }
}

// Hands and hydraulic helms cannot follow a key press. The visible wheel moves
// at most this fast (radians per second). The physics keeps its own input.
export const wheelRate=9;
export const follow=(value,goal,dt,rate=wheelRate)=>value+clamp(goal-value,-rate*dt,rate*dt);
