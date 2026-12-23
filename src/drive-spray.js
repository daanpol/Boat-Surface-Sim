import {Vector3,MathUtils} from 'three';
import {Tally,source as emitter} from './spray/emitters.js';
import {hasLeg,workingArea} from './drives.js';

const {clamp,smoothstep}=MathUtils;
const outlet=()=>({point:new Vector3(),velocity:new Vector3(),axis:new Vector3(),
  right:new Vector3(),up:new Vector3(),water:{},wash:new Tally(),blades:new Tally(),edge:new Tally(),
  drops:new Tally(),mists:new Tally()});

// Parcels per second and m² of drop cross section per second for one unit at
// its reference power. Both grow with the installation as noted in _source.
const parcels={jet:14500,wash:10000,blades:21000,surface:33000};
const areas={jet:300,wash:170,blades:520,surface:980};
// Clusters that may be in the air at once from all drives, High quality.
const airborne=145000;

// T = rho A V (V-U) at a nozzle. For a propeller, the equivalent ideal
// disk sees the mean of inflow and far-wake speed. These velocities seed
// spray only. The force on the craft has already been applied by Drives.
export function streamSpeed(jet,thrust,advance,rho,scale,type=jet?'jet':'stern'){
  const u=Math.max(0,advance),q=thrust/(rho*workingArea(type,scale));
  return jet ? .5*u+Math.sqrt(.25*u*u+q) : Math.sqrt(u*u+2*q);
}

// Sources behind propellers and nozzles. Adds emitters for the step and keeps
// the state that sound and wake read. Parcels live on the graphics card.
export class DriveSpray{
  constructor(list){
    this.list=list;this.spec=emitter();
    this.sources=[];
    this.reset();
  }

  reset(){
    this.time=this.intensity=this.jetIntensity=this.sternIntensity=0;
    this.sources.length=0;
  }

  _quiet(s){for(const t of [s.wash,s.blades,s.edge,s.drops,s.mists])t.reset()}

  _source(s,d,unit,t,body,sea){
    const jet=d.type==='jet',surface=d.type==='arneson',inboard=d.type==='shaft';
    s.power=s.apexTime=s.chop=0;
    if(!d.enabled||!(t.streamThrust>0)||(!jet&&!hasLeg(d)))return this._quiet(s);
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
    s.power=Math.min(1,Math.sqrt(load*energy))*exposure*(inboard?.24:1);
    if(s.power<.015){s.power=0;return this._quiet(s)}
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
    s.rate=s.power*Math.sqrt(s.size)/lengthScale;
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
    s.throwSpeed=s.speed*s.lift*(surface?.422:.34)*(.58+.42*s.chop);
    const lifted=jet?.46*s.shear:s.chop?s.throwSpeed:.29*s.speed*s.lift;
    s.apexTime=lifted*(1-.55*reverse)/9.80665;
  }

  // Everything an outlet throws shares its frame. Vectors here are full
  // speeds, so that an emitter only sets the ranges of its fan.
  _place(s,index,x,y,z,width,rise){
    const e=this.spec,{velocity:v,axis:a,right:r,up,water:w,speed,scale}=s,root=Math.sqrt(scale);
    e.originX=x-.5*width*r.x;e.originY=y-.5*width*r.y*(s.jet?1:0);e.originZ=z-.5*width*r.z;
    e.edgeX=width*r.x;e.edgeY=s.jet?width*r.y:0;e.edgeZ=width*r.z;
    e.sourceX=v.x;e.sourceY=v.y;e.sourceZ=v.z;
    e.baseX=v.x;e.baseY=.45*(v.y+w.vy);e.baseZ=v.z;
    e.sideX=r.x*speed;e.sideY=r.y*speed;e.sideZ=r.z*speed;
    e.runX=a.x*speed;e.runY=a.y*speed;e.runZ=a.z*speed;
    const top=Math.min(30*root,rise);
    e.riseX=up.x*top;e.riseY=up.y*top;e.riseZ=up.z*top;
    e.family=1;e.bond=e.beat=e.phase=0;e.lane=400+57*index;e.reach=width;
    e.life=6;
    return e;
  }

  _add(s,e,n,area,drops,mists){
    if(!n)return;
    e.area=area/n;
    // Only fast water is torn into droplets fine enough to hang in the air.
    this.list.add(e,n,s.drops.take(drops*n),s.mists.take(mists*n*(.05+.95*smoothstep(s.speed,9,38))));
  }

  // Low, broad wash behind a propeller. It stays close to the water.
  _wash(s,index,dt,budget){
    const {point:p,axis:a,water:w,scale,size,power,reverse,lift,speed,exposure}=s,root=Math.sqrt(scale);
    const forward=1-reverse,density=this.list.density;
    const n=forward?s.wash.take(dt*parcels.wash*s.rate*forward*budget*density):0;
    const e=this._place(s,index,p.x+a.x*s.reach,w.h+.03*scale,p.z+a.z*s.reach,.42*scale,speed*lift*(.62+.38*exposure));
    e.side0=-.27;e.side1=.27;e.run0=.60;e.run1=1;e.rise0=.03;e.rise1=.27;
    e.slow=.62;e.core=.35;e.chaos=.022*speed+.3;e.ragged=.42;e.streaks=.55;
    e.size=.060*scale*size;e.bead=.011;e.drag=.62/root;e.aero=.05;
    this._add(s,e,n,areas.wash*power*size*scale**2*forward*dt,.55,.009);
  }

  // The rising blade throws a tall, narrow ridge. Single passes stay visible
  // as cross stripes, bumps along the crest come from the ragged wake.
  _bladeFan(s,index,dt,budget){
    const {point:p,water:w,scale,size,power,surface,throwSpeed}=s,root=Math.sqrt(scale);
    if(!(s.chop>0))return s.blades.reset();
    const rate=(surface?parcels.surface:parcels.blades)*s.rate*s.chop;
    const n=s.blades.take(dt*rate*budget*this.list.density);
    const e=this._place(s,index,p.x+s.exitX,w.h+.04*scale,p.z+s.exitZ,.30*scale,throwSpeed);
    e.side0=-.085;e.side1=.085;e.run0=.90;e.run1=1.16;e.rise0=.16;e.rise1=surface?1.10:1.45;
    e.slow=.80;e.core=.30;e.chaos=.012*s.speed+.3;e.ragged=.66;e.streaks=.60;
    e.beat=s.period;e.phase=s.pass;
    e.size=.066*scale*size;e.bead=.012;e.drag=.20/root;e.aero=surface?.024:.034;
    this._add(s,e,n,(surface?areas.surface:areas.blades)*power*size*scale**2*s.chop*dt,.60,.013);
  }

  // A directed jet keeps a fast core. Slower drops strip from its edge.
  _jet(s,index,dt,budget){
    const {point:p,axis:a,water:w,scale,size,power,reverse,lift,shear,exposure,speed}=s,root=Math.sqrt(scale);
    const forward=1-reverse,density=this.list.density;
    if(!forward)return;
    const y=Math.max(w.h,p.y+a.y*s.reach)+.03*scale,area=areas.jet*power*size*scale**2*forward*dt;
    let e=this._place(s,index,p.x+a.x*s.reach,y,p.z+a.z*s.reach,.25*scale,speed*lift);
    e.side0=-.075;e.side1=.075;e.run0=.88;e.run1=1;e.rise0=.09;e.rise1=.205;
    e.slow=.92;e.core=.5;e.chaos=.012*speed+.2;e.ragged=.30;e.streaks=.45;
    e.size=.042*scale*size;e.bead=.010;e.drag=.34/root;e.aero=.030;
    this._add(s,e,s.wash.take(dt*.72*parcels.jet*s.rate*forward*budget*density),.72*area,.5,.006);
    e=this._place(s,index+.4,p.x+a.x*s.reach,y,p.z+a.z*s.reach,.25*scale,shear*(.4+.6*exposure));
    e.side0=-.19;e.side1=.19;e.run0=.60;e.run1=.90;e.rise0=.22;e.rise1=.50;
    e.slow=.8;e.core=.2;e.chaos=.03*speed+.3;e.ragged=.5;e.streaks=.6;
    e.size=.052*scale*size;e.bead=.010;e.drag=.7/root;e.aero=.055;
    this._add(s,e,s.edge.take(dt*.28*parcels.jet*s.rate*forward*budget*density),.28*area,.7,.015);
  }

  // The bucket splits the stream and turns it forward. A reversing propeller
  // boils forward as well.
  _reverse(s,index,dt,budget){
    const {point:p,axis:a,right:r,water:w,scale,size,power,reverse,lift,speed,jet}=s,root=Math.sqrt(scale);
    if(!reverse)return;
    const area=(jet?areas.jet:areas.wash)*power*size*scale**2*reverse*dt;
    for(const side of [-1,1]){
      const out=.22*side*scale,y=Math.max(w.h,p.y+(jet?a.y*.1*scale+r.y*out:0))+.03*scale;
      const e=this._place(s,index+(side>0?.2:.7),p.x+a.x*.1*scale+r.x*out,y,p.z+a.z*.1*scale+r.z*out,.12*scale,speed*lift);
      e.side0=side*.30;e.side1=side*.54;e.run0=-.14;e.run1=-.35;e.rise0=.10;e.rise1=.30;
      e.slow=.7;e.core=0;e.chaos=.03*speed+.3;e.ragged=.5;e.streaks=.5;
      e.size=.052*scale*size;e.bead=.011;e.drag=.8/root;e.aero=.055;
      const tally=side>0?s.edge:s.wash;
      this._add(s,e,tally.take(dt*.5*parcels.wash*s.rate*reverse*budget*this.list.density),.5*area,.6,.01);
    }
  }

  get active(){return this.intensity>0}

  // Fresh prop wash boils on the surface in front of the parcels' landing.
  stampWake(wake){
    for(const s of this.sources){
      if(!s.power)continue;
      for(let j=0;j<3;j++){
        const fraction=j?s.reverse*.77:1-s.reverse;
        if(!fraction)continue;
        const dx=j?(j===1?1:-1)*.86:0,dz=j?-.33:1;
        const x=s.axis.x*dz+s.right.x*dx,z=s.axis.z*dz+s.right.z*dx;
        for(let i=0;i<8;i++){
          const dist=i*s.scale*(j?.24:.43),glow=s.power*fraction*(1-.097*i);
          wake.stamp(s.point.x+x*dist,s.point.z+z*dist,s.scale*(.53+i*.10),glow,glow,glow*.52,glow);
        }
      }
    }
  }

  step(dt,body,sea,drives){
    if(!(dt>0))return;
    this.time+=dt;
    this.jetIntensity=this.sternIntensity=0;
    let flying=0;
    this.sources.length=drives.items.length;
    for(let i=0;i<drives.items.length;i++){
      const s=this.sources[i]??=outlet();
      this._source(s,drives.items[i],drives.units[i],drives.telemetry[i],body,sea);
      if(!s.power)continue;
      const lofted=s.jet?parcels.jet:s.chop*(s.surface?parcels.surface:parcels.blades);
      flying+=s.rate*(lofted*(2.2*s.apexTime+.2)+parcels.wash*.8);
      if(s.jet)this.jetIntensity=Math.max(this.jetIntensity,s.power);
      else this.sternIntensity=Math.max(this.sternIntensity,s.power);
    }
    this.intensity=Math.max(this.jetIntensity,this.sternIntensity);
    // Give every outlet its share when many units run at once.
    const budget=clamp(airborne/Math.max(1,flying),0,1);
    this.sources.forEach((s,i)=>{
      if(!s.power)return;
      if(s.jet)this._jet(s,i,dt,budget);
      else{this._wash(s,i,dt,budget);this._bladeFan(s,i,dt,budget)}
      this._reverse(s,i,dt,budget);
    });
  }
}
