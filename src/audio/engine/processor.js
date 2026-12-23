// Puts the voice together, once as source text for the audio thread and once
// as plain classes for Node, for the offline renderer and for browsers
// without audio worklets.
import {dspKit} from './dsp.js';
import {pistonKit} from './piston.js';
import {turbineKit} from './turbine.js';
import {propellerKit} from './propeller.js';
import {voiceKit} from './voice.js';

// Order of the numbers in a state message.
export const FIELDS=['rpm','load','throttle','boost','belt','cut','wet','way','map','running','cranking','catching','cold','outlet','glide','slip','gear','n1','n2','pace'];

// The state of a powertrain engine as the voice takes it.
export const stateOf=(e,glide=.016,pace=1)=>({...Object.fromEntries(FIELDS.map(k=>[k,e[k]??0])),map:e.map??1,glide,pace});

export function makeKit(){
  const kit=dspKit();
  return {...kit,...voiceKit(kit,{...pistonKit(kit),...turbineKit(kit),...propellerKit(kit)})};
}

// Runs in the audio thread. Everything it needs arrives as arguments.
function register(kit,{Voice,STEMS},fields){
  registerProcessor('keel-engine',class extends AudioWorkletProcessor{
    constructor({processorOptions}){
      super();
      this.voice=new Voice({...processorOptions,rate:sampleRate});
      this.voice.fade=0;
      this.live=true;
      this.port.onmessage=({data})=>{
        if(data==='end'){this.live=false;return}
        if(typeof data==='boolean'){this.voice.sleep(data);return}
        const state={};
        fields.forEach((k,i)=>{state[k]=data[i]});
        this.voice.set(state,!!data[fields.length]);
      };
    }
    process(inputs,outputs){
      const out={};
      STEMS.forEach((k,i)=>{out[k]=outputs[i][0]});
      this.voice.render(outputs[0][0].length,out);
      return this.live;
    }
  });
}

export const engineSource=()=>`(()=>{
const kit=(${dspKit})(),parts={...(${pistonKit})(kit),...(${turbineKit})(kit),...(${propellerKit})(kit)};
(${register})(kit,(${voiceKit})(kit,parts),${JSON.stringify(FIELDS)});
})()`;
