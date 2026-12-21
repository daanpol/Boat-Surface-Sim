import {Vector3,MathUtils} from 'three';
import {SprayPool} from './spray.js';
import {hasLeg,workingArea} from './drives.js';

const {clamp,smoothstep}=MathUtils;
const capacity=3072,patches=192,foamLife=1.35;
const source=()=>({point:new Vector3(),velocity:new Vector3(),axis:new Vector3(),
  right:new Vector3(),up:new Vector3(),water:{},credit:0,upCredit:0});

// T = rho A V (V-U) at a nozzle. For a propeller, the equivalent ideal
// disk sees the mean of inflow and far-wake speed. These velocities seed
// spray only. The force on the craft has already been applied by Drives.
export function streamSpeed(jet,thrust,advance,rho,scale,type=jet?'jet':'stern'){
  const u=Math.max(0,advance),q=thrust/(rho*workingArea(type,scale));
  return jet ? .5*u+Math.sqrt(.25*u*u+q) : Math.sqrt(u*u+2*q);
}

export class DriveSpray extends SprayPool{
  constructor(scene){
    super(scene,'Drive spray',capacity,{lanes:24,rows:96});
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
    s.rate=s.upRate=s.power=s.apexTime=s.chop=0;
    if(!d.enabled||!(t.streamThrust>0)||(!jet&&!hasLeg(d))){s.credit=s.upCredit=0;return}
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
    if(s.power<.015){s.power=s.credit=s.upCredit=0;return}
    s.jet=jet;s.surface=surface;s.scale=scale;s.reverse=reverse;s.exposure=exposure;
    // Keep sound and foam intensity bounded while taller and wider tails
    // continue to grow above the reference rating. Smooth limits avoid
    // unbounded flight times with extreme user-entered powers.
    s.size=.68+.32*Math.min(3.2,energy);
    s.lift=(.44+.56*s.power)*(.75+.25*s.size)*(inboard?.36:1);
    // The aft stream follows the nozzle/shaft. The upper spray starts
    // where a blade actually exits the surface. Keep their rate budgets
    // independent so a submerged disc can still leave turbulent wash.
    s.speed=speed/Math.hypot(1,speed/(100*lengthScale));
    s.reach=Math.max(0,depth)*scale*(jet?.76:1.45);
    s.shear=Math.sqrt(t.streamThrust/(body.rho*unit.area));
    const rate=s.power*Math.sqrt(s.size)/lengthScale;
    s.rate=(jet?2200:surface?1590:1720)*rate;
    if(!jet&&!reverse&&unit.spin>0){
      const {blades,radius,tipSweep}=unit.rotor.userData;
      // The disc is tilted by trim, roll and steering. Solve for the
      // rising tip's intersection with the horizontal water plane.
      const rise=a.z*r.x-a.x*r.z,vertical=Math.hypot(rise,r.y);
      const level=depth/(radius*vertical);
      if(Math.abs(level)<1){
        const exit=Math.asin(level)-Math.atan2(r.y,rise);
        const phase=unit.rotor.rotation.z+tipSweep-exit,spacing=2*Math.PI/blades;
        s.period=spacing/unit.spin;
        s.pass=(phase-spacing*Math.floor(phase/spacing))/unit.spin;
        s.chop=Math.sqrt(1-level*level);
        const cos=radius*scale*Math.cos(exit),sin=radius*scale*Math.sin(exit);
        s.exitX=r.x*cos+(a.y*r.z-a.z*r.y)*sin;
        s.exitZ=r.z*cos+(a.x*r.y-a.y*r.x)*sin;
      }
    }
    s.upRate=(surface?3500:2400)*rate*s.chop;
    if(!s.upRate)s.upCredit=0;
    s.throwSpeed=s.speed*s.lift*(surface?.422:.34)*(.58+.42*s.chop);
    const vertical=jet?.46*s.shear:s.chop?s.throwSpeed:.29*s.speed*s.lift;
    s.apexTime=vertical*(1-.55*reverse)/9.80665;
  }

  _film(s,index){
    const {point:p,velocity:v,axis:a,right:r,water:w,scale,jet,surface,speed,reverse,power}=s;
    const root=Math.sqrt(scale),upLimit=30*root;
    // A short continuous sheet connects the aft stream to the hardware.
    // The bucket interrupts that sheet even if the pump is still running.
    const load=power*(1-reverse);
    const row=load>.05&&index<8&&this.film.emit(index,(jet?.46:surface?.48:.29)*root,scale,true);
    if(!row)return;
    for(let j=0;j<row.length;j++){
      const d=row[j],u=2*j/(row.length-1)-1;
      const aft=s.reach,side=u*scale*(jet?.136:.22);
      const ripples=Math.sin(27*this.time+index*2+u*6);
      const along=speed*(jet?.96:surface?.88:.78)*(1-.065*u*u);
      const cross=speed*u*(jet?.062:surface?.12:.21);
      const lift=speed*(jet?.156-.06*u*u:.21-.09*u*u)*s.lift*(1+.075*ripples);
      d.x=p.x+a.x*aft+r.x*side;
      d.z=p.z+a.z*aft+r.z*side;
      d.waterY=w.h;
      d.y=Math.max(w.h,p.y+(jet?a.y*aft+r.y*side:0))+.026*scale;
      d.vx=v.x+a.x*along+r.x*cross+s.up.x*lift;
      d.vz=v.z+a.z*along+r.z*cross+s.up.z*lift;
      d.vy=clamp(.45*(v.y+w.vy)+a.y*along+r.y*cross+s.up.y*lift,(jet?-upLimit:.3*root),upLimit);
      d.drag=(jet?.34:surface?.48:.73)/root;
      d.alpha=smoothstep(load,.045,.78)*(jet?1:.86);
    }
    if(s.upRate>0)for(const side of [-1,1])this._bladeSheet(s,index,side);
  }

  // Two sides of the aerated core share a rising ridge. Each row moves
  // under the same drag, gravity and wind as the released blade packets.
  _bladeSheet(s,index,side){
    const {point:p,velocity:v,axis:a,right:r,water:w,scale,speed}=s;
    const life=Math.min(1.45,.16+.054*s.throwSpeed);
    const row=this.film.emit(index+(side<0?8:16),life,scale,true);
    if(!row)return;
    for(let i=0;i<row.length;i++){
      const d=row[i],u=i/(row.length-1);
      const phase=this.time*14+index+u*2.7;
      const lift=s.throwSpeed*(.20+.78*u)*(.97+.014*Math.sin(phase));
      const along=speed*(.89+.10*u+.015*Math.sin(phase*1.7));
      const cross=speed*side*(.015+.072*(1-u))*(1+.12*Math.sin(phase));
      d.x=p.x+s.exitX+r.x*side*(1-u)*scale*.11;
      d.z=p.z+s.exitZ+r.z*side*(1-u)*scale*.11;
      d.waterY=w.h;d.y=w.h+.04*scale;
      d.vx=v.x+a.x*along+r.x*cross;
      d.vz=v.z+a.z*along+r.z*cross;
      d.vy=clamp(.45*(v.y+w.vy)+a.y*along+r.y*cross+lift,.3,30*Math.sqrt(scale));
      d.drag=.32/Math.sqrt(scale);
      d.alpha=smoothstep(s.power*s.chop,.08,.72);
    }
  }

  _emit(s,n,dt,passes=0){
    const {point:p,velocity:v,axis:a,right:r,water:w,scale,jet,surface,speed,reverse,power}=s;
    const root=Math.sqrt(scale),upLimit=30*root,blade=passes>0;
    for(let i=0;i<n;i++){
      const d=this.particles[this.count++];
      const back=!blade&&this.random()<reverse;
      const style=this.random();
      const sheet=style<(blade?.47:jet?.25:.17),mist=!sheet&&style<(blade?.85:.60);
      const side=this.random()*2-1;
      const fan=back?Math.sign(side):side;
      const radial=this.random()+this.random()-1;
      let age,along,lift,cross;
      if(blade){
        // Several blade passes can occur in a single 60 Hz tick. Release
        // a packet on each pass, clustered around the rising blade tip.
        const pass=Math.floor(i*passes/n);
        age=clamp(s.pass+pass*s.period+radial*.19*s.period,0,dt);
        const burst=.94+.06*Math.sin((this.time-s.pass-pass*s.period)*37);
        along=speed*(.84+.24*this.random());
        cross=speed*radial*(surface?.18:.26);
        lift=s.throwSpeed*burst*(.69+.36*this.random()-.14*radial*radial);
        d.x=p.x+s.exitX+r.x*side*.07*scale;
        d.z=p.z+s.exitZ+r.z*side*.07*scale;
        d.y=w.h;
      }else{
        age=dt*(i+this.random())/n;
        if(back){
          // Split bucket discharge. A reversing propeller boils forward too.
          along=-speed*(.14+.21*this.random());
          cross=speed*fan*(.30+.24*this.random());
          lift=speed*(.103+.195*this.random())*s.lift;
        }else if(jet){
          // The fast core stays close to the nozzle axis. Turbulence
          // strips slower droplets from the edges in proportion to load.
          const core=this.random()<.77;
          along=speed*(core?.89+.11*this.random():.60+.30*this.random());
          cross=speed*radial*(core?.085:.26);
          lift=core?speed*s.lift*(.10+.095*this.random()):
            s.shear*(.24+.24*this.random())*s.exposure;
        }else{
          along=speed*(.65+.35*this.random());
          cross=speed*radial*(surface?.28:.39);
          lift=speed*(.10+(surface?.112:.235)*this.random())*s.lift*(.62+.38*s.exposure);
        }
        const lateral=scale*(back?.22*fan:side*(jet?.125:.21));
        const aft=(back?.08*scale:s.reach)+this.random()*(jet?.10:.32)*scale;
        d.x=p.x+a.x*aft+r.x*lateral;
        d.z=p.z+a.z*aft+r.z*lateral;
        d.y=Math.max(w.h,p.y+(jet?a.y*aft+r.y*lateral:0));
      }
      // Break away in the moving outlet frame. Once airborne each parcel
      // is independent of later throttle changes, turns and hull heave.
      d.vx=v.x+a.x*along+r.x*cross+s.up.x*lift;
      d.vz=v.z+a.z*along+r.z*cross+s.up.z*lift;
      d.vy=clamp(.45*(v.y+w.vy)+a.y*along+r.y*cross+s.up.y*lift,(jet?-upLimit:.3*root),upLimit);
      d.blade=blade;
      d.x+=(d.vx-v.x)*age;
      d.z+=(d.vz-v.z)*age;
      // A stream can clear the low transom trough and land on a higher
      // part of the wake. Start checking for re-entry above mean level.
      d.waterY=Math.max(w.h,.23*scale);
      d.y+=scale*(.01+.095*this.random())+(d.vy-v.y)*age;
      d.age=age;d.seed=this.random();d.sheet=+sheet;d.mist=+mist;
      // Entrained droplets travel with the core for longer than loose mist.
      const entrained=mist&&(blade||jet||surface)&&style<(blade?.76:.48)&&!back;
      d.drag=(entrained?(blade?.24+.24*d.seed:.36+.47*d.seed):
        mist?1.95+1.6*d.seed:sheet?.24+.29*d.seed:1.08-.72*d.seed)/root;
      // At race speed each packet represents a larger volume of aerated
      // water. Grow its optical cross section within the fixed pool.
      const cloud=blade&&mist;
      const diameter=blade&&sheet?(.15+.40*d.seed)*(1+.43*s.chop):
        cloud?(.48+.65*d.seed)*(1+.74*smoothstep(speed/root,14,54)):
        mist?.32+.45*d.seed:sheet?.075+.12*d.seed:.009+.027*d.seed**2;
      // The narrow nozzle packs more parcels into each mist voxel.
      const opacity=blade&&sheet?.98:cloud?.52:mist?(entrained?.37:.23)*(jet?.25:1):sheet?.58:.93;
      d.diameter=scale*s.size*diameter;
      d.alpha=opacity*(.8+.32*d.seed)*Math.min(1,.38+1.4*power);
      d.life=blade?Math.min(3.2,.38*root+.21*d.vy):
        mist&&!entrained?(.55+.55*this.random())*root:Math.min(3,.25*root+.23*Math.max(0,d.vy));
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
      rate+=s.rate+s.upRate;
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
      const aft=Math.floor(s.credit);
      s.credit-=aft;
      // Accumulate between blade exits, including at low shaft speed.
      // Bound the deferred count when the throttle changes abruptly.
      s.upCredit+=s.upRate*dt*budget;
      const passes=s.upRate&&s.pass<dt?1+Math.floor((dt-s.pass)/s.period):0;
      const up=passes?Math.floor(s.upCredit):0;
      s.upCredit=Math.min(s.upCredit-up,capacity/this.sources.length*.1);
      const count=aft+up;
      if(!count)continue;
      this.reserve(count);
      this._film(s,i);
      this.fans.stern(s,i,dt,this.sources.length);
      if(aft)this._emit(s,aft,dt);
      if(up)this._emit(s,up,dt,passes);
      this.emissions+=count;
    }
  }
}
