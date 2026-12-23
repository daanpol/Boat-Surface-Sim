// What the instruments on board measure. The powertrain knows rpm, load, boost
// and turbine speeds, the hull its attitude. Oil, coolant, fuel and the
// electrical system have no physics behind them: they are plausible first
// order models, for display only. Nothing here feeds back into the trial.
import {Quaternion,Vector3} from 'three';

const {abs,exp,hypot,max,min,pow,round,sign,sin,PI}=Math;
const clamp=(x,lo=0,hi=1)=>max(lo,min(hi,x));
const mix=(a,b,t)=>a+(b-a)*t;
const deg=180/PI;
// Share of the way to a target covered in dt by a lag of tau seconds.
export const lag=(dt,tau)=>1-exp(-max(0,dt)/tau);

// One engine type per boat. Sources: design/boats/<id>.md, section G. Pressures
// in bar, temperatures in Celsius, flow in litres per hour per engine at rated
// power. boost: [at idle, at full load, seconds of lag].
const base={idle:700,max:6000,oil:[1.5,4.3],oilT:98,coolT:76,boost:null,fuelP:3.8,flow:120,
  tank:300,volts:14.1,egt:[290,690],egtLag:2.2,hours:212,oilWarn:.7,coolWarn:98};
const engines={
  aster:    {idle:600,max:3500,oil:[2.2,4.8],oilT:96,coolT:83,boost:[.05,2.1,.9],fuelP:3.4,flow:78,tank:840,volts:28.1,egt:[160,470],hours:643},
  warpath:  {idle:920,max:5950,oil:[1.9,4.9],oilT:108,coolT:66,boost:[-.52,.56,.09],fuelP:.48,flow:345,tank:1100,egt:[380,820],hours:187},
  b24:      {idle:620,max:5000,oil:[1.6,4.1],oilT:101,coolT:72,flow:105,tank:180,hours:96},
  aquarama: {idle:665,max:4450,oil:[1.4,3.7],oilT:92,coolT:74,fuelP:.3,flow:98,tank:480,volts:13.9,hours:1318},
  sport:    {idle:700,max:5900,oil:[1.5,4.0],oilT:88,coolT:63,fuelP:3,flow:41,tank:110,hours:74},
  pwc:      {idle:1750,max:8250,oil:[1.8,4.6],oilT:104,coolT:82,boost:[-.3,1.05,.16],fuelP:4,flow:93,tank:70,volts:14.3,hours:38},
  offshore: {idle:700,max:6800,oil:[1.8,4.8],oilT:106,coolT:71,fuelP:4,flow:270,tank:950,hours:41},
  cat:      {idle:690,max:6400,oil:[1.7,4.5],oilT:94,coolT:65,fuelP:4.4,flow:148,tank:640,hours:20},
  unlimited:{idle:7300,max:15700,oil:[2.4,5.2],oilT:112,coolT:0,fuelP:42,flow:950,tank:189,volts:27.6,egt:[470,845],egtLag:1.1,hours:61,turbine:true},
  f1:       {idle:1150,max:9800,oil:[0,0],oilT:0,coolT:57,fuelP:3,flow:120,tank:120,volts:13.6,egt:[430,662],egtLag:1.4,hours:7,twoStroke:true}
};
export const engineProfile=id=>({...base,...(Object.hasOwn(engines,id)?engines[id]:{})});

// Stationary values for one engine. rev and load are fractions of rated speed
// and torque, throttle is the opening of the butterfly (or fuel rack).
export function steadyState(p,rev,load,throttle){
  const work=clamp(load)*clamp(rev,0,1.1);
  return {
    // Main gallery: pump flow rises with speed until the relief valve opens.
    // The curve is nearly flat above half speed and falls off below idle.
    oil:clamp(rev/.05)*mix(p.oil[0],p.oil[1],pow(clamp((rev-.1)/.55),.62)),
    oilT:p.oilT?p.oilT-27+34*work:0,
    coolT:p.coolT?p.coolT+13*work*work:0,
    // Manifold pressure follows the butterfly first and the speed second.
    boost:p.boost?mix(p.boost[0],p.boost[1],clamp(.35*throttle+.65*throttle*clamp(rev*1.05))):-.62+.6*pow(clamp(throttle),.6),
    flow:p.flow*(rev<=0?0:.035+.09*rev+.875*work),
    egt:mix(p.egt[0],p.egt[1],p.twoStroke?clamp(.25*rev+.8*work):clamp(.12*rev+.88*pow(work,.8))),
    // Gas producer of a turbine. The free power turbine turns the propeller.
    n1:p.turbine&&rev>0?55+46*pow(clamp(throttle),.55):0,
    n2:p.turbine?100*rev:0
  };
}

export class EngineSignals{
  constructor(profile,side=0){
    this.profile=profile;this.side=side;
    this.rpm=this.rev=this.load=this.throttle=0;
    this.oil=this.oilT=this.coolT=this.boost=this.fuelP=this.flow=this.egt=this.n1=this.n2=0;
    this.trim=this.limiter=0;this.volts=profile.volts;this.hours=profile.hours+side*1.4;this.on=false;
    this.settled=false;
  }
  // Rpm and load come from the powertrain, and with them whatever else it
  // knows: rated speed, manifold pressure, exhaust temperature, spool speeds.
  // Missing values fall back to the stationary curves above. A small steady
  // difference keeps the needles of twin engines from lying on each other.
  step(dt,{rpm,load,throttle,trim=0,on=true,rated,map,egt,n1,n2,limiter=0}){
    const p=this.profile,odd=1+.012*(this.side?-1:1);
    this.on=on;this.trim=trim;this.limiter=on?limiter:0;
    this.rpm=rpm;
    this.rev=this.rpm/(rated||p.max);this.load=on?load:0;this.throttle=on?abs(throttle):0;
    const goal=steadyState(p,this.rev,this.load,this.throttle);
    // Trials begin with engines at working temperature.
    const k=this.settled?tau=>lag(dt,tau):()=>1;
    this.settled=true;
    this.oilT+=(goal.oilT*odd-this.oilT)*k(48);
    this.coolT+=(goal.coolT*odd-this.coolT)*k(21);
    this.oil+=(goal.oil*odd*clamp(1.32-.0032*this.oilT,.8,1.15)-this.oil)*k(.16);
    this.boost=map===undefined?this.boost+(goal.boost*(goal.boost>0?odd:1)-this.boost)*k(p.boost?.[2]??.12):map-1;
    this.flow+=(goal.flow-this.flow)*k(.35);
    this.egt=egt===undefined?this.egt+(goal.egt*odd-this.egt)*k(p.egtLag):egt*odd;
    // The gas producer spools up in about a second and runs down slowly.
    this.n1=n1===undefined?this.n1+(goal.n1-this.n1)*k(goal.n1>this.n1?.85:2.1):n1;
    this.n2=n2===undefined?this.n2+(goal.n2-this.n2)*k(.2):n2;
    this.fuelP+=(on?p.fuelP*odd*(1-.06*this.load)-this.fuelP:-this.fuelP)*k(.4);
    this.volts+=((on?p.volts*(.965+.035*clamp(this.rev*3)):p.volts*.89)-this.volts)*k(.7);
    if(on)this.hours+=dt/3600;
  }
  get lowOil(){return this.on&&this.profile.oil[1]>0&&this.oil<this.profile.oilWarn}
  get hot(){return this.coolT>this.profile.coolWarn}
}

const forward=new Vector3(),side=new Vector3(),up=new Vector3();
// Heading clockwise from north, heel positive to starboard, pitch positive bow
// up. Same definitions as the trial readings.
export function attitude(q,out){
  forward.set(0,0,-1).applyQuaternion(q);side.set(1,0,0).applyQuaternion(q);up.set(0,1,0).applyQuaternion(q);
  out.heading=(Math.atan2(forward.x,-forward.z)*deg+360)%360;
  out.pitch=Math.asin(clamp(forward.y,-1,1))*deg;
  out.heel=Math.atan2(-side.y,up.y)*deg;
  return out;
}

// How hard the boat shakes a panel, 0..1: engine order vibration plus slams.
export function shakeLevel(rev,load,impact){
  return clamp(.10*clamp(rev)+.16*clamp(rev)*clamp(load)+.9*impact);
}

const upright=new Quaternion();
const courseOrigin={keys:[24.55,-81.80],como:[45.985,9.26],hydro:[47.585,-122.27],f1:[28.05,-82.0],jam:[28.05,-82.02]};
const metresPerDegree=111320;

// The one record every gauge, lamp and screen reads. Numbers only, updated in
// place, so a drawn frame allocates nothing.
export class HelmSignals{
  constructor(id,count=1){
    this.id=id;this.profile=engineProfile(id);
    this.engines=Array.from({length:max(1,count)},(_,i)=>new EngineSignals(this.profile,i));
    this.port=this.engines[0];this.starboard=this.engines[this.engines.length>1?1:0];
    this.reset();
  }
  reset(){
    this.time=0;this.since=0;
    for(const key of ['knots','maxKnots','cog','heading','pitch','heel','turn','steer','throttle','trim','flap',
      'depth','fuelUsed','trip','gLat','gLong','impact','shake','night','x','z','hour','sum','average'])this[key]=0;
    this.depth=Infinity;this.fuel=.74;this.gear='N';this.volts=this.profile.volts;this.flow=0;
    this.lap=0;this.laps=0;this.raceTime=0;this.delta=null;this.lastLap=null;this.bestLap=null;this.gateRange=0;this.gateBearing=0;this.racing=false;
    this.origin=courseOrigin.keys;
    for(const e of this.engines)e.settled=false;
  }
  get kmh(){return this.knots*1.852}
  get mph(){return this.knots*1.150779}
  get litres(){return this.fuel*this.profile.tank}
  // Remaining running time at the present flow, in hours.
  get endurance(){return this.litres/max(1,this.flow)}
  get lat(){return this.origin[0]-this.z/metresPerDegree}
  get lon(){return this.origin[1]+this.x/(metresPerDegree*Math.cos(this.origin[0]/deg))}
  // Lamps and electronic dashes run a self test when the key turns.
  get check(){return this.since<1.7}
  get sweep(){return this.since<1.5?sin(PI*clamp(this.since/1.5)):0}

  // engineOf(i) returns the inputs of EngineSignals.step for one engine.
  step(dt,{body,input,env,depth=Infinity,trial=null,engineOf}){
    attitude(body?.q??upright,this);
    const v=body.v,stats=body.stats??{};
    this.time+=dt;this.since+=dt;
    this.knots=hypot(v.x,v.z)*1.94384449;
    this.maxKnots=max(this.maxKnots,this.knots);
    if(this.knots>1)this.cog=(Math.atan2(v.x,-v.z)*deg+360)%360;else this.cog=this.heading;
    this.trip+=this.knots*dt/3600;
    this.sum+=dt;if(this.sum>0)this.average=this.trip*3600/this.sum;
    this.turn=-(body.omega?.y??0)*deg;
    this.x=body.pos?.x??0;this.z=body.pos?.z??0;
    this.gLat+=((body.neck?.loads?.pilot_right_g??0)-this.gLat)*lag(dt,.12);
    this.gLong+=((body.neck?.loads?.pilot_forward_g??0)-this.gLong)*lag(dt,.12);
    this.steer=input.steer??0;this.throttle=input.throttle??0;this.trim=input.trim??0;this.flap=input.flap??0;
    this.gear=abs(this.throttle)<.015?'N':this.throttle>0?'F':'R';
    this.depth=depth;
    this.hour=env.hour??12;this.night=nightLevel(this.hour);
    this.flow=0;
    this.engines.forEach((e,i)=>{e.step(dt,engineOf(i));this.flow+=e.flow});
    this.fuelUsed+=this.flow*dt/3600;
    this.fuel=max(0,this.fuel-this.flow*dt/3600/this.profile.tank);
    this.volts=this.engines.reduce((a,e)=>max(a,e.volts),0);
    const weight=9.81*max(1,body.mass??1);
    const hit=clamp((max(stats.bowImpactN??0,.38*(stats.slamming??0))/weight-.05)/1.2);
    this.impact=max(hit,this.impact*(1-lag(dt,.16)));
    this.shake=shakeLevel(this.port.rev,this.port.load,this.impact);
    this.race(trial);
  }
  race(trial){
    this.racing=!!trial?.course?.laps;
    if(!trial){this.gateRange=0;return}
    this.origin=courseOrigin[trial.course.id]??courseOrigin.keys;
    this.laps=trial.course.laps;this.raceTime=trial.time;this.delta=trial.delta;
    const splits=trial.splits??[];
    this.lap=min(this.laps,splits.length+1);
    if(splits.length){
      const n=splits.length;
      this.lastLap=splits[n-1]-(splits[n-2]??0);
      this.bestLap=splits.reduce((best,t,i)=>min(best,t-(splits[i-1]??0)),Infinity);
    }else this.lastLap=this.bestLap=null;
    const g=trial.target;
    if(g){
      const dx=g.x-this.x,dz=g.z-this.z;
      this.gateRange=hypot(dx,dz);this.gateBearing=(Math.atan2(dx,-dz)*deg+360)%360;
    }else this.gateRange=0;
  }
}

export const nightLevel=hour=>{
  const t=clamp((abs(hour-12)-5)/1.65);
  return t*t*(3-2*t);
};

// Units printed on real dials. A gauge names its unit in the model.
const F=c=>c*1.8+32;
const units={
  psi:x=>x*14.5038,bar:x=>x,kpa:x=>x*100,inhg:x=>x*29.53,
  f:F,c:x=>x,k:x=>x+273.15,
  v:x=>x,rpm:x=>x,'x1000':x=>x/1000,'x100':x=>x/100,'rpm x1000':x=>x/1000,'x1000 rpm':x=>x/1000,'x1000rpm':x=>x/1000,'rpmx1000':x=>x/1000,
  '%':x=>x,percent:x=>x,deg:x=>x,'°':x=>x,m:x=>x,ft:x=>x*3.28084,h:x=>x,hours:x=>x,
  kn:x=>x,kt:x=>x,knots:x=>x,mph:x=>x*1.150779,'km/h':x=>x*1.852,kmh:x=>x*1.852,'mph x10':x=>x*.1150779,'mphx10':x=>x*.1150779
};
// Vacuum is printed in inches of mercury and boost in psi on one dial.
units['inhg/psi']=x=>x<0?x*29.53:x*14.5038;
// Accept the spellings that builders used for the same quantity.
const names={
  oil:'oil',oil_pressure:'oil',oilpress:'oil',oil_temp:'oilT',oiltemp:'oilT',oil_t:'oilT',
  water:'coolT',water_temp:'coolT',watertemp:'coolT',coolant:'coolT',fuel:'fuel',fuel_press:'fuelP',fuelpress:'fuelP',fuel_pressure:'fuelP',
  water_press:'waterP',water_pressure:'waterP',volts:'volts',volt:'volts',ammeter:'amps',amps:'amps',boost:'boost',vacuum:'boost',vacuum_boost:'boost',
  rpm:'rpm',tach:'rpm',trim:'trim',tabs:'tabs',egt:'egt',n1:'n1',n2:'n2',hours:'hours',load:'load',flow:'flow',
  speed_kn:'knots',speed_mph:'knots',speed_kmh:'knots',speed:'knots',heel:'heel',pitch:'pitch',heading:'heading',depth:'depth'
};
const own=new Set(['oil','oilT','coolT','fuelP','waterP','volts','amps','boost','rpm','trim','egt','n1','n2','hours','load','flow']);
const fixedUnit={speed_kn:'kn',speed_mph:'mph',speed_kmh:'km/h'};

// Returns a function (signals) => number in the dial's own unit, or null for a
// name that no model supplies, so that an unknown dial rests at its stop.
export function reading(signal,end='',unit=''){
  const key=Object.hasOwn(names,signal)?names[signal]:null;
  if(!key)return null;
  const convert=units[String(unit||fixedUnit[signal]||'').trim().toLowerCase()]??(x=>x);
  const pick=end==='S'?s=>s.starboard:s=>s.port;
  // Raw water pressure rises with the square of pump speed, 1.4 bar at rated.
  if(key==='waterP')return s=>convert(.12+1.3*pick(s).rev**2);
  if(key==='amps')return s=>convert(pick(s).on?6+14*exp(-pick(s).rev*3)+7*s.night:-9);
  if(key==='load')return s=>100*pick(s).load;
  if(key==='trim')return s=>convert(end?pick(s).trim:s.trim);
  if(key==='tabs')return s=>convert(0);
  if(key==='volts'&&!end)return s=>convert(s.volts);
  // A fuel gauge is a fraction. Litres and gallons are printed on some dials.
  if(key==='fuel')return /^l(itres?)?$/i.test(unit)?s=>s.litres:/gal/i.test(unit)?s=>s.litres*.264172:unit==='%'?s=>100*s.fuel:s=>s.fuel;
  if(own.has(key))return s=>convert(pick(s)[key]);
  return s=>convert(Number.isFinite(s[key])?s[key]:0);
}

// Warning lamps. Each returns true while the lamp should glow.
export const lampRules={
  oil:s=>s.check||s.engines.some(e=>e.lowOil),water:s=>s.check||s.engines.some(e=>e.hot),
  volts:s=>s.check||s.volts<s.profile.volts*.93,charge:s=>s.check||s.volts<s.profile.volts*.93,
  fuel:s=>s.check||s.fuel<.1,check:s=>s.check,start:s=>s.port.on,pump:s=>s.port.on&&s.id!=='f1'||s.check,
  bilge:s=>s.check,fire:s=>s.check,guardian:s=>s.check||s.engines.some(e=>e.hot||e.lowOil),
  eps:s=>s.port.on,yellow:s=>s.check,egt:s=>s.check||s.port.egt>s.profile.egt[1]*1.03,
  n2:s=>s.check||s.port.n2>110,nav:s=>s.night>.2,anchor:()=>false,cabin:s=>s.night>.5,
  port:s=>s.night>.2,starboard:s=>s.night>.2,white:s=>s.night>.2
};
export function lampState(signal,s){
  const shift=/^shift_?(\d+)$/.exec(signal);
  if(shift)return shiftLights(s.port.rev,10,s.check)>=+shift[1];
  return Object.hasOwn(lampRules,signal)?lampRules[signal](s):false;
}
// Number of lit shift lamps. They fill from 78 to 99 percent of rated speed.
export function shiftLights(rev,count=10,check=false){
  return check?count:round(count*clamp((rev-.78)/.21));
}
export const gearSign=throttle=>abs(throttle)<.015?0:sign(throttle);
