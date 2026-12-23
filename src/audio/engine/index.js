// The voice of one engine for the mixer: four mono outputs, dry, 1.0 = 20 Pa
// one metre from the opening. The synthesis runs in the audio thread. Without
// audio worklets the same code renders loops beforehand, and recordings that
// belong to a boat replace the synthesis.
import {addWorklet,hasWorklet} from '../worklet.js';
import {playbackBuffer,sampleGains} from '../../engine-samples.js';
import {installation,voiceDef} from './engines.js';
import {engineSource,makeKit,FIELDS} from './processor.js';

export const STEMS=['exhaust','intake','mech','prop'];
// The installation of a boat, for callers without a powertrain at hand.
export const engineSpec=(boatId,type,horsepower,choice)=>
  installation(type,boatId==='aster'?{isAster:true}:{fleetId:boatId},horsepower,choice);

// Numbers of a state message, in the order of FIELDS.
export function message(e,glide,pace,jump){
  const row=FIELDS.map(k=>k==='glide'?glide:k==='pace'?pace:k==='map'?e.map??1:+(e[k]??0));
  row.push(jump?1:0);
  return row;
}
// Everything slows down together, but less than the picture does.
const slowness=scale=>Math.max(.2,scale)**.7;

export async function createEngine(ctx,boatId,fit,index=0,{clips=[]}={}){
  clips=clips?.filter(Boolean)??[];
  if(clips.length)return recorded(ctx,clips,fit);
  if(hasWorklet(ctx))try{
    await addWorklet(ctx,engineSource());
    return worklet(ctx,fit,index);
  }catch(error){console.warn('Engine voice: '+error.message)}
  return loops(ctx,fit,index);
}

const port=ctx=>{const g=ctx.createGain();g.gain.value=1;return g};
const outputs=ctx=>Object.fromEntries(STEMS.map(k=>[k,port(ctx)]));

function worklet(ctx,fit,index){
  const node=new AudioWorkletNode(ctx,'keel-engine',{numberOfInputs:0,numberOfOutputs:4,outputChannelCount:[1,1,1,1],processorOptions:voiceDef(fit,index)});
  const out=outputs(ctx);
  STEMS.forEach((k,i)=>node.connect(out[k],i));
  let last=-1,every=1/60,asleep=false,over=false;
  return {
    outputs:out,
    update(engine,now,timeScale=1){
      if(over)return;
      const gap=now-last;
      // After a pause the engine is somewhere else. Take over, do not glide.
      const jump=last<0||gap>.25;
      if(!jump&&gap>0)every+=.1*(gap-every);
      last=now;
      node.port.postMessage(message(engine,Math.min(.08,Math.max(.012,every*.9)),slowness(timeScale),jump));
    },
    sleep(on){if(on!==asleep&&!over)node.port.postMessage(asleep=!!on)},
    dispose(){
      if(over)return;
      over=true;
      node.port.postMessage(true);
      setTimeout(()=>{node.port.postMessage('end');node.disconnect();for(const g of Object.values(out))g.disconnect()},120);
    }
  };
}

// A set of loops at several speeds. The two nearest play together.
function deck(ctx,out,anchors,offset=0){
  const list=anchors.map(({rpm,buffer,hot})=>{
    const source=ctx.createBufferSource(),gain=ctx.createGain();
    source.buffer=buffer;source.loop=true;gain.gain.value=0;
    source.connect(gain).connect(out);source.start(0,offset%buffer.duration);
    return {rpm,hot,source,gain};
  });
  return {
    play(rpm,level,pace,share=()=>1){
      const now=ctx.currentTime;
      for(const hot of new Set(list.map(l=>l.hot))){
        const row=list.filter(l=>l.hot===hot),weights=sampleGains(row,Math.max(1,rpm));
        row.forEach((l,i)=>{
          l.gain.gain.setTargetAtTime(level*weights[i]*share(hot),now,.035);
          l.source.playbackRate.setTargetAtTime(Math.min(4,Math.max(.2,rpm/l.rpm))*pace,now,.05);
        });
      }
    },
    quiet(){for(const l of list)l.gain.gain.setTargetAtTime(0,ctx.currentTime,.02)},
    stop(){this.quiet();for(const l of list){l.source.onended=()=>{l.source.disconnect();l.gain.disconnect()};l.source.stop(ctx.currentTime+.2)}}
  };
}

// The owner's own recordings of a boat, pitched by engine speed.
function recorded(ctx,clips,fit){
  const out=outputs(ctx),player=deck(ctx,out.exhaust,clips.map(c=>({rpm:c.rpm,buffer:playbackBuffer(ctx,c.channels)})));
  const loud=10**(((fit?.level?.exhaust??118)-120)/20);
  let asleep=false;
  return {outputs:out,
    update(e,now,timeScale=1){if(!asleep&&e.running!==false)player.play(e.rpm,loud*(.09+.91*(e.load??0)**1.2),slowness(timeScale));else player.quiet()},
    sleep(on){asleep=on;if(on)player.quiet()},
    dispose(){player.stop()}};
}

// No audio worklet: render one second at six working points while nothing
// else happens, then play them as loops.
function loops(ctx,fit,index){
  const out=outputs(ctx),{spec}=fit,kit=makeKit(),rate=kit.RATE,points=[];
  for(const share of [spec.idle/spec.rated,.45,.75,1])for(const hot of share<.3?[0,1]:share<1?[0,1]:[1])points.push({share,hot});
  let player=null,over=false,asleep=false;
  const made=[];
  const work=()=>{
    if(over)return;
    const {share,hot}=points[made.length],rpm=spec.rated*share,revs=spec.kind==='petrol2'?1:2;
    const cycles=Math.max(8,Math.round(1.1*rpm/60/revs)),n=Math.round(cycles*revs*60/rpm*rate),fade=2400,x=new Float32Array(n+fade);
    const parts=Object.fromEntries(STEMS.map(k=>[k,new Float32Array(n+fade)]));
    const voice=new kit.Voice(voiceDef(fit,index)),load=hot?1:.12,boost=hot?(spec.boost?.bar??0)*share:0;
    voice.set({rpm,load,throttle:load,boost,belt:0,cut:0,wet:1,way:share,map:spec.kind==='petrol4'?.23+.77*load+boost:1+boost,running:true,
      cranking:false,catching:0,cold:0,outlet:.1,glide:.02,slip:.1,gear:1,n1:60+40*load*share,n2:100*share,pace:1},true);
    voice.fade=1;
    voice.render(n+fade,parts);
    for(const k of STEMS)for(let i=0;i<x.length;i++)x[i]+=parts[k][i];
    const buffer=ctx.createBuffer(1,n,rate),y=buffer.getChannelData(0);
    for(let i=0;i<n;i++){const t=i/fade;y[i]=i<fade?x[i]*Math.sin(t*Math.PI/2)+x[n+i]*Math.cos(t*Math.PI/2):x[i]}
    made.push({rpm,hot,buffer});
    if(made.length<points.length)setTimeout(work,30);
    else player=deck(ctx,out.exhaust,made,index*.37);
  };
  setTimeout(work,30);
  return {outputs:out,
    update(e,now,timeScale=1){
      if(!player)return;
      const load=Math.min(1,e.load??0)*(1-(e.limiter??0));
      if(asleep||e.running===false)player.quiet();
      else player.play(e.rpm,1,slowness(timeScale),hot=>hot?Math.sin(load*Math.PI/2):Math.cos(load*Math.PI/2));
    },
    sleep(on){asleep=on;if(on)player?.quiet()},
    dispose(){over=true;player?.stop()}};
}
