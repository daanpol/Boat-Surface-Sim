import {prims} from './prims.js';
import {space} from './space.js';
import {rooms} from './rooms.js';
import {hull} from './hull.js';
import {water} from './water.js';
import {wind} from './wind.js';
import {heli} from './heli.js';
import {weather} from './weather.js';
import {small} from './small.js';
import {cues} from './cues.js';
import {master} from './master.js';
import {core} from './core.js';
import {slots} from '../slots.js';

const parts=[prims,space,rooms,hull,water,wind,heli,weather,small,cues,master,core];

// The same engine for Node (tests, offline renders) and for the worklet.
export function makeWorld(rate=48000){
  const K={rate,slots};
  for(const part of parts)part(K);
  return {world:new K.World(),K};
}

function processor(){
  registerProcessor('keel-world',class extends AudioWorkletProcessor{
    constructor(){
      super();
      this.world=new K.World();this.inputs=[];
      this.port.onmessage=e=>{
        if(e.data.probe)this.port.postMessage({...this.world.stats,buses:this.world.levels()});
        else if(e.data.end)this.over=true;
        else this.world.message(e.data);
      };
    }
    process(inputs,outputs){
      if(this.over)return false;
      const [L,R]=outputs[0];
      for(let i=0;i<K.slots.engines;i++)this.inputs[i]=inputs[i]?.[0];
      this.world.render(this.inputs,L,R??L,currentTime);
      return true;
    }
  });
}
export const worldSource=()=>`{const K={rate:sampleRate,slots:${JSON.stringify(slots)}};
${parts.map(p=>'('+p+')(K);').join('\n')}
(${processor})();}`;
