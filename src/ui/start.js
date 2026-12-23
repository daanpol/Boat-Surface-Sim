// The minute before a race. Drives the clock of the trial, says what the plate
// shows and how much of the boat the player already has.
//
// free    the player steers and has the throttle
// speed   metres per second the boat is held at while it is not free
const gap=.8;
export class StartSequence{
  constructor(event,trial,{random=Math.random}={}){
    const {start,lamps=5,run=0,speed=20}=event;
    Object.assign(this,{kind:start,count:lamps,run,speed,trial});
    this.time=0;this.lamps=0;this.done=start==='throttle';this.free=start==='throttle'||start==='clock';
    this.out=lamps*gap+.6+1+1.4*random();
    this.text='';this.note='';this.tone='';
    if(start==='line')this.#say('Hold your lane','the pace boat brings you to the line','wait');
    if(start==='clock'){trial.countdown(-run/speed);this.#say('Not before zero','early costs a minute','wait')}
    if(start==='line')trial.countdown(-run/speed);
  }
  #say(text,note,tone){Object.assign(this,{text,note,tone})}
  // ahead: metres still to go to the line. Returns the sounds of this tick.
  step(dt,ahead){
    if(this.done)return [];
    const {trial}=this,cues=[];
    this.time+=dt;
    if(this.kind==='lights'){
      const lit=Math.min(this.count,Math.max(0,Math.floor((this.time-.6)/gap)+1));
      if(lit>this.lamps){this.lamps=lit;cues.push('light')}
      if(this.time>=this.out){this.lamps=0;trial.go();this.#go(cues)}
    }
    if(this.kind==='line'){
      if(!trial.started)trial.countdown(-Math.max(0,ahead)/this.speed);
      if(!this.free&&ahead<this.run*.3){this.free=true;this.#say('Green','the clock starts at the line','go');cues.push('go')}
      if(trial.started)this.done=true;
    }
    if(this.kind==='clock'){
      const left=Math.ceil(-trial.time);
      if(left!==this.left&&left<=5&&left>0)cues.push('light');
      this.left=left;
      if(trial.started)this.#go(cues);
    }
    return cues;
  }
  #go(cues){this.done=this.free=true;this.#say('Go','','go');cues.push('go')}
}
// Throttle that holds a speed. Used while the boat is not free.
export const governor=(speed,target)=>Math.min(1,Math.max(-.4,.35+.16*(target-speed)));

// Where a rolling start begins: straight behind the line, nearer when the water
// there is too shallow. depth(x,z) in metres, or nothing for open water.
export function approach(course,run,depth){
  const g=course.gates[0],at=d=>({x:g.x-g.dx*d,z:g.z-g.dz*d});
  let free=0;
  for(let d=0;d<=run+60;d+=10){
    const p=at(d);
    if(depth&&depth(p.x,p.z)<1.6)break;
    free=d;
  }
  const back=Math.min(run,Math.max(0,free-60));
  return {...at(back),back,heading:Math.atan2(g.dx,-g.dz)};
}
