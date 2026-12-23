import {recordings} from './engine-recordings.js';
import {fieldRecordings} from './field-recordings.js';
import {combustionLoop,crankRPM,inductionLoop} from './engine-timbres.js';
import {playbackBuffer,sampleGains} from './engine-samples.js';

// These are sound design settings. Recorded anchor RPMs were estimated,
// and neither the propeller nor the engine is a dynamometer simulation.
// Real loops sit under independently pitched firing and impeller orders.
function voice(idle,max,bank,profile,colour,blend,anchors){
  return {idle,max,bank,profile,colour,blend,anchors};
}
const v8=(idle,max,colour,blend,low,high)=>
  voice(idle,max,'stern','motorboat',colour,blend,[['launch',low],['running',high]]);
const outboard=(idle,max,colour,blend,low,high,bank='stern')=>
  voice(idle,max,bank,'outboard',colour,blend,[['idle',low],['outboard',high]]);
const stock={
  stern:v8(690,5050,.92,.44,1810,4660),
  shaft:v8(650,4600,.78,.5,1790,4650),
  arneson:v8(850,5900,1.35,.61,1900,4750),
  mercury:outboard(640,6100,1.2,.36,1100,4750),
  jet:voice(840,5750,'jet','motorboat',1.31,.61,[['launch',1740],['running',4570]]),
  electric:voice(0,3000,'electric','electric',1,1,[])
};
const deepV=(idle,max,bank,colour,blend,high)=>voice(idle,max,bank,'V8 and motorboat',colour,blend,
  [['headers',870],['launch',2100],['running',high]]);
const modernOB=(idle,max,bank,colour,blend,mid,high)=>voice(idle,max,bank,'outboard',colour,blend,
  [['idle',990],['outboard',mid],['openWater',high]]);
const models={
  aster:['stern',voice(600,3500,'diesel6','large boat',.74,.69,[['diesel',940],['running',3300]])],
  warpath:['stern',deepV(920,5950,'bigBlock',1.33,.81,5140)],
  b24:['stern',deepV(790,5450,'sprint',1.49,.72,4750)],
  aquarama:['shaft',deepV(665,4450,'classic',.76,.66,4560)],
  offshore:['stern',deepV(760,6800,'racing8',1.43,.78,4730)],
  sport:['mercury',modernOB(720,5800,'four',.89,.57,3480,5580)],
  cat:['mercury',modernOB(690,6400,'v10',1.31,.69,3740,5840)],
  f1:['mercury',modernOB(1150,9800,'twoStroke',1.63,.8,4300,7860)],
  pwc:['jet',voice(1300,8100,'triple','two-stroke Sea-Doo',1.53,.81,[['ski',2310],['skiFast',5950]])],
  unlimited:['arneson',voice(7300,15700,'turbine','turbine',1.25,1,[])]
};
export function engineProfile(type,boat){
  const pair=models[boat?.isAster?'aster':boat?.fleetId];
  return (pair?.[0]===type||(boat?.fleetId==='offshore'&&type==='arneson'))?pair[1]:Object.hasOwn(stock,type)?stock[type]:null;
}

export function clipDefaults(boat,type){
  const profile=engineProfile(type??models[boat.fleetId]?.[0]??'stern',boat)??stock.stern;
  const {idle,max}=profile;
  const description=profile.anchors.length?
    'Built in · '+profile.profile+' recordings with synthesized engine harmonics. Tuned for this engine class.':
    'Built in · synthesized '+profile.profile+' sound.';
  return {description,rpm:[idle||500,Math.round((idle+max)/200)*100,max]};
}

// Each compact waveform has a short predictor warmup before its first
// sample. Decode to a normalised Web Audio buffer once per audio context.
const steps=[7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,
  80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,
  724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,
  4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,
  18500,20350,22385,24623,27086,29794,32767];
const change=[-1,-1,-1,-1,2,4,6,8];
export function decodeRecording(name){
  const raw=atob(recordings[name]??fieldRecordings[name]),data=new Float32Array(raw.length*2-256);
  let index=48,predictor=0;
  for(let i=0;i<raw.length*2;i++){
    const code=(raw.charCodeAt(i>>1)>>(4*(i&1)))&15,k=code&7;
    predictor+=(code&8?-1:1)*((steps[index]*(2*k+1))>>3);
    index=Math.max(0,Math.min(88,index+change[k]));
    if(i>=256)data[i-256]=predictor/32768;
  }
  return data;
}

const bound=(v,a,b)=>Math.max(a,Math.min(b,v));

// Keep one bank per drive family. Back-to-back replacement, project
// loads and drive removal all retire the old looping AudioBufferSources.
export function engineMixer(ctx,buffers,makeLayer){
  const decoded=new Map(), imported=new WeakMap(),active=new Map();
  function record(name){
    if(!decoded.has(name))decoded.set(name,playbackBuffer(ctx,[decodeRecording(name)],18000));
    return decoded.get(name);
  }
  function custom(clip){
    if(!imported.has(clip))imported.set(clip,playbackBuffer(ctx,clip.channels));
    return imported.get(clip);
  }
  function synth(kind){
    return buffers[kind]??=combustionLoop(ctx,kind);
  }
  function bank(profile,clips,twin){
    const anchors=clips.length?clips:profile.anchors.map(([name,rpm])=>({name,rpm}));
    const sound=anchors.map(clip=>{
      const buffer=clips.length?custom(clip):record(clip.name);
      return [makeLayer(buffer),twin&&!clips.length?makeLayer(buffer,buffer.duration*.41):null];
    });
    const kind=profile.bank;
    const harmonic=clips.length?null:makeLayer(synth(kind));
    const second=harmonic&&twin?makeLayer(synth(kind),synth(kind).duration*.63):null;
    const induction=harmonic&&['triple','diesel6'].includes(kind)?
      makeLayer(buffers[kind+'Intake']??=inductionLoop(ctx,kind)):null;
    const exhaust=harmonic&&profile.anchors[0]?.[0]==='headers'?makeLayer(record('headers'),1.1):null;
    const pump=harmonic&&kind==='triple'?makeLayer(buffers.pump):null;
    let lastTime,previous,transient=0;
    return {
      matches:(v,list,pair)=>profile===v&&twin===pair&&clips.length===list.length&&clips.every((c,i)=>c===list[i]),
      stop(){
        for(const node of [harmonic,second,induction,pump,exhaust])node?.dispose();
        for(const [a,b] of sound){a.dispose();b?.dispose();}
      },
      play(g,gain,pan,doppler){
        const {rpm,load,command}=g;
        const turbine=profile.bank==='turbine',electric=profile.bank==='electric';
        const now=ctx.currentTime;
        const dt=now-(lastTime??now);
        transient=dt>.3?0:bound(transient*Math.exp(-dt/.22)+command-(previous??command),-1,1);
        previous=command;lastTime=now;
        const thrust=.067+.074*command+.103*load;
        const power=electric?.1*Math.sqrt(command):thrust*(turbine?.82:kind==='twoStroke'?.88:1);
        const level=gain*power*g.level;
        const sweep=turbine?.59:electric?.085:kind==='twoStroke'||kind==='triple'?.088:.17;
        const pitch=doppler*rpm;
        const flutter=(.004+.008*(1-command))*(Math.sin(now*3.1)+.46*Math.sin(now*7));
        const other=1.008-.004*command+.002*Math.sin(now*2);
        const colour=profile.colour*(1020+2570*load+1440*command+680*Math.abs(transient));
        if(harmonic){
          const stockLoop=kind==='stern'||electric||kind==='jet';
          const ref=turbine?15700:stockLoop?2400:crankRPM;
          const speed=pitch/ref*(1+flutter+.036*transient);
          const volume=level*profile.blend*(second?Math.SQRT1_2:1)*(1+.17*Math.abs(transient));
          const hz=turbine?2400+4600*command:colour;
          harmonic(volume,hz,second?pan*.86-.13:pan,speed,sweep);
          second?.(volume,hz,pan*.86+.13,speed*other,sweep);
          induction?.(level*(kind==='triple'?.155:.098)*command,6100,pan,pitch/ref,kind==='triple'?.11:.36);
          // Retain a rough lower register as the exhaust ports open up.
          // The recorded idle texture is deliberately decoupled from
          // crank order here. The motor loop carries the actual pitch.
          const growl=kind==='classic'?.17:kind==='bigBlock'?.41:.31;
          exhaust?.(level*growl*(load+.45*Math.abs(transient)),845+1160*load,pan,
            doppler*(.95+1.57*rpm/profile.max),.23);
          pump?.(level*(.11+.17*load),1700+3150*g.wet,pan,pitch/2400,sweep);
        }
        if(!anchors.length)return;
        // A custom engine replaces the whole built-in voice. Stock
        // engine groups use two detuned read heads for separate motors.
        const weights=sampleGains(anchors,rpm);
        const mix=clips.length?1:Math.sqrt(1-profile.blend**2);
        for(let i=0;i<anchors.length;i++){
          const [a,b]=sound[i];
          const hz=clips.length?5700+7200*load:colour;
          const speed=doppler*bound(rpm/anchors[i].rpm,clips.length?.22:.42,clips.length?4:2.55);
          const volume=level*mix*weights[i]*(b?Math.SQRT1_2:1);
          a(volume,hz,b?pan*.84-.14:pan,speed,sweep);
          if(b)b(volume,hz,pan*.84+.14,speed*other,sweep);
        }
      }
    };
  }
  return {
    play(type,boat,g,gain,pan,doppler){
      const clips=type==='electric'?[]:boat.engineSamples?.filter(Boolean)??[];
      const twin=g.count>1;
      let current=active.get(type);
      if(!current?.matches(g.profile,clips,twin)){
        current?.stop();
        current=bank(g.profile,clips,twin);
        active.set(type,current);
      }
      current.play(g,gain,pan,doppler);
    },
    prune(groups){
      for(const [type,player] of active)if(!groups[type]){
        player.stop();
        active.delete(type);
      }
    }
  };
}
