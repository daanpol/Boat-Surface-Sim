// Follows a run tick by tick. Out come the lines that are called to the player
// and the facts for the results. Knows nothing about the page.
import {clockTime,gapTime} from './units.js';

const airTime=.3;              // shorter hops are waves, not jumps
export class RunWatch{
  constructor({draft=.4,bestLap=Infinity,hz=5}={}){
    Object.assign(this,{draft,bestLap,period:1/hz});
    this.track=[];this.passes=0;this.early=false;
    this.facts={top:0,air:0,jump:0,jumpTime:0,landing:0,fastest:Infinity};
    this.last=-Infinity;this.aloft=null;this.fall=null;this.shallow=0;this.quiet=0;
  }
  // s: {x,z,heading,speed(kn),wetted(m2),up(g),clearance(m or null)}
  step(dt,s,trial){
    const out=[],f=this.facts;
    if(trial?.started||!trial){
      f.top=Math.max(f.top,s.speed);
      const t=trial?trial.time:(this.time=(this.time??0)+dt);
      if(t-this.last>=this.period-1e-9){this.track.push([t,s.x,s.z,s.heading]);this.last=t}
    }
    this.#air(dt,s,out);
    this.#bottom(dt,s,out);
    if(trial)this.#marks(trial,out);
    return out;
  }
  #air(dt,s,out){
    if(s.wetted<=.02){
      this.aloft??={x:s.x,z:s.z,time:0};
      this.aloft.time+=dt;
      return;
    }
    if(this.aloft){
      const {x,z,time}=this.aloft,length=Math.hypot(s.x-x,s.z-z);
      this.aloft=null;
      // The hardest blow comes a moment after the first touch.
      if(time>=airTime)this.fall={time,length,left:.4,g:0};
    }
    const fall=this.fall;
    if(!fall)return;
    fall.g=Math.max(fall.g,s.up??0);fall.left-=dt;
    if(fall.left>0)return;
    this.fall=null;
    const f=this.facts;
    f.air+=fall.time;f.landing=Math.max(f.landing,fall.g);
    if(fall.length>f.jump){f.jump=fall.length;f.jumpTime=fall.time}
    if(fall.time>=.5||fall.g>=5)out.push({kind:'air',rank:1,text:fall.time.toFixed(1)+' s in the air, '+fall.length.toFixed(0)+' m',
      note:fall.g>=3?fall.g.toFixed(1)+' g':''});
  }
  #bottom(dt,s,out){
    this.quiet-=dt;
    const low=s.clearance!==null&&s.clearance!==undefined&&s.clearance<Math.max(.5,this.draft)&&s.speed>8;
    this.shallow=low?this.shallow+dt:0;
    if(this.shallow>.25&&this.quiet<=0){
      this.quiet=6;
      out.push({kind:'warn',rank:2,text:'Shallow water',note:Math.max(0,s.clearance).toFixed(1)+' m under the keel'});
    }
  }
  #marks(trial,out){
    if(trial.early&&!this.early){this.early=true;out.push({kind:'missed',rank:4,text:'Early over the line',note:'+'+trial.earlyPenalty+' s'})}
    for(;this.passes<trial.passes.length;this.passes++){
      const p=trial.passes[this.passes];
      if(p.missed)out.push({kind:'missed',rank:4,text:p.gate?'Missed mark '+p.gate:'Missed the line',note:'+'+trial.missPenalty+' s'});
      if(p.gate){if(!p.missed)out.push({kind:'mark',rank:0,gap:p.delta});continue}
      const time=p.time-(trial.splits[p.lap-1]??0),f=this.facts,record=!p.missed&&time<this.bestLap;
      f.fastest=Math.min(f.fastest,time);
      if(record)this.bestLap=time;
      if(trial.result)out.push({kind:'finish',rank:5,text:'Finish',note:clockTime(trial.total)});
      else out.push({kind:record?'record':'lap',rank:3,text:'Lap '+(p.lap+1)+'  '+clockTime(time),
        note:record?'record':p.delta===null?'':gapTime(p.delta)});
    }
  }
}

// Where the boat gained on the ghost and where it lost. own: [t,x,z]. pace:
// sample(t) as in PaceLine. Returns a flag per step, true = gained.
export function gains(own,pace,smooth=8){
  const path=[];
  for(let t=0;t<=pace.finish+1;t+=.25){const p=pace.sample(t);path.push([t,p.x,p.z])}
  let at=0;
  const gap=own.map(([t,x,z])=>{
    let best=at,near=Infinity;
    // The ghost was here before or after, never a lap away.
    for(let i=Math.max(0,at-20);i<Math.min(path.length,at+160);i++){
      const d=(path[i][1]-x)**2+(path[i][2]-z)**2;
      if(d<near){near=d;best=i}
    }
    at=best;
    return t-path[best][0];
  });
  const mean=i=>{let s=0,n=0;for(let j=Math.max(0,i-smooth);j<=Math.min(gap.length-1,i+smooth);j++){s+=gap[j];n++}return s/n};
  const calmGap=gap.map((_,i)=>mean(i));
  return own.slice(1).map((_,i)=>calmGap[i+1]<=calmGap[i]);
}

export function runFacts(trial,watch,speed){
  const f=watch.facts,marks=trial.passes.length,got=marks-trial.missed;
  return [
    ['Best lap',Number.isFinite(f.fastest)?clockTime(f.fastest):'None'],
    ['Top speed',speed(f.top)],
    ['Longest jump',f.jump?f.jump.toFixed(1)+' m in '+f.jumpTime.toFixed(1)+' s':'None'],
    ['Hardest landing',f.landing?f.landing.toFixed(1)+' g':'None'],
    ['Marks',got+' of '+marks+(trial.penalty?', +'+trial.penalty+' s':', no penalty')]
  ];
}
