import {Vector3,MathUtils} from 'three';
import {SprayPool} from './spray.js';
import {hasLeg,workingArea} from './drives.js';

const {clamp,smoothstep}=MathUtils;
const capacity=3072,patches=192,foamLife=1.35;
const source=()=>({point:new Vector3(),velocity:new Vector3(),axis:new Vector3(),
  right:new Vector3(),up:new Vector3(),water:{},credit:0});

// T = rho A V (V-U) at a nozzle. For a propeller, the equivalent ideal
// disk sees the mean of inflow and far-wake speed. These velocities seed
// spray only. The force on the craft has already been applied by Drives.
export function streamSpeed(jet,thrust,advance,rho,scale,type=jet?'jet':'stern'){
  const u=Math.max(0,advance),q=thrust/(rho*workingArea(type,scale));
  return jet ? .5*u+Math.sqrt(.25*u*u+q) : Math.sqrt(u*u+2*q);
}

export class DriveSpray extends SprayPool{
  constructor(scene){
    super(scene,'Drive spray',capacity,8);
    this.sources=[];
    this.foam=Array.from({length:patches},()=>({}));
    this.reset();
  }

  reset(){
    this.clearPool();
    this.seed=0x5ca1ab1e;
    this.time=this.hits=this.next=this.used=this.jetIntensity=this.sternIntensity=0;
    this.sources.length=0;
  }

  _source(s,d,unit,t,body,sea){
    const jet=d.type==='jet',surface=d.type==='arneson',inboard=d.type==='shaft';
    s.rate=s.power=s.apexTime=0;
    if(!d.enabled||!(t.streamThrust>0)||(!jet&&!hasLeg(d))){s.credit=0;return}
    const {point:p,velocity:v,axis:a,right:r,water:w}=s;
    const {joint,root,scale}=unit;
    p.copy(unit.outlet).applyQuaternion(joint.quaternion).add(joint.position)
      .applyQuaternion(root.quaternion).multiplyScalar(scale).add(root.position).sub(body.cg).applyQuaternion(body.q);
    v.crossVectors(body.omega,p).add(body.v);
    p.add(body.pos);
    a.set(0,0,1).applyQuaternion(joint.quaternion).applyQuaternion(root.quaternion).applyQuaternion(body.q);
    r.set(1,0,0).applyQuaternion(joint.quaternion).applyQuaternion(root.quaternion).applyQuaternion(body.q);
    // Emit in the rolled jet frame. Gravity and wind remain world-space.
    if(jet)s.up.crossVectors(a,r);else s.up.set(0,1,0);
    sea.sample(p.x,p.z,w);
    const reverse=jet?t.bucket:+(t.thrust<0);
    const advance=(a.x*(w.vx-v.x)+a.y*(w.vy-v.y)+a.z*(w.vz-v.z))*(jet||!reverse?1:-1);
    // A deeply submerged stream entrains water without throwing it into
    // the air. Let the visible fraction change continuously at the surface.
    const depth=(w.h-p.y)/scale;
    const exposure=1-smoothstep(depth,jet?.18:.16,jet?.81:1.04);
    const speed=streamSpeed(jet,t.streamThrust,advance,body.rho,scale,d.type);
    // Froude-similar installations scale thrust with L³ and shaft power
    // with L^3.5. The stream momentum sets the speed, while the power per
    // working area controls break-up and entrainment. Including the wet
    // fraction prevents a ventilated propeller from throwing a solid jet.
    const lengthScale=Math.sqrt(scale),volume=scale**3;
    const load=Math.sqrt(t.streamThrust/(volume*(jet?15500:14000)));
    const watts=t.shaftWatts*(t.immersion??1);
    const energy=Number.isFinite(watts)
      ? Math.cbrt(watts/(volume*lengthScale*(jet?237000:193000))) : load;
    const strength=Math.sqrt(load*energy);
    s.power=Math.min(1,strength)*exposure*(inboard?.24:1);
    if(s.power<.015){s.power=s.credit=0;return}
    s.jet=jet;s.surface=surface;s.scale=scale;s.reverse=reverse;s.exposure=exposure;
    // Keep sound and foam intensity bounded while taller and wider tails
    // continue to grow above the reference rating. Smooth limits avoid
    // unbounded flight times with extreme user-entered powers.
    s.size=.68+.32*Math.min(3.2,energy);
    s.lift=(.44+.56*s.power)*(.75+.25*s.size)*(inboard?.36:1);
    s.speed=speed/Math.hypot(1,speed/(76*lengthScale));
    s.reach=Math.max(0,depth)*scale*(jet?.76:1.45);
    s.rate=(jet?1820:surface?1900:1590)*s.power*Math.sqrt(s.size)/lengthScale;
    s.apexTime=s.speed*s.lift*(surface?.50:jet?.43:.32)*(1-.55*reverse)/9.80665;
  }

  _emit(s,n,dt,index){
    const {point:p,velocity:v,axis:a,right:r,water:w,scale,jet,surface,speed,reverse,power}=s;
    const root=Math.sqrt(scale);
    const upLimit=30*root;
    const pulse=.98+.065*Math.sin(24*this.time+index*2)+.052*Math.sin(43*this.time+index);
    // Resolve the forward pump core or the top of the propeller wash.
    // Buckets divert the rest into the existing split, atomised plumes.
    const load=power*(1-reverse);
    const row=load>.05&&this.film.emit(index,(jet?.35:surface?.30:.20)*root,scale);
    if(row)for(let j=0;j<row.length;j++){
      const d=row[j],u=2*j/(row.length-1)-1;
      const aft=s.reach,side=u*scale*(jet?.136:.22);
      const ripples=Math.sin(27*this.time+index*2+u*6);
      const along=speed*(jet?.876:surface?.81:.73)*(1-.085*u*u);
      const cross=speed*u*(jet?.091:surface?.16:.24);
      const lift=speed*(jet?.424-.13*u*u:surface?.49-.19*u*u:.275-.10*u*u)*s.lift
        *(.66+.34*s.exposure)*pulse*(1+.043*ripples);
      d.x=p.x+a.x*aft+r.x*side;
      d.z=p.z+a.z*aft+r.z*side;
      d.waterY=w.h;
      d.y=Math.max(w.h,p.y+(jet?a.y*aft+r.y*side:0))+.026*scale;
      d.vx=v.x+a.x*along+r.x*cross+s.up.x*lift;
      d.vz=v.z+a.z*along+r.z*cross+s.up.z*lift;
      d.vy=clamp(.45*(v.y+w.vy)+a.y*along+r.y*cross+s.up.y*lift,(jet?-upLimit:.3*root),upLimit);
      d.drag=(jet?.34:surface?.48:.73)/root;
      d.alpha=smoothstep(load,.045,.78)*(jet?.84:.68);
    }
    for(let i=0;i<n;i++){
      const d=this.particles[this.count++];
      const back=this.random()<reverse;
      const style=this.random();
      const sheet=style<(jet?.25:.17),mist=!sheet&&style<.60;
      const side=this.random()*2-1;
      const fan=back?Math.sign(side):side;
      const radial=(this.random()+this.random()-1);
      const lateral=scale*(back?.22*fan:side*(jet?.125:.21));
      const aft=(back?.08*scale:s.reach)+this.random()*(jet?.10:.32)*scale;
      // Break-up is empirical. A jet has a coherent arcing centre and a
      // lower shear layer. A propeller throws a broad, lower, torn fan.
      // Bucket interception turns the stream into two outward boils.
      let axial,up,spread;
      if(back){
        axial=-.14-.21*this.random();
        spread=fan*(.30+.24*this.random());
        up=.103+.195*this.random();
      }else if(jet){
        const core=this.random()<.68;
        axial=core?.81+.098*this.random():.54+.35*this.random();
        // The centre of the jet is narrow. Atomised water on its
        // periphery sprays further from the axis in both directions.
        spread=radial*(core?(sheet?.074:.137):.30);
        up=core?.425+radial*.053+(this.random()-.5)*(sheet?.081:.16):.066+.26*this.random();
        up*=pulse*(.66+.34*s.exposure);
      }else if(surface){
        // A blade exiting the air-water interface lifts a higher, more
        // concentrated plume above the wider spray at the disc edges.
        axial=.67+.21*this.random();
        spread=radial*.31;
        up=(.36+.20*this.random()-.14*radial*radial)*pulse*(.59+.41*s.exposure);
      }else{
        axial=.50+.43*this.random();
        spread=radial*.44;
        up=(.114+.31*this.random())*(.56+.44*s.exposure)*pulse;
      }
      const lift=speed*up*s.lift;
      // Break away in the moving outlet frame. Once airborne each parcel
      // is independent of later throttle changes, turns and hull heave.
      const along=speed*axial,cross=speed*spread;
      d.vx=v.x+a.x*along+r.x*cross+s.up.x*lift;
      d.vz=v.z+a.z*along+r.z*cross+s.up.z*lift;
      d.vy=clamp(.45*(v.y+w.vy)+a.y*along+r.y*cross+s.up.y*lift,(jet?-upLimit:.3*root),upLimit);
      const age=dt*(i+this.random())/n;
      d.x=p.x+a.x*aft+r.x*lateral+(d.vx-v.x)*age;
      d.z=p.z+a.z*aft+r.z*lateral+(d.vz-v.z)*age;
      // A stream can clear the low transom trough and land on a higher
      // part of the wake. Start checking for re-entry above mean level.
      d.waterY=Math.max(w.h,.23*scale);
      d.y=Math.max(w.h,p.y+(jet?a.y*aft+r.y*lateral:0))+scale*(.01+.095*this.random())+(d.vy-v.y)*age;
      d.age=age;d.seed=this.random();d.sheet=+sheet;d.mist=+mist;
      // Entrained droplets travel with the core for longer than loose mist.
      const entrained=mist&&(jet||surface)&&style<.48&&!back;
      d.drag=(entrained?.36+.47*d.seed:mist?1.95+1.6*d.seed:sheet?.24+.29*d.seed:1.08-.72*d.seed)/root;
      d.diameter=scale*s.size*(entrained?.29+.32*d.seed:mist?.27+.42*d.seed:sheet?.075+.12*d.seed:.009+.027*d.seed**2);
      d.alpha=(entrained?.30:mist?.19:sheet?.58:.93)*(.8+.32*d.seed)*Math.min(1,.38+1.4*power);
      d.life=mist&&!entrained?(.55+.55*this.random())*root:Math.min(3,.25*root+.23*Math.max(0,d.vy));
      d.foam=sheet||entrained?power:0;d.scale=scale;
      this._release(d,v.x,v.y,v.z);
    }
  }

  // Thin the re-entry samples into a bounded trail of world-space foam
  // patches. The trail survives the pump stopping and follows old turns.
  onHit(d){
    if(!d.foam||++this.hits%7)return;
    const p=this.foam[this.next];
    p.x=d.x;p.z=d.z;p.time=this.time;p.scale=d.scale;
    p.power=d.foam*clamp(-d.vy/(4*Math.sqrt(d.scale)),.32,1);
    this.next=(this.next+1)%patches;
    this.used=Math.min(patches,this.used+1);
  }

  get active(){return this.used>0||this.intensity>0}

  stampWake(wake){
    for(const s of this.sources){
      if(!s.power)continue;
      for(let j=0;j<3;j++){
        const fraction=j?s.reverse*.77:1-s.reverse;
        if(!fraction)continue;
        const dx=j?(j===1?1:-1)*.86:0,dz=j?-.33:1;
        const x=s.axis.x*dz+s.right.x*dx,z=s.axis.z*dz+s.right.z*dx;
        for(let i=0;i<8;i++){
          const dist=i*s.scale*(j?.24:.43);
          const glow=255*s.power*fraction*(1-.097*i);
          wake._stamp(s.point.x+x*dist,s.point.z+z*dist,s.scale*(.53+i*.10),
            glow,glow,glow*.52,glow);
        }
      }
    }
    for(let i=0;i<this.used;i++){
      const p=this.foam[(this.next+patches-1-i)%patches],age=(this.time-p.time)/foamLife;
      const glow=235*p.power*(1-age)**2;
      wake._stamp(p.x,p.z,(.52+age*.83)*p.scale,glow,glow*.85,glow*.42,glow);
    }
  }

  step(dt,body,sea,drives,env){
    if(!(dt>0))return;
    this.time+=dt;
    this._advance(dt,sea,env);
    while(this.used&&this.time-this.foam[(this.next+patches-this.used)%patches].time>=foamLife)this.used--;
    this.jetIntensity=this.sternIntensity=0;
    let rate=0,apexTime=0;
    this.sources.length=drives.items.length;
    for(let i=0;i<drives.items.length;i++){
      const s=this.sources[i]??=source();
      this._source(s,drives.items[i],drives.units[i],drives.telemetry[i],body,sea);
      rate+=s.rate;
      apexTime=Math.max(apexTime,s.apexTime);
      if(s.jet)this.jetIntensity=Math.max(this.jetIntensity,s.power);
      else this.sternIntensity=Math.max(this.sternIntensity,s.power);
    }
    this.intensity=Math.max(this.jetIntensity,this.sternIntensity);
    // Give fast streams time to reach their apex even when several
    // pumps share the fixed pool. Never drop an entire outlet.
    const limit=Math.min(4050,capacity/Math.max(.5,Math.min(3,apexTime)*1.13));
    const budget=Math.min(1,limit/Math.max(1,rate));
    for(let i=0;i<this.sources.length;i++){
      const s=this.sources[i];
      s.credit+=s.rate*dt*budget;
      const count=Math.floor(s.credit);
      if(!count)continue;
      s.credit-=count;
      this.reserve(count);
      this._emit(s,count,dt,i);
      this.emissions+=count;
    }
  }
}
