import {Vector3,Quaternion,MathUtils} from 'three';

const {clamp,smoothstep}=MathUtils;
const g=9.80665,headMass=5,arm=.18;
const X=new Vector3(1,0,0),Y=new Vector3(0,1,0),Z=new Vector3(0,0,1);
// Offset from the nominal head centre of mass to the cyclopean eye.
const eyeOffset=new Vector3(0,.028,-.085);
const vec=()=>new Vector3();
const soft=(x,limit)=>limit*Math.tanh(x/limit);

// Use the same keel datum as the hull and the cockpit camera, including
// the existing fallback station on imported hulls without a helm marker.
export function helmEye(boat,out){
  if(boat.helmOverride)return out.fromArray(boat.helmOverride);
  return boat.helm?out.fromArray(boat.helm):out.set(.17*boat.beam,1.30*boat.height,.06*boat.length);
}

// A translating effective mass supported by a preloaded, damped neck.
// The reference point is fixed to the pilot's upper torso. All vectors
// below are in hull axes, except for samples marked as world quantities.
export class PilotNeck {
  constructor(boat){
    this.eye=helmEye(boat,vec());
    // The F1 and Unlimited have narrower forward canopy rails.
    this.eyeTravel=['unlimited','f1'].includes(boat.fleetId) ? .043 : .060;
    this.mount=this.eye.clone().sub(eyeOffset).addScaledVector(Y,-arm);
    this.offset=vec();this.u=vec();
    this.gaze=vec();
    this.v0=vec();this.w0=vec();this.q0=new Quaternion();
    this.inv=new Quaternion();this.tmpQ=new Quaternion();
    this.a=vec();this.alpha=vec();this.omega=vec();
    this.r=vec();this.lever=vec();this.base=vec();this.required=vec();
    this.t=vec();this.force=vec();this.moment=vec();
    this.peaks=new Float64Array(60);
    this.loads={};
  }
  reset(body){
    this.offset.setScalar(0);this.u.setScalar(0);this.gaze.setScalar(0);this.look=0;
    this.peaks.fill(0);this.index=0;
    this.begin(body);
    this.base.set(0,g,0).applyQuaternion(this.inv.copy(body.q).invert());
    this.force.copy(this.base);
    this.lever.set(0,arm,0);
    this.measure();
  }
  // Sample immediately before each solver step. No velocity difference
  // is taken across a project load, reset, pause or rolling start.
  begin(body){
    this.v0.copy(body.v);this.w0.copy(body.omega);this.q0.copy(body.q);
  }
  // Specific force required to hold a point at lever r. Includes Euler
  // and centripetal acceleration. Adds no second force to the vessel.
  point(r,out){
    const {omega,t}=this;
    out.crossVectors(this.alpha,r).add(this.a);
    t.crossVectors(omega,r);
    return out.add(t.crossVectors(omega,t));
  }
  step(dt,body,env={}){
    if(!(dt>0))return;
    const {a,alpha,omega,inv,offset:p,u,t,r,lever,required,force}=this;
    // Difference in world coordinates first, then resolve into the
    // mid-step axes. Accelerometers read +1 g up when level at rest.
    inv.copy(this.q0).slerp(body.q,.5).invert();
    a.subVectors(body.v,this.v0).multiplyScalar(1/dt).addScaledVector(Y,g).applyQuaternion(inv);
    alpha.subVectors(body.omega,this.w0).multiplyScalar(1/dt).applyQuaternion(inv);
    omega.addVectors(this.w0,body.omega).multiplyScalar(.5).applyQuaternion(inv);
    this.point(r.subVectors(this.mount,body.cg),this.base);

    // Independent lateral flexion, compression and fore-aft modes.
    // The operator stays braced for one vertical g. Soft end stops
    // stiffen progressively. A final stop transmits the remaining impulse.
    const stiff=clamp(env.neckStiffness??1,.5,2);
    const k=2*Math.PI*Math.sqrt(stiff);
    const wx=2.45*k,wy=3.85*k,wz=2.7*k;
    const n=Math.max(1,Math.ceil(dt*240)),h=dt/n;
    force.setScalar(0);
    for(let i=0;i<n;i++){
      lever.copy(p);lever.y+=arm;
      this.point(r.subVectors(this.mount,body.cg).add(lever),required);
      required.addScaledVector(t.crossVectors(omega,u),2);
      this.axis('x',wx,.078,h);
      this.axis('y',wy,.055,h);
      this.axis('z',wz,.072,h);
    }
    force.multiplyScalar(1/n);
    lever.copy(p);lever.y+=arm;
    this.measure();

    // Stabilise gaze through the shortest shocks without filtering the
    // actual head load. Use simulation time, even in an external view.
    this.gaze.lerp(p,1-Math.exp(-dt/.075));
    // Gaze tracks a short extrapolation of course plus measured sideslip.
    // No steering-wheel feed-through at rest or when backing up.
    t.copy(body.v).applyQuaternion(inv);
    const lead=smoothstep(-t.z,1.5,8)*soft(.32*omega.y-.68*Math.atan2(t.x,Math.max(1,-t.z)),.40);
    this.look+=(lead-this.look)*(1-Math.exp(-dt/.16));
  }
  axis(axis,w,limit,h){
    const {offset,u,required,force}=this;
    const x=offset[axis],v=u[axis];
    const spring=w*w*x*(1+1.25*(x/limit)**4);
    const support=(axis==='y'?g:0)-spring-1.54*w*v;
    const next=clamp(x+(v+h*(support-required[axis]))*h,-limit,limit);
    const speed=(next-x)/h;
    force[axis]+=required[axis]+(speed-v)/h;
    u[axis]=speed;offset[axis]=next;
  }
  measure(){
    const {loads:s,base,force,lever,moment,peaks}=this;
    s.pilot_forward_g=-base.z/g;s.pilot_right_g=base.x/g;s.pilot_up_g=base.y/g;
    s.head_forward_g=-force.z/g;s.head_right_g=force.x/g;s.head_up_g=force.y/g;
    s.head_g=force.length()/g;
    peaks[this.index]=s.head_g;
    this.index=(this.index+1)%peaks.length;
    let peak=0;
    for(let j=0;j<peaks.length;j++)peak=Math.max(peak,peaks[j]);
    s.head_peak_g=peak;
    s.neck_force_N=force.length()*headMass;
    // Equivalent support moment at the neck base, excluding rotary inertia.
    moment.crossVectors(lever,force).multiplyScalar(headMass);
    s.neck_pitch_Nm=moment.x;s.neck_roll_Nm=moment.z;
  }

  // Local pose relative to the helm. No integration at display rate.
  pose(body,env,position,rotation){
    position.copy(this.eye);
    rotation.identity();
    if(env.headMotion===false)return;
    const strength=clamp(env.headStrength??1,0,2);
    if(!strength)return;
    const {t,tmpQ,offset:p,gaze}=this;
    // Remove hull bank before pitch correction, then restore the
    // uncorrected fraction of bank. Fade near inversion to avoid flips.
    const up=t.copy(Y).applyQuaternion(tmpQ.copy(body.q).invert());
    const gain=Math.min(1,strength);
    const blend=smoothstep(up.y,0,.5)*gain;
    const roll=Math.atan2(up.x,up.y),pitch=Math.asin(clamp(-up.z,-1,1));
    const levelPitch=blend*(env.headPitch??.35);
    const levelRoll=blend*(env.headRoll??.55);
    rotation.setFromAxisAngle(Z,-roll)
      .multiply(tmpQ.setFromAxisAngle(X,-pitch*levelPitch))
      .multiply(tmpQ.setFromAxisAngle(Z,roll*(1-levelRoll)));
    // A braced driver stabilises the line of sight more than the head
    // centre. Retain the inertial lean and a smaller pitch nod on impact.
    const nod=soft(strength*(.34*gaze.z+.15*gaze.y)/arm,.105);
    const lean=soft(-strength*.31*gaze.x/arm,.105);
    rotation.multiply(tmpQ.setFromAxisAngle(Y,gain*this.look*(env.lookAhead??.35)))
      .multiply(tmpQ.setFromAxisAngle(X,nod)).multiply(tmpQ.setFromAxisAngle(Z,lean));
    // Keep eyes inside small canopies even at double visual gain.
    t.copy(eyeOffset).applyQuaternion(rotation).sub(eyeOffset).addScaledVector(p,strength);
    position.x+=soft(t.x,this.eyeTravel);
    position.y+=soft(t.y,.048);
    position.z+=soft(t.z,.062);
  }
}
