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
import { Vector3, Quaternion } from 'three';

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
  constructor(triangles, {mass, cg, rho=1025, length, beam, height, inertia,grip=1,hydroplane}) {
    if (!triangles.length || triangles.length%9) throw new Error('Expected complete hull triangles.');
    if (![mass,rho,length,beam,height].every(x=>Number.isFinite(x) && x>0)
      || cg?.length !== 3 || !cg.every(Number.isFinite)) throw new Error('Invalid vessel mass, geometry or CG.');
    this.mass = mass;
    this.cg = new Vector3(...cg);
    this.rho = rho;
    this.length = length;
    this.beam = beam;
    this.grip=grip;
    if(hydroplane)this.foils=new HydroplaneFoils();
    this._heading=new Vector3();
    this._starboard=new Vector3();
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
    // Reuse clipped waterline edges for spray without querying or perturbing
    // the pressure field a second time. Indices point into this.waterline.
    this.bowContacts = [];
    this.bowCount = 0;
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
      this.faces.push({a,b,c,normal,area,prevFlux:0,prevWet:0,
        bow:(a.lz+b.lz+c.lz)<0,impulse:0,impactStep:-1,entryArea:0});
      top=Math.max(top,a.ly,b.ly,c.ly);
      bottom=Math.min(bottom,a.ly,b.ly,c.ly);
    }
    if (!this.faces.length) throw new Error('No usable hull panels.');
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
    const d=-.5*this.rho*sideArea*this.grip*support*(cross+lift)*v;
    this._apply(this._dragF,this._dragT,x,y,z,d*side.x,0,d*side.z);
    this._lossRate-=d*v;
    s.gripN+=d;
    s.gripYaw-=d*(z*side.x-x*side.z);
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
    const drag=.5*this.rho*A*speed*(vn>0
      ? (1.6+1.12*speed)*cosine**1.35
      : -(1.0+.055*speed)*cosine**1.8);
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
        if (Math.min(u.lz,w.lz)<0) {
          const c=this.bowContacts[this.bowCount++] ??= {};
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
    const p=this.pos, sample=this._wave, r=this._r, s=this.stats;
    s.draft=s.wetted=s.buoyancy=s.friction=s.pressure=s.slamming=0;
    s.sideArea=s.gripN=s.gripYaw=this._flowX=this._flowZ=0;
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
    this.waterline.length=0;
    this.bowCount=0;
    this._minX=this._minZ=Infinity;
    this._maxX=this._maxZ=-Infinity;
    this.force.set(0,-s.weight,0);
    this.torque.set(0,0,0);
    this._dragF.set(0,0,0);
    this._dragT.set(0,0,0);
    this._lossRate=0;
    if (external?.force) this.force.add(external.force);
    if (external?.torque) this.torque.add(external.torque);
    for (const v of this.vertices) {
      r.set(v.lx,v.ly,v.lz).sub(this.cg).applyQuaternion(this.q);
      v.x=r.x; v.y=r.y; v.z=r.z;
      sea.sample(p.x+r.x,p.z+r.z,sample);
      v.d=sample.h-(p.y+r.y);
      v.vx=sample.vx; v.vy=sample.vy; v.vz=sample.vz;
      if (v.d>s.draft) s.draft=v.d;
    }
    for (const f of this.faces) this._panel(f,dt);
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
    s.gripN*=scale;s.gripYaw*=scale;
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
