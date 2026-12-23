// Body axes: +X starboard, +Y up, -Z forward. Hardware positions are in
// hull metres. The force accumulator and moment about CG are in world axes.
import * as T from 'three';
import {buildHardware,finishes,poseHydraulics} from './drive-detail.js';
import {dressDrives,propellerSpeed} from './hifi/drives.js';

const { clamp, degToRad: rad, smoothstep } = T.MathUtils;
const v = (...a) => new T.Vector3(...a);
const round = x => Math.round(x * 1000) / 1000;
const scaleOf = boat => clamp(Math.min(boat.beam / 3.5, boat.length / 9), 0.1, 4);
const sides = [-1, 1];

export const HP_WATTS=745.6998715822702;
// Hydraulic and shaft losses are estimates, not measured engine maps.
// r=2 uses the nozzle velocity u+2v for jet mass flow. r=1 uses disc
// velocity u+v. Radius is in metres at unit hardware scale. The surface
// drive's design working area is half its disc.
const ratings={
  stern:    {eff:.69,radius:.194,r:1,u0:9.5},
  mercury:  {eff:.70,radius:.194,r:1,u0:9.5},
  arneson:  {eff:.73,radius:.225,r:1,u0:12},
  shaft:    {eff:.68,radius:.194,r:1,u0:9.5},
  jet:      {eff:.72,radius:.153,r:2,u0:11},
  electric: {eff:.59,radius:.168,r:1,u0:2.2}
};

export const hasLeg=d=>d.type==='stern'||d.type==='mercury'||d.type==='arneson'||d.type==='shaft';
export function ratedHorsepower(d){
  const cfg=ratings[d.type];
  if(!cfg)return 0;
  // Old projects specify only force. Their legacy high-speed limit
  // T0*u0 supplies the equivalent rating for display and effects.
  return Math.max(0,d.hp??d.thrust*cfg.u0/(cfg.eff*HP_WATTS));
}
export function workingArea(type,scale){
  return Math.PI*(ratings[type].radius*scale)**2*(type==='arneson'?.5:1);
}
export function bollardThrust(d,boat,rho=1025){
  const cfg=ratings[d.type];
  if(!cfg)return 0;
  if(d.hp===undefined)return Math.max(0,d.thrust);
  const watts=ratedHorsepower(d)*HP_WATTS*cfg.eff;
  return Math.cbrt(2*rho*workingArea(d.type,scaleOf(boat))*watts*watts*cfg.r);
}

// Actuator disc momentum balance for propellers, nozzle momentum and
// kinetic-energy flux for waterjets. Advance u is relative to the water.
// T = 2ρA v (u+r v), P = T (u+v). Solve the monotone cubic for the
// induced velocity v, starting at its exact static upper bound. This
// gives finite bollard thrust and respects T*u <= P at any positive u.
export function inducedVelocity(watts,rho,area,u,r=1){
  if(!(watts>0 && rho>0 && area>0))return 0;
  const flux=watts/(2*rho*area);
  let v=Math.cbrt(flux/r);
  if(u<=0)return v;
  for(let i=0;i<7;i++){
    const a=u+v,b=u+r*v;
    const step=(v*a*b-flux)/(a*b+v*(b+r*a));
    v-=step;
    if(Math.abs(step)<1.e-10)break;
  }
  return Math.max(v,0);
}

// Focus the default mounting choices near the transom. The new hardware
// starts with a shaft rating. Earlier types keep their original force
// values for API callers and saved projects. The editor offers both modes.
export function makeDrive(type, boat) {
  const scale = scaleOf(boat);
  const draft = boat.designDraft > 0 ? boat.designDraft : 0.535 * scale;
  const force = (boat.mass || 8500) / 8500;
  const item = {
    type, x: 0, y: 0, z: round(boat.length / 2), thrust: 0, trim: 0,
    steer: 0, bucket: 0, heading: 0, width: round(boat.beam * 0.6),
    chord: round(0.52 * scale), enabled: true
  };
  function rated(hp,options){
    const d={...item,...options,hp};
    d.thrust=Math.round(bollardThrust(d,boat));
    return d;
  }
  switch (type) {
    case 'mercury':
      return rated(300,{y:round(.59*scale),steer:32,
        legArea:round(.144*scale*scale),legSpan:round(.64*scale)});
    case 'arneson':
      return rated(600,{y:round(.80*draft),steer:25,
        legArea:round(.041*scale*scale),legSpan:round(.205*scale)});
    case 'shaft':
      return rated(220,{y:round(.18*scale),z:round(boat.length/2-1.10*scale),steer:30,trim:-19.2,
        legArea:round(.091*scale*scale),legSpan:round(.38*scale)});
    case 'stern':
      return { ...item, y: round(0.59 * scale), thrust: Math.round(14000 * force), steer: 28,
        legArea: Math.round(.15*scale*scale*1e5)/1e5, legSpan:round(.64*scale) };
    case 'jet':
      return { ...item, y: round(0.64 * draft), thrust: Math.round(15500 * force), steer: 30, roll: 0 };
    case 'electric':
      return { ...item, y: round(0.36 * draft), z: round(-0.25 * boat.length),
        thrust: Math.round(2200 * force), heading: 90 };
    case 'ducktail':
      return { ...item, y: round(0.45 * draft), trim: 4 };
    default:
      throw new Error('Unsupported drive type ' + type);
  }
}

// Batch static sections by finish, separating parts only at moving joints.
function section(parent, name) {
  const group = new T.Group();
  group.name = name;
  parent.add(group);
  return group;
}

function buildUnit(parent, d, scale, materials, cache) {
  const {wire}=materials;
  const root = section(parent,d.type);
  const {fixed,joint,rotor,gate,bounds,center,rudder,rams,cylinders,hood,badge}=
    buildHardware(cache,d,scale,materials,ratedHorsepower(d));
  root.add(fixed);
  const marker = section(joint,'Selection');
  const lines = [];
  for(const x of sides) for(const y of sides) for(const z of sides) {
    const corner = v(...center).add(v(x*bounds[0],y*bounds[1],z*bounds[2]).multiplyScalar(0.5));
    for (const axis of [[x,0,0],[0,y,0],[0,0,z]]) {
      lines.push(...corner.toArray(),...corner.clone().addScaledVector(v(...axis),-0.095).toArray());
    }
  }
  const linesGeometry = new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(lines,3));
  const frame = new T.LineSegments(linesGeometry,wire);
  frame.renderOrder = 995;
  marker.add(frame);
  const arrowPoints = [0,0,0, 0,0,1.15];
  for (const s of sides) arrowPoints.push(0,0,1.15, s*0.1,0,0.98, 0,0,1.15, 0,s*0.1,0.98);
  const arrow = new T.LineSegments(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(arrowPoints,3)),wire);
  arrow.renderOrder = 996;
  fixed.add(arrow);
  root.position.set(d.x,d.y,d.z);
  if(d.type==='jet')root.rotation.z=rad(d.roll??0);
  marker.visible = arrow.visible = false;
  // Keep force application and the spray source on the same joint.
  const outlet=d.type==='jet' ? v(0,0,.323) : hasLeg(d) ? rotor.position : v();
  const area=d.type==='ducktail'?0:workingArea(d.type,scale);
  return { root, joint, rotor, gate, arrow, marker, scale, outlet, rudder, rams, area, hood, badge, cylinders };
}

const positiveZ = v(0,0,1);
const sampleStations = [-0.28, 0.28];
// Strut, gearcase and lower fin. Each band carries a fraction of the
// projected side area. Rounded housings are less effective than the fin.
// [span fraction below top, height fraction, aft offset m, area fraction,
//  effective lifting fraction]. Coefficients are estimates for this leg.
const legBands=[
  [.12,.24,.105,.225,.21],
  [.36,.24,.105,.225,.21],
  [.59,.22,.105,.350,.08],
  [.775,.15,.139,.100,.65],
  [.925,.15,.139,.100,.65]
];

// Accumulate forces directly in world coordinates. update() reuses its output
// vectors so call it once per dynamics step before integrating the hull.
export class Drives {
  constructor(parentGroup) {
    this.group = section(parentGroup,'Propulsion and trim');
    this.materials = finishes();
    this.items = [];
    this.units = [];
    this.telemetry = [];
    this.heelMoment=0;
    this.selected = -1;
    this.output = {force:v(),torque:v()};
    this.groundPoints=[];
    this.axis = v();
    this.transverse = v();
    this.longitudinal = v();
    this.arm = v();
    this.deltaV = v();
    this.localPoint = v();
    this.cross = v();
    this.intakeRight=v();
    this.rimDown=v();
    this.bucketDown=v();
    this.legNormal=v();
    this.legAlong=v();
    this.invQ=new T.Quaternion();
    this.spinQ=new T.Quaternion();
    this.spin=v();
    this.wave = {h:0,vx:0,vy:0,vz:0};
  }

  _clear() {
    const unique=new Set();
    for(const unit of this.units)unit.skin?.dispose();
    this.rig?.dispose();
    this.rig=null;
    this.group.traverse(g=>{if(g.geometry)unique.add(g.geometry)});
    unique.forEach(g=>g.dispose());
    this.group.clear();
    this.telemetry = [];
    this.heelMoment=0;
    this.items = [];
    this.units = [];
  }

  dispose() {
    this._clear();
    Object.values(this.materials).forEach(m => m.dispose());
    this.group.removeFromParent();
  }

  rebuild(items, boat) {
    this._clear();
    this.items = items;
    this.boat=boat;
    const cache=new Map();
    this.units=items.map(d=>buildUnit(this.group,d,scaleOf(boat),this.materials,cache));
    this.rig=dressDrives(this.units,items,boat,this.group);
    this.telemetry = items.map(() => ({thrust:0,streamThrust:0,shaftWatts:0,ratedHp:0,bollardN:0,appendageDrag:0,immersion:0,bucket:0,trim:0,steer:0,legSide:0,legWet:0,wetMoment:0,yawMoment:0}));
    this.select(this.selected);
  }

  select(index) {
    this.selected = index >= 0 && index < this.units.length ? index : -1;
    this.units.forEach((g,i) => {
      g.marker.visible = this.selected === i;
      g.arrow.visible = false;
    });
  }

  // Local fluid velocity at the application point includes the motion from
  // pitch, roll and yaw. A jet samples its submerged intake instead of outlet.
  _sample(body,sea) {
    const {arm,wave,deltaV} = this;
    sea.sample(body.pos.x+arm.x,body.pos.z+arm.z,wave);
    deltaV.crossVectors(body.omega,arm).add(body.v);
    deltaV.x -= wave.vx;
    deltaV.y -= wave.vy;
    deltaV.z -= wave.vz;
    return wave.h - body.pos.y - arm.y;
  }

  _apply(magnitude) {
    this.output.force.addScaledVector(this.axis,magnitude);
    this.output.torque.addScaledVector(this.cross.crossVectors(this.arm,this.axis),magnitude);
    this.stat.yawMoment-=this.cross.y*magnitude;
  }

  // Steering changes the normal of the immersed lower unit, even in
  // neutral. Apply the reaction at each wet band, independent of propeller
  // immersion. Positive steer deflects the stern to port in ahead flow.
  _leg(body,sea,d,g,t){
    const area=d.legArea??.15*g.scale*g.scale,span=d.legSpan??.64*g.scale;
    if(!d.enabled||!(area>0&&span>0))return;
    const {arm,deltaV,legNormal:n,legAlong:a,output}=this;
    const pivot=g.rudder??g.joint, surface=d.type==='arneson';
    const top=g.rudder?0:surface?.052:.132;
    n.set(1,0,0).applyQuaternion(pivot.quaternion).applyQuaternion(body.q);
    a.set(0,0,1).applyQuaternion(pivot.quaternion).applyQuaternion(body.q);
    // Finite-aspect-ratio rudder slope used as a proxy for the lower unit.
    const aspect=span*span/area,slope=6.13*aspect/(2.25+aspect);
    for(const [fraction,height,z,share,eff] of legBands){
      const station=g.rudder?.059:surface?.67:z;
      arm.set(0,-top*g.scale-fraction*span,station*g.scale)
        .applyQuaternion(pivot.quaternion).addScaledVector(pivot.position,g.scale)
        .add(g.root.position).sub(body.cg).applyQuaternion(body.q);
      const depth=this._sample(body,sea);
      const wet=clamp(.5+depth/(height*span),0,1);
      if(!wet)continue;
      t.legWet+=wet*share;
      if(g.rudder)t.wetMoment+=wet*share*fraction*span;
      const vn=deltaV.dot(n),along=deltaV.dot(a),speed=Math.hypot(vn,along);
      // The legacy hull resistance already absorbed drive profile drag.
      // For hp-driven hardware add a separate axial profile estimate on
      // the wet projected side area, opposing the local axial flow.
      if(d.hp!==undefined && Math.abs(along)>1.e-6){
        const cd=g.rudder?.011:surface?.016:.024;
        let drag=-.5*body.rho*cd*area*share*wet*along*Math.abs(along);
        const moment=this.cross.crossVectors(arm,a);
        if(body.inertia){
          const k=this.spin.copy(moment).applyQuaternion(this.invQ),I=body.inertia;
          const mobility=1/body.mass+k.x*k.x/I.x+k.y*k.y/I.y+k.z*k.z/I.z;
          const cap=Math.abs(along)*share/(this.loadDt*mobility*this.legCount);
          drag=clamp(drag,-cap,cap);
        }
        output.force.addScaledVector(a,drag);
        output.torque.addScaledVector(moment,drag);
        t.legSide+=drag*a.dot(this.transverse);
        t.appendageDrag+=Math.abs(drag);
        t.yawMoment-=drag*moment.y;
      }
      if(speed<1e-6||Math.abs(vn)<1e-9)continue;
      const cn=1.2*Math.tanh(slope*vn/(1.2*speed));
      let normal=-.5*body.rho*speed*speed*area*share*wet*(g.rudder?.86:surface?.61:eff)*cn;
      const moment=this.cross.crossVectors(arm,n);
      // Bound the stopping impulse for extreme user-specified hardware
      // on light craft. Use the same 60 Hz interval for paused readouts.
      if(body.inertia){
        const k=this.spin.copy(moment).applyQuaternion(this.invQ);
        const I=body.inertia;
        const mobility=1/body.mass+k.x*k.x/I.x+k.y*k.y/I.y+k.z*k.z/I.z;
        const cap=Math.abs(vn)*share/(this.loadDt*mobility*this.legCount);
        normal=clamp(normal,-cap,cap);
      }
      output.force.addScaledVector(n,normal);
      output.torque.addScaledVector(moment,normal);
      t.legSide+=normal*n.dot(this.transverse);
      t.yawMoment-=normal*moment.y;
    }
  }

  _plate(body,sea,d,g,stat) {
    // Thin plate. Four patches allow partial emergence and asymmetric loads.
    // The normal-force coefficient is an empirical incidence curve. The
    // resulting normal force opposes relative normal motion on either side.
    const {axis,arm,deltaV} = this;
    axis.set(0,1,0).applyQuaternion(g.joint.quaternion);
    if (g.marker.visible) {
      g.arrow.position.set(0,0,d.chord*0.5/g.scale).applyQuaternion(g.joint.quaternion);
      g.arrow.quaternion.setFromUnitVectors(positiveZ,axis);
    }
    axis.applyQuaternion(body.q);
    const area = 0.25 * d.width * d.chord;
    for (const a of sampleStations) for (const b of sampleStations) {
      arm.set(a*d.width,0,(0.5+b)*d.chord).applyQuaternion(g.joint.quaternion)
        .add(g.root.position).sub(body.cg).applyQuaternion(body.q);
      const wet = smoothstep(this._sample(body,sea),0,0.055*g.scale);
      stat.immersion += wet * 0.25;
      const speed = deltaV.length();
      if (!wet || speed < 1e-5 || !d.enabled) continue;
      const sinAlpha = -axis.dot(deltaV) / speed;
      const cn = clamp(2.5 * sinAlpha,-1.15,1.15);
      const normal = 0.5 * body.rho * area * wet * speed * speed * cn;
      stat.thrust += normal;
      this._apply(normal);
    }
    if (g.marker.visible && stat.thrust<0) g.arrow.rotateY(Math.PI);
  }

  // Sample the lower edges in vessel coordinates. Use the same joint,
  // steering, bucket and scale transforms as the visible equipment.
  _tip(g,x,y,z,bucket=false,pivot=g.joint){
    const p=(this.groundPoints[this.pointCount++]??=v()).set(x,y,z);
    if(bucket)p.applyQuaternion(g.gate.quaternion).add(g.gate.position);
    p.applyQuaternion(pivot.quaternion).add(pivot.position)
      .applyQuaternion(g.root.quaternion).multiplyScalar(g.scale).add(g.root.position);
  }
  _tips(g,d){
    if(d.type==='stern'||d.type==='mercury'){
      this._tip(g,0,-.771,.139);
      this._tip(g,0,-.704,.403);
      this._tip(g,0,-.58,-.06);
    }else if(d.type==='arneson'){
      this._tip(g,0,-.256,.67);
      this._tip(g,0,-.225,.953);
    }else if(d.type==='shaft'){
      this._tip(g,0,-.194,.731);
      this._tip(g,0,-.38,-.061,false,g.rudder);
      this._tip(g,0,-.38,.179,false,g.rudder);
    }else if(d.type==='electric'){
      for(const s of sides)this._tip(g,0,-.198,.127*s);
    }else if(d.type==='jet'){
      // Project gravity into each round nozzle rim. Its local bottom
      // changes with the mount, helm angle and current roll of the boat.
      const down=this.rimDown.set(0,-1,0).applyQuaternion(this.invQ);
      down.applyQuaternion(this.spinQ.copy(g.root.quaternion).invert())
          .applyQuaternion(this.spinQ.copy(g.joint.quaternion).invert());
      const gateDown=this.bucketDown.copy(down).applyQuaternion(this.spinQ.copy(g.gate.quaternion).invert());
      down.z=0;
      if(down.lengthSq()<1e-10)down.set(0,-1,0);
      down.normalize();
      this._tip(g,down.x*.19,down.y*.19,.07);
      this._tip(g,down.x*.166,down.y*.166,.323);
      for(const s of sides)this._tip(g,s*.22,-.304,.16,true);
      // The trailing surface of the half-cylinder can dip below the
      // lip on a rolled installation. Include its lowest generator.
      if(gateDown.z>0 || gateDown.y>0){
        const z=Math.max(0,gateDown.z),r=.19/Math.hypot(gateDown.y,z);
        for(const s of sides)this._tip(g,s*.21,-.105+r*gateDown.y,.144+r*z,true);
      }
    }else for(const s of sides){
      this._tip(g,s*.5*d.width/g.scale,-.018,0);
      this._tip(g,s*.5*d.width/g.scale,-.018,d.chord/g.scale);
    }
  }

  update(dt,body,sea,input={}) {
    const bottom=Number.isFinite(sea.bedHeight?.(body.pos.x,body.pos.z));
    this.pointCount=0;
    const throttle = clamp(input.throttle || 0,-1,1);
    const steering = clamp(input.steer || 0,-1,1);
    const {arm,axis,deltaV,localPoint,output} = this;
    output.force.set(0,0,0);
    output.torque.set(0,0,0);
    this.invQ.copy(body.q).invert();
    this.loadDt=dt>0?dt:1/60;
    this.legCount=0;
    for(const d of this.items)if(d.enabled&&hasLeg(d)&&d.legArea!==0)this.legCount++;
    this.transverse.set(1,0,0).applyQuaternion(body.q);
    this.longitudinal.set(0,0,1).applyQuaternion(body.q);
    for(let i=0;i<this.units.length;i++) {
      const d = this.items[i], g = this.units[i], t = this.telemetry[i];
      const plate = d.type==='ducktail', jet=d.type==='jet', motor=d.type==='electric';
      this.stat=t;
      const cfg=ratings[d.type],powered=d.hp!==undefined;
      t.bollardN=bollardThrust(d,this.boat,body.rho);
      t.ratedHp=ratedHorsepower(d);
      g.badge?.(t.ratedHp);
      t.appendageDrag=t.shaftWatts=t.thrust=t.streamThrust=t.immersion=t.legSide=t.legWet=t.wetMoment=t.yawMoment=0;
      // The port plate adds drag off the centreline. A small positive
      // running trim on the Unlimited surface drive balances that yaw.
      // Apply it through the real drive angle, leaving full helm limits.
      const offset=body.foils&&d.type==='arneson'&&d.steer>0?
        Math.min(d.finBias??0,d.steer)*Math.min(1,Math.max(0,body.stats.surge||0)**2/1250)
          *smoothstep(body.stats.finArea??0,0,.45):0;
      t.steer = (plate || motor) ? 0 : clamp(d.steer * steering+offset*(1-Math.abs(steering)),-65,65);
      t.trim = plate ? clamp(d.trim,-30,45) :
        g.rudder ? clamp(d.trim,-35,0) :
        hasLeg(d) ? clamp(d.trim+(input.trim || 0),-20,45) : 0;
      t.bucket = jet ? (throttle < 0 ? 1 : clamp(d.bucket + (input.bucket || 0),0,1)) : 0;
      g.root.position.set(d.x,d.y,d.z);
      // The installed frame rolls about the pump shaft (+Z aft). Helm
      // rotation is local to that frame. The bucket hinges on the nozzle.
      t.roll=jet?clamp(d.roll??0,-180,180):0;
      g.root.rotation.z=rad(t.roll);
      g.root.visible = d.enabled || i===this.selected;
      // Wheel right aims the exhaust starboard, pushing the stern to port.
      const yaw = rad(motor ? -d.heading : t.steer);
      g.joint.rotation.set(rad(plate ? t.trim : -t.trim),g.rudder?0:yaw,0,'YXZ');
      if(g.rudder)g.rudder.rotation.y=yaw;
      for(const link of g.cylinders)poseHydraulics(link,g.joint,this.cross);
      // src/outboard-motion.js fills motion for engines that move on their mounts.
      g.skin?.pose(dt,t,propellerSpeed(this,i),this.motion?.[i]);
      if(i===this.units.length-1)this.rig?.pose();
      g.arrow.visible = g.marker.visible && d.enabled;
      if (g.gate) g.gate.rotation.x = (t.bucket-1)*Math.PI*0.5;
      if(bottom&&d.enabled)this._tips(g,d);
      if (plate) {
        this._plate(body,sea,d,g,t);
        continue;
      }
      const side = motor && Math.abs(Math.sin(yaw)) >= Math.SQRT1_2 - 1e-12;
      const command = !d.enabled ? 0 : side ? clamp(input.lateral || 0,-1,1) : throttle;
      t.shaftWatts=t.ratedHp*HP_WATTS*Math.abs(command);
      if(g.rotor){
        g.spin=command*106;
        g.rotor.rotation.z=(g.rotor.rotation.z+dt*g.spin)%(2*Math.PI);
      }

      // Positive demand is forward. Reversing the jet captures its stream
      // rather than reversing the impeller. A fully deployed bucket has 58%
      // reverse effectiveness, and the zero-thrust fraction is 1/1.58.
      let demand = jet ? Math.abs(command)*(1-1.58*t.bucket) : command;
      if (!jet && !motor && demand < 0) demand *= 0.72;
      axis.set(0,0,-1).applyQuaternion(g.joint.quaternion);
      if (motor) localPoint.set(0,0,0);
      else localPoint.copy(g.outlet)
        .applyQuaternion(g.joint.quaternion).add(g.joint.position);
      if(g.marker.visible) {
        g.arrow.position.copy(localPoint);
        g.arrow.quaternion.setFromUnitVectors(positiveZ,axis);
        if(demand<0 || (!demand && jet && t.bucket>1/1.58)) g.arrow.rotateY(Math.PI);
      }
      // The preview arrow already inherits the mount from its parent.
      axis.applyQuaternion(g.root.quaternion).applyQuaternion(body.q);
      localPoint.applyQuaternion(g.root.quaternion);
      if(hasLeg(d))this._leg(body,sea,d,g,t);
      localPoint.multiplyScalar(g.scale).add(g.root.position).sub(body.cg).applyQuaternion(body.q);
      if (jet) arm.set(0,-0.19*g.scale,-0.53*g.scale)
        .applyQuaternion(g.root.quaternion).add(g.root.position).sub(body.cg).applyQuaternion(body.q);
      else arm.copy(localPoint);
      const depth = this._sample(body,sea);
      const radius = (jet ? 0.095 : cfg.radius) * g.scale;
      // Smooth disk wetting and ventilation approximation at the free surface.
      // A surface propeller achieves its design immersion with the
      // shaft centre at water level. Its working area is already halved.
      t.immersion = smoothstep(depth,-radius,d.type==='arneson'?0:1.15*radius);
      if(bottom){
        const bed=sea.bedHeight(body.pos.x+arm.x,body.pos.z+arm.z);
        const gap=body.pos.y+arm.y-bed;
        t.immersion*=smoothstep(gap,jet?0:-radius,radius);
        if(this.wave.h<=bed)t.immersion=0;
      }
      const relative=deltaV.dot(axis);
      const advance=jet && powered?Math.abs(relative):Math.max(0,relative*Math.sign(demand));
      const crossFlow=side?Math.max(0,deltaV.lengthSq()-relative*relative):0;
      if(powered && t.shaftWatts>0 && t.immersion>0){
        const power=t.shaftWatts*cfg.eff;
        const induced=inducedVelocity(power,body.rho,g.area,advance,cfg.r);
        const gross=t.immersion*power/(advance+induced)/Math.sqrt(1+crossFlow/16);
        t.thrust=gross*demand/Math.abs(command);
        t.streamThrust=jet?gross:Math.abs(t.thrust);
      }
      if (jet && d.enabled && t.immersion) {
        // A running impeller still discharges at the bucket's neutral
        // position. Keep the gross flow estimate separate from net force.
        if(!powered)t.streamThrust = Math.max(0,d.thrust)*Math.abs(command)*t.immersion /
          Math.hypot(1,Math.max(0,deltaV.dot(axis))/11);
        // The intake shares the installation angle, never the helm angle.
        const sideAxis=this.intakeRight.set(1,0,0).applyQuaternion(g.root.quaternion).applyQuaternion(body.q);
        const sideSpeed = deltaV.dot(sideAxis);
        const speed = Math.hypot(sideSpeed,deltaV.dot(this.longitudinal));
        if (speed > 1e-5) {
          const area = 0.045 * g.scale * g.scale;
          const cn = clamp(-3.2*sideSpeed/speed,-1.3,1.3);
          const lateral = 0.5*body.rho*speed*speed*area*t.immersion*cn;
          output.force.addScaledVector(sideAxis,lateral);
          output.torque.addScaledVector(this.cross.crossVectors(arm,sideAxis),lateral);
          t.yawMoment-=this.cross.y*lateral;
        }
      }
      if (!demand || !t.immersion) continue;
      if(!powered){
        // Preserve the saved bollard-force response of earlier projects.
        const factor=1/Math.sqrt(1+(advance/cfg.u0)**2+crossFlow/16);
        t.thrust=t.bollardN*demand*factor*t.immersion;
        if(hasLeg(d))t.streamThrust=Math.abs(t.thrust);
      }
      arm.copy(localPoint);
      this._apply(t.thrust);
      if(g.rudder && t.thrust>0 && t.legWet && t.steer){
        // Additional wash over a fixed-shaft rudder gives steering at
        // low speed. Use the immersed projected area and cap the diverted
        // momentum at one third of the actual ahead thrust.
        const wetArea=(d.legArea??.091*g.scale*g.scale)*t.legWet;
        const wash=Math.min(.33,.56*wetArea/g.area)*t.thrust;
        axis.copy(this.legNormal);
        // Apply wash at the centre of the immersed blade. As the stern
        // rises, the remaining lower bands carry the steering force.
        arm.set(0,-t.wetMoment/t.legWet,.059*g.scale).applyQuaternion(g.rudder.quaternion)
          .addScaledVector(g.rudder.position,g.scale)
          .add(g.root.position).sub(body.cg).applyQuaternion(body.q);
        const load=-wash*Math.sin(2*yaw);
        this._apply(load);
        t.legSide+=load*axis.dot(this.transverse);
      }
    }
    this.groundPoints.length=this.pointCount;
    body.appendages=this.groundPoints;
    // Measure about the hull axis before wind loads join the shared wrench.
    // Positive heel lowers the starboard side, matching roll_deg.
    this.heelMoment=-output.torque.dot(this.longitudinal);
    return output;
  }
}
