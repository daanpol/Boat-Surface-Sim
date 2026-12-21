import {recordings} from './engine-recordings.js';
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
const models={
  warpath:['stern',v8(920,5950,1.21,.68,1980,5140)],
  aquarama:['shaft',v8(665,4450,.80,.52,2110,4800)],
  offshore:['stern',v8(760,6500,1.52,.62,1870,4650)],
  sport:['mercury',outboard(720,5800,1.08,.32,980,4380,'four')],
  cat:['mercury',outboard(690,6400,1.27,.49,1020,3970)],
  f1:['mercury',outboard(980,7000,1.7,.67,1050,3650)],
  pwc:['jet',voice(1300,8100,'triple','watercraft',1.36,.52,[['ski',2310],['skiFast',5450]])],
  unlimited:['arneson',voice(7300,15700,'turbine','turbine',1.25,1,[])]
};
export function engineProfile(type,boat){
  const pair=models[boat?.fleetId];
  return (pair?.[0]===type||(boat?.fleetId==='offshore'&&type==='arneson'))?pair[1]:Object.hasOwn(stock,type)?stock[type]:null;
}

export function clipDefaults(boat,type){
  const profile=engineProfile(type??models[boat.fleetId]?.[0]??'stern',boat)??stock.stern;
  const {idle,max}=profile;
  const source={motorboat:'motorboat',watercraft:'two-stroke Sea-Doo',outboard:'outboard'}[profile.profile];
  const description=source?
    'Built in · '+source+' recordings with synthesized harmonics. The recordings represent this engine class.':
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
  const raw=atob(recordings[name]),data=new Float32Array(raw.length*2-256);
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
  function bank(profile,clips,twin){
    const anchors=clips.length?clips:profile.anchors.map(([name,rpm])=>({name,rpm}));
    const sound=anchors.map(clip=>{
      const buffer=clips.length?custom(clip):record(clip.name);
      return [makeLayer(buffer),twin&&!clips.length?makeLayer(buffer,buffer.duration*.41):null];
    });
    const harmonic=clips.length?null:makeLayer(buffers[profile.bank]);
    return {
      matches:(v,list,pair)=>profile===v&&twin===pair&&clips.length===list.length&&clips.every((c,i)=>c===list[i]),
      stop(){
        harmonic?.dispose();
        for(const [a,b] of sound){a.dispose();b?.dispose();}
      },
      play(g,gain,pan,doppler){
        const {rpm,load,command}=g;
        const turbine=profile.bank==='turbine',electric=profile.bank==='electric';
        const power=electric?.1*Math.sqrt(command):.064+.074*command+.11*load;
        const level=gain*power*g.level;
        const sweep=turbine?.56:electric?.085:.19;
        const pitch=doppler*rpm;
        const colour=profile.colour*(980+2550*load+1250*command);
        if(harmonic){
          const ref=turbine?15700:2400;
          harmonic(level*profile.blend,turbine?2800+3900*command:colour,pan,pitch/ref,sweep);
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
          if(b)b(volume,hz,pan*.84+.14,speed*(1.008-.004*command),sweep);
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
