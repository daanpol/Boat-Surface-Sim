// Camera-relative marine audio. All sources are synthesized locally, with no
// downloads, microphone, worklet or secure-origin requirement for the HTML build.
import { Vector3, MathUtils } from 'three';
const { clamp } = MathUtils;
const unit = x => clamp(x, 0, 1);
const TAU = 2 * Math.PI;
const rate = 16000;
const referenceRPM = 2400;
const rpm = { stern: [690, 5050], jet: [840, 5750], electric: [0, 3000] };

// The physics model specifies thrust, not an engine map. Estimate shaft
// speed from the propeller square law with an idle floor and a rev flare
// as the propeller or intake ventilates. Group like units to bound CPU use.
export function driveMix(drives, input) {
  const groups = {};
  for (let i=0; i<drives.items.length; ++i) {
    const d = drives.items[i], t = drives.telemetry[i], type = d.type;
    if (!d.enabled || !rpm[type] || !(d.thrust > 0)) continue;
    const transverse = type==='electric' && Math.abs(Math.sin(d.heading*Math.PI/180)) >= Math.SQRT1_2-1e-12;
    const command = unit(Math.abs((transverse ? input.lateral : input.throttle) || 0));
    if (type==='electric' && !command) continue;
    const wet = unit(t?.immersion ?? 1);
    // Bucket redirects the discharge, so a jet at zero *net* thrust can
    // still have full pump load. Keep this separate from reverse thrust.
    const bucket = type==='jet' ? unit(t?.bucket || 0) : 0;
    const load = type==='jet' ? command*wet : unit(Math.abs(t?.thrust || 0)/d.thrust);
    const weight = Math.sqrt(d.thrust/(type==='electric' ? 2200 : 14000));
    const g = groups[type] ??= { power:0, load:0, wet:0, command:0, bucket:0, position:new Vector3() };
    g.power += weight;
    g.command += weight * command;
    g.load += weight * load;
    g.wet += weight * wet;
    g.bucket += weight * bucket;
    g.position.addScaledVector(d, weight);
  }
  for (const [type,g] of Object.entries(groups)) {
    const [idle, max] = rpm[type];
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
  function combustion(x, jet) {
    // Unequal port/starboard manifold paths, pressure variation and timing
    // jitter. Each ignition excites a short exhaust pulse and an intake rasp.
    const bank = jet ? [1,.75,.9,.72,.95,.8] : [1,.56,.67,1,.61,.96,1,.57];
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
    stern:stereo(3,x=>combustion(x,false)),
    jet:stereo(3,x=>{combustion(x,true);rotor(x,true)}),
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
  return (gain, hz, balance=0, pitch=speed, slew=.08)=>{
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
  const engines=channel(ctx,filter), water=channel(ctx,filter);
  const b=sources(ctx);
  return {
    master,engines,water,filter,
    stern:layer(ctx,b.stern,engines.bus),
    jet:layer(ctx,b.jet,engines.bus),
    electric:layer(ctx,b.electric,engines.bus),
    prop:layer(ctx,b.sea,engines.bus,'bandpass',.5,.87),
    wash:layer(ctx,b.sea,water.bus,'bandpass',2,1.1),
    wind:layer(ctx,b.sea,water.bus,'bandpass',3.3,.77),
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

export class MarineSound {
  constructor() {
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
    this.lastShot=null;
    this.lastEye??=new Vector3();
  }
  // Capture short peaks between draws, including at accelerated trial rates.
  capture(body) {
    this.peak=Math.max(this.peak,impactLevel(body));
  }
  update({body,boat,drives,sea,env,camera,pilot,dt,paused,driveSpray={}}) {
    const m=this.mix;
    if (!m || paused || globalThis.document?.hidden || env.volume===0) {
      if (m) this.reset();
      this.peak=0;
      return;
    }
    const now=this.ctx.currentTime;
    m.master.level(unit(env.volume??.55));
    m.engines.level(unit(env.engineVolume??.8));
    m.water.level(unit(env.waterVolume??.75));
    const eye=camera.position, right=new Vector3(1,0,0).applyQuaternion(camera.quaternion);
    const depth=sea.uniforms.eyeDepth.value, submerged=depth>0;
    const helm=pilot.mode===3, flyby=pilot.mode===6;
    const range=eye.distanceTo(body.pos), near=1/Math.sqrt(1+(range/18)**2);
    m.filter.frequency.setTargetAtTime(submerged ? 520/(1+.08*depth) : (helm?5900:15600)*(.28+.72*near),now,.05);

    // Relative radial velocity, including the flyby station's dolly.
    // Never differentiate a camera cut or interpret orbit input as motion.
    let doppler=1;
    if (flyby && pilot.shot && pilot.shot===this.lastShot && sea.time>this.lastTime) {
      const relative=eye.clone().sub(this.lastEye).divideScalar(sea.time-this.lastTime).sub(body.v);
      const radial=relative.dot(eye.clone().sub(body.pos).normalize());
      const c=submerged?1480:343;
      doppler=c/(c+clamp(radial,-75,75));
    }
    this.lastShot=flyby?pilot.shot:null;
    this.lastEye.copy(eye); this.lastTime=sea.time;

    const groups=driveMix(drives,pilot.input);
    let churn=0, heading=0, bucket=0;
    for (const type of Object.keys(rpm)) {
      const g=groups[type];
      if (!g) {m[type](0); continue;}
      const {gain,pan}=sourceAt(g.position,body,eye,right);
      const electric=type==='electric';
      const power=electric ? .1*Math.sqrt(g.command) : .064+.074*g.command+.11*g.load;
      const cutoff=(type==='jet'?1050:520)+1500*g.load+580*g.command;
      m[type](gain*power*g.level,cutoff,pan,doppler*g.rpm/referenceRPM,electric?.085:.245);
      const wake=gain*g.level*g.churn;
      churn+=wake; heading+=wake*pan; bucket+=wake*g.bucket;
    }
    const aft=heading/Math.max(.001,churn);
    m.prop(Math.min(.27,churn*(submerged?.24:.165)),310+580*unit(churn),aft);

    const s=body.stats, time=sea.time;
    const motion=Math.hypot(s.surge||0,1.6*(s.sway||0));
    const flow=s.wetted>0 ? unit(motion/16)**.7 : 0;
    const wind=unit((flyby?env.wind:s.apparentWind??env.wind)/24);
    const swell=unit(env.wave/2.5);
    const heave=.86+.19*Math.sin(TAU*time/Math.max(1,env.period)+.8)+.09*Math.sin(time*2.7);
    const breeze=.86+.12*Math.sin(time*1.72)+.11*Math.sin(time*.49);
    m.wind(submerged?0:(.015+.25*wind)*breeze,110+480*wind);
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
    m.spray(near*plume+.15*bucket,1700+1750*(driveSpray.intensity||0),aft);

    this.capture(body);
    this.hit=Math.max(this.peak,this.hit*Math.exp(-dt/.094));
    this.splash=Math.max(this.peak,this.splash*Math.exp(-dt/.46));
    this.peak=0;
    const bow=sourceAt(new Vector3(0,0,-.36*boat.length),body,eye,right);
    m.thud(1.05*bow.gain*this.hit,clamp(98*(8500/body.mass)**.18,62,185),bow.pan);
    m.crack(.5*bow.gain*this.splash,770+1920*this.hit,bow.pan);
  }
}
