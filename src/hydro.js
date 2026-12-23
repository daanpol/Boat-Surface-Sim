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

// The hull is stored in columns, one typed array per quantity: local position,
// offset from the CG in world axes, depth below the surface and velocity of the
// water at each corner. Two more rows hold the ends of the edge where the
// surface cuts a panel. Functions pass row numbers. Every decimal number handed
// to a function can leave a boxed copy behind, thousands in each step.
const columns=['lx','ly','lz','x','y','z','d','vx','vy','vz'];
class Corner {
  constructor(hull,row) { this.hull=hull; this.row=row; }
}
for (const key of columns) Object.defineProperty(Corner.prototype,key,{get() { return this.hull[key][this.row]; }});

// Running sums over the panels: pressure loads, dissipative loads with their
// moments and power, results for the stats, and numbers of the panel in hand.
const [FX,FY,FZ,TX,TY,TZ,DX,DY,DZ,RX,RY,RZ,LOSS,
  BUOYANCY,WETTED,FRICTION,PRESSURE,SLAMMING,LIFT,WAVE,SIDE,GRIP,GRIPYAW,GRIPHEEL,FLOWX,FLOWZ,
  PLANE,PLANEX,PLANEZ,ROLL,BOWLOAD,BOWWORK,
  FLUX,AX,AY,AZ,AREA,SLOPE,PROJECTION,ARM,size]=Array.from({length:41},(_,i)=>i);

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
    this._sum = new Float64Array(size);
    this._load = new Float64Array(6);
    this._cut = new Float64Array(2);
    this._places = new Float64Array(6*2*stripX.length);
    this._push = new Float64Array(7);
    this._wave = {h:0,vx:0,vy:0,vz:0};
    this._r = new Vector3();
    this._n = new Vector3();
    this._L = new Vector3();
    this._midW = new Vector3();
    this._midQ = new Quaternion();
    this._inv = new Quaternion();

    // Weld identical panel corners once. Each distinct corner requires
    // one sea query per pass.
    const index = new Map(), points=[], corners=[];
    for (let i=0;i<triangles.length;i+=3) {
      const x=triangles[i], y=triangles[i+1], z=triangles[i+2];
      if (!Number.isFinite(x+y+z)) throw new Error('Invalid hull coordinates.');
      const key=x+','+y+','+z;
      if (!index.has(key)) { index.set(key,index.size); points.push(x,y,z); }
      corners.push(index.get(key));
    }
    const count=index.size, hull={};
    for (const key of columns) hull[key]=new Float64Array(count+2);
    for (let i=0;i<count;i++) {
      hull.lx[i]=points[3*i]; hull.ly[i]=points[3*i+1]; hull.lz[i]=points[3*i+2];
      this.vertices.push(new Corner(hull,i));
    }
    this._corners=count;
    this._hull=hull;
    this._sea=new WaterPoints(count);
    let top=-Infinity, bottom=Infinity;
    for (let i=0;i<triangles.length;i+=9) {
      const [a,b,c]=[0,1,2].map(k=>this.vertices[corners[i/3+k]]);
      const normal=new Vector3(b.lx-a.lx,b.ly-a.ly,b.lz-a.lz)
        .cross(this._r.set(c.lx-a.lx,c.ly-a.ly,c.lz-a.lz));
      const area=normal.length()*.5;
      if (area<1e-14) continue;
      normal.multiplyScalar(.5/area);
      this.area += area;
      // Ratio of vertical to transverse reaction on the inclined bottom.
      // Only outward-sloping panels can transfer load across the keel.
      const slope=normal.y<0&&Math.abs(normal.x)>1e-6 ? -normal.y/normal.x : 0;
      this.faces.push({a,b,c,normal,area,slope,bow:(a.lz+b.lz+c.lz)<0});
      top=Math.max(top,a.ly,b.ly,c.ly);
      bottom=Math.min(bottom,a.ly,b.ly,c.ly);
    }
    if (!this.faces.length) throw new Error('No usable hull panels.');
    // The same panels in columns, and their history of wetting and impact.
    const n=this.faces.length, column=f=>Float64Array.from(this.faces,f);
    this._panels={
      corners:Uint32Array.from(this.faces.flatMap(({a,b,c})=>[a.row,b.row,c.row])),
      nx:column(f=>f.normal.x),ny:column(f=>f.normal.y),nz:column(f=>f.normal.z),
      area:column(f=>f.area),slope:column(f=>f.slope),bow:Uint8Array.from(this.faces,f=>+f.bow),
      prevFlux:new Float64Array(n),prevWet:new Float64Array(n),
      impulse:new Float64Array(n),entryArea:new Float64Array(n),rawHit:new Float64Array(n),
      impactStep:new Int32Array(n),hits:new Uint32Array(n)
    };
    this._hitCount=0;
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
    const {prevFlux,prevWet,impulse,entryArea,impactStep}=this._panels;
    for (const history of [prevFlux,prevWet,impulse,entryArea]) history.fill(0);
    impactStep.fill(-1);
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
    s.bowLead=s.contactLimit=0;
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

  // Add the load in _load (point, then force) to six sums from 'at' on.
  _add(at) {
    const S=this._sum,L=this._load;
    const x=L[0],y=L[1],z=L[2],fx=L[3],fy=L[4],fz=L[5];
    S[at]+=fx; S[at+1]+=fy; S[at+2]+=fz;
    S[at+3]+=y*fz-z*fy;
    S[at+4]+=z*fx-x*fz;
    S[at+5]+=x*fy-y*fx;
  }

  // Side loads at the first n places of a wet panel. Each has six numbers:
  // its offset from the CG, its share of the side area, and the horizontal
  // velocity through the water.
  _lateral(n){
    const {_sum:S,_load:L,_places:P,_starboard:side,_heading:fore,_rollAxis:aft}=this,projection=S[PROJECTION];
    for(let o=0;o<6*n;o+=6){
      const x=P[o],y=P[o+1],z=P[o+2],vx=P[o+4],vz=P[o+5];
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
      const k=.5*this.rho*P[o+3]*this.grip;
      let d=-k*support*(cross+lift)*v;
      S[LOSS]-=d*v;
      if(this._chineGrip){
        const station=.5+(x*fore.x+z*fore.z-this.cg.z)/this.length;
        const chine=this._chineGrip*(1.45+.7*MathUtils.smoothstep(station,0,.42));
        // Oblique entry loads the outside of the V and unloads the inside.
        // Represent the vertical pressure difference as a pure roll couple,
        // keeping the net heave from the normal-pressure integral. Pair the
        // moment with its own roll velocity so power = reaction * slip <= 0.
        const arm=S[ARM];
        const slip=v-arm*this._rollRate;
        const reaction=-k*chine*lift*slip;
        const moment=-arm*reaction;
        d+=reaction;
        S[RX]+=aft.x*moment;S[RY]+=aft.y*moment;S[RZ]+=aft.z*moment;
        S[LOSS]-=reaction*slip;
        S[GRIPYAW]-=moment*aft.y;
        S[GRIPHEEL]-=moment;
      }
      L[0]=x;L[1]=y;L[2]=z;L[3]=d*side.x;L[4]=0;L[5]=d*side.z;
      this._add(DX);
      S[GRIP]+=d;
      S[GRIPYAW]-=d*(z*side.x-x*side.z);
      S[GRIPHEEL]-=d*(y*side.z*aft.x+(z*side.x-x*side.z)*aft.y-y*side.x*aft.z);
    }
  }

  // A single imported face may span the whole boat. Resolve changes in
  // yaw velocity along it, including opposing flow at the two ends. Returns
  // the number of places.
  _longPanel(a,b,c,places,area){
    const {lz,x:X,y:Y,z:Z,vx:U,vz:W}=this._hull;
    if(lz[a]>lz[b]){const t=a;a=b;b=t}
    if(lz[b]>lz[c]){const t=b;b=c;c=t}
    if(lz[a]>lz[b]){const t=a;a=b;b=t}
    const q=(lz[b]-lz[a])/(lz[c]-lz[a]),w=this.omega;
    // The line through the middle vertex at constant station splits
    // the triangle into two wedges, each with a linear breadth profile.
    const x=.5*(X[b]+X[a]+q*(X[c]-X[a])),z=.5*(Z[b]+Z[a]+q*(Z[c]-Z[a]));
    const y=.5*(Y[b]+Y[a]+q*(Y[c]-Y[a]));
    const vx=.5*(U[b]+U[a]+q*(U[c]-U[a])),vz=.5*(W[b]+W[a]+q*(W[c]-W[a]));
    let o=0;
    for(let i=0;i<2;i++){
      const p=i?c:a,A=area*(i?1-q:q);
      if(A<1e-12)continue;
      for(let j=0;j<stripX.length;j++,o+=6){
        const t=stripX[j],px=X[p]+t*(x-X[p]),py=Y[p]+t*(y-Y[p]),pz=Z[p]+t*(z-Z[p]);
        places[o]=px;places[o+1]=py;places[o+2]=pz;places[o+3]=2*A*t*stripWeight[j];
        places[o+4]=this.v.x+w.y*pz-w.z*py-(U[p]+t*(vx-U[p]));
        places[o+5]=this.v.z+w.x*py-w.y*px-(W[p]+t*(vz-W[p]));
      }
    }
    return o/6;
  }

  // Loads on one wet triangle, whose area is in S[AREA]. n is the panel normal.
  _triangle(a,b,c,n) {
    const S=this._sum,L=this._load,A=S[AREA];
    if (A<=1e-14) return;
    const {lx,lz,x:X,y:Y,z:Z,d:D,vx:U,vy:V,vz:W}=this._hull,s=this.stats;
    const sx=X[a]+X[b]+X[c], sy=Y[a]+Y[b]+Y[c], sz=Z[a]+Z[b]+Z[c];
    const d=D[a]+D[b]+D[c];
    if (d<=0) return;
    // p = rho*g*depth varies linearly over each clipped patch.
    // The exact barycentric pressure weights are (sum(d)+d_i)/(4*sum(d)).
    // Integrating r × (-p n) this way avoids residual moments on coarse meshes.
    const pressure = -this.rho*G*A*d/3;
    L[0]=.25*(sx+(X[a]*D[a]+X[b]*D[b]+X[c]*D[c])/d);
    L[1]=.25*(sy+(Y[a]*D[a]+Y[b]*D[b]+Y[c]*D[c])/d);
    L[2]=.25*(sz+(Z[a]*D[a]+Z[b]*D[b]+Z[c]*D[c])/d);
    L[3]=pressure*n.x; L[4]=pressure*n.y; L[5]=pressure*n.z;
    this._add(FX);
    S[BUOYANCY]+=pressure*n.y;
    S[WETTED]+=A;

    const x=sx/3, y=sy/3, z=sz/3;
    if(this.hasBed&&n.y<0){
      const projection=-A*n.y;
      S[PLANE]+=projection;
      S[PLANEX]+=x*projection;S[PLANEZ]+=z*projection;
    }
    const w=this.omega;
    const vx=this.v.x+w.y*z-w.z*y-(U[a]+U[b]+U[c])/3;
    const vy=this.v.y+w.z*x-w.x*z-(V[a]+V[b]+V[c])/3;
    const vz=this.v.z+w.x*y-w.y*x-(W[a]+W[b]+W[c])/3;
    // Lateral strip loads integrated on the clipped mesh. Half the
    // projected area counts the two faces of a section once. Each patch
    // feels its own cross flow, including turn, roll and water velocity.
    const side=this._starboard;
    const projection=S[PROJECTION]=Math.min(1,Math.abs(n.x*side.x+n.z*side.z));
    const sideArea=.5*A*projection;
    if(sideArea>1e-12){
      S[SIDE]+=sideArea;
      S[FLOWX]+=sideArea*(U[a]+U[b]+U[c])/3;
      S[FLOWZ]+=sideArea*(W[a]+W[b]+W[c])/3;
      // x * cot(deadrise) is the couple arm for the paired bottom loads.
      // Limit the estimate to a half-bottom centroid on very shallow Vs.
      if(this._chineGrip)S[ARM]=MathUtils.clamp((lx[a]+lx[b]+lx[c])/3*S[SLOPE],0,.25*this.beam);
      const P=this._places;
      if(Math.max(lz[a],lz[b],lz[c])-Math.min(lz[a],lz[b],lz[c])>.15*this.length)
        this._lateral(this._longPanel(a,b,c,P,sideArea));
      else{
        P[0]=x;P[1]=y;P[2]=z;P[3]=sideArea;P[4]=vx;P[5]=vz;
        this._lateral(1);
      }
    }
    const vn=vx*n.x+vy*n.y+vz*n.z;
    if(this._source){
      const p=this._push;
      p[0]=A;p[1]=n.y;p[2]=vn;p[3]=vx;p[4]=vz;p[5]=d/3;p[6]=this._sourceDt;
      this._source.panel(X,Z,a,b,c,p);
    }
    S[FLUX] += vn*A;
    S[AX] += x*A; S[AY] += y*A; S[AZ] += z*A;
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
      const arm=(lx[a]+lx[b]+lx[c])/3-this.cg.x;
      S[ROLL]+=A*Math.max(0,-n.y)*arm*arm;
    }
    if(s.planing){
      if(vn>0&&n.y<0){
        // A running bottom unloads towards the ventilated transom.
        // Distribute ram pressure towards the leading wet sections.
        const xL=.5-(lz[a]+lz[b]+lz[c])/(3*this.length);
        const profile=.04+Math.min(5,80*xL**5)*(1+.74*s.hump);
        const wet=s.planing*MathUtils.smoothstep(-n.y,.35,.85);
        const ram=drag*wet*profile;
        drag=drag*(1-wet)+ram;
        S[LIFT]-=ram*n.y;
      }else if(vn<0)drag*=1-s.ventilation;
      // Wave-making resistance peaks during the transition. Use local
      // closing speed and horizontal wetted area so a dry boat feels none.
      if(s.hump&&n.y<0){
        const f=this._heading,u=Math.max(0,vx*f.x+vz*f.z);
        const wave=.5*this.rho*A*(-n.y)*u*u*.0105*s.hump;
        L[0]=x;L[1]=y;L[2]=z;L[3]=-wave*f.x;L[4]=0;L[5]=-wave*f.z;
        this._add(DX);
        S[LOSS]+=wave*u;
        S[WAVE]+=wave;
      }
    }
    L[0]=x;L[1]=y;L[2]=z;
    L[3]=-skin*tx-drag*n.x;L[4]=-skin*ty-drag*n.y;L[5]=-skin*tz-drag*n.z;
    this._add(DX);
    S[LOSS]+=skin*slip*slip+drag*vn;
    S[FRICTION]+=skin*slip;
    S[PRESSURE]+=Math.abs(drag);
  }

  // Where the surface cuts the edge from a to b, on opposite sides of it.
  // Interpolate in exactly the same way for both triangles sharing the
  // edge, including the water particle velocity. Row 'to' takes the point
  // and _cut its place along the edge.
  _cutEdge(a,b,to) {
    const h=this._hull,{lx,lz,x,y,z,d,vx,vy,vz}=h;
    const t=this._cut[to-this._corners]=d[a]/(d[a]-d[b]);
    x[to]=x[a]+t*(x[b]-x[a]);
    y[to]=y[a]+t*(y[b]-y[a]);
    z[to]=z[a]+t*(z[b]-z[a]);
    lx[to]=lx[a]+t*(lx[b]-lx[a]);
    lz[to]=lz[a]+t*(lz[b]-lz[a]);
    vx[to]=vx[a]+t*(vx[b]-vx[a]);
    vy[to]=vy[a]+t*(vy[b]-vy[a]);
    vz[to]=vz[a]+t*(vz[b]-vz[a]);
  }

  _panel(f,dt) {
    const S=this._sum,m=this._panels,D=this._hull.d;
    let a=m.corners[3*f],b=m.corners[3*f+1],c=m.corners[3*f+2];
    const count=(D[a]>0)+(D[b]>0)+(D[c]>0);
    if (!count) {
      if (dt||this._priming) m.prevFlux[f]=m.prevWet[f]=0;
      return;
    }
    const n=this._n.set(m.nx[f],m.ny[f],m.nz[f]).applyQuaternion(this.q),area=m.area[f];
    S[SLOPE]=m.slope[f];
    const before=S[WETTED];
    S[FLUX]=S[AX]=S[AY]=S[AZ]=0;
    if (count===3) {
      S[AREA]=area;
      this._triangle(a,b,c,n);
    } else {
      // Rotate the winding until a is the one vertex on the other side.
      // Clip once and produce a wet triangle or a triangulated wet quad.
      const wet=count===1;
      if ((D[b]>0)===wet) { const t=a; a=b; b=c; c=t; }
      else if ((D[c]>0)===wet) { const t=c; c=b; b=a; a=t; }
      const u=this._corners,w=u+1;
      this._cutEdge(a,b,u);this._cutEdge(a,c,w);
      const t=this._cut[0],r=this._cut[1];
      if (wet) { S[AREA]=area*t*r; this._triangle(a,u,w,n); }
      else {
        S[AREA]=area*(1-t); this._triangle(u,b,c,n);
        S[AREA]=area*t*(1-r); this._triangle(u,c,w,n);
      }
      this._contact(f,u,w,n);
    }
    if (!dt) {
      if(this._priming){m.prevFlux[f]=S[FLUX];m.prevWet[f]=S[WETTED]-before}
      return;
    }
    // Store flux on the original panel, not its changing clipped pieces.
    // Blend in a bounded normal stopping impulse as entry accelerates.
    const wetArea=S[WETTED]-before,flux=S[FLUX];
    if(m.impactStep[f]!==this._impactStep){
      m.impactStep[f]=this._impactStep;
      m.impulse[f]=m.entryArea[f]=0;
    }
    if(this._impactStep>1)m.entryArea[f]+=Math.max(0,wetArea-m.prevWet[f]);
    m.prevWet[f]=wetArea;
    const rate=(flux-m.prevFlux[f])/(area*dt);
    m.prevFlux[f]=flux;
    if (rate>0 && flux>0 && wetArea>1e-12) {
      const blend=Math.min(1,rate/25)**2;
      const hit=blend*2*this.mass*flux/(this.area*dt);
      m.rawHit[f]=hit;
      m.hits[this._hitCount++]=f;
      if(m.bow[f]){
        S[BOWLOAD]+=hit;
        S[BOWWORK]+=hit*flux/wetArea;
      }
      const L=this._load;
      L[0]=S[AX]/wetArea;L[1]=S[AY]/wetArea;L[2]=S[AZ]/wetArea;
      L[3]=-hit*n.x;L[4]=-hit*n.y;L[5]=-hit*n.z;
      this._add(DX);
      S[LOSS]+=hit*flux/wetArea;
      S[SLAMMING]+=hit;
    }
  }

  // Keep the edge in which the surface cuts panel f, for the waterline, the
  // bow wave and the spray.
  _contact(f,u,w,n) {
    const {lx,lz,x,y,z,vx,vy,vz}=this._hull;
    if (x[u]===x[w] && y[u]===y[w] && z[u]===z[w]) return;
    const bow=Math.min(lz[u],lz[w])<this.stats.contactLimit,outward=this._panels.nx[f];
    // A tunnel hull can run entirely on its aft pads. Retain the
    // outside intersections for spray without adding them to the
    // bow impulse, planing loads or pressure-wake source.
    const aft=!bow&&this.v.lengthSq()>25&&Math.min(lz[u],lz[w])<.46*this.length&&
      (lx[u]+lx[w])*outward>0;
    const line=this.waterline,p=this.pos,at=this._lineEnd;
    if (bow||aft) {
      const c=bow?(this.bowContacts[this.bowCount++]??={}):(this.aftContacts[this.aftCount++]??={});
      c._sourceFace=f;
      c.slamN=c.slamImpulse=c.entryArea=0;
      c.offset=at;
      c.ax=lx[u]; c.az=lz[u]; c.bx=lx[w]; c.bz=lz[w];
      c.normalX=outward;c.normalY=n.y;
      // Transverse bottom inclination in the instantaneous heel frame.
      c.deadrise=Math.atan2(Math.abs(n.dot(this._starboard)),Math.max(0,-n.y));
      // Use point velocity before the force impulse, including pitch and roll.
      const rx=(x[u]+x[w])*.5,ry=(y[u]+y[w])*.5,rz=(z[u]+z[w])*.5;
      const omega=this.omega;
      c.wx=(vx[u]+vx[w])*.5; c.wy=(vy[u]+vy[w])*.5; c.wz=(vz[u]+vz[w])*.5;
      c.vx=this.v.x+omega.y*rz-omega.z*ry-c.wx;
      c.vy=this.v.y+omega.z*rx-omega.x*rz-c.wy;
      c.vz=this.v.z+omega.x*ry-omega.y*rx-c.wz;
      c.impact=Math.max(0,c.vx*n.x+c.vy*n.y+c.vz*n.z);
    }
    // Overwrite the line of the last step. Emptying the array first would
    // allocate it anew every time.
    line[at]=p.x+x[u]; line[at+1]=p.y+y[u]; line[at+2]=p.z+z[u];
    line[at+3]=p.x+x[w]; line[at+4]=p.y+y[w]; line[at+5]=p.z+z[w];
    this._lineEnd=at+6;
    this._minZ=Math.min(this._minZ,lz[u],lz[w]);
    this._maxZ=Math.max(this._maxZ,lz[u],lz[w]);
    this._minX=Math.min(this._minX,lx[u],lx[w]);
    this._maxX=Math.max(this._maxX,lx[u],lx[w]);
  }

  // World offsets of all corners from the CG, and the water there.
  _immerse(sea,feedback) {
    const {lx,ly,lz,x,y,z,d,vx,vy,vz}=this._hull,water=this._sea,n=this._corners;
    const {pos:p,cg}=this,{x:qx,y:qy,z:qz,w:qw}=this.q;
    for (let i=0;i<n;i++) {
      // Vector3.applyQuaternion, written out.
      const rx=lx[i]-cg.x, ry=ly[i]-cg.y, rz=lz[i]-cg.z;
      const tx=2*(qy*rz-qz*ry), ty=2*(qz*rx-qx*rz), tz=2*(qx*ry-qy*rx);
      x[i]=rx+qw*tx+qy*tz-qz*ty;
      y[i]=ry+qw*ty+qz*tx-qx*tz;
      z[i]=rz+qw*tz+qx*ty-qy*tx;
      water.x[i]=p.x+x[i]; water.z[i]=p.z+z[i];
    }
    sampleSea(sea,water,n,feedback);
    let draft=0;
    for (let i=0;i<n;i++) {
      d[i]=water.h[i]-(p.y+y[i]);
      vx[i]=water.vx[i]; vy[i]=water.vy[i]; vz[i]=water.vz[i];
      if (d[i]>draft) draft=d[i];
    }
    this.stats.draft=draft;
  }

  _evaluate(sea,dt,external) {
    const s=this.stats,S=this._sum;
    S.fill(0);
    this._hitCount=this._lineEnd=0;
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
    this.bowCount=0;
    this.aftCount=0;
    this._minX=this._minZ=Infinity;
    this._maxX=this._maxZ=-Infinity;
    this.force.set(0,-s.weight,0);
    this.torque.set(0,0,0);
    if (external?.force) this.force.add(external.force);
    if (external?.torque) this.torque.add(external.torque);
    this.force.toArray(S,FX);
    this.torque.toArray(S,TX);
    const feedback=this._runningConditions(sea);
    this._immerse(sea,feedback);
    for (let f=0;f<this.faces.length;f++) this._panel(f,dt);
    if (this.waterline.length!==this._lineEnd) this.waterline.length=this._lineEnd;
    this.force.fromArray(S,FX);
    this.torque.fromArray(S,TX);
    this._dragF.fromArray(S,DX);
    this._dragT.fromArray(S,RX);
    this._lossRate=S[LOSS];
    s.wetted=S[WETTED];s.buoyancy=S[BUOYANCY];s.friction=S[FRICTION];s.pressure=S[PRESSURE];
    s.slamming=S[SLAMMING];s.planingLift=S[LIFT];s.waveDrag=S[WAVE];
    s.sideArea=S[SIDE];s.gripN=S[GRIP];s.gripYaw=S[GRIPYAW];s.gripHeel=S[GRIPHEEL];
    this._waterplane=S[PLANE];this._wpX=S[PLANEX];this._wpZ=S[PLANEZ];
    if(S[ROLL]){
      // Roll damping scales with the transverse second moment of wet
      // area. Implicit rate decay keeps even a wide chine dissipative.
      // A steady bank costs nothing and no angle is prescribed.
      const axis=this._rollAxis,rate=this._rollRate;
      // The chine term already damps rolling through its local slip.
      const coefficient=.55*this.rho*this._runningSpeed*S[ROLL];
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
    const vx=this.v.x-S[FLOWX]*invArea,vz=this.v.z-S[FLOWZ]*invArea;
    s.sway=vx*side.x+vz*side.z;
    s.surge=vx*fwd.x+vz*fwd.z;
    s.leeway=invArea&&Math.hypot(s.sway,s.surge)>.05?
      Math.atan2(s.sway,Math.abs(s.surge))*180/Math.PI:0;
    if(dt){
      // Resolve the limiter before exposing impulse and approach work.
      // A face can become fully immersed before the last internal step.
      const {impulse,entryArea,rawHit,hits}=this._panels;
      for(let i=0;i<this._hitCount;i++)impulse[hits[i]]+=rawHit[hits[i]]*scale*dt;
      s.bowImpulse+=S[BOWLOAD]*scale*dt;
      s.bowImpactN=Math.max(s.bowImpactN,S[BOWLOAD]*scale);
      this._bowEnergy+=S[BOWWORK]*scale*dt;
      for(let i=0;i<this.bowCount;i++){
        const c=this.bowContacts[i],f=c._sourceFace;
        c.slamImpulse=impulse[f];c.entryArea=entryArea[f];
        c.slamN=impulse[f]/this._mainDt;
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
