import {fanDrop} from './spray-motion.js';
import {MathUtils} from 'three';
const {clamp,smoothstep}=MathUtils;
const flights=512,patches=3072,maxLife=9;

// Keep representative parcels independent of the renderer's short-lived
// sheet and droplet pools. A parcel can finish its flight after its parent
// has dispersed, been recycled, or stopped emitting in a turn.
export class SpraySettling {
  constructor(){
    this.air=[];
    this.foam=[];
    this.water={};
    this.reset();
  }

  reset(){
    this.time=this.count=this.used=this.next=this.fans=this.drops=0;
  }

  release(d,fan){
    // Separate strides prevent the denser source from starving the other.
    if(fan?this.fans++%23:this.drops++%37)return;
    if(this.count>=flights)return;
    const p=this.air[this.count++]??=fanDrop();
    p.x=d.x;p.y=d.y;p.z=d.z;
    p.vx=d.vx;p.vy=d.vy;p.vz=d.vz;p.drag=d.drag;
    p.aero=d.aero??0;
    p.life=d.life;p.age=d.age;p.seed=d.seed;
    p.size=fan?d.size:d.diameter;
    p.load=clamp(d.alpha*(fan?1.6:d.sheet?1.12:d.mist?1.5:.38),0,1);
    p.mean=fan?d.mean:d.waterY;
    // A packet represents a strip shed by a moving source. Retain its
    // release heading so a later turn cannot swing the strip around.
    const vx=fan?d.sx:d.sourceX,vz=fan?d.sz:d.sourceZ;
    const speed=Math.hypot(vx,vz);
    p.fx=speed>.01?vx/speed:0;p.fz=speed>.01?vz/speed:1;
    p.stretch=1+1.6*smoothstep(speed,1,24);
  }

  advance(dt,sea,height,windX,windZ,advanceDrop,mist){
    this.time+=dt;
    while(this.used&&this.time-this.oldest.time>=maxLife)this.used--;
    let live=0;
    for(let i=0;i<this.count;i++){
      const d=this.air[i];
      d.age+=dt;
      const rising=d.vy>0;
      advanceDrop(d,dt,windX,windZ);
      if(rising&&d.vy<=0)mist?.emit(d);
      if(d.vy<0&&d.y<Math.max(0,d.mean)+height+1){
        const w=this.water;
        sea.sample(d.x,d.z,w);
        if(d.y<=w.h){
          this.land(d,w);
          continue;
        }
      }
      if(d.age>7)continue;
      if(live!==i){this.air[i]=this.air[live];this.air[live]=d}
      live++;
    }
    this.count=live;
  }

  land(d,w){
    const p=this.foam[this.next]??={};
    this.next=(this.next+1)%patches;
    this.used=Math.min(this.used+1,patches);
    const impact=smoothstep((w.vy??0)-d.vy,0,6);
    p.time=this.time;p.x=d.x;p.z=d.z;
    // The impact loses most of its horizontal momentum. Let the remaining
    // impulse die away quickly and the rafts spread as the bubbles drain.
    p.dx=clamp(.042*d.vx+.17*(w.vx??0),-1.6,1.6);
    p.dz=clamp(.042*d.vz+.17*(w.vz??0),-1.6,1.6);
    p.size=clamp(.36+.92*d.size+.31*impact,.29,1.9);
    p.fx=d.fx;p.fz=d.fz;p.stretch=d.stretch;
    p.power=d.load*(.68+.32*impact);
  }

  recent(i){return this.foam[(this.next+patches-1-i)%patches]}
  get oldest(){return this.recent(this.used-1)}
  active(life){return this.used>0&&this.time-this.recent(0).time<life}

  stamp(wake,gain){
    if(!(gain>0))return;
    for(let i=0;i<this.used;i++){
      const p=this.recent(i);
      const age=this.time-p.time;
      if(age>=wake.life)break;
      const spread=Math.sqrt(age),drift=1-Math.exp(-age*1.9);
      const fade=1-smoothstep(age/wake.life,.04,1);
      const power=255*Math.min(1,gain*p.power)*fade;
      if(power<1)continue;
      wake.deposit(p.x+drift*p.dx,p.z+drift*p.dz,
        p.size*(.58+.52*spread),power*(.74+.14*fade),power*(.74-.21*fade),p);
    }
  }
}
