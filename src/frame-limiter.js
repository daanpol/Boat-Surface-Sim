// The frame budget follows wall time, independent of simulation speed,
// hull integration and the visible wave clock.
export const minHz=24,maxHz=240;
const key='keel.frameLimit.v1';

export function savedFrameLimit(){
  try{
    const hz=Number(localStorage.getItem(key));
    if(hz>=minHz&&hz<=maxHz)return hz;
  }catch{} // Local HTML files may have no storage access.
  return maxHz;
}

export class FrameLimiter{
  constructor(hz=maxHz){this.set(hz)}

  set(hz){
    if(!Number.isFinite(hz))return;
    hz=Math.min(maxHz,Math.max(minHz,hz));
    if(this.hz===hz)return;
    this.hz=hz;
    this.period=1000/hz;
    this.reset();
  }

  save(){
    try{localStorage.setItem(key,String(this.hz))}catch{}
  }

  reset(){
    this.next=this.start=this.measured=undefined;
    this.frames=0;
  }

  due(now){
    // Accumulate ideal deadlines, not rounded display intervals. At 24 Hz
    // on a 60 Hz display, for example, alternate 3 and 2 refresh intervals.
    // Allow for browsers rounding animation timestamps to 0.1 ms.
    const early=.1;
    if(this.next===undefined||now<this.start){
      this.start=now;
      this.next=now+this.period;
      this.frames=0;
      this.measured=undefined;
      return true;
    }
    if(now+early<this.next)return false;
    // Missed deadlines are discarded. Never burst through a backlog.
    if(now-this.next>=this.period)this.next=now;
    this.next+=this.period;
    this.frames++;
    const duration=now-this.start;
    if(duration+1e-6>=1000){
      this.measured=this.frames*1000/duration;
      this.start=now;
      this.frames=0;
    }
    return true;
  }
}
