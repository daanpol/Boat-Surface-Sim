// All interface sounds in a row: node tools/audio/cues.mjs out.wav
import {makeWorld} from '../../src/audio/dsp/index.js';
import {loadClips,writeWav,RATE,BLOCK} from './render.mjs';
const names=['move','change','select','back','shutter','denied','light','go','mark','missed','lap','record','finish','warn'];
const {world}=makeWorld(RATE),clips=await loadClips(),out=[[],[]],L=new Float32Array(BLOCK),R=new Float32Array(BLOCK);
world.message({clips});
for(let k=0,n=0;k<names.length*1.6*RATE/BLOCK;k++){
  const t=k*BLOCK/RATE;
  if(t>=.1+n*1.6&&n<names.length)world.message({cue:names[n++],gain:1,value:.5});
  L.fill(0);R.fill(0);world.render([],L,R,t);out[0].push(L.slice());out[1].push(R.slice());
}
const flat=l=>{const x=new Float32Array(l.length*BLOCK);l.forEach((b,i)=>x.set(b,i*BLOCK));return x};
await writeWav(process.argv[2],out.map(flat));
