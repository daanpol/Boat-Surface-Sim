import {sprayDrop,advanceDrop,sheetNoise} from './spray-motion.js';
import {seaState} from './wave-settings.js';
import * as T from 'three';
import {makeSprayMesh,SprayFilm} from './spray-render.js';
import {SprayMist} from './spray-mist.js';
import {SpraySettling} from './spray-settling.js';
import {SprayFans} from './spray-fans.js';

const { clamp, smoothstep }=T.MathUtils;
const g=9.80665;
const limit=3072;

// Vincent et al., Fluid dynamics of diving wedges, §4.1, Fig. 8 and
// Eqs. 2 and 6. https://arxiv.org/html/1707.09420v2
// For vertical entry of a symmetric wedge, the tip travels faster than
// the horizontal jet root. S is a speed in the local water frame. It is
// not the vertical launch velocity or the velocity of the whole sheet.
export function splashTip(entry,deadrise,out={}){
  const W=Number.isFinite(entry)?Math.max(0,entry):0;
  const beta=clamp(Number.isFinite(deadrise)?deadrise:Math.PI/4,Math.PI/6,Math.PI/3);
  const rootRatio=.5*Math.PI/Math.tan(beta);
  const speedRatio=1.55*rootRatio;
  // Intersection with the descending face requires
  // S sin(theta) + W = S cos(theta) tan(beta).
  const theta=beta-Math.asin(Math.cos(beta)/speedRatio);
  out.rootSpeed=W*rootRatio;out.speed=W*speedRatio;
  out.angle=theta;
  out.lateral=out.speed*Math.cos(theta);
  out.vertical=out.speed*Math.sin(theta);
  return out;
}

export class SprayPool{
  constructor(scene,name,capacity,{lanes=0,rows,bow=false}={}){
    Object.assign(this,makeSprayMesh(name,capacity,lanes>0,bow));
    this.isBow=bow;
    if(lanes){
      this.film=new SprayFilm(this.mesh,lanes,rows);
      this.settling=new SpraySettling();
      this.fans=new SprayFans(this.mesh,this.settling,bow);
      this.mist=new SprayMist(this.fans.mesh);
    }
    scene.add(this.mesh);
    this.particles=Array.from({length:capacity},lanes?sprayDrop:()=>({}));
    this.retired=[];
    this.water={};
    this.clearPool();
  }

  clearPool(){
    this.packedGain=null;
    this.film?.reset();
    this.fans?.reset();
    this.settling?.reset();
    this.mist?.reset();
    this.seed=0x5badbeef;
    this.count=this.credit=this.emissions=0;
    this.pulse=this.intensity=0;
    this.mesh.geometry.instanceCount=0;
    if(this.fines)this.fines.geometry.instanceCount=0;
    this.mesh.visible=false;
  }

  // Local random stream keeps the same trial repeatable at different frame rates.
  random(){
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;
    return this.seed/4294967296;
  }

  reserve(count){
    const excess=this.count+count-this.particles.length;
    if(excess>0){
      const pool=this.particles;
      for(let i=0;i<excess;i++)this.retired[i]=pool[i];
      pool.copyWithin(0,excess,this.count);
      this.count-=excess;
      for(let i=0;i<excess;i++)pool[this.count+i]=this.retired[i];
    }
  }

  // Track the faster wind response of atomised droplets as a second
  // trajectory alongside each liquid parcel. These share a launch point
  // and gravity. Relative drift builds up continuously, even after a turn
  // or a sudden change of wind. Only the parent creates re-entry foam.
  _release(d,x,y,z){
    d.sourceX=x;d.sourceY=y;d.sourceZ=z;
    this.settling?.release(d,false);
    const fine=d.fine;
    fine.x=d.x;fine.y=d.y;fine.z=d.z;
    fine.vx=d.vx;fine.vy=d.vy;fine.vz=d.vz;
    fine.drag=d.drag*(d.mist?1.31:1.75+.47*d.seed);
    fine.aero=d.aero>0?d.aero+.088+.045*d.seed:0;
  }

  _advance(dt,sea,env){
    this.packedGain=null;
    const height=sea.state?.wave??seaState(env).wave;
    const angle=(env.windDirection??env.direction??0)*Math.PI/180;
    const windX=Math.sin(angle)*(env.wind??0),windZ=-Math.cos(angle)*(env.wind??0);
    this.mist?.advance(dt,windX,windZ);
    this.settling?.advance(dt,sea,height,windX,windZ,advanceDrop,this.mist);
    this.film?.advance(dt,sea,env,windX,windZ,advanceDrop);
    this.fans?.advance(dt,sea,env,windX,windZ,advanceDrop);
    const drops=this.particles;
    let live=0;
    for(let i=0;i<this.count;i++){
      const d=drops[i];
      d.age+=dt;
      if(d.age>=d.life)continue;
      advanceDrop(d,dt,windX,windZ);
      // Retire descending drops as they hit the moving water. The sea depth
      // buffer also hides particles overtaken by a crest during ascent.
      if(d.vy<0 && d.y<d.waterY+.5*(height)+.04){
        sea.sample(d.x,d.z,this.water);
        if(d.y<=this.water.h){this.onHit?.(d);continue}
      }
      advanceDrop(d.fine,dt,windX,windZ);
      if(live!==i){drops[i]=drops[live];drops[live]=d}
      live++;
    }
    this.count=live;
  }

  draw(sea,height,xray,gain=1){
    gain=clamp(gain,0,2);
    this.mesh.visible=!xray && (this.count>0||this.fans?.count>0||this.settling?.count>0||this.mist?.count>0) && gain>0;
    // Several display frames can share one physical step. Only vessel
    // spray is fixed in world space. Spindrift depends on the camera.
    const visibleGain=this.mesh.visible?gain:0;
    const reuse=this.flight&&this.packedGain===visibleGain&&this.packedCount===this.count;
    if(!reuse){
      this.fans?.draw(visibleGain);
      this.mist?.draw(visibleGain);
      this.mesh.geometry.instanceCount=this.mesh.visible?this.count:0;
      if(this.fines)this.fines.geometry.instanceCount=this.mesh.geometry.instanceCount;
      this.film?.draw(visibleGain);
      this.packedGain=visibleGain;this.packedCount=this.count;
    }
    if(!this.mesh.visible)return;
    const uniforms=this.mesh.material.uniforms;
    const {day,dusk,overcast,keyDir,keyRGB,flash}=sea.uniforms;
    const clouds=overcast?.value??0;
    uniforms.tint.value.set(.80,.91,1).multiplyScalar((.046+.77*day.value)*(1-.32*clouds))
      .lerp(sunset,dusk.value*.55).addScalar(1.38*(flash?.value??0));
    if(keyDir)uniforms.lightDir.value.copy(keyDir.value);
    uniforms.beam.value.copy(keyRGB?.value??white).multiplyScalar(1-.90*clouds);
    uniforms.bufferHeight.value=height;
    if(reuse)return;
    const out=this.buffer.array,extra=this.flight?.array,size=Math.sqrt(gain);
    for(let j=0,i=0;j<this.count;j++,i+=10){
      const d=this.particles[j],age=d.age/d.life;
      out[i]=d.x;out[i+1]=d.y;out[i+2]=d.z;
      // Blade packets leave a narrow disc and expand into a mist wall
      // downstream. Keep the newly released cloud clear of the transom.
      const ribbon=d.blade||d.chine;
      const spread=ribbon&&d.mist?.32+.4*smoothstep(d.age,0,.42):.72;
      out[i+3]=d.diameter*(d.mist ? spread+age*1.48 : d.sheet ? .75+age : 1-.34*age)*size;
      out[i+4]=d.vx;out[i+5]=d.vy;out[i+6]=d.vz;out[i+7]=d.sheet?(ribbon?3:2):d.mist;
      out[i+8]=gain*d.alpha*(1-smoothstep(age,d.mist ? .10 : d.sheet ? .18 : .52,1));out[i+9]=d.seed;
      if(extra){
        const k=8*j;
        extra[k]=d.sourceX;extra[k+1]=d.sourceY;extra[k+2]=d.sourceZ;extra[k+3]=d.age;
        extra[k+4]=d.fine.x-d.x;extra[k+5]=d.fine.y-d.y;extra[k+6]=d.fine.z-d.z;extra[k+7]=age;
      }
    }
    if(extra){
      this.flight.clearUpdateRanges();
      this.flight.addUpdateRange(0,8*this.count);
      this.flight.needsUpdate=true;
    }
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0,10*this.count);
    this.buffer.needsUpdate=true;
  }

  dispose(){
    this.mesh.removeFromParent();
    this.film?.dispose();
    this.mist?.dispose();
    this.fans?.dispose();
    this.mesh.geometry.dispose();this.mesh.material.dispose();
    if(this.fines){
      this.fines.geometry.dispose();this.fines.material.dispose();
    }
    this.reset();
  }
}

export class BowSpray extends SprayPool{
  constructor(scene){
    super(scene,'Bow spray',limit,{lanes:2,bow:true});
    this.forward=new T.Vector3();
    this.edges=[];
    this.jet={};
  }
  reset(){this.clearPool();this.finCredit=0}

  // A loaded skid fin raises a narrow fan at the port waterline. The
  // integrated side load sets the flow rate and pressure head sets rise.
  // Emit into the ordinary bow pool so wind, mist and re-entry are shared.
  _fin(dt,body,fx,fz){
    const {foils,stats:s}=body;
    const load=Math.abs(s.finSide);
    const strength=foils.emergence*smoothstep(load,2400,46000)*smoothstep(s.surge,5,21);
    if(!(s.finArea>0&&strength>0)){this.finCredit=0;return}
    const speed=Math.min(15,Math.sqrt(2*load/(s.finArea*body.rho)));
    const total=(this.finCredit??0)+dt*strength*1800;
    const n=Math.min(56,Math.floor(total));
    this.finCredit=total-Math.floor(total);
    this.reserve(n);this.emissions+=n;
    const p=foils.spill;
    for(let i=0;i<n;i++){
      const d=this.particles[this.count++],seed=this.random();
      const along=.35*(this.random()-.5),out=.09+.11*this.random();
      d.x=p.x+fx*along+fz*out;d.z=p.z+fz*along-fx*out;
      d.waterY=p.y;d.y=p.y+.04+.08*this.random();
      const side=speed*(.22+.43*seed),run=(.18+.28*this.random())*s.surge;
      d.vx=fx*run+fz*side;d.vz=fz*run-fx*side;d.vy=speed*(.27+.54*this.random());
      const type=this.random(),size=this.random();
      d.chine=false;d.mist=+(type<.24);d.sheet=+(type>=.24&&type<.59);d.seed=seed;
      d.drag=d.mist?3.2:d.sheet?.87:.65-.23*size;
      d.aero=d.mist?.125:d.sheet?.031:.06-.038*size;
      d.diameter=d.mist?.19+.29*size:d.sheet?.072+.104*size:.012+.016*size;
      d.alpha=d.mist?.24:d.sheet?.61:.82;
      d.age=0;d.life=d.mist?.67:d.sheet?.20:Math.min(1.85,.29+2*d.vy/g);
      this._release(d,body.v.x,body.v.y,body.v.z);
    }
  }

  // Keep the full set of wet edges in the distribution even for a very
  // detailed hull. The finite particle budget is shared among both sides.
  _sources(body,boat,fx,fz,root,front,dt){
    const end=Math.min(body.stats.contactLimit??0,front+.245*boat.length),line=body.waterline;
    let count=0,running=0,wet=0,impulse=0,newArea=0;
    for(let k=0;k<body.bowCount;k++){
      const c=body.bowContacts[k],i=c.offset;
      if(Math.min(c.az,c.bz)>=end)continue;
      const a=c.az<=end?0:(end-c.az)/(c.bz-c.az);
      const z=c.bz<=end?1:(end-c.az)/(c.bz-c.az);
      if(z<=a)continue;
      const dx=line[i+3]-line[i],dy=line[i+4]-line[i+1],dz=line[i+5]-line[i+2];
      const edge=(z-a)*Math.hypot(dx,dy,dz);
      if(edge<1e-8)continue;
      const u=(c.az+(c.bz-c.az)*.5*(a+z)-front)/(end-front);
      const weight=(1-.92*smoothstep(u,.22,1))*edge/boat.beam;
      const forward=Math.max(0,c.vx*fx+c.vz*fz);
      const entry=Math.max(0,-c.vy);
      const verticalNormal=Number.isFinite(c.normalY)?clamp(-c.normalY,0,1):
        Math.cos(clamp(Number.isFinite(c.deadrise)?c.deadrise:Math.PI/4,0,Math.PI/2));
      // Plunging parallel to a vertical wall has no wedge impact.
      const plunge=entry*smoothstep(verticalNormal,0,.2);
      const advance=smoothstep(forward/root,.8,8.5);
      const squeeze=smoothstep(c.impact/root,.06,1.75);
      const slam=smoothstep(plunge/root,.30,2.4);
      const force=.92*advance*squeeze+slam*(.31+.93*squeeze);
      const J=Math.max(0,c.slamImpulse??(c.slamN??0)*dt)*(z-a);
      const added=Math.max(0,c.entryArea??0)*(z-a);
      if(force<.003&&!J&&!added)continue;
      const e=this.edges[count++]??={};
      e.c=c;e.a=a;e.z=z;e.dx=dx;e.dy=dy;e.dz=dz;
      e.forward=forward;e.entry=plunge;
      e.horizontalImpact=Math.max(0,c.impact-entry*verticalNormal);
      e.run=weight*force;e.J=J;e.added=added;
      e.wet=weight*(.08+.54*squeeze+.38*slam);
      running+=e.run;wet+=e.wet;impulse+=J;newArea+=added;
    }
    this.edgeCount=count;this.running=running;this.wet=wet;
    this.impulse=impulse;this.newArea=newArea;
  }

  // Sample the actual forward waterline at nine stations on either side.
  // Leave holes where a crest loses contact. The leading membrane and its
  // free spray use the same local water, wedge and running velocities.
  _sheet(body,front,span,fx,fz,scale,root){
    const line=body.waterline,time=this.film.clock/root;
    for(const side of [-1,1]){
      const row=this.film.emit(side<0?0:1,(.195+.098*this.intensity)*root,scale);
      for(let j=0;j<row.length;j++){
        const u=(j+.21)/row.length,target=front+u*span;
        let best=null,t=0;
        for(let i=0;i<this.edgeCount;i++){
          const e=this.edges[i],c=e.c;
          if(target<Math.min(c.az,c.bz)||target>Math.max(c.az,c.bz)||c.az===c.bz)continue;
          const along=(target-c.az)/(c.bz-c.az);
          if(side*(c.ax+along*(c.bx-c.ax))<=0)continue;
          if(!best||e.c.impact>best.c.impact){best=e;t=along}
        }
        if(!best)continue;
        const {c,dx,dy,dz,entry,push,up,forward}=best,i=c.offset;
        const jet=splashTip(entry,c.deadrise,this.jet),p=row[j];
        const ripple=2*sheetNoise(u*6+side*47,time*9)-1;
        const packet=.62+.07*ripple;
        const spread=side*Math.min(17*root,Math.hypot((.88+.045*ripple)*push,packet*jet.lateral));
        const rise=Math.min(14*root,Math.hypot((.77+.06*ripple)*up,packet*jet.vertical));
        p.vx=c.wx+fx*.51*forward-fz*spread+.15*c.vx;
        p.vz=c.wz+fz*.51*forward+fx*spread+.15*c.vz;
        p.vy=c.wy+rise;
        p.x=line[i]+t*dx-fz*side*.025*scale;
        p.z=line[i+2]+t*dz+fx*side*.025*scale;
        p.waterY=line[i+1]+t*dy;p.y=p.waterY+.012*scale;
        p.drag=(.80+.08*ripple)/root;
        p.aero=.018;
        p.alpha=(.68+.21*this.intensity)*smoothstep(rise/root,.36,2.1)*(1-.7*u*u);
      }
    }
  }

  _launch(e,n,line,fx,fz,scale,root,strength){
    const {c,a,z,dx,dy,dz,forward,entry}=e,i=c.offset;
    const tip=splashTip(entry,c.deadrise,this.jet);
    // The entry term was removed from panel approach before estimating
    // the separate running spray. Pressure changes how much of the
    // horizontal flow turns upward. The running spray is heuristic.
    const horizontal=e.horizontalImpact;
    const running=root*smoothstep(forward/root,.05,1);
    const push=(.29*forward+.87*horizontal+.48*running)*(1+.85*strength);
    const up=(.20*forward+.77*horizontal+.37*running)*(1+1.55*strength);
    e.push=push;e.up=up;
    const maxSpread=Math.max(15,17*root),maxRise=Math.max(5,14*root);
    const taper=1/(1+strength);
    for(let j=0;j<n;j++){
      const d=this.particles[this.count++];
      const t=a+(z-a)*(j+this.random())/n;
      const x=c.ax+t*(c.bx-c.ax);
      const side=Math.sign(Math.abs(c.normalX)>.18?c.normalX:x)||(this.random()>.5?1:-1);
      const mode=this.random();
      const mist=mode<.29,sheet=!mist&&mode<.50;
      // Faster, heavier drops fly past a lower fan of spray. Mist rises
      // between the two and separates into the wind as the fan collapses.
      // Resolve the wedge vector using the same speed fraction on both
      // axes. Combine independent running and entry energies, then limit
      // extreme extrapolations for imported hulls and rough water.
      const packet=.34+.66*Math.pow(this.random(),taper);
      const spread=Math.min(maxSpread,Math.hypot((.57+.74*this.random())*push,packet*tip.lateral));
      const speed=(.36+.36*this.random())*forward;
      const out=side*(.018+.09*this.random())*scale;
      d.x=line[i]+t*dx-fz*out;d.z=line[i+2]+t*dz+fx*out;
      d.waterY=line[i+1]+t*dy;
      d.y=d.waterY+(.016+.065*this.random())*scale;
      d.vx=c.wx+fx*speed-fz*side*spread+.15*c.vx;
      d.vz=c.wz+fz*speed+fx*side*spread+.15*c.vz;
      const rise=up*(mist ? .35+.64*this.random() : sheet ? .38+.48*this.random() : .28+.89*this.random());
      d.vy=c.wy+Math.min(maxRise,Math.hypot(rise,packet*tip.vertical));
      d.mist=mist?1:0;d.sheet=sheet?1:0;d.seed=this.random();
      const size=this.random();
      d.drag=(mist ? 2.45+1.65*d.seed : sheet ? .72+.32*d.seed : .79-.43*size)/root;
      d.aero=mist?.155-.05*size:sheet?.038-.016*size:.064-.044*size;
      const diameter=mist ? .23+.37*size : sheet ? .076+.118*size : .007+.017*size**2;
      d.diameter=scale*diameter*(1+(mist ? .37 : sheet ? .42 : .12)*strength);
      d.alpha=mist ? .16+.14*d.seed : sheet ? .52+.25*d.seed : .75+.24*d.seed;
      const life=mist ? (.32+.31*this.random())*(1+.56*strength) : sheet ? .11+.12*this.random()+.12*strength : .27+1.8*d.vy/(g*root);
      // Dense sheets use the same tapered, torn ribbons and narrow
      // initial mist cone as the stern. Preserve impact-driven motion.
      const load=smoothstep(forward/root,5,21);
      d.chine=(mist||sheet)&&load>.08;
      if(d.chine){
        const bodyWidth=mist?.34+.46*d.seed:.073+.21*d.seed;
        d.diameter+=load*(scale*bodyWidth-d.diameter);
        d.alpha+=load*((mist?.41:.84)*(.8+.32*d.seed)-d.alpha);
        if(sheet)d.drag+=load*((.24+.24*d.seed)/root-d.drag);
      }
      d.life=clamp(life*root,.08,2.5);
      d.age=0;
      this._release(d,c.vx+c.wx,c.vy+c.wy,c.vz+c.wz);
    }
  }

  step(dt,body,sea,boat,env){
    if(!(dt>0))return;
    this._advance(dt,sea,env);
    const scale=clamp(boat.beam/3.5,.13,4),root=Math.sqrt(scale);
    const stats=body.stats,front=stats.forwardContactZ;
    const f=this.forward.set(0,0,-1).applyQuaternion(body.q);
    const flat=Math.hypot(f.x,f.z);
    if(body.foils&&flat>=.25)this._fin(dt,body,f.x/flat,f.z/flat);
    const wet=front!=null&&front<(stats.contactLimit??0)&&body.bowCount&&flat>=.25;
    if(wet)this._sources(body,boat,f.x/flat,f.z/flat,root,front,dt);
    // Compare the integrated bow impulse with a step of vessel weight.
    // Power distinguishes a quick re-entry from a similar, slower load.
    // A short time constant carries a hard hit across rendering frames.
    const weight=Math.max(1,(body.mass??boat.mass)*g);
    const mean=(stats.bowImpulse??(wet?this.impulse:0))/dt;
    const peak=stats.bowImpactN??mean;
    const power=(stats.bowImpactPower??0)/(3*root);
    const load=Math.max(0,(.58*mean+.19*peak+.23*power)/weight);
    this.pulse+=(load-this.pulse)*(1-Math.exp(-dt/(.085*root)));
    this.intensity=1-Math.exp(-6.3*(.43*load+.57*this.pulse));
    if(!wet||!this.edgeCount){
      this.credit=0;
      if(body.aftCount&&flat>=.25)this.fans.chines(body,this.edges,0,f.x/flat,f.z/flat,scale,root,this.intensity,dt);
      return;
    }

    const severity=this.intensity;
    // Restrict total work but protect new bursts when the pool is full.
    // Live particles remain ordered by birth after each compaction.
    const crowding=smoothstep(this.count/limit,.58,.96);
    const run=Math.min(1.42,this.running)*3160*(1-.38*crowding);
    const burst=severity*7000*(1-.23*crowding);
    this.credit+=(run+burst)*dt/root;
    const count=Math.min(208,Math.floor(this.credit));
    this.credit-=Math.floor(this.credit);
    if(!count)return;
    this.reserve(count);
    // Stratified sampling. Include fully wetted panel loads by spreading
    // their burst across the active edges. Bias toward individual edges
    // with a high local impulse or newly immersed area.
    const phase=this.random();
    let launched=0,acc=0;
    for(let i=0;i<this.edgeCount;i++){
      const e=this.edges[i];
      const base=e.wet/this.wet;
      const share=.48*base+.36*(this.impulse?e.J/this.impulse:base)+.16*(this.newArea?e.added/this.newArea:base);
      const fraction=((this.running?run*e.run/this.running:0)+burst*share)/(run+burst);
      acc+=fraction*count;
      const target=i===this.edgeCount-1?count:Math.min(count,Math.ceil(acc-phase));
      const n=target-launched;
      launched=target;this.emissions+=n;
      const strength=severity*Math.min(1.20,.62+.38*Math.sqrt(share/base));
      this._launch(e,n,body.waterline,f.x/flat,f.z/flat,scale,root,strength);
    }
    this._sheet(body,front,Math.min((stats.contactLimit??0)-front,.192*boat.length),f.x/flat,f.z/flat,scale,root);
    this.fans.chines(body,this.edges,this.edgeCount,f.x/flat,f.z/flat,scale,root,severity,dt);
  }

}
const sunset=new T.Vector3(.80,.48,.30),white=new T.Vector3(1,1,1);
