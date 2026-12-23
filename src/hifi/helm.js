// The living helm: wheel, levers, pedals, needles, lamps, compass and screens
// follow the trial. The parts come from the helm model by name, the numbers
// from signals.js. Close and far cockpit share every pivot by name.
import {CanvasTexture,Euler,MathUtils,Quaternion,SRGBColorSpace,LinearMipmapLinearFilter,Vector3} from 'three';
import {powertrain} from '../powertrain.js';
import {HelmSignals,lampState,reading} from './signals.js';
import {CompassCard,Needle,follow} from './needle.js';
import {createScreen} from './screens/index.js';
import {Chart,chartData} from './chart.js';
import {onLand} from '../courses.js';
import {nearHelm} from './lod.js';
import {Wetness,airOver,sprayOnBoard} from './wetness.js';

const {clamp,degToRad}=MathUtils;
const X=new Vector3(1,0,0),Y=new Vector3(0,1,0),Z=new Vector3(0,0,1);
const turn=new Quaternion(),eyeLocal=new Vector3(),tilt=new Euler();
const raceWheels=new Set(['unlimited','f1']);

// Everything with one name moves together, whichever cockpit is on show.
class Pivots{
  constructor(nodes,axis){
    this.nodes=nodes??[];this.axis=axis;
    this.rest=this.nodes.map(n=>n.quaternion.clone());this.at=this.nodes.map(n=>n.position.clone());
  }
  turn(angle){this.nodes.forEach((n,i)=>n.quaternion.copy(this.rest[i]).multiply(turn.setFromAxisAngle(this.axis,angle)))}
  slide(distance){this.nodes.forEach((n,i)=>{n.position.copy(this.at[i]);n.translateOnAxis(this.axis,distance)})}
}

const charts=new Map();
function chartOf(trial,sea){
  const course=trial?.course,key=course?.id??'';
  if(!charts.has(key)){
    charts.clear();
    const depthAt=sea?.bedHeight?(x,z)=>sea.bedHeight(x,z):undefined;
    charts.set(key,new Chart(chartData({course,depthAt,onLand:course?(x,z)=>onLand(course,x,z):undefined})));
  }
  return charts.get(key);
}
function depthUnder(body,sea){
  if(!sea?.bedHeight)return Infinity;
  const bed=sea.bedHeight(body.pos.x,body.pos.z);
  return Number.isFinite(bed)?Math.max(0,-bed):Infinity;
}

export class HelmRig{
  // nodes: Map(name -> nodes) of both cockpits. near and far: their roots.
  // lamps: [{signal,material,day,night}]. screens: [{page,px,id,side,material}].
  constructor(id,group,{nodes,near,far,station,lamps=[],screens=[],weather,shelter,flow,eye}){
    Object.assign(this,{id,group,nodes,station,weather,shelter,flow,lamps,screens,close:near,distant:far});
    this.wetness=new Wetness();
    this.eye=eye.slice();
    const list=name=>nodes.get(name)??[],travelOf=name=>station?.levers?.find(l=>l.name===name)?.travel;
    const pivots=(name,axis=X)=>new Pivots(list(name),axis);
    this.wheels=pivots('Steering',station?.wheel?.type==='bar'?Y:Z);
    this.wheel=list('Steering')[0]??null;
    this.lock=station?.wheel?.turns??(raceWheels.has(id)?1.39:id==='pwc'?.52:3.85);
    this.levers=['Throttle','Throttle_P','Throttle_S'].filter(n=>nodes.has(n)).map(n=>
      ({pivots:pivots(n),travel:list(n)[0].userData.travel??travelOf(n)??travelOf('Throttle')??.76}));
    this.lever=list('Throttle')[0]??list('Throttle_P')[0]??null;
    this.shifts=['Shift','Shift_P','Shift_S'].filter(n=>nodes.has(n)).map(n=>({pivots:pivots(n),travel:list(n)[0].userData.travel??.34}));
    this.pedals={throttle:pivots('Pedal_throttle'),down:pivots('Pedal_down'),up:pivots('Pedal_up')};
    this.trims=['P','S'].map(end=>pivots('TrimIndicator_'+end,Y));
    this.grips={L:list('grip_L'),R:list('grip_R')};
    this.knobs=list('knob');this.feet={L:list('foot_L'),R:list('foot_R')};
    this.gauges=this.findGauges();
    this.cards=[...nodes].filter(([name])=>/^compass(_|$)/.test(name)).flatMap(([,found])=>found.map(n=>{
      const node=n.children.find(c=>c.name==='card')??n;
      return {node,card:new CompassCard(),rest:node.quaternion.clone()};
    }));
    this.engine={};
    this.wheelAngle=this.leverAngle=this.shiftAngle=0;
    this.time=-1;
    this.signals=this.state=new HelmSignals(id,1);
    this.show(false);
  }
  findGauges(){
    const gauges=[];
    for(const [name,found] of this.nodes){
      const match=/^gauge_(.+?)(?:_([PS]))?$/.exec(name);
      if(!match)continue;
      const scale=found[0].userData,lively=/speed|n1|n2/.test(match[1]);
      gauges.push({name,scale,read:reading(match[1],match[2]??'',scale.unit),
        needle:new Needle(scale,{frequency:lively?1.5:2.1,damping:lively?.62:.8,seed:gauges.length}),
        hands:found.map(n=>n.children.find(c=>c.name==='needle')).filter(Boolean)});
    }
    return gauges;
  }
  // The close cockpit shows when the eye is at the helm. Call this with the
  // final camera of a frame, before anything is drawn.
  view(camera){
    if(!this.close)return;
    this.group.worldToLocal(eyeLocal.setFromMatrixPosition(camera.matrixWorld));
    this.show(nearHelm(Math.hypot(eyeLocal.x-this.eye[0],eyeLocal.y-this.eye[1],eyeLocal.z-this.eye[2]),this.near));
  }
  show(near){
    this.near=near&&!!this.close;
    if(this.close)this.close.visible=this.near||!this.distant;
    if(this.distant)this.distant.visible=!this.near;
  }
  reset(){
    this.signals.reset();this.wetness.reset();
    for(const g of this.gauges)g.needle.reset();
    for(const c of this.cards)c.card.reset();
  }
  // time is simulated seconds. A pause leaves every part where it is.
  update(body,input,drives,boat,env,time,helm,{sea,trial}={}){
    const {engines}=powertrain(drives);
    if(this.signals.engines.length!==Math.max(1,engines.length))this.signals=this.state=new HelmSignals(this.id,engines.length);
    let dt=time-this.time;
    if(this.time<0||dt<0||dt>2){this.reset();dt=0}
    this.time=time;
    const s=this.signals;
    s.step(dt,{body,input,env,trial,depth:depthUnder(body,sea),engineOf:i=>this.readEngine(engines[i],input)});
    this.controls(dt,input);
    this.dials(dt,s);
    this.weather.value.z=s.night;
    this.soak(dt,s,body,env);
    for(const lamp of this.lamps)lamp.material.emissiveIntensity=lampState(lamp.signal,s)?lamp.day+(lamp.night-lamp.day)*s.night:0;
    if(this.near)this.paintScreens(s,sea,trial);
  }
  // Rain and spray on board. The materials read two small vectors.
  soak(dt,s,body,env){
    const w=this.wetness,speed=s.knots*.5144,air=airOver(body.v.x,body.v.z,env.wind??0,env.windDirection??env.direction??0);
    w.step(dt,{rain:(env.rain??0)/100,air,sun:1-s.night,spray:sprayOnBoard({impact:s.impact,speed,wave:env.wave??0,headwind:air-speed})});
    this.weather.value.x=w.film;this.weather.value.y=w.beads;
    this.shelter.value.set(.7*w.film,.3*w.beads,s.night,0);
    this.flow.value.set(w.run,w.streak,this.near?1:0,w.slide<0?-1:1);
  }
  // Everything the powertrain knows about one engine, in the terms of signals.js.
  readEngine(engine,input){
    const out=this.engine;
    if(!engine){Object.assign(out,{on:false,rpm:0,load:0,throttle:0,trim:0,rated:0,map:undefined,egt:undefined,n1:undefined,n2:undefined,limiter:0});return out}
    const {item,spec}=engine;
    out.on=item.enabled&&engine.running;out.rpm=engine.rpm;out.rated=spec.rated;out.load=engine.load;out.throttle=engine.throttle;
    out.trim=(item.trim||0)+input.trim;out.map=engine.map;out.egt=engine.egt;out.limiter=engine.limiter;
    out.n1=engine.n1;out.n2=engine.n2;
    return out;
  }
  controls(dt,input){
    this.wheelAngle=follow(this.wheelAngle,-this.lock*input.steer,dt);
    this.wheels.turn(this.wheelAngle);
    // A boat with separate shifters opens its throttles the same way ahead and
    // astern. A single lever does both.
    const open=this.shifts.length?Math.abs(input.throttle):input.throttle;
    for(const {pivots,travel} of this.levers)pivots.turn(-travel*open);
    this.leverAngle=-(this.levers[0]?.travel??.76)*open;
    const gear=Math.abs(input.throttle)<.015?0:Math.sign(input.throttle);
    this.shiftAngle=follow(this.shiftAngle,-gear,dt,5);
    for(const {pivots,travel} of this.shifts)pivots.turn(this.shiftAngle*travel);
    this.pedals.throttle.turn(-.3*Math.max(0,input.throttle));
    // The two canard pedals move against each other.
    const flap=clamp((input.flap??0)/15,-1,1);
    this.pedals.down.turn(flap<0?.25*flap:.1*flap);
    this.pedals.up.turn(flap>0?-.25*flap:-.1*flap);
    for(const t of this.trims)t.slide((t.nodes[0]?.userData.travel??.066)*clamp(input.trim/20,-1,1));
  }
  dials(dt,s){
    for(const g of this.gauges){
      const angle=g.needle.step(dt,g.read?g.read(s):g.scale.min??0,s.shake);
      for(const hand of g.hands)hand.quaternion.setFromAxisAngle(Z,-angle);
    }
    if(!this.cards.length)return;
    // The bowl swings with the apparent vertical that the crew feels.
    const pitch=-degToRad(s.pitch)-.6*Math.atan(clamp(s.gLong,-1,1)),roll=degToRad(s.heel)-.6*Math.atan(clamp(s.gLat,-1,1));
    for(const {node,card,rest} of this.cards){
      card.step(dt,degToRad(s.heading),pitch,roll);
      node.quaternion.copy(rest).multiply(turn.setFromEuler(tilt.set(card.pitch,card.card,card.roll,'XZY')));
    }
  }
  // Each display keeps its own rate, and an upload happens only after a change.
  paintScreens(s,sea,trial){
    const now=performance.now()/1000,view=this.screenView??={};
    view.night=s.night;view.now=now;
    for(const screen of this.screens){
      if(now<(screen.due??0))continue;
      const device=screen.device??=openScreen(screen);
      screen.due=now+1/device.hz;
      view.chart=chartOf(trial,sea);
      if(device.draw(s,view))screen.texture.needsUpdate=true;
      // Displays dim themselves in the dark.
      screen.material.emissiveIntensity=screen.level*(1-.72*s.night);
    }
  }
  dispose(){for(const {device,texture} of this.screens){device?.dispose();texture?.dispose()}}
}

function openScreen(screen){
  const device=createScreen(screen.page,{px:screen.px,id:screen.id,side:screen.side});
  const texture=screen.texture=new CanvasTexture(device.canvas);
  texture.colorSpace=SRGBColorSpace;texture.minFilter=LinearMipmapLinearFilter;texture.anisotropy=8;
  texture.flipY=false;
  screen.material.emissiveMap=texture;screen.material.emissive.setRGB(1,1,1);screen.material.needsUpdate=true;
  return device;
}
