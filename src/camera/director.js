// The producer of the broadcast. Decides which camera is on air and for how
// long. Pure logic: it reads what is known about the boat and answers with a
// view, the cameras do the rest.
//
// A shot is {view, mount?, side?, hold, wish?}. views: see src/pilot.js.
import {MathUtils} from 'three';
const {clamp}=MathUtils;

// share   how often, before the situation is weighed
// hold    shortest and longest time on air in seconds
const cast={
  trackside:{view:14,share:1.25,hold:[4,10]},
  pass:{view:10,share:.6,hold:[2.4,5]},
  helicopter:{view:11,share:1.1,hold:[8,15]},
  onboard:{view:13,share:.8,hold:[3.2,5.5]},
  drone:{view:15,share:.85,hold:[6,10]},
  helm:{view:3,share:.4,hold:[3.5,6]},
  chase:{view:12,share:.3,hold:[4,6.5]}
};
const kindOf=view=>Object.keys(cast).find(k=>cast[k].view===view);
const attached=new Set(['onboard','helm','chase']);

export class Director{
  constructor(random=Math.random){this.random=random;this.reset()}
  reset(){this.past=[];this.shot=null;this.start=0}
  // state: {time, speed, air, jumpIn, landed, place (0..1), heli (0..1), over}
  //   air      seconds the boat has been flying
  //   jumpIn   seconds until the next known leap of a recording, or undefined
  //   place    how good the best trackside camera would be now
  //   heli     how good the helicopter picture is now
  //   over     the camera on air has nothing left to show
  // Returns a new shot, or null to stay.
  step(state){
    const {shot}=this,age=state.time-this.start;
    if(shot&&age>=0){
      // Nobody cuts away from a boat in the air, or in the second after it.
      if(!state.over&&(state.air>.12||state.landed>.3)&&age<shot.hold+4)return null;
      if(age<1.6)return null;
      if(!state.over&&age<shot.hold)return null;
      // Wait a moment when a leap is about to come and this camera sees it.
      if(!state.over&&state.jumpIn<1.1&&!attached.has(shot.kind)&&age<shot.hold+3)return null;
    }
    return this.cut(state);
  }
  weigh(kind,s){
    let w=cast[kind].share;
    const last=this.past.at(-1),before=this.past.at(-2);
    if(kind===last)return kind==='trackside'&&s.place>.55?.35*w:0;
    if(kind===before)w*=.35;
    // Two cameras on the hull in a row lose the place. Go outside in between.
    if(attached.has(kind)&&attached.has(last))w*=.15;
    if(kind==='trackside')w*=s.place<.1?0:.5+1.6*s.place;
    if(kind==='pass')w*=s.speed>9?1:.1;
    if(kind==='helicopter')w*=s.heli===undefined?1:s.heli<.35?0:.4+s.heli;
    if(kind==='onboard')w*=.5+.8*clamp(s.speed/20,0,1);
    if(s.jumpIn>.8&&s.jumpIn<4)w*={trackside:2.4,pass:1.4,drone:1.8,helicopter:.8,onboard:.7,helm:.4,chase:.4}[kind];
    return w;
  }
  cut(s){
    const kinds=Object.keys(cast),weights=kinds.map(k=>this.weigh(k,s)),sum=weights.reduce((a,b)=>a+b,0);
    let k='drone';
    if(sum>0){
      let r=this.random()*sum;
      k=kinds[weights.findIndex(w=>(r-=w)<0)]??k;
    }
    const [a,b]=cast[k].hold,side=this.past.length&&this.random()<.7?this.side:-(this.side??1);
    const shot={kind:k,view:cast[k].view,hold:a+(b-a)*this.random(),side};
    if(k==='onboard')shot.mount=Math.floor(this.random()*3);
    if(k==='helicopter')shot.wish=['closer','ahead','tele','wider','low','high'][Math.floor(this.random()*6)];
    this.side=side;
    this.past.push(k);if(this.past.length>6)this.past.shift();
    this.start=s.time;
    return this.shot=shot;
  }
}
export {kindOf};
