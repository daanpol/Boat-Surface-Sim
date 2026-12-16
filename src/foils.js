import {Vector3,MathUtils} from 'three';

const {smoothstep,clamp,degToRad}=MathUtils;
const rad=Math.PI/180;
// Coordinates are in the same keel datum as the Unlimited hull. Values
// describe this study boat, not a measured H1 installation. The same
// stations drive the rendered blade, bottom clearance and water forces.
// Each row gives the vertical coordinate and forward / aft limits.
export const finStation=.89;
export const blade=[
  [.475,-.352,.610],[.350,-.384,.657],[.100,-.316,.690],
  [-.283,-.111,.701],[-.512,.062,.676],[-.580,.162,.626],[-.592,.254,.566]
].map(([y,a,b])=>[y,a+finStation,b+finStation]);
// Aim the immersed blade reaction nearer the roll axis. The low drive
// still supplies the initial inward moment while the port fin bites.
export const cant=degToRad(22);
export const bladeX=y=>-2.30-(y-.32)*Math.tan(cant);
export const canard={span:2.56,chord:.644,y:.715,z:-3.804,limit:15};
const aspect=canard.span/canard.chord;
const efficiency=.83;


// Resolve the submerged portion of narrow strips. The fore/aft sweep
// and varying chord move the centre of pressure with the waterline.
function sections(){
  const strips=[];
  for(let i=1;i<blade.length;i++){
    const [y0,lead,tail]=blade[i-1],[y1,aftLead,aftTail]=blade[i];
    const n=Math.ceil((y0-y1)/.085);
    for(let j=0;j<n;j++){
      const t=(j+.5)/n,y=y0+(y1-y0)*t;
      const front=lead+(aftLead-lead)*t,back=tail+(aftTail-tail)*t;
      strips.push({x:bladeX(y),y,z:front+.38*(back-front),chord:back-front,height:(y0-y1)/n});
    }
  }
  return strips;
}
const strips=sections();

// Independent state per rigid body. Reuse scratch vectors for all sections.
export class HydroplaneFoils {
  constructor(){
    this.normal=new Vector3();this.aft=new Vector3();this.arm=new Vector3();
    this.velocity=new Vector3();this.force=new Vector3();this.moment=new Vector3();
    this.flow={};this.spill=new Vector3();
    this.angle=0;
    this.bottom=blade.flatMap(([y,a,b])=>[a,(a+b)*.5,b].map(z=>new Vector3(bladeX(y),y,z)));
  }

  // The cant converts portward load into a downward component. The
  // pressure plate is linear at small slip and dominated by separated
  // cross-flow at broadside incidence. Both terms oppose local flow.
  water(body,sea){
    const {q,v,pos,omega,rho,stats:s}=body;
    const {normal,arm,aft,flow,force,velocity,spill}=this;
    normal.set(Math.cos(cant),Math.sin(cant),0).applyQuaternion(q);
    aft.set(0,0,1).applyQuaternion(q);
    s.finSide=s.finVertical=s.finArea=s.finDrag=s.finYaw=0;
    spill.set(0,0,0);
    for(const {x,y,z,chord,height} of strips){
      arm.set(x,y,z).sub(body.cg).applyQuaternion(q);
      sea.sample(pos.x+arm.x,pos.z+arm.z,flow);
      const gradient=Math.max(.08,Math.abs(normal.x*aft.z-normal.z*aft.x)/Math.cos(cant));
      const wet=clamp(.5+(flow.h-pos.y-arm.y)/(height*gradient),0,1);
      if(!wet)continue;
      const area=chord*height*wet/Math.cos(cant);
      velocity.crossVectors(omega,arm).add(v);
      velocity.x-=flow.vx??0;velocity.y-=flow.vy??0;velocity.z-=flow.vz??0;
      const u=velocity.dot(aft),w=velocity.dot(normal),speed=Math.sqrt(u*u+w*w);
      const k=.5*rho*area;
      const cn=1.86*u*u/Math.sqrt(u*u+12*w*w+1e-10)+1.15*Math.abs(w);
      // The back of the canted plate vents more readily in a starboard
      // turn. Keep a smooth residual force as air enters the loaded face.
      const vent=w<0?1-.80*smoothstep(Math.abs(u*w),9,90):1;
      const side=-k*vent*cn*w;
      const drag=-k*.004*speed*u;
      force.copy(normal).multiplyScalar(side).addScaledVector(aft,drag);
      body._apply(body._dragF,body._dragT,arm.x,arm.y,arm.z,force.x,force.y,force.z);
      body._lossRate-=side*w+drag*u;
      s.finSide+=side*Math.cos(cant);
      s.finVertical+=force.y;
      s.finDrag+=Math.abs(drag);
      s.finYaw+=arm.x*force.z-arm.z*force.x;
      s.finArea+=area;
      spill.addScaledVector(arm,area);
    }
    if(s.finArea>0){
      spill.multiplyScalar(1/s.finArea).add(pos);
      sea.sample(spill.x,spill.z,flow);
      spill.y=flow.h;
      // Only a surface-piercing blade throws spray. Suppress the fan
      // when the mounting plate is under water.
      arm.set(bladeX(blade[0][0]),blade[0][0],finStation).sub(body.cg).applyQuaternion(q);
      this.emergence=smoothstep(pos.y+arm.y-flow.h,0,.16);
    }
  }

  // A positive command lowers the trailing edge. In body coordinates
  // the undisturbed airflow is toward +Z. Strip velocities include heave,
  // heel, pitch and yaw. A flooded strip loses its aerodynamic authority.
  air(body,env,sea,total,moments){
    const {q,pos,v,omega,stats:s}=body;
    const {arm,normal,velocity,aft,flow,force,moment}=this;
    const angle=this.angle*rad;
    s.flapDeg=this.angle;
    s.flapLift=s.flapDrag=s.flapPitch=s.flapAlpha=0;
    if(env.windage===false)return;
    const bearing=(env.windDirection??env.direction??0)*rad;
    const wind=env.wind??0,wx=wind*Math.sin(bearing),wz=-wind*Math.cos(bearing);
    normal.set(0,1,0).applyQuaternion(q);
    aft.set(0,0,1).applyQuaternion(q);
    const n=7,area=canard.chord*canard.span/n;
    let dynamic=0;
    for(let i=0;i<n;i++){
      const x=((i+.5)/n-.5)*canard.span;
      arm.set(x,canard.y,canard.z).sub(body.cg).applyQuaternion(q);
      if(sea?.sample)sea.sample(pos.x+arm.x,pos.z+arm.z,flow);
      const clearance=pos.y+arm.y-(sea?.sample?flow.h:0);
      const exposed=smoothstep(clearance,-.04,.10+.3*canard.chord*Math.abs(Math.sin(angle)));
      if(!exposed)continue;
      velocity.crossVectors(omega,arm).add(v).negate();
      velocity.x+=wx;velocity.z+=wz;
      const u=velocity.dot(aft),w=velocity.dot(normal),speed=Math.hypot(u,w);
      if(speed<.001)continue;
      const a=angle+Math.atan2(w,u);
      const alpha=.5*Math.atan2(Math.sin(2*a),Math.cos(2*a));
      const stall=smoothstep(Math.abs(alpha),14*rad,36*rad);
      // A low wing loses less energy to downwash. Fade the correction
      // separately for each strip as a wave approaches the canard.
      const h=16*Math.max(0,clearance)/canard.span;
      const downwash=env.groundEffect===false?1:h*h/(1+h*h);
      const liftSlope=2*Math.PI/(1+2*downwash/(efficiency*aspect));
      const attached=1.21*Math.tanh(liftSlope*alpha/1.21);
      const cl=attached*(1-stall)+.92*Math.sin(2*alpha)*stall;
      const cd=.019+downwash*cl*cl/(Math.PI*efficiency*aspect)+1.32*Math.sin(alpha)**2*stall;
      const pressure=.5*1.225*area*exposed*speed*speed;
      const lift=cl*pressure,drag=cd*pressure;
      // Resolve lift normal to relative flow, and drag parallel to it.
      force.copy(normal).multiplyScalar((lift*u+drag*w)/speed)
        .addScaledVector(aft,(drag*u-lift*w)/speed);
      moment.crossVectors(arm,force);
      total.add(force);moments.add(moment);
      s.flapLift+=force.y;
      s.flapDrag+=drag;
      s.flapPitch+=moment.dot(velocity.crossVectors(normal,aft));
      s.flapAlpha+=pressure*alpha/rad;
      dynamic+=pressure;
    }
    if(dynamic)s.flapAlpha/=dynamic;
  }
}
