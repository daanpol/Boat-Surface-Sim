// Level of each engine stem in dB SPL at 1 m, at idle and at full power.
//   node tools/audio/stems.mjs [boats]
import {Ride} from './ride.mjs';
import {RATE,BLOCK,engineVoice} from './render.mjs';
const top={aster:16,warpath:34,offshore:33,b24:24,aquarama:24,sport:14.5,cat:24,pwc:36,f1:30,unlimited:55};
const db=(s,n)=>(120+10*Math.log10(s/n+1e-12)).toFixed(0).padStart(5);
console.log('boat       state   rpm   exhaust intake  mech  prop   (one engine, flat rms dB SPL at 1 m)');
for(const id of (process.argv[2]??Object.keys(top).join(',')).split(','))for(const [state,throttle] of [['idle',0],['full',1]]){
  const r=new Ride({boat:id,speed:throttle*top[id],throttle,env:{wave:0,wind:0}});
  if(!throttle)for(let i=0;i<120;i++)r.step();
  const e=r.train.engines[0],v=engineVoice(e,0),sum=[0,0,0,0];let n=0;
  for(let k=0;k<2.5*RATE/BLOCK;k++){
    if(k%6===0){r.train.step(1/60,r.input,r.body);v.update(r.body.stats.surge/v.speed)}
    const x=v.render();
    if(k*BLOCK/RATE>.8){n+=BLOCK;x.forEach((b,i)=>{for(let j=0;j<BLOCK;j++)sum[i]+=b[j]*b[j]})}
  }
  console.log(id.padEnd(10),state,e.rpm.toFixed(0).padStart(6),'  ',sum.map(s=>db(s,n)).join('  '),e.running?'':'NOT RUNNING');
}
