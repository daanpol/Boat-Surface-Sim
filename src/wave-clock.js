export const waveRates=[24,25,30,48,50,60,72,75,90,100,120,144,165,180,200,240];

// Quantise simulation time, never the hull integrator. Carry the fractional
// part of a physics tick so fast displays can resolve the analytic waves.
// A missed display frame jumps directly to the latest useful wave phase.
export class WaveClock{
  reset(){this.base=this.time=this.rate=this.measured=this.paused=undefined}
  sample(base,remainder,rate,paused,now){
    const reset=this.rate!==rate||this.base===undefined||base<this.base;
    const hold=paused&&!reset&&base===this.base;
    const exact=base+(paused?0:Math.max(0,Math.min(1/60,remainder)));
    const phase=Math.floor(exact*rate+1e-7)/rate;
    // Pausing clears the physics accumulator. On resume wait for the next
    // substep so a fast display never shows the waves moving backwards.
    const time=reset?phase:hold?this.time:Math.max(this.time,phase);
    if(reset||paused||this.paused){
      this.start=now;this.count=0;this.measured=paused?0:undefined;
    }else{
      if(time!==this.time)this.count++;
      if(now-this.start>=1000){
        this.measured=Math.round(this.count*1000/(now-this.start));
        this.start=now;this.count=0;
      }
    }
    this.base=base;this.rate=rate;this.paused=paused;
    return this.time=time;
  }
}
