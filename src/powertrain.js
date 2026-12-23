// Engines between the throttle lever and the propeller, for the ear and for
// the gauges. The hull solver keeps its own simple rule (shaft power follows
// the lever at once) and never reads anything from here.
//
// Each engine has a turning mass, a torque curve, a throttle, a governor or a
// rev limiter, a clutch, and a propeller whose pull depends on speed and
// immersion. So the revs flare when the propeller leaves the water and are
// caught when it bites again, the engine lugs while the hull climbs over its
// bow wave, and turbo and turbine lag behind the lever.
import {Vector3,MathUtils} from 'three';
import {installation} from './audio/engine/engines.js';
import {engineProfile} from './engine-voices.js';

const {clamp,lerp}=MathUtils;
const RPM=Math.PI/30,HP_WATTS=745.6998715822702,TAU=2*Math.PI;
const PARTS=5;                      // steps of the turning masses per call
const unit=x=>clamp(x,0,1);
const ease=(x,a,b)=>{const t=unit((x-a)/(b-a));return t*t*(3-2*t)};
const lag=(tau,h)=>1-Math.exp(-h/tau);

function along(curve,x){
  let i=1;
  while(i<curve.length-1&&curve[i][0]<x)i++;
  const [a,p]=curve[i-1],[b,q]=curve[i];
  return lerp(p,q,unit((x-a)/(b-a)));
}

// Openings of one engine in hull metres. The table describes the port side.
function places(fit,item){
  const side=item.x>.01?-1:1,at=list=>list.map(([x,y,z])=>[item.x+side*x,item.y+y,item.z+z]);
  return {exhaust:{at:at(fit.exhaust),axis:[0,fit.wet?-.2:-.05,1],wet:fit.wet},
    intake:{at:at(fit.intake),axis:[0,.6,-.8]},block:{at:at(fit.block)},
    prop:{at:[[item.x,item.y-(item.type==='jet'?0:.3),item.z+(item.type==='jet'?.3:.45)]]}};
}

class Engine{
  constructor(fit,item,drive,index){
    const {spec}=fit;
    Object.assign(this,{fit,spec,item,drive,index,kind:spec.kind,places:places(fit,item)});
    this.id=fit.engine;
    this.rated=spec.rated*RPM;
    this.idle=spec.idle/spec.rated;   // speeds inside are shares of rated speed
    this.limit=spec.limit/spec.rated;
    const propeller=.13*(fit.diameter/.4)**5/fit.gear**2;
    this.own=spec.inertia;this.both=spec.inertia+propeller;
    this.reset();
  }
  // Warm and idling. `cold` turns the starter first.
  reset(cold=false){
    const {spec}=this;
    this.n=cold?0:this.idle;
    this.shaft=0;                     // propeller speed as engine speed share
    this.charge=cold?0:.16;           // share of the full charge in the cylinders
    this.hold=0;                      // memory of the idle governor
    this.grip=1;this.air=0;this.clock=0;this.rest=9;this.braking=0;this.pace=0;
    this.cutting=false;
    this.gas=spec.kind==='turbine'?(cold?0:spec.gas.idle):0;
    this.heat=cold?0:.12;
    // One engine is started after the other. A cold one runs rough at first.
    this.wait=cold?.35+1.9*this.index:0;
    this.crank=cold?1.15+.35*this.index:0; // seconds of starter motor left
    this.cold=cold?1:0;
    Object.assign(this,{running:!cold,rpm:this.n*spec.rated,load:this.charge,throttle:0,torque:0,power:0,limiter:0,cut:0,
      wet:1,slip:0,propRpm:0,gear:spec.kind==='turbine'||this.item.type==='jet'?1:0,shift:9,boost:0,belt:0,map:.4,
      n1:this.gas*100,n2:0,egt:spec.egt?lerp(20,spec.egt[0],cold?0:1):20,flare:0,starting:cold,cranking:false,catching:0,way:0,outlet:.1});
  }
  // Two engines are never equal. Small steady differences and a slow wander
  // let them drift apart and beat.
  apart(){
    if(!this.index)return 0;
    const t=this.clock,k=this.index*2.4;
    return .005+.005*Math.sin(TAU*.071*t+k)+.003*Math.sin(TAU*.23*t+2*k);
  }
  // No carburettor holds an idle: it hunts slowly, a cold engine wildly.
  hunt(){
    const t=this.clock,k=1.7*this.index;
    return (Math.sin(TAU*.31*t+k)+.7*Math.sin(TAU*.83*t+2.9*k+1)+.5*Math.sin(TAU*1.9*t+k*4))*(.007+.03*this.cold)+.012*(this.index%2);
  }
  step(dt,command,speed,telemetry,outlet){
    const {spec,fit,item}=this,h=dt/PARTS;
    this.clock+=dt;
    const lever=item.enabled===false?0:unit(Math.abs(command));
    this.rest=lever>.02?0:this.rest+dt;
    const watts=telemetry.ratedHp>0?telemetry.ratedHp*HP_WATTS:item.hp>0?item.hp*HP_WATTS:spec.watts;
    const torque=watts/this.rated,share=watts/spec.watts;
    // A bigger engine of the same kind has heavier parts.
    const size=Math.max(.2,share)**.7;
    const v=Math.max(0,speed*(command<0?-1:1))/fit.speed;
    // Air that the blades suck down (ventilation 0..1) unloads them too.
    this.wet=unit(telemetry.immersion??1)*(1-unit(telemetry.ventilation??0));
    if(spec.kind==='turbine')this.turbine(h,lever,v,torque,size);
    else if(spec.kind==='electric')this.electric(h,lever);
    else this.piston(h,lever,v,torque,size,command);
    this.rpm=this.n*spec.rated;
    this.throttle=lever;
    this.torque=this.pull*torque;
    this.power=this.torque*this.rpm*RPM;
    this.propRpm=this.shaft*spec.rated/fit.gear;
    this.slip=lever>0||v>.05?clamp(1-v/(1.12*Math.max(.05,this.shaft)),-.3,1):0;
    this.flare=unit((1-this.grip)*lever);
    this.shift+=dt;
    this.way=v;
    // Height of the exhaust lip above the water, negative when drowned.
    // The water breaks away from the transom at speed and leaves it dry. When
    // the boat slows down, its own wave catches up and drowns the lip.
    this.braking+=lag(.25,dt)*((this.pace-speed)/dt-this.braking);this.pace=speed;
    this.outlet=(outlet??-.01)+.3*ease(speed,3.5,7.5)*(1-ease(this.braking,.6,1.8));
    if(this.running&&!this.starting)this.cold*=Math.exp(-dt/7);
  }
  // Water holds the propeller at once less and grips again a little later,
  // because the blades drag air down with them.
  bite(h){
    const {item,fit}=this;
    const target=item.type==='arneson'?this.wet:ease(this.wet,.1,.8);
    this.grip+=lag(target>this.grip?.1:.022,h)*(target-this.grip);
    this.air+=lag(this.grip<.35?.14:.07,h)*((this.grip<.35?1:0)-this.air);
    return fit.lift*this.air;
  }
  // Torque that the water asks for, as a share of the torque at rated power.
  // It vanishes when the boat runs as fast as the propeller screws.
  drag(v){
    const {climb}=this.fit,n=this.shaft,odd=1+this.apart()*3;
    return (this.grip*odd*((1+climb)*n-climb*v)*n+.02*n*n);
  }
  piston(h,lever,v,torque,size,command){
    const {spec,fit}=this,full=x=>along(spec.curve,x),lost=x=>spec.drag[0]+spec.drag[1]*x;
    const pump=this.item.type==='jet';
    if(this.starting)return this.starter(h,lever,torque,size);
    // The gears stay in while the hull still drags the propeller along.
    const wanted=pump?1:lever>.02?Math.sign(command):v>.12&&this.rest<2+4*v?this.gear:0;
    if(wanted&&!this.gear){
      const j=this.own/this.both;
      this.n=j*this.n+(1-j)*this.shaft;this.shift=0;
    }
    this.gear=wanted;
    const restless=this.hunt();
    let cut=0,sum=0;
    for(let i=0;i<PARTS;i++){
      const back=this.bite(h),want=lever*(1-back);
      // Opening that balances the wanted share of power on the propeller.
      const nEq=Math.cbrt(want),need=want?want/nEq:0;
      const open=want?ease(want,0,.05)*unit((need+lost(nEq))/(full(nEq)+lost(nEq))):0;
      const low=(this.idle*(1.002+restless)-this.n)/this.idle;
      this.hold=clamp(this.hold+h*low*1.2,-.12,.25);
      const idle=unit((lost(this.idle)+(this.gear?.03:0))/(full(this.idle)+lost(this.idle))+2.2*low+this.hold+.5*restless);
      let target=Math.max(open,idle);
      target=Math.min(target,this.breathe(h,target));
      this.charge+=lag(spec.lag,h)*(target-this.charge);
      if(spec.cut!=='governor'){
        const band=spec.cut==='soft'?.012:.03;
        if(this.n>this.limit)this.cutting=true;
        else if(this.n<this.limit-band)this.cutting=false;
      }
      cut+=this.cutting?1:0;
      let pull=(this.cutting?0:this.charge)*(full(this.n)+lost(this.n))-lost(this.n),mass=this.own;
      sum+=pull;
      if(this.gear){this.shaft=this.n;pull-=this.drag(v);mass=this.both}
      else this.shaft+=lag(.6,h)*(v*fit.climb/(1+fit.climb)-this.shaft);
      this.n=clamp(this.n+pull*torque/(mass*size)/this.rated*h,.02,this.limit*1.06);
      if(this.gear)this.shaft=this.n;
    }
    this.pull=sum/PARTS;this.cut=cut/PARTS;
    const dt=h*PARTS;
    this.limiter+=lag(.045,dt)*(this.cut-this.limiter);
    if(this.limiter<.01)this.limiter=0;
    this.load=this.charge;
    this.map=spec.kind==='diesel4'?1+this.boost:spec.kind==='petrol2'?.45+.55*this.charge:
      .23+.77*this.charge+this.boost;
    this.warm(dt,this.load*(1-this.limiter)*Math.sqrt(Math.min(1.1,this.n)));
  }
  // Charging. Returns the largest share of the charge the air allows.
  breathe(h,open){
    const {boost}=this.spec,n=this.n;
    if(!boost)return 1;
    if(boost.kind==='roots'){this.boost=boost.bar*Math.min(1,.55+.45*n)*ease(this.charge,.35,1);return 1}
    if(boost.kind==='centrifugal'){this.boost=boost.bar*Math.min(1.15,n*n)*unit(this.charge*1.05);return 1}
    // Exhaust energy spins the turbocharger up with a lag. Below its clutch
    // speed a belt driven compressor fills the hole.
    const fill=x=>Math.min(1,ease(x,.22,.7)*1.05),flow=this.charge*fill(n);
    const spool=boost.lag*(flow*boost.bar>this.boost?1:.7)/(.45+.55*n);
    this.boost+=lag(spool,h)*(boost.bar*flow-this.boost);
    const on=boost.belt&&n*this.spec.rated<boost.release&&open>.45?1:0;
    this.belt+=lag(on>this.belt?.12:.3,h)*(on-this.belt);
    const have=1+Math.max(this.boost,this.belt*(boost.belt??0)),needs=1+boost.bar*fill(n);
    return unit(.12+.88*(have/needs)**1.2);
  }
  starter(h,lever,torque,size){
    const {spec}=this,dt=h*PARTS;
    this.wait-=dt*(1+2*lever);
    this.cranking=false;this.catching=0;
    if(this.wait>0){this.n=0;this.shaft=0;this.pull=this.load=0;this.map=1;return}
    this.crank-=dt*(1+lever);
    if(this.crank>0){
      this.cranking=true;
      // Single cylinders fire before the engine runs by itself.
      this.catching=unit(1-this.crank/.5);
      // Slow, and slower against each compression. The voice adds the beat.
      this.n+=lag(.12,dt)*(210/spec.rated-this.n);
      this.charge=.05;
    }else{
      this.running=true;
      this.charge=.62;this.n+=torque*.5/(this.own*size)/this.rated*dt;
      if(this.n>this.idle*1.75||this.crank<-1){this.starting=false;this.hold=0}
    }
    this.pull=0;this.load=this.running?this.charge:0;this.limiter=this.cut=0;
    this.map=spec.kind==='diesel4'?1:.85;
    this.warm(dt,this.load*.2);
  }
  warm(dt,power){
    this.heat+=lag(power>this.heat?1.1:2.2,dt)*(unit(power)-this.heat);
    if(this.spec.egt)this.egt=lerp(this.spec.egt[0],this.spec.egt[1],this.heat);
  }
  // A gas producer feeds a free power turbine. Fuel acts on the first, the
  // propeller on the second, so the two shafts live their own lives. Even at
  // its idle stop the turbine pushes the boat.
  turbine(h,lever,v,torque,size){
    const {gas}=this.spec,dt=h*PARTS;
    const power=x=>.06*ease(x,.3,gas.idle)+.94*unit((x-gas.idle)/(1-gas.idle))**2.1;
    let sum=0;
    for(let i=0;i<PARTS;i++){
      const back=this.bite(h);
      let want=gas.idle+(1-gas.idle)*(lever*(1-back))**(1/2.1);
      if(this.starting){want=gas.idle;this.running=this.gas>.2;if(this.gas>gas.idle*.97)this.starting=false}
      // Overspeed governor: less fuel above 104 percent.
      const over=ease(this.n,1.04,1.11);
      want=lerp(want,gas.idle,over);
      const faster=want>this.gas,rate=faster?.16+.5*ease(this.gas,.55,.95):.5+.9*over;
      this.gas+=clamp((want-this.gas)*h*4/(faster?gas.spool:gas.coast),-rate*h,rate*h);
      this.shaft=this.n;
      const pull=power(this.gas)*(2-this.n);
      sum+=pull;
      this.n=clamp(this.n+(pull-this.drag(v)-.01*this.n)*torque/(this.both*size)/this.rated*h,0,1.2);
      this.limiter=over;
    }
    this.pull=sum/PARTS;this.gear=1;this.charge=this.load=power(this.gas);
    this.n1=this.gas*100;this.n2=this.n*100;
    this.map=1;
    this.warm(dt,this.load);
  }
  electric(h,lever){
    this.n+=lag(.16,h*PARTS)*(Math.sqrt(lever)-this.n);
    this.shaft=this.n;this.pull=lever;this.load=this.charge=lever;this.gear=lever?1:0;
  }
}

const point=new Vector3(),wave={h:0,vx:0,vy:0,vz:0};
function lip(engine,body,sea){
  let height=Infinity;
  for(const at of engine.places.exhaust.at){
    point.fromArray(at).sub(body.cg).applyQuaternion(body.q).add(body.pos);
    sea.sample(point.x,point.z,wave);
    height=Math.min(height,point.y-wave.h);
  }
  return height;
}

export class Powertrain{
  constructor(drives){
    this.drives=drives;this.telemetry=drives.telemetry;
    this.engines=[];
    drives.items.forEach((item,i)=>{
      const fit=installation(item.type,drives.boat,item.hp||drives.telemetry[i]?.ratedHp,item.engine);
      if(fit&&item.type!=='electric')this.engines.push(new Engine(fit,item,i,this.engines.length));
    });
    this.steps=0;
  }
  // Call once per physics step, after the drives have been updated. With the
  // sea an exhaust at the waterline knows how deep its lip is.
  step(dt,input={},body,sea){
    const speed=body?.stats?.surge??0;
    for(const e of this.engines)e.step(dt,input.throttle||0,speed,this.telemetry[e.drive]??{},
      sea&&body?.pos&&e.spec.exhaust?.mouth==='line'?lip(e,body,sea):undefined);
    this.steps++;
  }
  reset(cold=false){for(const e of this.engines)e.reset(cold);this.steps=0}
  // For trials that begin under way: let the engines find their speed first.
  settle(input,body){for(let i=0;i<240;i++)this.step(1/60,input,body)}
}

// The powertrain of a set of drives. Rebuilding the drives replaces their
// telemetry, and with it the engines.
const known=new WeakMap();
export function powertrain(drives){
  let p=known.get(drives);
  if(!p||p.telemetry!==drives.telemetry)known.set(drives,p=new Powertrain(drives));
  return p;
}

// Older callers: a steady state guess from lever, load and immersion, grouped
// by kind of drive. A dry propeller or intake lets the engine flare.
export function driveMix(drives,input,boat){
  const groups={};
  for(let i=0;i<drives.items.length;++i){
    const d=drives.items[i],t=drives.telemetry[i],type=d.type;
    const profile=engineProfile(type,boat);
    const rated=d.hp??t?.ratedHp;
    if(!d.enabled||!profile||!((d.hp??d.thrust)>0))continue;
    const transverse=type==='electric'&&Math.abs(Math.sin(d.heading*Math.PI/180))>=Math.SQRT1_2-1e-12;
    const command=unit(Math.abs((transverse?input.lateral:input.throttle)||0));
    if(type==='electric'&&!command)continue;
    const wet=unit(t?.immersion??1);
    // Bucket redirects the discharge, so a jet at zero *net* thrust can
    // still have full pump load. Keep this separate from reverse thrust.
    const bucket=type==='jet'?unit(t?.bucket||0):0;
    // High-speed propeller thrust falls as the advance velocity rises.
    // Shaft power avoids interpreting that fall as an unloaded engine.
    const loaded=rated>0&&Number.isFinite(t?.shaftWatts);
    const load=loaded?unit(t.shaftWatts/(HP_WATTS*rated))*wet:
      type==='jet'?command*wet:unit(Math.abs(t?.thrust||0)/Math.max(1,d.thrust??t?.bollardN??1));
    const weight=Math.sqrt(rated>0?rated/(type==='electric'?8:300):
      d.thrust/(type==='electric'?2200:14000));
    const g=groups[type]??={profile,count:0,power:0,load:0,wet:0,command:0,bucket:0,position:new Vector3()};
    g.count++;
    g.power+=weight;
    g.command+=weight*command;
    g.load+=weight*load;
    g.wet+=weight*wet;
    g.bucket+=weight*bucket;
    g.position.addScaledVector(d,weight);
  }
  for(const g of Object.values(groups)){
    const {idle,max}=g.profile;
    g.load/=g.power;
    g.command/=g.power;
    g.wet/=g.power;
    g.bucket/=g.power;
    g.position.divideScalar(g.power);
    const free=1-g.wet,rev=Math.sqrt(g.command);
    g.rpm=idle+(max-idle)*Math.min(1.13,rev*(1+.21*free)+.13*(g.command-g.load));
    g.level=clamp(Math.sqrt(g.power),.36,1.65);
    g.churn=g.command*g.wet*(1+2*free);
  }
  return groups;
}
