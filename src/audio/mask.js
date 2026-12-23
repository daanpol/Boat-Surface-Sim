import {Luck} from './places.js';

// The two drivers who sit under a closed canopy breathe through a mask and
// have a radio. The breath follows the load on the body, the radio opens and
// closes now and then without a word.
export class Mask{
  constructor(){this.reset()}
  reset(){this.luck=new Luck(5);this.next=1.2;this.call=this.luck.span(14,30);this.effort=0}
  step(dt,worn,loads){
    if(!worn)return [];
    const events=[],g=loads?Math.hypot(loads.pilot_forward_g||0,loads.pilot_right_g||0,(loads.pilot_up_g??1)-1):0;
    // Effort builds over seconds and fades over half a minute.
    const goal=Math.min(1,g*.75);
    this.effort+=(goal-this.effort)*(1-Math.exp(-dt/(goal>this.effort?3:22)));
    this.next-=dt;
    if(this.next<0){
      const speed=.94+.34*this.effort;
      this.next=(3.7-1.35*this.effort)*this.luck.span(.92,1.12);
      events.push({type:'breath',gain:10**((78+7*this.effort+this.luck.span(-1.5,1.5)-120)/20),speed,cut:2600+2600*this.effort});
    }
    this.call-=dt;
    if(this.call<0){
      this.call=this.luck.span(28,85);
      events.push({type:'radio',length:this.luck.span(.07,.19),gain:10**((86-120)/20)});
    }
    return events;
  }
}
