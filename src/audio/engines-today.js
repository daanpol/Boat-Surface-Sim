import {engineMixer,engineProfile} from '../engine-voices.js';
import {playbackBuffer} from '../engine-samples.js';

// The engine loops of KEEL 41 behind the interface of the new voices. Used
// until src/audio/engine/index.js takes over, then this file can go.
const rate=16000;
function noise(ctx,seconds){
  let seed=0x3c6ef372;
  const x=Float32Array.from({length:seconds*rate},()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2147483648)-1);
  return playbackBuffer(ctx,[x],rate);
}
function rotor(ctx,kind){
  const x=new Float32Array(3*rate);
  let seed=7;
  for(let i=0;i<x.length;i++){
    const a=2*Math.PI*i/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const n=seed/2147483648-1;
    x[i]=kind==='turbine'?.4*n+.14*Math.sin(262*a)+.11*Math.sin(524*a)+.127*Math.sin(1715*a)+.044*Math.sin(3430*a):
      .21*Math.sin(200*a)+.08*Math.sin(520*a)+.4*n;
  }
  return playbackBuffer(ctx,[x],rate);
}
function layer(ctx,buffer,dest,offset=0){
  const source=ctx.createBufferSource(),tone=ctx.createBiquadFilter(),amp=ctx.createGain();
  source.buffer=buffer;source.loop=true;amp.gain.value=0;tone.type='lowpass';tone.Q.value=0;
  source.connect(tone).connect(amp).connect(dest);
  source.start(0,offset);
  const update=(gain,hz,balance,pitch,slew=.08)=>{
    const now=ctx.currentTime;
    amp.gain.setTargetAtTime(gain||0,now,.05);
    if(!gain)return;
    tone.frequency.setTargetAtTime(hz,now,.08);
    source.playbackRate.setTargetAtTime(pitch,now,slew);
  };
  update.dispose=()=>{update(0);source.onended=()=>{source.disconnect();tone.disconnect();amp.disconnect()};source.stop(ctx.currentTime+.3)};
  return update;
}
export const engineSpec=(boatId,type)=>({boatId,type});
export async function createEngine(ctx,boatId,spec,index,{clips=[],boat,type}={}){
  const out=ctx.createGain(),silent=ctx.createGain();
  out.gain.value=10;
  const buffers={stern:noise(ctx,3),jet:rotor(ctx,'jet'),pump:rotor(ctx,'jet'),turbine:rotor(ctx,'turbine'),electric:rotor(ctx,'jet')};
  const mixer=engineMixer(ctx,buffers,(buffer,offset=0)=>layer(ctx,buffer,out,offset+index*.31));
  const subject={...boat,engineSamples:clips.length?clips:undefined},profile=engineProfile(type,subject);
  return {
    outputs:{exhaust:out,intake:silent,mech:silent,prop:silent},
    update(e){
      if(!profile)return;
      const share=(e.rpm-e.spec.idle)/(e.spec.rated-e.spec.idle);
      mixer.play(type,subject,{profile,count:1,rpm:profile.idle+Math.max(0,share)*(profile.max-profile.idle),load:e.load,command:e.throttle,wet:e.wet,level:1},1,0,1);
    },
    sleep(on){out.gain.setTargetAtTime(on?0:10,ctx.currentTime,.012)},
    dispose(){mixer.prune({});setTimeout(()=>out.disconnect(),400)}
  };
}
