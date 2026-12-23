// The last minutes of a trial, one row of numbers per physics step, in a ring.
// Playing it back runs the simulator with the recorded controls and puts the
// hull on its recorded place after every step. Engine, spray, wake, crew and
// sound then behave exactly as they did, and nothing can drift.
const rate=60,columns=20;
// x y z  q  v  omega  throttle steer lateral bucket trim flap
const put=(a,o,body,c)=>{
  const {pos:p,q,v,omega:w}=body;
  a[o]=p.x;a[o+1]=p.y;a[o+2]=p.z;a[o+3]=q.x;a[o+4]=q.y;a[o+5]=q.z;a[o+6]=q.w;
  a[o+7]=v.x;a[o+8]=v.y;a[o+9]=v.z;a[o+10]=w.x;a[o+11]=w.y;a[o+12]=w.z;
  a[o+13]=c.throttle;a[o+14]=c.steer;a[o+15]=c.lateral;a[o+16]=c.bucket;a[o+17]=c.trim;a[o+18]=c.flap??0;
  a[o+19]=body.stats?.wetted??1;
};

export class Tape{
  constructor(seconds=300){this.size=Math.round(seconds*rate);this.data=null;this.clear()}
  clear(){this.first=0;this.count=0;this.start=0;this.marks=[];this.seen={air:0,gate:null,turn:0,moving:false,done:false}}
  // Row after a step that ended at `time`.
  add(time,body,controls,trial){
    this.data??=new Float32Array(this.size*columns);
    if(!this.count)this.start=time;
    const i=(this.first+this.count)%this.size;
    if(this.count===this.size){this.first=(this.first+1)%this.size;this.start+=1/rate;while(this.marks[0]?.t<this.start)this.marks.shift()}
    else this.count++;
    put(this.data,i*columns,body,controls);
    this.notice(time,body,trial);
  }
  // Moments worth a camera and a tick on the scrub bar.
  notice(t,body,trial){
    const s=this.seen,mark=(kind,at=t)=>this.marks.push({t:at,kind}),speed=Math.hypot(body.v.x,body.v.z);
    if(!s.moving&&speed>2){s.moving=true;mark('start')}
    const wet=(body.stats?.wetted??1)>.004*(body.length??8)*(body.beam??2.5);
    if(!wet)s.air+=1/rate;
    else{if(s.air>.35){mark('jump',t-s.air);mark('landing')}s.air=0}
    const turning=Math.abs(body.omega.y)*speed>5.5;
    s.turn=turning?s.turn+1/rate:0;
    if(s.turn>.8&&s.turn-1/rate<=.8)mark('turn',t-.8);
    if(trial){
      if(s.gate!==null&&trial.next!==s.gate)mark('gate');
      s.gate=trial.next;
      if(trial.result&&!s.done){s.done=true;mark('finish')}
    }
  }
  get duration(){return Math.max(0,this.count-1)/rate}
  get end(){return this.start+this.duration}
  index(time){return Math.min(this.count-1,Math.max(0,Math.round((time-this.start)*rate)))}
  row(time){return (this.first+this.index(time))%this.size*columns}
  controls(time,out){
    const o=this.row(time),a=this.data;
    out.throttle=a[o+13];out.steer=a[o+14];out.lateral=a[o+15];out.bucket=a[o+16];out.trim=a[o+17];out.flap=a[o+18];
    return out;
  }
  pose(time,body){
    const o=this.row(time),a=this.data;
    body.pos.set(a[o],a[o+1],a[o+2]);body.q.set(a[o+3],a[o+4],a[o+5],a[o+6]).normalize();
    body.v.set(a[o+7],a[o+8],a[o+9]);body.omega.set(a[o+10],a[o+11],a[o+12]);
    return body;
  }
  // Place and heading at any time, for a camera that has to be there first.
  where(time,out={}){
    const o=this.row(time),a=this.data,x=a[o+3],y=a[o+4],z=a[o+5],w=a[o+6];
    out.x=a[o];out.y=a[o+1];out.z=a[o+2];out.heading=Math.atan2(-2*(x*z+w*y),1-2*(x*x+y*y));
    return out;
  }
  next(kind,time){return this.marks.find(m=>m.kind===kind&&m.t>time)?.t}
}

// What the interface sees. The host is the application:
//   freeze()     returns the live trial as a state to come back to
//   thaw(state)  puts it back
//   settle(time) clears wake, spray and history and runs up to a moment
//   pause(on)
export class Replay{
  constructor(tape,host){this.tape=tape;this.host=host;this.active=false;this.rate=1;this.camera='auto';this.onEnd=null}
  get available(){return this.tape.duration>3}
  get duration(){return this.tape.duration}
  get marks(){const {start,marks}=this.tape;return marks.map(m=>({...m,t:m.t-start}))}
  get time(){return this.active?Math.min(this.duration,this.clock-this.tape.start):0}
  get paused(){return this.host.paused}
  set paused(on){this.host.pause(!!on)}
  start({from=0,camera='auto'}={}){
    if(!this.available)return false;
    if(!this.active)this.live=this.host.freeze();
    this.active=true;this.rate=1;this.camera=camera;
    this.seek(from);this.paused=false;
    return true;
  }
  seek(t){
    if(!this.active)return;
    const run=1.5,time=this.tape.start+Math.min(this.duration,Math.max(0,t));
    this.clock=Math.max(this.tape.start,time-run);
    this.host.settle(this.clock,Math.round((time-this.clock)*rate));
  }
  // Around one physics step.
  before(input){this.clock+=1/rate;this.tape.controls(this.clock,input)}
  after(body){
    this.tape.pose(this.clock,body);
    if(this.clock>=this.tape.end-1e-6){this.paused=true;this.onEnd?.()}
  }
  stop(){
    if(!this.active)return;
    this.active=false;this.rate=1;
    this.host.thaw(this.live);this.live=null;
  }
}
