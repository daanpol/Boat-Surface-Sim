import {Vector3,MathUtils} from 'three';

const {clamp,smoothstep,degToRad}=MathUtils;
const g=9.80665,tau=2*Math.PI,rate=240;
const chestArm=.32; // Pelvis to the centre of mass of the chest, arms and head.

// How the body is held. Frequencies in hertz, damping relative to critical,
// travel in metres, angles in degrees. A seat or a pair of legs can only push.
// Belts pull the pelvis back down after a little slack.
const deg=(low,high)=>[degToRad(low),degToRad(high)];
export const holds={
  seated:  {seat:[5,.35],travel:[-.035,.05],slip:[4,.5,.020],chest:[1.6,.42],pitch:deg(-15,30),roll:degToRad(18),lean:.15,nod:.25},
  // A deep bucket carries the ribs from the side.
  bucket:  {seat:[5,.38],travel:[-.035,.04],slip:[5,.6,.012],chest:[2.0,.48],pitch:deg(-8,24),roll:degToRad(11),lean:.12,nod:.20},
  belted:  {seat:[6.5,.45],travel:[-.02,.015],slip:[7,.7,.006],chest:[4,.7],pitch:deg(-3,6),roll:degToRad(4),lean:0,nod:0,
    belt:[8,.5,.008]},
  standing:{seat:[5.5,.4],travel:[-.08,.04],slip:[2.2,.55,.035],chest:[1.6,.42],pitch:deg(-15,30),roll:degToRad(18),lean:.18,nod:.30,crouch:.05},
  bolster: {seat:[3.3,.45],travel:[-.14,.07],slip:[3,.6,.022],chest:[1.8,.45],pitch:deg(-10,28),roll:degToRad(14),lean:.15,nod:.28,crouch:.05},
  astride: {seat:[2.75,.5],travel:[-.22,.12],slip:[2.4,.65,.05],chest:[1.8,.55],pitch:deg(-10,40),roll:degToRad(30),lean:1.2,nod:.45,
    crouch:.05,hangOff:.12,steerLean:.22}
};

// Posture words of station.json, together with the clothes, decide the hold.
export function holdOf({posture='seated',outfit=''}){
  if(outfit.startsWith('race')&&(posture==='seated'||posture==='reclined'))return holds.belted;
  return posture==='reclined'?holds.bucket:holds[posture]??holds.seated;
}

// Same stable noise for the same count, so a replay glances at the same moment.
const hash=n=>{const x=Math.sin(n*127.1+11.7)*43758.5453;return x-Math.floor(x)};
const follow=(dt,time)=>1-Math.exp(-dt/time);

// Where the eyes go besides the course: [yaw to port, pitch, seconds]. A
// throttleman lives by his gauges and engines, a navigator by the coast.
const habits={
  driver:{every:[4,5],looks:[[0,-.35,.46]]},
  throttleman:{every:[1.6,2.4],looks:[[-.30,-.42,.9],[-.12,-.55,.7],[.75,-.10,1.1],[-.34,-.38,.6]]},
  navigator:{every:[2,3.4],looks:[[-.70,-.04,1.8],[.30,-.50,1.3],[.10,-.36,.7],[-.95,-.02,1.2]]},
  passenger:{every:[2.4,4],looks:[[.55,-.02,1.8],[-.60,-.06,1.5],[-.95,.02,1.4],[-.35,-.30,.8]]}
};

const moving=['x','y','z','pitch','roll','twist','brace','breath','gazeYaw','gazePitch','sway'];
const blank=()=>Object.fromEntries(moving.map(k=>[k,0]));

// Motion of one person relative to the hull, in hull axes: x starboard, y up,
// z aft. The pelvis moves in metres from its rest on the seat. The chest turns
// about the pelvis: pitch forwards and roll to starboard are positive.
// Nothing here acts on the boat. The neck model keeps the head and the camera.
export class BodyMotion{
  constructor({hip=[0,.9,0],posture,outfit,lean=0,index=0,role='driver'}={}){
    this.hold=holdOf({posture,outfit});
    this.hip=new Vector3().fromArray(hip);
    this.lean=lean;       // Rest angle of the torso from upright, forwards positive.
    this.index=index;     // Seat number: two people never breathe in step.
    this.habit=habits[role]??habits.passenger;
    this.now=blank();this.last=blank();
    this.speed={x:0,y:0,z:0,pitch:0,roll:0};
    this.f=new Vector3();this.slow=new Vector3();this.arm=new Vector3();
    this.reset();
  }
  reset(){
    Object.assign(this.now,blank());Object.assign(this.last,blank());
    for(const k in this.speed)this.speed[k]=0;
    this.f.set(0,g,0);this.slow.copy(this.f);
    this.time=this.alarm=this.effort=0;this.shock=Infinity;
    this.phase=.37*this.index;
    this.glance=0;this.look=null;this.nextGlance=1.5+3*hash(this.index*7+1);
  }
  // Call after neck.step(). `ahead` is the rise of the water in front of the
  // bow over the next third of a second, in metres.
  step(dt,{neck,body,steer=0,ahead=0}){
    if(!(dt>0))return;
    Object.assign(this.last,this.now);
    this.time+=dt;
    neck.point(this.arm.subVectors(this.hip,body.cg),this.f);
    this.slow.lerp(this.f,follow(dt,.25));
    this.intent(dt,neck,body,steer,ahead);
    const n=Math.max(1,Math.round(dt*rate));
    for(let i=0;i<n;i++)this.move(dt/n);
    this.live(dt,neck);
  }

  // What the person wants: brace for a hit he sees or feels coming, lean into
  // the turn, slide off the saddle.
  intent(dt,neck,body,steer,ahead){
    const {hold,slow,f,now}=this;
    const weightless=f.y<.35*g;
    if(f.y>2.2*g&&this.shock===Infinity)this.shock=0;
    this.shock+=dt;
    if(this.shock>.75)this.shock=Infinity;
    // A hit that nobody saw coming gets its answer after a reaction time.
    const answered=this.shock>.15&&this.shock<Infinity;
    if(weightless||ahead>.25||answered)this.alarm=.12;
    else this.alarm=Math.max(0,this.alarm-dt);
    now.brace+=((this.alarm>0?1:0)-now.brace)*follow(dt,this.alarm>0?.1:.6);

    const pace=Math.min(1,Math.hypot(body.v.x,body.v.z)/12);
    const up=Math.max(.35*g,slow.y);
    const bank=hold.lean*Math.atan2(slow.x,up)+(hold.steerLean??0)*steer*pace;
    this.rollGoal=clamp(bank,-.9*hold.roll,.9*hold.roll);
    this.pitchGoal=clamp(hold.nod*Math.atan2(-slow.z,up),.6*hold.pitch[0],.6*hold.pitch[1]);
    this.sideGoal=(hold.hangOff??0)*this.rollGoal/hold.roll;
    // Knees bend under load. In free fall there is nothing to bend them against.
    this.stoop=-(hold.crouch??0)*now.brace*clamp(f.y/g,0,1);
  }

  move(h){
    const {hold,now:s,speed:v,f}=this;
    const stiff=1+.4*s.brace;
    const [seatHz,seatDamping]=hold.seat,[low,high]=hold.travel;
    const w=tau*seatHz*(1+.15*s.brace),y=s.y-this.stoop;
    const stop=y<0?low:high;
    const push=Math.max(0,g-w*w*y*(1+1.25*(y/stop)**4)-2*seatDamping*w*v.y);
    let pull=0;
    if(hold.belt){
      const [hz,damping,slack]=hold.belt,b=tau*hz;
      if(s.y>slack)pull=Math.max(0,b*b*(s.y-slack)+2*damping*b*v.y);
    }else if(s.y>0)pull=(tau*1.3)**2*s.y; // Hands on the wheel, thighs on the seat.
    const lift=push-pull-f.y;

    const [slipHz,slipDamping,slip]=hold.slip,ws=tau*slipHz;
    const side=this.sideGoal;
    const ax=-ws*ws*(s.x-side)-2*slipDamping*ws*v.x-f.x;
    const az=-ws*ws*s.z-2*slipDamping*ws*v.z-f.z;

    // The chest rides on the moving pelvis. Muscles hold its resting lean
    // against one g. More load than that folds it further.
    const fx=f.x+ax,fy=f.y+lift,fz=f.z+az;
    const wc=tau*hold.chest[0]*stiff,damping=2*hold.chest[1]*wc;
    const tilt=this.lean+s.pitch;
    const pitch=(fz*Math.cos(tilt)+fy*Math.sin(tilt)-g*Math.sin(this.lean))/chestArm
      -spring(wc,s.pitch,this.pitchGoal,s.pitch>0?hold.pitch[1]:hold.pitch[0])-damping*v.pitch;
    const roll=(-fx*Math.cos(s.roll)+fy*Math.sin(s.roll))/chestArm
      -spring(wc,s.roll,this.rollGoal,hold.roll)-damping*v.roll;

    slide(s,v,'y',lift,h,low+this.stoop,high);
    slide(s,v,'x',ax,h,side-slip,side+slip);
    slide(s,v,'z',az,h,-slip,slip);
    slide(s,v,'pitch',pitch,h,...hold.pitch);
    slide(s,v,'roll',roll,h,-hold.roll,hold.roll);
  }

  // Breath, a glance at the instruments, the head turned into the bend.
  live(dt,neck){
    const {now:s,f}=this;
    this.effort+=(Math.min(1,Math.hypot(f.x,f.y-g,f.z)/(1.2*g))-this.effort)*follow(dt,20);
    this.phase+=dt*(.25+.3*this.effort);
    const calm=1-smoothstep(s.brace,.1,.8);
    s.breath=calm*Math.sin(tau*this.phase);
    s.sway=calm*(Math.sin(this.time*.61+this.index)+.6*Math.sin(this.time*1.07+2*this.index));
    // The neck model leads into the bend, positive to port. Eyes go further.
    const turn=clamp(.8*(neck.look??0),-.5,.5);
    if(this.time>this.nextGlance){
      const {every:[least,more],looks}=this.habit,dice=Math.floor(this.time*10)+31*this.index;
      this.look=looks[Math.floor(hash(dice)*looks.length)];
      this.glance=this.look[2];
      this.nextGlance=this.time+this.glance+least+more*hash(dice+5);
    }
    this.glance=Math.max(0,this.glance-dt);
    // Nobody reads a gauge in a bend or before a hit.
    const away=this.glance>0&&s.brace<.3&&Math.abs(turn)<.15;
    s.gazeYaw+=((away?this.look[0]:turn)-s.gazeYaw)*follow(dt,.11);
    s.gazePitch+=((away?this.look[1]:0)-.07*s.brace-s.gazePitch)*follow(dt,.08);
    s.twist+=(.25*s.gazeYaw-s.twist)*follow(dt,.35);
  }

  // State between the last two steps. No integration at display rate.
  at(alpha,out={}){
    for(const k of moving)out[k]=this.last[k]+(this.now[k]-this.last[k])*alpha;
    return out;
  }
}

// Spring towards a goal that hardens near the end of the travel.
function spring(w,x,goal,limit){
  return w*w*((x-goal)+1.25*x*(x/limit)**4);
}
// Semi-implicit step. A stop takes the speed away, nothing bounces off it.
function slide(s,v,key,acceleration,h,low,high){
  const speed=v[key]+h*acceleration,next=s[key]+h*speed;
  s[key]=clamp(next,low,high);
  v[key]=s[key]===next?speed:0;
}

// The rise of the sea the crew sees coming, sampled under the bow.
const here={},there={};
export function riseAhead(sea,body,length,seconds=.35){
  const speed=Math.hypot(body.v.x,body.v.z);
  if(!sea?.sample||speed<5)return 0;
  const reach=.35*length/speed,x=body.pos.x+body.v.x*reach,z=body.pos.z+body.v.z*reach;
  const now=sea.sample(x,z,here).h;
  return sea.sample(x+body.v.x*seconds,z+body.v.z*seconds,there).h-now;
}
