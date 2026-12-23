import {addWorklet} from './worklet.js';
import {clipTable,clip} from './clips.js';
import {worldSource} from './dsp/index.js';
import {slots} from './slots.js';

// The audio thread seen from the page: one node, its recordings, its mail.
export const always=['water','deep','hit','air'];

export class WorldNode{
  static async start(ctx,target){
    await addWorklet(ctx,worldSource());
    return new WorldNode(ctx,target);
  }
  constructor(ctx,target=ctx.destination){
    this.ctx=ctx;
    this.node=new AudioWorkletNode(ctx,'keel-world',{numberOfInputs:slots.engines,numberOfOutputs:1,outputChannelCount:[2],
      channelCount:1,channelCountMode:'explicit',channelInterpretation:'speakers'});
    this.node.connect(target);
    this.groups=new Map();
  }
  // Recordings travel to the audio thread as 16 bit numbers, half the memory
  // of the decoded buffer, which is thrown away.
  need(group){
    if(!this.groups.has(group))this.groups.set(group,this.fetch(group).catch(error=>{console.warn('Sound '+group+': '+error.message)}));
    return this.groups.get(group);
  }
  async fetch(group){
    const table=this.table??=clipTable('world.json'),rows=(await table)[group];
    const buffer=await clip(this.ctx,'world-'+group+'.opus',{keep:false}),x=buffer.getChannelData(0),rate=buffer.sampleRate;
    const clips={},moved=[];
    for(const [name,[start,length,level]] of Object.entries(rows)){
      const from=Math.round(start*rate),n=Math.min(x.length-from,Math.round(length*rate)),data=new Int16Array(n);
      for(let i=0;i<n;i++)data[i]=Math.max(-32768,Math.min(32767,x[from+i]*32767));
      clips[name]={data,level:level*32767};moved.push(data.buffer);
    }
    if(!this.over)this.node.port.postMessage({clips},moved);
  }
  post(message){if(!this.over)this.node.port.postMessage(message)}
  // What the audio thread measures, for the settings panel and the tests.
  probe(){
    return new Promise(done=>{
      this.node.port.onmessage=e=>done(e.data);
      this.node.port.postMessage({probe:true});
    });
  }
  dispose(){
    this.post({end:true});this.over=true;
    this.node.disconnect();
  }
}
