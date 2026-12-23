import {MathUtils,Vector3} from 'three';
import {Tally,source} from './spray/emitters.js';

const {clamp,lerp,smoothstep}=MathUtils;
const g=9.80665;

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

// Rates at full load and High quality. Areas are the summed cross sections of
// the drops thrown per second, so opacity does not depend on the parcel count.
const parcels={sheet:46000,burst:98000,fin:23000};
const sideArea=2.6;      // m² of drops per m² of water swept by the wet edge
const burstArea=1500;    // m²/s in a hard landing of a 3.5 m wide hull
const finArea=420;       // m²/s for a fully loaded skid fin
const edgeLimit=14;      // emitters per side and kind

// Sources of water thrown by the hull. Reads the contact lines of the pressure
// solver and adds emitters. It keeps no parcels and never touches the forces.
export class BowSpray{
  constructor(list){
    this.list=list;
    this.forward=new Vector3();
    this.edges=[];this.jet={};this.spec=source();
    this.sheets=new Tally();this.drops=new Tally();this.mists=new Tally();this.fins=new Tally();
    this.reset();
  }

  reset(){
    this.pulse=this.intensity=this.edgeCount=this.running=0;
    this.rest=.5;
    for(const t of [this.sheets,this.drops,this.mists,this.fins])t.reset();
  }

  // Keep the full set of wet edges in the distribution even for a very
  // detailed hull. The parcel budget is shared among both sides.
  _sources(body,boat,fx,fz,root,front,dt){
    const end=Math.min(body.stats.contactLimit??0,front+.245*boat.length),line=body.waterline;
    let count=0,running=0,striking=0,wet=0,impulse=0,newArea=0;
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
      const stream=.92*advance*squeeze,strike=slam*(.31+.93*squeeze),force=stream+strike;
      const J=Math.max(0,c.slamImpulse??(c.slamN??0)*dt)*(z-a);
      const added=Math.max(0,c.entryArea??0)*(z-a);
      if(force<.003&&!J&&!added)continue;
      const e=this.edges[count++]??={};
      e.c=c;e.a=a;e.z=z;e.dx=dx;e.dy=dy;e.dz=dz;e.u=u;e.length=edge;
      e.forward=forward;e.entry=plunge;
      e.horizontalImpact=Math.max(0,c.impact-entry*verticalNormal);
      e.run=weight*stream;e.J=J;e.added=added;
      e.wet=weight*(.08+.54*squeeze+.38*slam);
      running+=e.run;striking+=weight*strike;wet+=e.wet;impulse+=J;newArea+=added;
    }
    this.edgeCount=count;this.running=running;this.striking=striking;this.wet=wet;
    this.impulse=impulse;this.newArea=newArea;
  }

  // When the bow lifts, follow the front of the wetted aft pad on each side.
  // A dry side has no substitute emitter at the transom.
  _aftPads(body,boat,fx,fz,root,scale){
    const line=body.waterline;
    let count=0,running=0;
    for(const side of [-1,1]){
      const first=count;
      let total=0;
      for(let i=0;i<body.aftCount;i++){
        const c=body.aftContacts[i],k=c.offset,x=.5*side*(c.ax+c.bx);
        const forward=c.vx*fx+c.vz*fz;
        if(x<=0||c.normalX*side<=0||forward<5*root)continue;
        const lead=Math.min(c.az,c.bz)/body.length;
        const share=x/scale*smoothstep(c.impact/root,.04,1.45)*(1-smoothstep(lead,.10,.46));
        const dx=line[k+3]-line[k],dy=line[k+4]-line[k+1],dz=line[k+5]-line[k+2];
        const length=Math.hypot(dx,dy,dz);
        if(share<=.01||length<1e-6)continue;
        const e=this.edges[count++]??={};
        e.c=c;e.a=0;e.z=1;e.dx=dx;e.dy=dy;e.dz=dz;e.length=length;
        e.forward=forward;e.horizontalImpact=c.impact;e.entry=e.J=e.added=e.wet=0;
        e.u=clamp((lead+.05)/.45,0,1);
        e.run=share*length/boat.beam;
        total+=e.run;
      }
      if(first===count)continue;
      // A short pad still sheds the running sheet of its whole side.
      const target=Math.min(.62,3*total);
      for(let i=first;i<count;i++)this.edges[i].run*=target/total;
      running+=target;
    }
    this.edgeCount=count;this.running=running;this.wet=this.impulse=this.newArea=0;
  }

  // Common part of every hull emitter. Water leaves just outboard of the edge.
  _place(s,e,line,fx,fz,scale){
    const {c,a,z,dx,dy,dz}=e,i=c.offset;
    const side=Math.sign(Math.abs(c.normalX)>.18?c.normalX:c.ax+c.bx)||1,out=side*.03*scale;
    s.originX=line[i]+a*dx-fz*out;s.originY=line[i+1]+a*dy+.012*scale;s.originZ=line[i+2]+a*dz+fx*out;
    s.edgeX=(z-a)*dx;s.edgeY=(z-a)*dy;s.edgeZ=(z-a)*dz;
    s.sourceX=c.vx+c.wx;s.sourceY=c.vy+c.wy;s.sourceZ=c.vz+c.wz;
    s.baseX=c.wx;s.baseY=c.wy;s.baseZ=c.wz;
    s.sideX=-fz*side;s.sideZ=fx*side;s.runX=fx;s.runZ=fz;
    s.sideY=s.runY=s.riseX=s.riseZ=0;
    s.lane=side*47+c.az;s.reach=e.length;
    s.life=5;s.beat=s.family=s.core=0;s.bond=1;
  }

  // The running sheet. Savitsky's whisker spray is the oncoming stream
  // mirrored at the stagnation line, so it leaves with the speed of the boat
  // at twice the angle between that line and the keel. The line crosses the
  // bottom almost squarely at its front and closes with the chine further aft.
  _sheet(e,n,line,fx,fz,scale,root,area){
    const s=this.spec,speed=e.forward,turn=lerp(1.42,.70,smoothstep(e.u,0,.9));
    this._place(s,e,line,fx,fz,scale);
    s.sideX*=speed;s.sideZ*=speed;s.runX*=speed;s.runZ*=speed;
    s.side0=.92*Math.sin(turn-.34);s.side1=.92*Math.sin(Math.min(1.5,turn+.22));
    s.run0=1-Math.cos(turn-.34);s.run1=1-Math.cos(turn+.22);
    // Deadrise and the chine turn part of the sideways flow upward. A hull
    // that also pushes down on the water throws the same sheet higher.
    const push=.20*speed+.77*e.horizontalImpact+.37*root*smoothstep(speed/root,.05,1);
    s.riseY=Math.min(13*root,push*(1+1.2*this.intensity));s.rise0=.05;s.rise1=.62;s.slow=.34;
    // Slow boats fold a clear, heavy sheet over. Fast ones shred it.
    const torn=smoothstep(speed/root,4,20);
    s.chaos=.011*speed+.2;s.ragged=.52+.30*torn;s.streaks=.45+.35*torn;
    s.size=scale*lerp(.036,.050,torn);s.bead=lerp(.016,.013,torn);
    s.drag=.30/root;s.aero=lerp(.055,.105,torn);
    this._add(s,n,area,speed);
  }

  // A hard landing squeezes a second, faster jet out between hull and water.
  // Running and entry energy are independent. Combine them as such.
  _burst(e,n,line,fx,fz,scale,root,area,strength){
    const s=this.spec,tip=splashTip(e.entry,e.c.deadrise,this.jet);
    this._place(s,e,line,fx,fz,scale);
    const running=root*smoothstep(e.forward/root,.05,1);
    const push=(.24*e.forward+.87*e.horizontalImpact+.48*running)*(1+.5*strength);
    const lift=(.20*e.forward+.77*e.horizontalImpact+.37*running)*(1+.9*strength);
    const lateral=Math.min(26*root,Math.hypot(push,tip.lateral));
    s.sideX*=lateral;s.sideZ*=lateral;s.runX*=e.forward;s.runZ*=e.forward;
    s.riseY=Math.min(17*root,Math.hypot(.8*lift,tip.vertical));
    s.side0=.72;s.side1=1;s.run0=.18;s.run1=.62;
    // Along the wedge jet both parts scale together. Keep its direction.
    s.rise0=.72;s.rise1=1;s.slow=.30;
    s.chaos=.04*Math.hypot(lateral,s.riseY)+.2;s.ragged=.62;s.streaks=.7;
    s.size=.054*scale;s.bead=.013;s.drag=.26/root;s.aero=.062;
    this._add(s,n,area,Math.hypot(lateral,s.riseY));
  }

  // Only fast water is torn into droplets fine enough to hang in the air.
  _add(s,n,area,speed,beads=.62){
    s.area=area/n;
    this.list.add(s,n,this.drops.take(beads*n),this.mists.take(.0005*n+.0125*n*smoothstep(speed,9,36)));
  }

  // A loaded skid fin raises a narrow fan at the port waterline. The
  // integrated side load sets the flow rate and pressure head sets rise.
  _fin(dt,body,fx,fz){
    const {foils,stats}=body,load=Math.abs(stats.finSide);
    const strength=foils.emergence*smoothstep(load,2400,46000)*smoothstep(stats.surge,5,21);
    if(!(stats.finArea>0&&strength>0)){this.fins.reset();return}
    const speed=Math.min(15,Math.sqrt(2*load/(stats.finArea*body.rho)));
    const n=this.fins.take(dt*strength*parcels.fin*this.list.density);
    if(!n)return;
    const p=foils.spill,s=this.spec;
    s.originX=p.x-.18*fx+.1*fz;s.originY=p.y+.03;s.originZ=p.z-.18*fz-.1*fx;
    s.edgeX=.36*fx;s.edgeY=0;s.edgeZ=.36*fz;
    s.sourceX=body.v.x;s.sourceY=body.v.y;s.sourceZ=body.v.z;
    s.baseX=s.baseY=s.baseZ=0;
    s.sideX=fz*speed;s.sideZ=-fx*speed;s.runX=fx*stats.surge;s.runZ=fz*stats.surge;
    s.sideY=s.runY=s.riseX=s.riseZ=0;s.riseY=speed;
    s.side0=.18;s.side1=.74;s.run0=.10;s.run1=.52;s.rise0=.16;s.rise1=1.02;s.slow=.7;
    s.chaos=.35;s.ragged=.42;s.streaks=.34;s.size=.034;s.bead=.012;
    s.drag=.24;s.aero=.045;s.life=5;s.lane=211;s.reach=.36;s.beat=s.family=s.bond=s.core=0;
    this._add(s,n,finArea*strength*dt,stats.surge,1.1);
  }

  step(dt,body,sea,boat){
    if(!(dt>0))return;
    const scale=clamp(boat.beam/3.5,.13,4),root=Math.sqrt(scale);
    const stats=body.stats,front=stats.forwardContactZ;
    const f=this.forward.set(0,0,-1).applyQuaternion(body.q),flat=Math.hypot(f.x,f.z);
    const level=flat>=.25,fx=f.x/flat,fz=f.z/flat;
    if(body.foils&&level)this._fin(dt,body,fx,fz);
    const wet=front!=null&&front<(stats.contactLimit??0)&&body.bowCount&&level;
    this.edgeCount=this.running=this.striking=this.impulse=0;
    if(wet)this._sources(body,boat,fx,fz,root,front,dt);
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
    // An edge that meets the water flat throws a burst even before the solver
    // reports a load for it.
    const severity=1-(1-this.intensity)*Math.exp(-.45*this.striking);
    if(this.running<.05&&severity<.05&&body.aftCount&&level)this._aftPads(body,boat,fx,fz,root,scale);
    if(this.edgeCount)this._emit(dt,body,boat,fx,fz,scale,root,wet&&this.wet?severity:0);
    else this.sheets.reset();
  }

  // Share the parcels of this step among the wet edges. A burst follows the
  // local impulse and the newly immersed area as well as the wet length.
  _emit(dt,body,boat,fx,fz,scale,root,severity){
    const line=body.waterline,density=this.list.density/root,flow=Math.min(1.5,this.running);
    const run=flow*parcels.sheet*density,burst=severity*parcels.burst*density;
    const total=Math.min(9600,this.sheets.take((run+burst)*dt));
    if(!total)return;
    const steady=run/(run+burst);
    // Few emitters with many parcels each. Keep the strongest edges.
    const order=this.edges.slice(0,this.edgeCount);
    for(const e of order){
      e.flow=this.running?e.run/this.running:0;
      const base=this.wet?e.wet/this.wet:e.flow;
      e.hit=.48*base+.36*(this.impulse?e.J/this.impulse:base)+.16*(this.newArea?e.added/this.newArea:base);
      e.rank=steady*e.flow+(1-steady)*e.hit;
    }
    const kept=order.sort((a,b)=>b.rank-a.rank).slice(0,2*edgeLimit);
    let flowSum=0,hitSum=0;
    for(const e of kept){flowSum+=e.flow;hitSum+=e.hit}
    // A running remainder gives thin edges their turn and keeps the total.
    const whole=x=>{const n=Math.floor(x+this.rest);this.rest+=x-n;return n};
    for(const e of kept){
      const sheets=flowSum?whole(total*steady*e.flow/flowSum):0;
      const swept=e.forward*boat.beam*flow*e.flow/Math.max(1e-6,flowSum);
      // Slow water leaves in large drops, which hide less for the same volume.
      const fine=.30+.70*smoothstep(e.forward,8,32);
      if(sheets)this._sheet(e,sheets,line,fx,fz,scale,root,sideArea*fine*swept*dt);
      const share=hitSum?e.hit/hitSum:0,bursts=whole(total*(1-steady)*share);
      if(bursts)this._burst(e,bursts,line,fx,fz,scale,root,burstArea*scale*severity*share*dt,
        Math.min(1.2,severity*(.62+.38*Math.sqrt(share*kept.length))));
    }
  }
}
