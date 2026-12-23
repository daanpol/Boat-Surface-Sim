import {MathUtils} from 'three';
const {clamp}=MathUtils;
const g=9.80665,unit=x=>clamp(x,0,1);

// Finds the blows of the sea in the motion of the hull. The change of the
// total upward force from one physics step to the next is what a slam radiates
// as sound. That holds for a ripple and for a landing alike, and does not
// depend on how the solver splits its loads.
export class Blows{
  constructor(){this.reset()}
  reset(){
    this.vy=undefined;this.force=1;this.rise=0;this.top=0;this.climbing=false;this.air=0;this.flight=0;
    this.last=-9;this.time=0;this.list=[];this.at=[0,0];
  }
  // After every physics step. dt is the length of that step.
  step(body,dt=1/60){
    const {v,mass,stats}=body;
    this.time+=dt;
    if(this.vy===undefined){this.vy=v.y;return}
    // Upward force per weight: 1 afloat, 0 in free flight.
    const force=1+(v.y-this.vy)/(dt*g),jump=force-this.force;
    this.vy=v.y;this.force=force;
    if(!(stats.wetted>0)){this.air+=dt;this.rise=this.top=0;this.climbing=false;return}
    if(this.air>0){this.flight=this.air;this.air=0}
    if(jump>.012){
      this.rise+=jump;
      if(jump>=this.top){this.top=jump;this.climbing=true}
    }
    // The blow falls when the rise is steepest, one step later we know it.
    if(this.climbing&&jump<this.top*.98&&this.top>.022&&this.time-this.last>.055){
      this.climbing=false;this.last=this.time;
      this.list.push(this.describe(body,this.rise+Math.max(0,jump)*1.4,this.top,mass));
      this.flight=0;
    }
    if(jump<=.012){this.rise*=.5;this.top*=.55;if(this.top<.02)this.climbing=false}
  }
  // Where: the contacts that close fastest carry the blow.
  describe(body,strength,edge,mass){
    let x=0,z=0,w=0;
    const add=(list,n)=>{
      for(let i=0;i<n;i++){
        const c=list[i],k=(c.impact||0)**2*(c.slamN>0?3:1);
        if(!(k>.02))continue;
        x+=k*(c.ax+c.bx)*.5;z+=k*(c.az+c.bz)*.5;w+=k;
      }
    };
    add(body.bowContacts??[],body.bowCount??0);
    if(!w)add(body.aftContacts??[],body.aftCount??0);
    if(w)this.at=[x/w,z/w];
    const U=Math.hypot(body.v.x,body.v.z);
    return {time:this.time,strength,edge,flight:this.flight,x:this.at[0],z:this.at[1],speed:U,mass};
  }
  take(){const list=this.list;this.list=[];return list}
}

// One blow in the terms of the audio thread. Pressures at 1 m, unit 120 dB.
// hull: the blow entry of hullSound(), so wood thumps and carbon cracks.
export function slamEvent(b,hull,delay){
  // Water gives way under a hard blow, so the pressure grows ever slower.
  const s=b.strength/(1+.35*b.strength),big=(b.mass/3500)**.22;
  // Steep and fast blows are sharp, a hull that settles into a swell thuds.
  const bright=unit(.1+.85*unit(b.edge/.95)+b.speed/140+.25*unit(b.flight/.5));
  const crack=.82*hull.sharp*big*s**1.2*(.35+.65*bright);
  const heavy=unit((b.strength-.7)/3);
  return {type:'slam',delay:Math.max(0,delay),crack,bright,in:1,
    boom:.72*big*s**1.1,hz:hull.hz,length:(.17+.09*s)*hull.length,
    splash:heavy>0?(.12+.75*heavy)*big:0,fall:heavy>0?.1+.26*heavy:0,
    tools:b.strength>1.8?.03*Math.min(4,b.strength):0,weight:unit(s/1.5),strength:b.strength,x:b.x,z:b.z};
}
