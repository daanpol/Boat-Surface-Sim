// Runs in headless Chrome: the ride, MarineSound with its real nodes and an
// offline audio context in place of the speakers.
import {MarineSound} from '../../src/sound.js';
import {Ride,camera,dt,scripts,follow} from './ride.mjs';

window.renderRide=async({boat='cat',course,view=3,script='full',seconds=40,env={},start={},change=[],rate=1,fps=60})=>{
  const RATE=48000,frames=Math.floor(seconds*fps);
  let made;
  window.AudioContext=class extends OfflineAudioContext{
    constructor(){super(2,Math.ceil(seconds*RATE),RATE);made=this}
    resume(){return this.running?super.resume():Promise.resolve()}
    close(){return Promise.resolve()}
  };
  const ride=new Ride({boat,course,env,...start}),sound=new MarineSound(),cam=camera(view),plan=scripts[script]??script;
  sound.unlock();
  const ctx=made;
  await sound.ready;
  // Load what this ride needs before the clock starts.
  sound.fetch(ride.env,ride.course,cam.pilot,null);
  await Promise.all([...sound.node.groups.values()]);
  sound.plug(ride.train,ride.boat);
  for(let i=0;i<200&&sound.voices.some(v=>!v.voice);i++)await new Promise(r=>setTimeout(r,50));
  let paused=false,speed=rate,debt=0,cost=0;
  const work=[];
  for(let i=0;i<frames;i++)work.push(ctx.suspend(i/fps).then(async()=>{
    const t=i/fps;
    for(const c of change)if(Math.abs(c.at-t)<.5/fps){
      if('paused' in c)paused=c.paused;
      if('rate' in c)speed=c.rate;
      if('view' in c)cam.pilot.view(c.view);
      if('env' in c)Object.assign(ride.env,c.env);
      if(c.reset){sound.reset()}
    }
    if(!paused)debt+=speed*60/fps;
    while(debt>=1-1e-6){debt-=1;follow(ride,plan);sound.capture(ride.body,dt)}
    ride.aim(cam);
    const a=performance.now();
    sound.update({body:ride.body,boat:ride.boat,drives:ride.drives,sea:ride.sea,env:ride.env,camera:cam.lens,pilot:cam.pilot,
      dt:1/fps,paused,rate:speed,course:ride.course});
    cost+=performance.now()-a;
    return ctx.resume();
  }));
  ctx.running=true;
  const from=performance.now(),b=await ctx.startRendering();
  await Promise.all(work);
  const stats=await Promise.race([sound.measure(),new Promise(r=>setTimeout(r,500,null))]);
  // Interleaved 16 bit in base64, quick to hand over.
  const l=b.getChannelData(0),r=b.getChannelData(1),x=new Int16Array(l.length*2);
  for(let i=0;i<l.length;i++){x[2*i]=Math.max(-32768,Math.min(32767,Math.round(l[i]*32767)));x[2*i+1]=Math.max(-32768,Math.min(32767,Math.round(r[i]*32767)))}
  const bytes=new Uint8Array(x.buffer);let s='';
  for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));
  return {pcm:btoa(s),frame:cost/frames,wall:performance.now()-from,stats,voices:sound.voices.length};
};
