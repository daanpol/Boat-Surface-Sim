/*
 * Real-time surface-pressure model based on Jacques Kerner's two
 * "Water interaction model for boats in video games" articles.
 *
 * SI. Local +X starboard, +Y up, -Z forward. The integrated world position
 * is the CG. A vertex point r below is a WORLD-AXIS OFFSET from the CG,
 * keeping the pressure and torque sums independent of the distance sailed.
 * Mesh winding must be outward. Wave velocity is measured in world axes.
 */
import {HydroplaneFoils} from './foils.js';
import {prepareBottom, depthLoads} from './grounding.js';
import {WaterPoints, sampleSea} from './wave-query.js';
import { Vector3, Quaternion, MathUtils } from 'three';

const G = 9.80665;
// Eight-point Gauss-Legendre on [0,1].
const stripX=[.019855071751232,.101666761293187,.237233795041836,.408282678752175,
  .591717321247825,.762766204958164,.898333238706813,.980144928248768];
const stripWeight=[.050614268145188,.111190517226687,.156853322938944,.181341891689181,
  .181341891689181,.156853322938944,.111190517226687,.050614268145188];
const NU = 1.15e-6; // nominal kinematic viscosity of water, m²/s
const calm = { sample(x,z,out) { out.h = out.vx = out.vy = out.vz = 0; } };

function vertex(lx=0,ly=0,lz=0) {
  return { lx,ly,lz, x:0,y:0,z:0, d:0, vx:0,vy:0,vz:0 };
}

function cut(a,b,p) {
  // Opposite signs of d. Interpolate in exactly the same way for both
  // triangles sharing the edge, including the water particle velocity.
  const t = a.d / (a.d-b.d);
  p.x = a.x + t*(b.x-a.x);
  p.y = a.y + t*(b.y-a.y);
  p.z = a.z + t*(b.z-a.z);
  p.lx = a.lx + t*(b.lx-a.lx);
  p.lz = a.lz + t*(b.lz-a.lz);
  p.vx = a.vx + t*(b.vx-a.vx);
  p.vy = a.vy + t*(b.vy-a.vy);
  p.vz = a.vz + t*(b.vz-a.vz);
  return t;
}

// Integral of positive depth over a level hull face. With one vertex on
// the minority side, the two edge ratios give its subtriangle area fraction.
function depthIntegral(a,b,c,area) {
  const count = (a>0)+(b>0)+(c>0);
  if (!count) return 0;
  let sum = a+b+c;
  if (count < 3) {
    const wet = count === 1;
    if ((b>0) === wet) { const t=a; a=b; b=t; }
    else if ((c>0) === wet) { const t=a; a=c; c=t; }
    const partial = a * (a/(a-b)) * (a/(a-c));
    sum = wet ? partial : sum-partial;
  }
  return area*sum/3;
}

function rotate(q, omega, dt, out) {
  const speed = omega.length(), angle = speed*dt*.5;
  const factor = speed > 1e-10 ? Math.sin(angle)/speed : dt*.5;
  out.set(omega.x*factor, omega.y*factor, omega.z*factor, Math.cos(angle));
  return out.multiply(q).normalize();
}

export class Hydro {
  constructor(triangles, {mass, cg, rho=1025, length, beam, height, inertia,grip=1,hydroplane,planingHull=false,chineGrip}) {
    if (!triangles.length || triangles.length%9) throw new Error('Expected complete hull triangles.');
    if (![mass,rho,length,beam,height].every(x=>Number.isFinite(x) && x>0)
      || cg?.length !== 3 || !cg.every(Number.isFinite)) throw new Error('Invalid vessel mass, geometry or CG.');
    this.mass = mass;
    this.cg = new Vector3(...cg);
    this.rho = rho;
    this.length = length;
    this.beam = beam;
    this.grip=grip;
    this._chineFactor=chineGrip??(planingHull?1:0);
    this._chineSpeed=Math.sqrt(G*length);
    if(hydroplane)this.foils=new HydroplaneFoils();
    this._heading=new Vector3();
    this._starboard=new Vector3();
    this._rollAxis=new Vector3();
    this._peakHistory=[];
    this._hits=[];
    this.pos = new Vector3();
    this.q = new Quaternion();
    this.v = new Vector3();
    this.omega = new Vector3();
    // Principal moments about CG. Use the box estimate if no weighed
    // mass moments in kg·m² are supplied. X=pitch, Y=yaw, Z=roll.
    this.inertia = inertia ? new Vector3(...inertia) : new Vector3(
      length*length + height*height, length*length + beam*beam, beam*beam + height*height
    ).multiplyScalar(mass/12);
    if (!this.inertia.toArray().every(x=>Number.isFinite(x) && x>0)) throw new Error('Invalid mass moments.');
    this.force = new Vector3();
    this.torque = new Vector3();
    this._dragF = new Vector3();
    this._dragT = new Vector3();
    this._dragW = new Vector3();
    this.stats = {};
    this.waterline = [];
    this.waterlineVersion=0;
    // Reuse clipped waterline edges for spray without querying or perturbing
    // the pressure field a second time. Indices point into this.waterline.
    this.bowContacts = [];
    this.bowCount = 0;
    this.aftContacts = [];
    this.aftCount = 0;
    this.vertices = [];
    this.faces = [];
    this.area = 0;
    this._u = vertex();
    this._w = vertex();
    this._wave = {h:0,vx:0,vy:0,vz:0};
    this._r = new Vector3();
    this._n = new Vector3();
    this._L = new Vector3();
    this._midW = new Vector3();
    this._midQ = new Quaternion();
    this._inv = new Quaternion();

    // Weld identical panel corners once. Each distinct corner requires
    // one sea query per pass. The inner loop does not allocate objects.
    const index = new Map();
    const getVertex = i => {
      const x=triangles[i], y=triangles[i+1], z=triangles[i+2];
      if (!Number.isFinite(x+y+z)) throw new Error('Invalid hull coordinates.');
      const key=x+','+y+','+z;
      let p=index.get(key);
      if (!p) {
        p = vertex(x,y,z);
        index.set(key,p);
        this.vertices.push(p);
      }
      return p;
    };
    let top=-Infinity, bottom=Infinity;
    for (let i=0;i<triangles.length;i+=9) {
      const a=getVertex(i), b=getVertex(i+3), c=getVertex(i+6);
      const normal=new Vector3(b.lx-a.lx,b.ly-a.ly,b.lz-a.lz)
        .cross(this._r.set(c.lx-a.lx,c.ly-a.ly,c.lz-a.lz));
      const area=normal.length()*.5;
      if (area<1e-14) continue;
      normal.multiplyScalar(.5/area);
      this.area += area;
      // Ratio of vertical to transverse reaction on the inclined bottom.
      // Only outward-sloping panels can transfer load across the keel.
      const slope=normal.y<0&&Math.abs(normal.x)>1e-6 ? -normal.y/normal.x : 0;
      this.faces.push({a,b,c,normal,area,slope,prevFlux:0,prevWet:0,
        bow:(a.lz+b.lz+c.lz)<0,impulse:0,impactStep:-1,entryArea:0});
      top=Math.max(top,a.ly,b.ly,c.ly);
      bottom=Math.min(bottom,a.ly,b.ly,c.ly);
    }
    if (!this.faces.length) throw new Error('No usable hull panels.');
    this._sea=new WaterPoints(this.vertices.length);
    this.capacity = this.volumeAt(top);
    if (this.capacity<=0) throw new Error('Hull requires outward-facing panels enclosing positive volume.');
    const target = mass/rho;
    this.stats.overloaded = target > this.capacity;
    let lo=bottom, hi=top;
    for (let i=0;i<35;i++) {
      const mid=(lo+hi)*.5;
      if (this.volumeAt(mid) < target) lo=mid;
      else hi=mid;
    }
    this.designDraft=hi-bottom;
    this._level=hi;
    // Keep the heave mode resolved for light hulls with large waterplanes.
    this._maxDt = Math.max(1/480, Math.min(1/60, .30*Math.sqrt(mass/(rho*G*length*beam))));
    this.reset();
    // Freeze the level waterline before running trim shortens it. Using
    // instantaneous wetted length here would cause positive feedback.
    if(planingHull){
      this.designWaterline=this.stats.waterlineLength||length;
      this.referenceSpeed=Math.sqrt(G*this.designWaterline);
    }
  }

  volumeAt(level) {
    let volume=0;
    for (const {a,b,c,normal,area} of this.faces) {
      volume -= normal.y * depthIntegral(level-a.ly,level-b.ly,level-c.ly,area);
    }
    return volume;
  }

  reset() {
    this._radiation?.reset();
    this._runningShare=0;
    this.stats.onPlane=false;
    if(this.foils){
      this.foils.angle=0;
      Object.assign(this.stats,{flapDeg:0,flapAlpha:0,flapLift:0,flapDrag:0,flapPitch:0});
    }
    this.q.identity();
    this.pos.set(this.cg.x,this.cg.y-this._level,this.cg.z);
    this.v.set(0,0,0);
    this.omega.set(0,0,0);
    this._impactStep=this._impactTime=0;
    this._peakHistory.length=0;
    Object.assign(this.stats,{bowImpactN:0,bowPeakN:0,bowImpulse:0,bowImpactPower:0});
    for (const f of this.faces) {f.prevFlux=f.prevWet=f.impulse=f.entryArea=0;f.impactStep=-1}
    return this.inspect(calm);
  }

  _apply(F,T,x,y,z,fx,fy,fz) {
    F.x+=fx; F.y+=fy; F.z+=fz;
    T.x+=y*fz-z*fy;
    T.y+=z*fx-x*fz;
    T.z+=x*fy-y*fx;
  }

  // Use incident water at the CG for the longitudinal Froude number.
  // A crest just made by the boat must not change its reference speed.
  // The blend controls wet-panel coefficients, never attitude or height.
  _runningConditions(sea){
    const s=this.stats,fwd=this._heading,p=this.pos,water=this._wave;
    s.planing=s.planingLift=s.froude=s.hump=s.ventilation=s.waveDrag=0;
    s.bowLead=s.contactLimit=this._rollIntegral=0;
    this._rollRate=this.omega.dot(this._rollAxis.set(0,0,1).applyQuaternion(this.q));
    this._chineGrip=this._runningSpeed=0;
    if(!this.referenceSpeed&&!this._chineFactor)return 1;
    sea.sample(p.x,p.z,water,0);
    const speed=(this.v.x-water.vx)*fwd.x+(this.v.z-water.vz)*fwd.z;
    const fn=Math.max(0,speed)/(this.referenceSpeed||this._chineSpeed);
    const upright=1-2*(this.q.x*this.q.x+this.q.z*this.q.z);
    const running=MathUtils.smoothstep(fn,.4,1)*MathUtils.smoothstep(upright,.25,.75);
    this._chineGrip=this._chineFactor*running;
    this._runningSpeed=Math.max(0,speed)*running;
    if(!this.referenceSpeed)return 1;
    s.froude=fn;
    s.planing=running;
    s.hump=s.planing*(1-MathUtils.smoothstep(s.froude,.7,1.4));
    s.ventilation=s.planing*(.3+.23*MathUtils.smoothstep(s.froude,.8,1.6));
    s.bowLead=.16*this.designWaterline*MathUtils.smoothstep(s.froude,0,.3)*(1-s.planing);
    // Keep tracking the spray root when the entry crosses midships.
    s.contactLimit=.36*this.length*s.planing;
    // The thin sheet expelled by a running bottom carries much less load
    // than solid water. Keep incident waves and their full orbital motion.
    return 1-.92*s.planing*MathUtils.smoothstep(s.froude,.62,1.3);
  }

  _lateral(x,y,z,projection,sideArea,vx,vz){
    const s=this.stats,side=this._starboard,fore=this._heading;
    const u=vx*fore.x+vz*fore.z,v=vx*side.x+vz*side.z;
    // The panel pressure already resists broadside flow on vertical
    // walls. Add less cross-flow drag there. Limit the lift-like term
    // at high sideslip and let it vanish with through-water headway.
    const ahead=Math.abs(u),lateral=Math.abs(v);
    const cross=1.28*(1-projection*projection)*lateral;
    const lift=.86*ahead*ahead/Math.sqrt(u*u+8*v*v+1e-9);
    // Fade the added terms with beam Froude number. Normal panel
    // pressure already supplies most of the high-speed side load.
    const support=1/(1+.70*u*u/(G*this.beam));
    // Chines keep shedding water sideways on plane. Let that additional
    // side force taper off at the transom so the stern can still turn.
    const k=.5*this.rho*sideArea*this.grip;
    let d=-k*support*(cross+lift)*v;
    this._lossRate-=d*v;
    if(this._chineGrip){
      const station=.5+(x*fore.x+z*fore.z-this.cg.z)/this.length;
      const chine=this._chineGrip*(1.45+.7*MathUtils.smoothstep(station,0,.42));
      // Oblique entry loads the outside of the V and unloads the inside.
      // Represent the vertical pressure difference as a pure roll couple,
      // keeping the net heave from the normal-pressure integral. Pair the
      // moment with its own roll velocity so power = reaction * slip <= 0.
      const arm=this._chineArm;
      const slip=v-arm*this._rollRate;
      const reaction=-k*chine*lift*slip;
      const moment=-arm*reaction;
      d+=reaction;
      this._dragT.addScaledVector(this._rollAxis,moment);
      this._lossRate-=reaction*slip;
      s.gripYaw-=moment*this._rollAxis.y;
      s.gripHeel-=moment;
    }
    this._apply(this._dragF,this._dragT,x,y,z,d*side.x,0,d*side.z);
    s.gripN+=d;
    s.gripYaw-=d*(z*side.x-x*side.z);
    const aft=this._rollAxis;
    s.gripHeel-=d*(y*side.z*aft.x+(z*side.x-x*side.z)*aft.y-y*side.x*aft.z);
  }

  // A single imported face may span the whole boat. Resolve changes in
  // yaw velocity along it, including opposing flow at the two ends.
  _longPanel(a,b,c,projection,area){
    if(a.lz>b.lz){const t=a;a=b;b=t}
    if(b.lz>c.lz){const t=b;b=c;c=t}
    if(a.lz>b.lz){const t=a;a=b;b=t}
    const q=(b.lz-a.lz)/(c.lz-a.lz),w=this.omega;
    // The line through the middle vertex at constant station splits
    // the triangle into two wedges, each with a linear breadth profile.
    const x=.5*(b.x+a.x+q*(c.x-a.x)),z=.5*(b.z+a.z+q*(c.z-a.z));
    const y=.5*(b.y+a.y+q*(c.y-a.y));
    const vx=.5*(b.vx+a.vx+q*(c.vx-a.vx)),vz=.5*(b.vz+a.vz+q*(c.vz-a.vz));
    for(let i=0;i<2;i++){
      const p=i?c:a,A=area*(i?1-q:q);
      if(A<1e-12)continue;
      for(let j=0;j<stripX.length;j++){
        const t=stripX[j],X=p.x+t*(x-p.x),Y=p.y+t*(y-p.y),Z=p.z+t*(z-p.z);
        this._lateral(X,Y,Z,projection,2*A*t*stripWeight[j],
          this.v.x+w.y*Z-w.z*Y-(p.vx+t*(vx-p.vx)),
          this.v.z+w.x*Y-w.y*X-(p.vz+t*(vz-p.vz)));
      }
    }
  }

  _triangle(a,b,c,A,n) {
    if (A<=1e-14) return;
    const s=this.stats;
    const sx=a.x+b.x+c.x, sy=a.y+b.y+c.y, sz=a.z+b.z+c.z;
    const d=a.d+b.d+c.d;
    if (d<=0) return;
    // p = rho*g*depth varies linearly over each clipped patch.
    // The exact barycentric pressure weights are (sum(d)+d_i)/(4*sum(d)).
    // Integrating r × (-p n) this way avoids residual moments on coarse meshes.
    const pressure = -this.rho*G*A*d/3;
    this._apply(this.force,this.torque,
      .25*(sx+(a.x*a.d+b.x*b.d+c.x*c.d)/d),
      .25*(sy+(a.y*a.d+b.y*b.d+c.y*c.d)/d),
      .25*(sz+(a.z*a.d+b.z*b.d+c.z*c.d)/d),
      pressure*n.x, pressure*n.y, pressure*n.z
    );
    s.buoyancy+=pressure*n.y;
    s.wetted+=A;

    const x=sx/3, y=sy/3, z=sz/3;
    if(this.hasBed&&n.y<0){
      const projection=-A*n.y;
      this._waterplane+=projection;
      this._wpX+=x*projection;this._wpZ+=z*projection;
    }
    const w=this.omega;
    const vx=this.v.x+w.y*z-w.z*y-(a.vx+b.vx+c.vx)/3;
    const vy=this.v.y+w.z*x-w.x*z-(a.vy+b.vy+c.vy)/3;
    const vz=this.v.z+w.x*y-w.y*x-(a.vz+b.vz+c.vz)/3;
    // Lateral strip loads integrated on the clipped mesh. Half the
    // projected area counts the two faces of a section once. Each patch
    // feels its own cross flow, including turn, roll and water velocity.
    const side=this._starboard;
    const projection=Math.min(1,Math.abs(n.x*side.x+n.z*side.z));
    const sideArea=.5*A*projection;
    if(sideArea>1e-12){
      s.sideArea+=sideArea;
      this._flowX+=sideArea*(a.vx+b.vx+c.vx)/3;
      this._flowZ+=sideArea*(a.vz+b.vz+c.vz)/3;
      // x * cot(deadrise) is the couple arm for the paired bottom loads.
      // Limit the estimate to a half-bottom centroid on very shallow Vs.
      if(this._chineGrip)this._chineArm=MathUtils.clamp((a.lx+b.lx+c.lx)/3*this._slope,0,.25*this.beam);
      if(Math.max(a.lz,b.lz,c.lz)-Math.min(a.lz,b.lz,c.lz)>.15*this.length)
        this._longPanel(a,b,c,projection,sideArea);
      else this._lateral(x,y,z,projection,sideArea,vx,vz);
    }
    const vn=vx*n.x+vy*n.y+vz*n.z;
    if(this._source)this._source.panel(a,b,c,A,n,vn,vx,vz,d/3,this._sourceDt);
    this._flux += vn*A;
    this._ax += x*A; this._ay += y*A; this._az += z*A;
    const speed=Math.sqrt(vx*vx+vy*vy+vz*vz);
    if (speed<1e-8) return;
    // ITTC-1957 smooth-plate correlation, regularized for low Re.
    // Skin friction opposes only the component tangent to the panel.
    const tx=vx-n.x*vn, ty=vy-n.y*vn, tz=vz-n.z*vn;
    const slip=Math.sqrt(tx*tx+ty*ty+tz*tz);
    const logR=Math.log10(Math.max(1e4,slip*this.length/NU))-2;
    const skin=.5*this.rho*A*.075/(logR*logR)*slip;
    // Empirical normal pressure and weaker suction, as in Kerner part 2.
    // Coefficients multiply speed (m/s) and speed squared respectively.
    // Scaled incidence gives dynamic lift on a running, trimmed hull.
    const cosine=Math.min(1,Math.abs(vn)/speed);
    let drag=.5*this.rho*A*speed*(vn>0
      ? (1.6+1.12*speed)*cosine**1.35
      : -(1.0+.055*speed)*cosine**1.8);
    if(this._runningSpeed){
      const arm=(a.lx+b.lx+c.lx)/3-this.cg.x;
      this._rollIntegral+=A*Math.max(0,-n.y)*arm*arm;
    }
    if(s.planing){
      if(vn>0&&n.y<0){
        // A running bottom unloads towards the ventilated transom.
        // Distribute ram pressure towards the leading wet sections.
        const xL=.5-(a.lz+b.lz+c.lz)/(3*this.length);
        const profile=.04+Math.min(5,80*xL**5)*(1+.74*s.hump);
        const wet=s.planing*MathUtils.smoothstep(-n.y,.35,.85);
        const ram=drag*wet*profile;
        drag=drag*(1-wet)+ram;
        s.planingLift-=ram*n.y;
      }else if(vn<0)drag*=1-s.ventilation;
      // Wave-making resistance peaks during the transition. Use local
      // closing speed and horizontal wetted area so a dry boat feels none.
      if(s.hump&&n.y<0){
        const f=this._heading,u=Math.max(0,vx*f.x+vz*f.z);
        const wave=.5*this.rho*A*(-n.y)*u*u*.0105*s.hump;
        this._apply(this._dragF,this._dragT,x,y,z,-wave*f.x,0,-wave*f.z);
        this._lossRate+=wave*u;
        s.waveDrag+=wave;
      }
    }
    this._apply(this._dragF,this._dragT,x,y,z,-skin*tx-drag*n.x,-skin*ty-drag*n.y,-skin*tz-drag*n.z);
    this._lossRate+=skin*slip*slip+drag*vn;
    s.friction+=skin*slip;
    s.pressure+=Math.abs(drag);
  }

  _panel(face,dt) {
    let {a,b,c,area}=face;
    const count=(a.d>0)+(b.d>0)+(c.d>0);
    if (!count) {
      if (dt||this._priming) face.prevFlux=face.prevWet=0;
      return;
    }
    const n=this._n.copy(face.normal).applyQuaternion(this.q);
    this._slope=face.slope;
    const before=this.stats.wetted;
    this._flux=this._ax=this._ay=this._az=0;
    if (count===3) {
      this._triangle(a,b,c,area,n);
    } else {
      // Rotate the winding until a is the one vertex on the other side.
      // Clip once and produce a wet triangle or a triangulated wet quad.
      const wet=count===1;
      if ((b.d>0)===wet) { const t=a; a=b; b=c; c=t; }
      else if ((c.d>0)===wet) { const t=c; c=b; b=a; a=t; }
      const u=this._u,w=this._w;
      const t=cut(a,b,u), r=cut(a,c,w);
      if (wet) this._triangle(a,u,w,area*t*r,n);
      else {
        this._triangle(u,b,c,area*(1-t),n);
        this._triangle(u,c,w,area*t*(1-r),n);
      }
      const p=this.pos;
      if (u.x!==w.x || u.y!==w.y || u.z!==w.z) {
        const bow=Math.min(u.lz,w.lz)<this.stats.contactLimit;
        // A tunnel hull can run entirely on its aft pads. Retain the
        // outside intersections for spray without adding them to the
        // bow impulse, planing loads or pressure-wake source.
        const aft=!bow&&this.v.lengthSq()>25&&Math.min(u.lz,w.lz)<.46*this.length&&
          (u.lx+w.lx)*face.normal.x>0;
        if (bow||aft) {
          const c=bow?(this.bowContacts[this.bowCount++]??={}):(this.aftContacts[this.aftCount++]??={});
          c._sourceFace=face;
          c.slamN=c.slamImpulse=c.entryArea=0;
          c.offset=this.waterline.length;
          c.ax=u.lx; c.az=u.lz; c.bx=w.lx; c.bz=w.lz;
          c.normalX=face.normal.x;c.normalY=n.y;
          // Transverse bottom inclination in the instantaneous heel frame.
          c.deadrise=Math.atan2(Math.abs(n.dot(this._starboard)),Math.max(0,-n.y));
          // Use point velocity before the force impulse, including pitch and roll.
          const rx=(u.x+w.x)*.5,ry=(u.y+w.y)*.5,rz=(u.z+w.z)*.5;
          const omega=this.omega;
          c.wx=(u.vx+w.vx)*.5; c.wy=(u.vy+w.vy)*.5; c.wz=(u.vz+w.vz)*.5;
          c.vx=this.v.x+omega.y*rz-omega.z*ry-c.wx;
          c.vy=this.v.y+omega.z*rx-omega.x*rz-c.wy;
          c.vz=this.v.z+omega.x*ry-omega.y*rx-c.wz;
          c.impact=Math.max(0,c.vx*n.x+c.vy*n.y+c.vz*n.z);
        }
        this.waterline.push(p.x+u.x,p.y+u.y,p.z+u.z,p.x+w.x,p.y+w.y,p.z+w.z);
        this._minZ=Math.min(this._minZ,u.lz,w.lz);
        this._maxZ=Math.max(this._maxZ,u.lz,w.lz);
        this._minX=Math.min(this._minX,u.lx,w.lx);
        this._maxX=Math.max(this._maxX,u.lx,w.lx);
      }
    }
    if (!dt) {
      if(this._priming){face.prevFlux=this._flux;face.prevWet=this.stats.wetted-before}
      return;
    }
    // Store flux on the original panel, not its changing clipped pieces.
    // Blend in a bounded normal stopping impulse as entry accelerates.
    const wetArea=this.stats.wetted-before;
    if(face.impactStep!==this._impactStep){
      face.impactStep=this._impactStep;
      face.impulse=face.entryArea=0;
    }
    if(this._impactStep>1)face.entryArea+=Math.max(0,wetArea-face.prevWet);
    face.prevWet=wetArea;
    const rate=(this._flux-face.prevFlux)/(area*dt);
    face.prevFlux=this._flux;
    if (rate>0 && this._flux>0 && wetArea>1e-12) {
      const blend=Math.min(1,rate/25)**2;
      const hit=blend*2*this.mass*this._flux/(this.area*dt);
      face.rawHit=hit;
      this._hits.push(face);
      if(face.bow){
        this._bowLoad+=hit;
        this._bowWork+=hit*this._flux/wetArea;
      }
      this._apply(this._dragF,this._dragT,this._ax/wetArea,this._ay/wetArea,this._az/wetArea,-hit*n.x,-hit*n.y,-hit*n.z);
      this._lossRate+=hit*this._flux/wetArea;
      this.stats.slamming+=hit;
    }
  }

  _evaluate(sea,dt,external) {
    const p=this.pos, r=this._r, s=this.stats;
    s.draft=s.wetted=s.buoyancy=s.friction=s.pressure=s.slamming=0;
    s.sideArea=s.gripN=s.gripYaw=s.gripHeel=this._flowX=this._flowZ=0;
    this._waterplane=this._wpX=this._wpZ=0;
    this._bowLoad=this._bowWork=0;
    this._hits.length=0;
    const fwd=this._heading.set(0,0,-1).applyQuaternion(this.q);
    fwd.y=0;fwd.normalize();
    const side=this._starboard.set(-fwd.z,0,fwd.x);
    const field=sea.interaction;
    this._source=dt>0&&field?.enabled?field:null;
    this._sourceDt=dt;
    s.wakeCrest=field?.stats.crest??0;
    s.wakeTrough=field?.stats.trough??0;
    s.weight=this.mass*G;
    this.waterlineVersion++;
    this.waterline.length=0;
    this.bowCount=0;
    this.aftCount=0;
    this._minX=this._minZ=Infinity;
    this._maxX=this._maxZ=-Infinity;
    this.force.set(0,-s.weight,0);
    this.torque.set(0,0,0);
    this._dragF.set(0,0,0);
    this._dragT.set(0,0,0);
    this._lossRate=0;
    if (external?.force) this.force.add(external.force);
    if (external?.torque) this.torque.add(external.torque);
    const feedback=this._runningConditions(sea);
    const water=this._sea,corners=this.vertices;
    for (let i=0;i<corners.length;i++) {
      const v=corners[i];
      r.set(v.lx,v.ly,v.lz).sub(this.cg).applyQuaternion(this.q);
      v.x=r.x; v.y=r.y; v.z=r.z;
      water.x[i]=p.x+r.x; water.z[i]=p.z+r.z;
    }
    sampleSea(sea,water,corners.length,feedback);
    for (let i=0;i<corners.length;i++) {
      const v=corners[i];
      v.d=water.h[i]-(p.y+v.y);
      v.vx=water.vx[i]; v.vy=water.vy[i]; v.vz=water.vz[i];
      if (v.d>s.draft) s.draft=v.d;
    }
    for (const f of this.faces) this._panel(f,dt);
    if(this._rollIntegral){
      // Roll damping scales with the transverse second moment of wet
      // area. Implicit rate decay keeps even a wide chine dissipative.
      // A steady bank costs nothing and no angle is prescribed.
      const axis=this._rollAxis,rate=this._rollRate;
      // The chine term already damps rolling through its local slip.
      const coefficient=.55*this.rho*this._runningSpeed*this._rollIntegral;
      const damping=coefficient/(1+dt*coefficient/this.inertia.z);
      this._dragT.addScaledVector(axis,-damping*rate);
      this._lossRate+=damping*rate*rate;
    }
    // The thin turning plate displaces no pressure-shell volume. Its
    // impulse shares the hull's dissipative energy limit on each substep.
    this.foils?.water(this,sea);
    // At very low mass or high impact speeds an explicit drag impulse
    // can reverse the incident motion and add energy. For frozen water,
    // work(s) = -s*dt*lossRate + (s*dt)^2/2 (F²/m + T·I^-1·T).
    // Limit only the dissipative wrench to the minimum of this quadratic.
    const F=this._dragF,T=this._dragT;
    const rate=dt*(F.lengthSq()/this.mass + T.dot(this._angularVelocity(T,this.q,this._dragW)));
    const scale=rate>this._lossRate ? this._lossRate/rate : 1;
    this.force.addScaledVector(F,scale);
    this.torque.addScaledVector(T,scale);
    s.friction*=scale; s.pressure*=scale; s.slamming*=scale;
    s.planingLift*=scale;s.waveDrag*=scale;
    if(this.referenceSpeed){
      // Smooth the gauge only, leaving all forces and CSV loads instantaneous.
      const share=s.planingLift/Math.max(1,s.planingLift+Math.max(0,s.buoyancy));
      if(dt)this._runningShare+=(share-this._runningShare)*(1-Math.exp(-dt/.35));
      s.onPlane=s.froude>=1&&s.wetted>0&&this._runningShare>=.5;
    }
    s.gripN*=scale;s.gripYaw*=scale;s.gripHeel*=scale;
    if(this.foils){
      s.finSide*=scale;s.finVertical*=scale;s.finYaw*=scale;s.finDrag*=scale;
    }
    const invArea=s.sideArea>1e-9?1/s.sideArea:0;
    const vx=this.v.x-this._flowX*invArea,vz=this.v.z-this._flowZ*invArea;
    s.sway=vx*side.x+vz*side.z;
    s.surge=vx*fwd.x+vz*fwd.z;
    s.leeway=invArea&&Math.hypot(s.sway,s.surge)>.05?
      Math.atan2(s.sway,Math.abs(s.surge))*180/Math.PI:0;
    if(dt){
      // Resolve the limiter before exposing impulse and approach work.
      // A face can become fully immersed before the last internal step.
      for(const face of this._hits){
        face.impulse+=face.rawHit*scale*dt;
        face.rawHit=0;
      }
      s.bowImpulse+=this._bowLoad*scale*dt;
      s.bowImpactN=Math.max(s.bowImpactN,this._bowLoad*scale);
      this._bowEnergy+=this._bowWork*scale*dt;
      for(let i=0;i<this.bowCount;i++){
        const c=this.bowContacts[i],face=c._sourceFace;
        c.slamImpulse=face.impulse;c.entryArea=face.entryArea;
        c.slamN=face.impulse/this._mainDt;
      }
    }
    if(this.hasBed)depthLoads(this,sea,dt);
    s.dragScale=scale;
    s.volume=s.buoyancy/(this.rho*G);
    s.waterlineLength=Math.max(0,this._maxZ-this._minZ);
    s.waterlineBeam=Math.max(0,this._maxX-this._minX);
    s.forwardContactZ=this.bowCount ? this._minZ : null;
    s.bowWave=field?.bowRise(this)??0;
    this._source?.bow(this,dt);
    return s;
  }

  // For a running start, the submerged panels already carry flux.
  // Seed the history without adding a spurious first-frame slam.
  prime(sea=calm){
    this._priming=true;
    try{return this.inspect(sea)}finally{this._priming=false}
  }

  inspect(sea=calm) {
    // Diagnostic sampling does not advance the slamming history.
    prepareBottom(this,sea,0);
    if(this.hasBed)this.bottom.scan(this,sea,this.appendages,false);
    return this._evaluate(sea,0,null);
  }

  _angularVelocity(L,q,out) {
    return out.copy(L).applyQuaternion(this._inv.copy(q).invert()).divide(this.inertia).applyQuaternion(q);
  }

  step(dt,sea=calm,external=null) {
    if (!Number.isFinite(dt) || dt<0 || dt>1) throw new Error('Expected a time step in [0,1] seconds.');
    if (!dt) return this.inspect(sea);
    this._mainDt=dt;
    this._impactStep++;
    this.stats.bowImpactN=this.stats.bowImpulse=this._bowEnergy=0;
    this._radiation=sea.interaction;
    prepareBottom(this,sea,dt);
    this._radiation?.advance(dt,this,sea);
    let impulse=0;
    // Sample propeller and intake immersion on this step's water surface.
    // Resolve controls once, even when a light hull needs several substeps.
    if(typeof external==='function')external=external();
    // Bound the transverse distance swept through a 1 m terrain cell.
    const travel=this.hasBed?(this.v.length()+this.omega.length()*this.length*.6)*dt:0;
    const count=Math.max(Math.ceil(dt/this._maxDt),Math.min(480,Math.ceil(travel/.28)));
    const h=dt/count;
    for (let i=0;i<count;i++) {
      // Drift then kick (symplectic Euler). Preserve world angular momentum
      // while the principal axes rotate, with a midpoint orientation update.
      this.pos.addScaledVector(this.v,h);
      const L=this._L.copy(this.omega).applyQuaternion(this._inv.copy(this.q).invert())
        .multiply(this.inertia).applyQuaternion(this.q);
      rotate(this.q,this.omega,h*.5,this._midQ);
      this._angularVelocity(L,this._midQ,this._midW);
      this.q.copy(rotate(this.q,this._midW,h,this._midQ));
      this._angularVelocity(L,this.q,this.omega);
      if(this.hasBed)this.bottom.scan(this,sea,this.appendages,true);
      this._evaluate(sea,h,external);
      this.v.addScaledVector(this.force,h/this.mass);
      L.addScaledVector(this.torque,h);
      this._angularVelocity(L,this.q,this.omega);
      if(this.hasBed)impulse+=this.bottom.solve(this,h);
    }
    if(this.hasBed){
      this.stats.groundN=impulse/dt;
      if(impulse>0){
        this.stats.clearance=0;
        this.stats.grounded=true;
      }
    }
    this.stats.bowImpactPower=this._bowEnergy/dt;
    this._impactTime+=dt;
    // Exact sliding peak, so a short slam between UI refreshes is visible.
    const peaks=this._peakHistory;
    while(peaks.length&&peaks[0].t<=this._impactTime-1)peaks.shift();
    while(peaks.length&&peaks[peaks.length-1].n<=this.stats.bowImpactN)peaks.pop();
    peaks.push({t:this._impactTime,n:this.stats.bowImpactN});
    this.stats.bowPeakN=peaks[0].n;
    return this.stats;
  }
}
