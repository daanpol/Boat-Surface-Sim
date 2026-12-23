import {seaState} from './wave-settings.js';
// Offline camera-relative marine audio. The standalone file embeds field
// recordings and combines them with generated engine and weather layers.
import {Listener} from './listener.js';
import {playbackBuffer} from './engine-samples.js';
import {engineProfile,engineMixer,clipDefaults,decodeRecording} from './engine-voices.js';
import { Vector3, MathUtils } from 'three';
const { clamp } = MathUtils;
const unit = x => clamp(x, 0, 1);
const TAU = 2 * Math.PI;
const rate = 16000;
const referenceRPM = 2400;

// Estimate engine speed from throttle, coupling and load. A dry propeller
// or intake lets the engine flare. Group like drives to bound CPU use.
export function driveMix(drives, input, boat) {
  const groups = {};
  for (let i=0; i<drives.items.length; ++i) {
    const d = drives.items[i], t = drives.telemetry[i], type = d.type;
    const profile=engineProfile(type,boat);
    const rated=d.hp??t?.ratedHp;
    if (!d.enabled || !profile || !((d.hp??d.thrust)>0)) continue;
    const transverse = type==='electric' && Math.abs(Math.sin(d.heading*Math.PI/180)) >= Math.SQRT1_2-1e-12;
    const command = unit(Math.abs((transverse ? input.lateral : input.throttle) || 0));
    if (type==='electric' && !command) continue;
    const wet = unit(t?.immersion ?? 1);
    // Bucket redirects the discharge, so a jet at zero *net* thrust can
    // still have full pump load. Keep this separate from reverse thrust.
    const bucket = type==='jet' ? unit(t?.bucket || 0) : 0;
    // High-speed propeller thrust falls as the advance velocity rises.
    // Shaft power avoids interpreting that fall as an unloaded engine.
    const loaded=rated>0 && Number.isFinite(t?.shaftWatts);
    const load=loaded ? unit(t.shaftWatts/(745.6998715822702*rated))*wet :
      type==='jet' ? command*wet : unit(Math.abs(t?.thrust || 0)/Math.max(1,d.thrust??t?.bollardN??1));
    const weight = Math.sqrt(rated>0 ? rated/(type==='electric'?8:300) :
      d.thrust/(type==='electric' ? 2200 : 14000));
    const g = groups[type] ??= { profile,count:0, power:0, load:0, wet:0, command:0, bucket:0, position:new Vector3() };
    g.count++;
    g.power += weight;
    g.command += weight * command;
    g.load += weight * load;
    g.wet += weight * wet;
    g.bucket += weight * bucket;
    g.position.addScaledVector(d, weight);
  }
  for (const g of Object.values(groups)) {
    const {idle,max}=g.profile;
    g.load /= g.power;
    g.command /= g.power;
    g.wet /= g.power;
    g.bucket /= g.power;
    g.position.divideScalar(g.power);
    const free = 1 - g.wet, rev = Math.sqrt(g.command);
    g.rpm = idle + (max-idle) * Math.min(1.13, rev*(1 + .21*free) + .13*(g.command-g.load));
    g.level = clamp(Math.sqrt(g.power), .36, 1.65);
    g.churn = g.command*g.wet*(1+2*free);
  }
  return groups;
}

export function impactLevel(body) {
  const {bowImpactN=0, bowImpactPower=0, slamming=0} = body.stats;
  const weight = 9.81*Math.max(1,body.mass);
  // Express bow power as an equivalent force at 8 m/s entry speed.
  const severity = (Math.max(bowImpactN, .38*slamming) + bowImpactPower/8)/weight;
  return Math.sqrt(unit((severity-.035)/1.35));
}

// Fixed seed makes the signal independent of render frame rate and never
// consumes the simulation's RNG. Loops close on complete crank revolutions.
function sources(ctx) {
  let seed = 0x3c6ef372;
  const noise = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/2147483648)-1;
  function stereo(seconds, fill) {
    const b = ctx.createBuffer(2, seconds*rate, rate);
    for (let c=0; c<2; ++c) {
      const x = b.getChannelData(c);
      fill(x,c);
      let sum=0, energy=0;
      for (let i=0;i<x.length;++i) {sum+=x[i];energy+=x[i]*x[i];}
      const mean=sum/x.length, normalize=1/Math.sqrt(energy/x.length-mean*mean);
      for (let i=0;i<x.length;++i) x[i]=(x[i]-mean)*normalize;
    }
    return b;
  }
  const pulse=new Float32Array(.02*rate), rasp=new Float32Array(pulse.length);
  for (let j=0; j<pulse.length; j++) {
    const a=TAU*j/rate, e=Math.exp(-j*240/rate);
    pulse[j]=e*(Math.sin(a*108)+.46*Math.sin(a*242)+.25*Math.sin(a*387));
    rasp[j]=.87*e*e;
  }
  function combustion(x, bank) {
    // Unequal port/starboard manifold paths, pressure variation and timing
    // jitter. Each ignition excites a short exhaust pulse and an intake rasp.
    const interval = 2*rate*60/referenceRPM/bank.length;
    for (let k=0; k<x.length/interval; ++k) {
      const pressure = bank[k%bank.length]*(1+.19*noise());
      const start = Math.round(k*interval + rate*(.00021*noise() + (pressure<.8 ? .0005 : 0)));
      for (let j=0; j<pulse.length; j++) {
        x[(x.length+start+j)%x.length] += pressure*(pulse[j]+rasp[j]*noise());
      }
    }
  }
  function rotor(x, jet) {
    // Blade passage and motor orders with slight, smooth phase modulation.
    const period=rate*60/referenceRPM;
    const wave=new Float32Array(period), breath=new Float32Array(period);
    for (let i=0; i<period; i++) {
      const a=TAU*i/period;
      const blade = Math.sin(5*a)+.24*Math.sin(10*a)+.1*Math.sin(15*a);
      wave[i]=jet ? .21*blade+.08*Math.sin(13*a) : .56*Math.sin(2*a)+.3*Math.sin(4*a)+.24*blade;
      breath[i]=jet ? .65+.24*blade : .28*(1+.4*blade);
    }
    let offset=period;
    for (let start=0; start<x.length; start+=period) {
      const t=TAU*(start+period)/x.length;
      const next=period*(1+.028*Math.sin(7*t)+.01*Math.sin(31*t));
      for (let i=0; i<period; i++) {
        const k=Math.round(i+offset+(next-offset)*i/period)%period;
        x[start+i]+=wave[k]+breath[k]*noise();
      }
      offset=next;
    }
  }
  function turbine(x){
    // Broadband inlet noise, gear whine, shaft tone and compressor
    // harmonics. All periodic terms close on the same three-second loop.
    let low=0;
    for(let i=0;i<x.length;i++){
      const a=TAU*i/rate,flutter=.27*Math.sin(a*7)+.09*Math.sin(a*19);
      const n=noise();
      low+=.35*(n-low);
      x[i]=.53*low+.27*(n-low)+.14*Math.sin(262*a+flutter)+.11*Math.sin(524*a)
           +.127*Math.sin(1715*a+flutter)+.044*Math.sin(3430*a+2*flutter);
    }
  }
  const sea = stereo(7,x=>{
    // Approximate pink noise. Prime the filters with the end of the loop.
    for (let i=0; i<x.length; i++) x[i]=noise();
    let a=0,b=0,c=0;
    for (let i=-1800; i<x.length; i++) {
      const n=x[(x.length+i)%x.length];
      a=.996*a+.065*n; b=.96*b+.2*n; c=.62*c+.65*n;
      if (i>=0) x[i]=a+b+c+.45*n;
    }
  });
  // A short broadband tick followed by the rising, damped resonance of
  // an entrained bubble. Vary size and onset independently in each ear.
  function rainfall(x) {
    for (let k=0;k<88*x.length/rate;k++) {
      const start=Math.floor(.5*(noise()+1)*x.length);
      const size=.5+.5*noise(), strength=.22+.78*size*size;
      const freq=4600-3160*size, decay=370+freq*.092;
      for (let j=0;j<rate*.014;j++) {
        const t=j/rate;
        const tick=noise()*Math.exp(-1200*t);
        const ring=Math.sin(TAU*freq*t*(1+4.5*t))*Math.exp(-decay*t);
        x[(start+j)%x.length]+=strength*(tick+.57*ring);
      }
    }
  }
  return {
    sea,
    stern:stereo(3,x=>combustion(x,[1,.56,.67,1,.61,.96,1,.57])),
    jet:stereo(3,x=>{combustion(x,[1,.75,.9,.72,.95,.8]);rotor(x,true)}),
    pump:stereo(3,x=>rotor(x,true)),
    turbine:stereo(3,turbine),
    electric:stereo(3,x=>rotor(x,false)),
    rain:stereo(5,rainfall)
  };
}

function fade(param, value, now) {
  const old=param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(old,now);
  param.linearRampToValueAtTime(value,now+.045);
}

function channel(ctx, dest) {
  const bus = ctx.createGain();
  bus.gain.value=0;
  bus.connect(dest);
  let previous=0;
  return {bus, level(value) {
    if (value!==previous) fade(bus.gain, previous=value, ctx.currentTime);
  }};
}

// Independent noise read heads and filter bands make diffuse ambience.
// Everything runs on the audio thread, including the RPM slew and envelopes.
function layer(ctx, buffer, dest, kind='lowpass', offset=0, speed=1, attack=.051) {
  const source=ctx.createBufferSource(), tone=ctx.createBiquadFilter(), amp=ctx.createGain();
  const pan=ctx.createStereoPanner?.();
  source.buffer=buffer; source.loop=true;
  source.playbackRate.value=speed;
  amp.gain.value=0;
  tone.type=kind;
  tone.Q.value=kind==='bandpass' ? .68 : 0;
  source.connect(tone).connect(amp);
  if (pan) amp.connect(pan).connect(dest);
  else amp.connect(dest);
  source.start(0,offset);
  let audible=false;
  const update=(gain, hz, balance=0, pitch=speed, slew=.08)=>{
    const now=ctx.currentTime;
    if (!gain) {
      if (audible) fade(amp.gain,0,now);
      audible=false;
      return;
    }
    if (!audible) {
      amp.gain.cancelScheduledValues(now);
      tone.frequency.setValueAtTime(hz,now);
      source.playbackRate.setValueAtTime(pitch,now);
      audible=true;
    }
    amp.gain.setTargetAtTime(gain,now,attack);
    tone.frequency.setTargetAtTime(hz,now,.08);
    source.playbackRate.setTargetAtTime(pitch,now,slew);
    if (pan) pan.pan.setTargetAtTime(balance,now,.065);
  };
  update.dispose=()=>{
    update(0);
    source.onended=()=>{source.disconnect();tone.disconnect();amp.disconnect();pan?.disconnect();};
    source.stop(ctx.currentTime+.06);
  };
  return update;
}

function mixer(ctx) {
  const filter=ctx.createBiquadFilter(), rumble=ctx.createBiquadFilter(), limiter=ctx.createWaveShaper();
  filter.type='lowpass'; filter.Q.value=0;
  rumble.type='highpass'; rumble.frequency.value=25; rumble.Q.value=-3;
  // Soft knee and hard peak bound even when a slam coincides with full power.
  limiter.curve=Float32Array.from({length:2049},(_,i)=>.96*Math.tanh((i-1024)/960));
  const master=channel(ctx,limiter);
  limiter.connect(ctx.destination);
  filter.connect(rumble).connect(master.bus);
  // Rotor and airflow live at the camera. The distant boat and the
  // weather have their own propagation filters before the depth filter.
  const air=channel(ctx,filter), heli=channel(ctx,filter);
  const external=ctx.createBiquadFilter(), hull=ctx.createBiquadFilter();
  external.type=hull.type='lowpass';
  external.Q.value=0;
  hull.frequency.value=245;
  hull.Q.value=3;
  external.connect(filter);
  const direct=channel(ctx,external), structure=channel(ctx,filter), reflections=channel(ctx,external);
  const engines=channel(ctx,direct.bus), water=channel(ctx,external);
  engines.bus.connect(hull).connect(structure.bus);
  const early=ctx.createDelay(.05);
  early.delayTime.value=.014;
  engines.bus.connect(early).connect(reflections.bus);
  const field=name=>playbackBuffer(ctx,[decodeRecording(name)],18000);
  const b=sources(ctx);
  return {
    master,engines,water,filter,air,heli,external,direct,structure,reflections,
    cabin:layer(ctx,field('cabin'),heli.bus,'lowpass',0,1.14,.135),
    blades:layer(ctx,field('blades'),heli.bus,'lowpass',.72,1,.115),
    rotorWash:layer(ctx,b.sea,heli.bus,'bandpass',1.31,.84,.16),
    airRush:layer(ctx,b.sea,air.bus,'bandpass',3.3,.77,.1),
    buffet:layer(ctx,b.sea,air.bus,'bandpass',.87,.63,.084),
    slipstream:layer(ctx,b.sea,air.bus,'bandpass',6.3,1.26,.1),
    motors:engineMixer(ctx,b,(buffer,offset=0)=>layer(ctx,buffer,engines.bus,'lowpass',offset)),
    prop:layer(ctx,b.sea,engines.bus,'bandpass',.5,.87),
    wash:layer(ctx,b.sea,water.bus,'bandpass',2,1.1),
    swell:layer(ctx,b.sea,water.bus,'bandpass',4.2,.96),
    hiss:layer(ctx,b.sea,water.bus,'bandpass',5.1,1.17),
    drops:layer(ctx,b.rain,water.bus,'lowpass',0,1,.085),
    downpour:layer(ctx,b.sea,water.bus,'bandpass',.18,1.24,.11),
    thunder:layer(ctx,b.sea,water.bus,'bandpass',3.65,.53,.012),
    peal:layer(ctx,b.sea,water.bus,'bandpass',1.73,.79,.006),
    spray:layer(ctx,b.sea,water.bus,'bandpass',5.8,1.04),
    crack:layer(ctx,b.sea,water.bus,'bandpass',1.8,.91,.013),
    thud:layer(ctx,b.sea,water.bus,'bandpass',2.8,.68,.005)
  };
}

function sourceAt(point,body,eye,right) {
  point.sub(body.cg).applyQuaternion(body.q).add(body.pos).sub(eye);
  const distance=point.length();
  return {pan:clamp(1.45*point.dot(right)/Math.max(3,distance),-.92,.92),
    gain:1/Math.sqrt(1+(distance/16)**2)};
}

function localSound(m,scene,env,submerged,now){
  const {airspeed,exposure,cross,bank,heli}=scene;
  m.air.level(submerged?0:unit(env.windVolume??env.waterVolume??.65));
  m.heli.level(submerged||!heli?0:unit(env.heliVolume??.75));
  const wind=1-Math.exp(-airspeed/23);
  const gust=1+.14*Math.sin(1.72*now)+.11*Math.sin(.49*now)+.065*Math.sin(4.7*now);
  const pressure=exposure*wind*gust;
  const flutter=1+.28*Math.sin(now*6.8+Math.sin(now*2.35))+.18*Math.sin(now*15.3);
  m.buffet(.44*pressure*wind*flutter,59+76*wind,cross*.44,.57+.17*wind);
  m.airRush(.39*pressure,195+495*wind,cross*.54,.64+.29*wind);
  m.slipstream(.255*pressure*wind,1740+1970*wind,cross*.7,.94+.37*wind);
  if(!heli)return;
  // The governor holds rotor speed nearly constant while blade loading
  // changes with manoeuvres. Neither is coupled to the throttle of the boat.
  const lift=.48*Math.abs(bank)+.45*wind+.07*Math.sin(now*1.17);
  const govern=1+.009*Math.sin(now*1.63)-.014*lift;
  m.cabin(.173+.061*lift,1900+360*lift,-.12+bank*.09,1.14*govern,.41);
  m.blades(.129+.095*lift,3750+1780*lift,.16+.13*bank,govern,.39);
  m.rotorWash(.126+.16*lift,355+265*lift,bank*.31,.8+.04*lift);
}

export class MarineSound {
  constructor() {
    this.listener=new Listener();
    this.reset();
    this.visibility=()=>{ if (document.hidden) this.mix?.master.level(0); };
  }
  get state() {
    if (this.failed || !(globalThis.AudioContext || globalThis.webkitAudioContext)) return 'unavailable';
    return this.ctx?.state ?? 'locked';
  }
  unlock() {
    if (this.state==='unavailable') return;
    try {
      if (!this.ctx) {
        this.ctx=new (globalThis.AudioContext || globalThis.webkitAudioContext)();
        this.mix=mixer(this.ctx);
        globalThis.document?.addEventListener('visibilitychange',this.visibility);
      }
      if (this.ctx.state!=='running') this.ctx.resume().catch(()=>{});
    } catch {
      this.failed=true;
      this.dispose();
    }
  }
  dispose() {
    globalThis.document?.removeEventListener('visibilitychange',this.visibility);
    this.ctx?.close().catch(()=>{});
    this.ctx=this.mix=null;
  }
  reset() {
    this.mix?.master.level(0);
    this.peak=this.hit=this.splash=0;
    this.listener.reset();
  }
  // Capture short peaks between draws, including at accelerated trial rates.
  capture(body) {
    this.peak=Math.max(this.peak,impactLevel(body));
  }
  sampleDefaults(boat) {
    return clipDefaults(boat,this.boat===boat?this.primaryType:undefined);
  }
  update({body,boat,drives,sea,env,camera,pilot,dt,paused,driveSpray={}}) {
    this.boat=boat;
    this.primaryType=drives.items.find(d=>d.enabled&&d.type!=='electric'&&engineProfile(d.type,boat))?.type;
    const m=this.mix;
    if (!m || paused || globalThis.document?.hidden || env.volume===0) {
      if (m) this.reset();
      this.peak=0;
      return;
    }
    const now=this.ctx.currentTime;
    m.master.level(unit(env.volume??.55));
    m.engines.level(unit(env.engineVolume??.8));
    const eye=camera.position, right=new Vector3(1,0,0).applyQuaternion(camera.quaternion);
    const depth=sea.uniforms.eyeDepth.value, submerged=depth>0;
    const scene=this.listener.sample({body,boat,pilot,camera,sea,env},right);
    const {helm,doppler,near}=scene;
    m.water.level(unit(env.waterVolume??.75)*scene.water);
    m.direct.level(scene.direct);
    m.structure.level(scene.structure);
    m.reflections.level(scene.structure*.27);
    m.external.frequency.setTargetAtTime(scene.cutoff,now,.057);
    m.filter.frequency.setTargetAtTime(submerged?520/(1+.08*depth):18000,now,.05);
    localSound(m,scene,env,submerged,now);

    const groups=driveMix(drives,pilot.input,boat);
    m.motors.prune(groups);
    let churn=0, heading=0, bucket=0;
    for (const [type,g] of Object.entries(groups)) {
      const {gain,pan}=sourceAt(g.position,body,eye,right);
      m.motors.play(type,boat,g,gain,pan,doppler);
      const wake=gain*g.level*g.churn;
      churn+=wake; heading+=wake*pan; bucket+=wake*g.bucket;
    }
    const aft=heading/Math.max(.001,churn);
    m.prop(Math.min(.27,churn*(submerged?.24:.165)),310+580*unit(churn),aft);

    const s=body.stats, time=sea.time;
    const motion=Math.hypot(s.surge||0,1.6*(s.sway||0));
    const flow=s.wetted>0 ? unit(motion/16)**.7 : 0;
    const swell=unit(seaState(env).wave/2.5);
    const heave=.86+.19*Math.sin(TAU*time/Math.max(1,env.period??4)+.8)+.09*Math.sin(time*2.7);
    m.swell((.035+.13*swell)*heave,175+270*swell);
    m.wash(near*flow*.23*heave,295+810*flow);
    m.hiss((.008+.058*swell)*heave+near*flow*.075,2400+1400*flow);
    // Close impacts stand out in drizzle. The sum of more distant impacts
    // forms a continuous hiss at high rainfall. Both follow camera depth.
    const rain=Math.sqrt(unit((env.rain??0)/100));
    m.drops(.058*Math.sqrt(rain)*(helm?1.26:1),5400-1550*rain,0,1.08-.23*rain);
    m.downpour(.22*rain,3200-1250*rain);
    // The weather model accounts for sound travel time. A hard onset has
    // more high-frequency energy than the tail of the rolling pressure wave.
    const thunder=unit(sea.weather?.thunder??0);
    m.thunder(.68*thunder,66+39*thunder);
    m.peal(.32*thunder*thunder,204+686*thunder);
    const plume=.14*(driveSpray.sternIntensity||0)+.26*(driveSpray.jetIntensity||0);
    m.spray(near*plume*(pilot.mode===9?1.32:1)+.15*bucket,1700+1750*(driveSpray.intensity||0),aft);

    this.capture(body);
    this.hit=Math.max(this.peak,this.hit*Math.exp(-dt/.094));
    this.splash=Math.max(this.peak,this.splash*Math.exp(-dt/.46));
    this.peak=0;
    const bow=sourceAt(new Vector3(0,0,-.36*boat.length),body,eye,right);
    m.thud((1.05+1.36*scene.structure)*bow.gain*this.hit,clamp(98*(8500/body.mass)**.18,62,185),bow.pan);
    m.crack(.5*bow.gain*this.splash,770+1920*this.hit,bow.pan);
  }
}
