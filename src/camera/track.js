// What a camera operator knows about the boat: where it is heading, how it
// speeds up, whether it flies, how hard it has just landed. Every camera reads
// this one record. It follows trial time, so a pause holds every camera still.
//
// Bearings are clockwise from north: ahead = (sin b, -cos b), right = (cos b, sin b).
import {MathUtils,Vector3} from 'three';
import {Spring,ease,wrap} from './motion.js';

const {clamp,smoothstep}=MathUtils,g=9.80665;
const ahead=new Vector3(),right=new Vector3();

export class Track{
  constructor(){
    this.level=new Spring();this.v=new Vector3();
    this.body=null;this.time=NaN;
  }
  // Time since the last frame in trial seconds, 0 on a cut. `cut` tells that
  // nothing of the past may be used.
  update(time,group,body,boat){
    const cut=this.body!==body||!(time>=this.time)||time-this.time>1.5;
    const dt=this.dt=cut?0:time-this.time;
    this.cut=cut;this.body=body;this.time=time;
    if(!cut&&!dt)return this;
    const p=group.position,v=body.v,draft=boat.designDraft??.25*boat.height;
    ahead.set(0,0,-1).applyQuaternion(body.q);right.set(1,0,0).applyQuaternion(body.q);
    this.x=p.x;this.y=p.y;this.z=p.z;
    this.speed=Math.hypot(v.x,v.z);
    this.heading=Math.atan2(ahead.x,-ahead.z);
    // The path is the hull axis at a crawl and mostly the real course at speed,
    // so a sliding boat shows its side.
    const slip=wrap(Math.atan2(v.x,-v.z)-this.heading);
    const running=this.speed>.5&&Math.abs(slip)<1.7?smoothstep(this.speed,3,9):0;
    const path=wrap(this.heading+.6*running*clamp(slip,-.9,.9));
    const bank=-Math.asin(clamp(right.y,-1,1)),pitch=Math.asin(clamp(ahead.y,-1,1));
    const turn=-(body.omega?.y??0);
    const s=body.stats,wet=s?.wetted===undefined||s.wetted>.004*boat.length*boat.beam;
    if(cut){
      Object.assign(this,{path,bank,pitch,turn,surge:0,jolt:0,air:0,flight:0,landed:0});
      this.level.set(p.y+draft,0);
    }else{
      const push=clamp((v.x-this.v.x)*Math.sin(this.heading)-(v.z-this.v.z)*Math.cos(this.heading),-14*dt,14*dt)/dt;
      this.surge+=(push-this.surge)*ease(4,dt);
      this.turn+=(turn-this.turn)*ease(7,dt);
      this.bank+=(bank-this.bank)*ease(5,dt);
      this.pitch+=(pitch-this.pitch)*ease(3,dt);
      this.path=path;
      // A blow is upward acceleration beyond what a swell can do.
      const blow=clamp(((v.y-this.v.y)/dt/g-.35)/3,0,1);
      this.jolt=Math.max(this.jolt*Math.exp(-3.6*dt),blow);
      this.landed=wet&&this.air>.25?this.air:this.landed*Math.exp(-2*dt);
      this.air=wet?0:this.air+dt;
      // The camera follows the way of the boat, not its hops. In the air it
      // hardly follows, so a jump stays a jump.
      this.level.step(p.y+draft,dt,this.air>.08?1.3:3.1);
    }
    this.v.copy(v);
    return this;
  }
}
