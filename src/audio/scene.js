import {MathUtils,Quaternion,Vector3} from 'three';
import {slots,parts} from './slots.js';
import {seaState} from '../wave-settings.js';
import {Listener} from './listener.js';
const {clamp,lerp,smoothstep}=MathUtils;
const unit=x=>clamp(x,0,1);

// Sound pressure level to the unit of the audio thread: 1 = 120 dB SPL.
export const spl=db=>10**((db-120)/20);

// Corner in Hz above which air takes more than 3 dB over a distance. Loss in
// dB per metre from ISO 9613-1 at 20 degrees C and 70 percent humidity.
const losses=[[125,.0004],[250,.0011],[500,.0028],[1000,.005],[2000,.009],[4000,.0229],[8000,.0766],[16000,.26]];
export function airCorner(metres){
  const x=3/Math.max(1,metres);
  if(x>=.26)return 20000;
  let i=1;
  while(i<losses.length-1&&losses[i][1]<x)i++;
  const [a,p]=losses[i-1],[b,q]=losses[i];
  return a*(b/a)**(Math.log(x/p)/Math.log(q/p));
}

// Loudness of the wind at a bare ear in dB SPL over the air speed in m/s:
// about 77 at 10, 102 at 28, 114 at 45 m/s. It grows with the sixth power.
export const windLevel=v=>v>.5?20+57*Math.log10(v):0;

// Water running along a hull, dB SPL at 1 m from the spray root.
export const rushLevel=v=>v>.3?62+44*Math.log10(v/4):0;

// Exhausts and jets are loud behind them and dull in front of them.
export function aim(cosine,front=.4,dull=1500){
  const u=.5+.5*cosine;
  return {gain:lerp(front,1,u),cut:dull*(20000/dull)**u};
}

// Mirror image in the water: strength and extra way for heights in metres.
export function mirror(distance,source,ear,wave){
  const hs=Math.max(.05,source),he=Math.max(.05,ear);
  const flat=Math.sqrt(Math.max(.01,distance*distance-(he-hs)**2));
  const extra=Math.hypot(flat,he+hs)-Math.hypot(flat,he-hs);
  // A rough sea scatters the image. Grazing rays see it smooth.
  const graze=(he+hs)/Math.max(1,distance);
  return {gain:.92*Math.exp(-6*wave*graze),extra};
}

// Volumes are saved with the project. Their defaults give the balance that
// the mix was made for, so a slider at its default has gain 1.
const normal={volume:.55,engineVolume:.8,waterVolume:.75,windVolume:.65,heliVolume:.75,uiVolume:.6};
const fader=(env,key)=>unit(env[key]??normal[key])/normal[key];
export const cueVolume=env=>fader(env,'uiVolume')*fader(env,'volume');
export function volumes(env){
  const water=fader(env,'waterVolume');
  return {master:fader(env,'volume'),engines:fader(env,'engineVolume'),water,blow:water,
    wind:fader(env,'windVolume'),heli:fader(env,'heliVolume'),places:water};
}

const joined=(...hz)=>1/Math.sqrt(hz.reduce((s,f)=>s+1/(f*f),0));
const local=new Vector3(),world=new Vector3(),axis=new Vector3(),spin=new Vector3(),inverse=new Quaternion();

// Builds one frame of numbers for the audio thread from the physics, the
// camera and the engines. Plain arithmetic, no audio objects.
export class Scene{
  constructor(){
    this.values=new Float32Array(slots.count*slots.width);
    this.far=new Float64Array(slots.count).fill(-1);
    this.listener=new Listener();
    this.reset();
  }
  reset(){this.listener.reset();this.far.fill(-1);this.wetMean=0;this.wetLast=0;this.gush=0;this.scale=1;this.rough=0;this.clock=0;this.lastCut=-9}

  // A sound at a point of the hull or of the world, on its way to the ear.
  put(slot,point,{gain,cut=20000,aimed,front,dull,onHull=true,height,room=0,loss=1,still=false,moves,broad=1}){
    const {ear,body,env}=this,o=slot*slots.width,v=this.values;
    if(!(gain>1e-7)){v[o]=0;v[o+6]=cut;return}
    const p=world.copy(point);
    if(onHull)p.sub(body.cg).applyQuaternion(body.q).add(body.pos);
    const above=p.y;
    p.sub(this.eye);
    const near=Math.max(.05,p.length());
    p.divideScalar(near);
    // The sound that arrives now left the boat a moment ago, when it was at
    // another place. That makes the approach shorter and the leaving longer.
    const pace=onHull?body.v.dot(p):moves?moves.dot(p):0,real=near*343/clamp(343+pace,120,600);
    // The ear of a camera that keeps company is held at a steady distance.
    // Only real motion may bend the pitch.
    const last=this.far[slot],dt=this.real;
    let d=real,speed=0;
    if(last>=0&&dt>0&&!this.cut){
      const top=ear.physical?190:still?0:5;
      speed=clamp((real-last)/dt,-top*this.scale,top*this.scale);
      if(!ear.physical){
        d=last+speed*dt;
        if(Math.abs(real-d)>Math.max(3,.35*real)){d=real;speed=0}
      }
    }
    this.far[slot]=d;
    let g=gain*loss/Math.max(.7,near),hz=joined(cut,airCorner(near));
    if(aimed){
      axis.fromArray(aimed).normalize();
      if(onHull)axis.applyQuaternion(body.q);
      const a=aim(-axis.dot(p),front,dull);
      g*=a.gain;hz=joined(hz,a.cut);
    }
    // The outer ear dulls what comes from behind.
    const z=p.dot(ear.back),side=ear.under?.24:1;
    hz*=1-.3*Math.max(0,z);
    v[o]=g;v[o+1]=d;v[o+2]=speed;
    v[o+3]=p.dot(ear.right)*side;v[o+4]=p.dot(ear.up);v[o+5]=z;
    v[o+6]=clamp(hz,120,20000);
    if(ear.inside||ear.under){v[o+7]=0;v[o+8]=0}
    else{
      const m=mirror(near,(height??above)-this.surface,this.eye.y-this.surface,this.sea);
      v[o+7]=m.gain*broad;v[o+8]=m.extra;
    }
    v[o+9]=room;
  }

  // s: what the application knows. real: seconds since the last frame,
  // rate: speed of the trial, 1 is real time.
  frame(s,at){
    const {body,boat,env,sea,camera,pilot,real=1/60,rate=1}=s;
    const l=this.listener.sample(s);
    this.ear={...l,right:this.listener.right,up:this.listener.up,back:this.listener.back};
    this.eye=camera.position;this.body=body;this.env=env;this.real=real;
    const scaled=rate!==this.scale;
    this.scale=rate;this.cut=l.cut||scaled;this.clock+=real;
    const state=seaState(env),Hs=this.sea=state.wave||0,wind=env.wind??0;
    this.surface=0;
    const values=this.values;
    for(let i=0;i<slots.count;i++)values[i*slots.width]=0;
    const stats=body.stats,L=boat.length,B=boat.beam;
    const U=Math.hypot(stats.surge||0,1.4*(stats.sway||0));
    const wet=stats.wetted||0;
    // Wetness against the running mean of this boat. It drops to nothing in
    // the air and jumps when the bow goes into the next wave.
    const k=1-Math.exp(-real*rate/1.6);
    this.wetMean+=(wet-this.wetMean)*(this.wetMean?k*(wet>0?1:.15):1);
    const share=wet/Math.max(.05,this.wetMean),flow=wet>0?Math.min(1.5,Math.sqrt(share)):0;
    const rise=Math.max(0,(share-this.wetLast)/Math.max(1e-3,real*rate));
    this.wetLast=share;
    this.gush=Math.max(this.gush*Math.exp(-real*rate/.16),unit(rise/9));
    this.rough=Math.max(this.rough*Math.exp(-real*rate/.55),unit((s.blow??0)*.8));
    const moving=smoothstep(U,.25,1.2);

    const frame={at,on:1,cut:this.cut?1:0,c:(l.under?1480:343)*rate,emitters:values,volume:volumes(env),
      range:env.soundRange==='night'?.4:1,helmet:l.helmet,lid:20000,mounts:[0,0,0,0],echoSend:0,echo:{},room:0,events:s.events??[]};
    this.engines(frame,s,l);
    this.waters(frame,s,l,{U,flow,L,B,Hs,wind,state,moving});
    this.airs(frame,s,l,{U,wind});
    this.others(frame,s,l,{Hs,wind});
    if(l.under){
      // Only what the water itself carries. The air above is far away.
      frame.lid=2600/(1+.06*l.depth);frame.helmet=0;
    }
    return frame;
  }

  engines(frame,{powertrain,boat,body},l){
    const {helm}=l,deck=boat.height*.8;
    const outboard=e=>e.item?.type==='mercury';
    (powertrain?.engines??[]).slice(0,4).forEach((e,i)=>{
      if(!e.running&&!(e.rpm>30))return;
      const base=i*parts.length,{exhaust,intake,block,prop}=e.places;
      const centre=list=>list.at.reduce((v,p)=>v.add(new Vector3(...p)),local.set(0,0,0)).divideScalar(list.at.length);
      const cowl=outboard(e)?{loss:.4,cut:3600}:{loss:10**(-helm.cover[0]*.8/20),cut:helm.cover[1]*1.7};
      const way=(list,extra)=>{
        const p=centre(list).clone();
        let loss=1,cut=extra.cut??20000,room=0;
        if(l.under){loss=extra.water??.03;cut=3000}
        else if(l.inside){
          // The deck edge stands between a low outlet and the crew.
          if(p.y<deck&&!extra.sealed){loss*=.55;cut=joined(cut,3200)}
          if(l.shell==='canopy'){loss*=.15;cut=joined(cut,1500)}
          else if(l.shell==='screen')cut=joined(cut,12000);
          room=l.room;
        }
        return {point:p,loss,cut,room,aimed:extra.aimed,front:extra.front,dull:extra.dull};
      };
      const send=(part,w)=>this.put(base+parts.indexOf(part),w.point,{...w,gain:1});
      send('exhaust',way(exhaust,{aimed:exhaust.axis,front:.42,dull:1700,water:exhaust.wet?.5:.03}));
      send('intake',way(intake,{aimed:intake.axis,front:.6,dull:4000,sealed:!outboard(e),...(outboard(e)?{}:{cut:helm.cover[1]*3.2})}));
      const inner=l.inside&&!outboard(e)?{loss:10**(-helm.cover[0]/20),cut:helm.cover[1]}:cowl;
      const m=way(block,{cut:inner.cut,sealed:true,water:.12});m.loss*=inner.loss;send('mech',m);
      const w=way(prop,{cut:l.under?9000:2400,water:3,sealed:true});if(!l.under)w.loss*=.35;send('prop',w);
      frame.mounts[i]=.16*l.solid*(l.inside?1:0);
    });
    frame.room=l.inside?1:0;
  }

  waters(frame,{powertrain,body,boat,drives},l,{U,flow,L,B,Hs,wind,state,moving}){
    const stats=body.stats,rate=this.scale;
    const front=stats.forwardContactZ??-.42*L,keel=(boat.designDraft??.3)*.8,gush=this.gush;
    // What the deck and the shell leave of the sound of the water.
    let loss=1,cut=20000,room=0;
    if(l.under){loss=.5;cut=5000}
    else if(l.shell==='canopy'){loss=.13;cut=1700;room=.8}
    else if(l.shell==='screen'){loss=.45;cut=4200;room=.25}
    else if(l.shell==='bare'){loss=.7;cut=8000;room=.08}
    // A short hull wets and throws less.
    const rush=spl(rushLevel(U))*Math.min(1.15,(L/9)**.6)*flow*(1+.7*gush)*moving;
    const sharp=smoothstep(U,5,13);
    const side=.43*B,mid=lerp(front,.5*L,.4),out={loss,cut,room};
    // Spray is a wide source, its image in the water is a blur.
    out.broad=.35;
    this.put(slots.bow,local.set(0,keel,front+.06*L),{gain:1,...out});
    this.put(slots.chineP,local.set(-side,keel,mid),{gain:1,...out});
    this.put(slots.chineS,local.set(side,keel,mid),{gain:1,...out});
    // Close to the point of the last blow, so a landing comes from there.
    const [bx=0,bz=front]=this.blowAt??[];
    this.put(slots.blow,local.set(bx,keel,bz),{gain:1,loss:l.inside?loss*(l.shell==='canopy'?1.2:.8):l.under?.6:1,cut:l.inside?cut*1.4:20000,room});
    let watts=0,vent=0,plume=0,turn=0;
    for(const e of powertrain?.engines??[]){
      watts+=Math.max(0,e.power)*e.wet;
      vent+=(1-e.wet)*e.throttle*Math.sqrt(Math.max(0,e.power,.15*(e.spec.watts??0))/3e5);
      const throwing={arneson:1,jet:.95,mercury:.55,stern:.55,shaft:.12}[e.item?.type]??.4;
      plume+=throwing*unit(Math.sqrt(Math.max(0,e.power)/3e5))*e.wet;
      turn=Math.max(turn,unit(Math.abs(e.propRpm)/700));
    }
    const boil=turn*spl(80+14*Math.log10(1+watts/15000));
    this.put(slots.stern,local.set(0,.1,.5*L+.7+.03*U),{gain:1,...out,cut:Math.min(cut,l.inside?2600:20000)});
    this.put(slots.wake,local.set(0,-.1,.5*L+3+.4*U),{gain:l.inside?0:1,...out});
    const rest=1-smoothstep(U,.8,4.5),calm=.55+.45*unit(Hs/.3);
    const inside=l.inside?1:0,chop=clamp(.035+.008*wind**1.25,.02,.32);
    const coming=U+1.2;
    const swamped=l.under?0:1;
    frame.water={
      rush:rush*sharp,bow:rush*(1-.7*sharp)*(1+.8*gush),hiss:spl(rushLevel(U)-8)*smoothstep(U,7,24)*flow*(1+1.1*gush),
      churn:boil,plume:plume*spl(98)*smoothstep(U,4,18),wake:spl(rushLevel(U)-9)*moving*Math.min(1,this.wetMean?1:0),
      vent:spl(103)*vent,gulp:clamp(12+U*.45,10,34)/20,
      lap:rest*calm*spl(55+17*Math.log10(1+Hs/.08)),lapPitch:clamp(1.12-.022*L,.78,1.1),
      skin:inside*l.solid*spl(rushLevel(U)-(l.shell==='canopy'?21:l.helm.planks?24:29))*flow*(1+.9*gush)*moving,skinPitch:clamp(.82+.011*U,.8,1.35)*(l.helm.planks?1.25:1),
      sea:l.shell==='canopy'?0:swamped*spl(44+20*Math.log10(1+3*Hs)+.9*wind),seaHz:clamp(380+260*Hs,350,1100),swellRate:clamp(4/(state.period||4),.4,2),
      under:l.under?spl(88)+.4*rush:0,
      // A camera that keeps company hangs over the wake, foam on both sides.
      bed:l.place==='follow'&&!l.under?spl(rushLevel(U)-15)*moving/Math.max(1,.12*this.eye.y+.5):0,
      flutter:.55+.5*unit(U/25),pitch:clamp(.84+.0075*U,.84,1.2),bright:clamp(2600+260*U,2600,15000),
      sprayHz:clamp(2900+48*U,2900,5200),boilHz:clamp(170+190*unit(watts/5e5)+3*U,150,480)
    };
    frame.hull={
      inside:inside*l.solid+(l.place==='deck'?.22:0),feel:inside*l.solid,
      chop:swamped*spl(57+37*Math.log10(Math.max(1,U)/5)+110*chop)*flow*smoothstep(U,2.5,9),chopIn:.8,
      chopRate:clamp(coming/(.55+5*chop),4,42),chopHz:clamp(780+26*U,800,2100),
      up:body.neck?.loads?.pilot_up_g??1,shake:unit(this.rough+.12*smoothstep(U,8,40)*(1+4*chop)+(l.helm.planks?.05*smoothstep(U,1.5,6)*(1+5*chop):0)),rattle:inside*(l.shell==='canopy'?2.4:1),spill:!l.inside
    };
    frame.wetness=flow;
  }

  airs(frame,{boat,env,powertrain},l,{wind}){
    const free=l.airspeed,calm=l.inside&&l.helm.calm;
    // A screen that shields the whole seat keeps the air still at low speed.
    const v=free*l.exposure*(calm?smoothstep(free,.75*calm,1.7*calm):1);
    const canopy=l.shell==='canopy',helmet=l.helmet;
    // Inside a canopy the stream is heard through the shell.
    const level=canopy?windLevel(free)-25:windLevel(v)-(helmet?5:0)-(l.place==='follow'?7:0);
    const on=l.under?0:spl(level)*(level>0?1:0);
    const u=canopy?free*.3:v,behind=l.shell==='screen';
    const rails=[];
    const add=(mm,db,side)=>{const x=canopy?0:l.airspeed*(behind?.8:1);rails.push([clamp(.2*x/(mm*.001),40,7000),x>6&&!l.under?spl(windLevel(x)-db)*smoothstep(x,7,15):0,side])};
    if(l.inside||l.place==='deck'){
      add(behind?26:34,behind?31:35,-.3);
      add(boat.fleetId==='pwc'?14:5.5,38,.35);
      if(behind)add(3.4,43,.1);
    }
    while(rails.length<3)rails.push([400,0,0]);
    frame.wind={
      gain:on,side:l.cross*(canopy?.15:behind?.6:1),
      hz:canopy?210+1.6*free:clamp(95+9.2*u,110,900)*(helmet?.72:1),
      rush:canopy?.12:.5*smoothstep(u,7,24)*(helmet?.45:1),soft:.85*(1-smoothstep(u,7,22)),hiss:canopy?.01:(.035+.13*smoothstep(u,12,42))*(helmet?.25:1),
      pitch:clamp(.72+.0085*u,.72,1.3),beat:canopy?.12:behind?.62:.36,beatHz:clamp(.2*free/(behind?.42:.3),2.5,26),
      cloth:canopy||l.under||!l.inside?0:on*.3*smoothstep(u,6,20)*(helmet?.5:1),flapHz:clamp(5+.5*u,5,26),clothPitch:clamp(.9+.011*u,.9,1.5),
      cut:canopy?900:helmet?5200:behind?9500:16000,rails
    };
  }

  // The camera helicopter. Without a simulated one the camera of view 11 is
  // the cabin, and its bank and speed stand in for the state of the aircraft.
  flying(frame,s,l){
    const h=s.helicopter,aboard=l.place==='heli'&&h?.aboard!==false;
    const main={blades:3,rpm:394,...h?.main},tail={blades:2,rpm:2086,...h?.tail};
    const bank=Math.abs(h?.bank??l.bank*.35),speed=h?.airspeed??l.airspeed,climb=h?.climb??0;
    const thrust=h?.thrust??1/Math.max(.5,Math.cos(bank)),load=unit(.45+.5*(thrust-.6));
    // Blades meet their own wake in a descent, in a hard turn and in a pull
    // up. In a fast dash the advancing blade adds its own crack.
    const slap=unit(-climb/4.5)*smoothstep(speed,8,24)*(1-smoothstep(speed,52,75))+.9*unit((thrust-1.06)/.45)+.35*unit(bank/.6)+.5*smoothstep(speed,52,72);
    const near=aboard&&!l.under?1:0;
    frame.heli={inside:near,outside:0,blades:main.blades,bladeHz:main.blades*main.rpm/60,tailHz:tail.blades*tail.rpm/60,
      load,slap:.10+.95*slap,whine:.85+.45*(h?.torque??load),turn:this.scale**.7};
    if(!h?.pos||near||!(main.rpm>5))return;
    const at=h.pos,to=local.copy(this.eye).sub(at),d=Math.max(1,to.length());
    // Slap goes forward and down, the tail rotor and the exhaust to the back.
    // The rotor turns clockwise from above, its advancing blade is on the left.
    const ahead=h.forward?to.dot(h.forward)/d:0,below=-to.y/d;
    const left=h.forward&&h.up?axis.crossVectors(h.up,h.forward).dot(to)/d:0;
    frame.heli.outside=1;frame.heli.slap*=.45+.75*unit(.3+.6*ahead+.3*below+.3*left);
    const loss=(l.under?.004:1)*(l.shell==='canopy'?.13:l.inside?.75:1),cut=l.shell==='canopy'?1500:20000,room=l.room*.6;
    this.put(slots.rotor,at,{gain:spl(125)*(.6+.55*load),onHull:false,moves:h.vel,height:at.y,loss,cut,room});
    this.put(slots.turbine,at,{gain:spl(125)*(1-.35*ahead),onHull:false,moves:h.vel,height:at.y,loss,cut,room});
  }

  others(frame,s,l,{Hs,wind}){
    const {env,sea}=s,rain=unit((env.rain??0)/100),wet=Math.sqrt(rain);
    this.flying(frame,s,l);
    const roof=l.shell==='canopy',near=l.inside||l.place==='deck';
    frame.weather={
      shell:rain?spl(roof?62+24*wet:near?48+22*wet:20+20*wet):0,sea:rain?spl((l.under?58:50)+24*wet)*(roof?.25:1):0,
      thunder:spl(98)*unit(sea.weather?.thunder??0)*(roof?.5:1),
      drops:rain?clamp(240*rain,3,55):0,dropGain:rain?spl(near?64:52):0,dropHz:roof?950:l.under?1500:2300,
      pitch:roof?.86:1.05,cut:roof?2600:l.under?1800:16000
    };
    frame.places={frogs:0,peepers:0,cicada:0,crowd:0,cut:roof?900:12000,...s.beds};
    if(roof)for(const k of ['frogs','peepers','cicada','crowd'])frame.places[k]*=.12;
    for(const c of s.calls??[])this.put(slots[c.slot],world.set(c.x,c.y,c.z).clone(),{gain:c.gain??1,onHull:false,height:c.y,loss:roof?.12:1,cut:roof?900:20000,front:c.front,aimed:c.aimed});
    if(s.echo&&!l.under){frame.echo=s.echo;frame.echoSend=l.shell==='canopy'?.05:l.inside?.5:1}
  }
}
