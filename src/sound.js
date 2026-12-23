// Everything the page knows about sound. The mix itself runs on the audio
// thread (src/audio/dsp). Here the scene is turned into one frame of numbers
// per picture, and the engine voices are plugged in.
import {Vector3} from 'three';
import {clipDefaults,engineProfile} from './engine-voices.js';
import {powertrain} from './powertrain.js';
import {Scene,cueVolume} from './audio/scene.js';
import {Blows,slamEvent} from './audio/blows.js';
import {Places} from './audio/places.js';
import {Mask} from './audio/mask.js';
import {hullSound} from './audio/boats.js';
import {WorldNode,always} from './audio/node.js';
import {parts} from './audio/slots.js';
import {createEngine} from './audio/engines-today.js';
export {driveMix} from './powertrain.js';

const STEP=1/60,QUICKEST=1/125;      // physics step, shortest time between two frames
const Audio=()=>globalThis.AudioContext||globalThis.webkitAudioContext;
const groupsOf={keys:['sea-birds'],hydro:['stands','sea-birds'],f1:['swamp','sea-birds'],jam:['swamp'],como:['bell']};

export class MarineSound{
  constructor(){
    this.scene=new Scene();this.blows=new Blows();this.places=new Places();this.mask=new Mask();
    this.voices=[];this.right=new Vector3();this.on=false;
    this.reset();
    this.visibility=()=>{if(document.hidden)this.hush();else this.wake()};
  }
  get state(){
    if(this.failed||!Audio())return 'unavailable';
    return this.ctx?.state??'locked';
  }
  // Call from a user action. The context starts at once, the audio thread
  // code and the recordings follow within a few hundred milliseconds.
  unlock(){
    if(this.state==='unavailable')return;
    try{
      if(!this.ctx){
        const Context=Audio();
        // A fixed rate keeps the cost and the sound equal on every device.
        try{this.ctx=new Context({sampleRate:48000,latencyHint:'interactive'})}catch{this.ctx=new Context()}
        globalThis.document?.addEventListener('visibilitychange',this.visibility);
        this.ready=this.start(this.ctx).catch(error=>{console.warn('Sound: '+error.message);this.failed=true;this.dispose()});
      }
      if(this.ctx.state!=='running')this.ctx.resume().catch(()=>{});
    }catch{this.failed=true;this.dispose()}
  }
  async start(ctx){
    const node=await WorldNode.start(ctx);
    if(this.ctx!==ctx){node.dispose();return}
    this.node=node;this.boatSent=null;
    await Promise.all(always.map(g=>node.need(g)));
  }
  dispose(){
    globalThis.document?.removeEventListener('visibilitychange',this.visibility);
    this.dropVoices();
    this.node?.dispose();
    this.ctx?.close().catch(()=>{});
    this.ctx=this.node=null;this.on=false;
  }
  // Silence and forget the past: a new trial, another boat, a frozen picture.
  reset(){
    this.hush();
    this.scene.reset();this.blows.reset();this.places.reset();this.mask.reset();
    this.clock=this.sent=this.simulated=0;
  }
  // Fade out in 40 ms. The voices sleep and cost nothing until the next frame.
  hush(){
    if(!this.on)return;
    this.on=false;
    this.node?.post({silence:true});
    for(const v of this.voices)v.voice?.sleep?.(true);
    clearTimeout(this.nap);
    if(globalThis.document?.hidden&&this.ctx?.suspend&&!this.ctx.length)
      this.nap=setTimeout(()=>{if(!this.on&&document.hidden)this.ctx?.suspend().catch(()=>{})},220);
  }
  wake(){
    clearTimeout(this.nap);
    if(this.ctx?.state==='suspended')this.ctx.resume().catch(()=>{});
  }
  // After every physics step, so a short blow between two pictures counts.
  capture(body,dt=STEP){this.blows.step(body,dt)}
  sampleDefaults(boat){return clipDefaults(boat,this.boat===boat?this.primaryType:undefined)}
  // Interface sounds, also while the trial is paused: move select back change
  // shutter denied light go mark missed lap record finish warn.
  cue(name,{value}={}){this.node?.post({cue:name,value,gain:this.cueGain??1})}

  // One voice per engine. A new boat, new drives or new recordings replace
  // the voices, the old ones fade out by themselves.
  plug(train,boat){
    const clips=boat.engineSamples?.filter(Boolean)??[],engines=train.engines.slice(0,4);
    const same=this.voices.length===engines.length&&this.voices.every((v,i)=>v.engine===engines[i]&&v.clips.length===clips.length&&v.clips.every((c,j)=>c===clips[j]));
    if(same)return;
    this.dropVoices();
    const {ctx,node}=this;
    this.voices=engines.map((engine,i)=>{
      const v={engine,clips,voice:null};
      const type=engine.item.type;
      createEngine(ctx,boat.isAster?'aster':boat.fleetId,engine.spec,i,{clips,boat,type}).then(voice=>{
        if(v.gone||this.node!==node){voice.dispose();return}
        v.voice=voice;
        parts.forEach((part,j)=>voice.outputs[part]?.connect(node.node,0,i*parts.length+j));
        if(!this.on)voice.sleep?.(true);
      }).catch(error=>console.warn('Engine voice: '+error.message));
      return v;
    });
  }
  dropVoices(){
    for(const v of this.voices){v.gone=true;v.voice?.dispose()}
    this.voices=[];
  }

  update({body,boat,drives,sea,env,camera,pilot,dt,paused,rate=1,course,place,helicopter}){
    this.boat=boat;
    this.primaryType=drives.items.find(d=>d.enabled&&d.type!=='electric'&&engineProfile(d.type,boat))?.type;
    this.clock+=dt;
    this.cueGain=cueVolume(env);
    if(!this.node||paused||globalThis.document?.hidden||env.volume===0){
      this.hush();this.blows.take();this.sent=this.clock;
      return;
    }
    // Several pictures per 8 ms of sound would be heard by nobody.
    const real=this.clock-this.sent;
    if(this.on&&real<QUICKEST)return;
    this.sent=this.clock;
    const {ctx,node}=this,now=ctx.currentTime,train=powertrain(drives);
    if(this.boatSent!==boat){this.boatSent=boat;this.hull=hullSound(boat);node.post({boat:this.hull})}
    this.plug(train,boat);
    this.fetch(env,course,pilot,helicopter);

    // Blows keep their spacing within the picture, one picture late.
    const hits=this.blows.take(),from=this.simulated||this.blows.time;
    this.simulated=this.blows.time;
    const events=hits.map(b=>slamEvent(b,this.hull.blow,(b.time-from)/rate));
    if(hits.length)this.scene.blowAt=[hits.at(-1).x,hits.at(-1).z];
    this.right.set(1,0,0).applyQuaternion(camera.quaternion);
    const life=this.places.step({course,place,env,eye:camera.position,right:this.right,dt:real});
    events.push(...life.events,...this.mask.step(real,this.scene.ear?.mask,body.neck?.loads));
    const frame=this.scene.frame({body,boat,drives,sea,env,camera,pilot,powertrain:train,real,rate,events,
      calls:life.calls,beds:life.beds,echo:life.echo,helicopter,blow:hits.reduce((m,b)=>Math.max(m,b.strength),0)},now);
    this.on=true;
    node.post({frame});
    for(const v of this.voices)if(v.voice){v.voice.sleep?.(false);v.voice.update(v.engine,now,rate)}
  }
  // Recordings of a place or of the weather load when they are first needed.
  fetch(env,course,pilot,helicopter){
    const need=g=>this.node.need(g);
    for(const g of groupsOf[course?.id]??['sea-birds'])need(g);
    if(pilot.mode===11||helicopter)need('heli');
    if(env.rain>0)need('rain');
    if(env.lightning>0){need('storm');need('rain')}
  }
  // Level of the scene in dB SPL and gain of the slow ear, for tests.
  async measure(){return this.node?.probe()}
}
