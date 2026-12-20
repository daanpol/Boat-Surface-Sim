import {MathUtils,Quaternion,Vector3} from 'three';
import {helmEye} from './neck.js';

const {clamp,lerp,smootherstep,degToRad,radToDeg}=MathUtils;
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));

// Range and the point the operator looks at are in hull lengths. Positive
// lead leaves space ahead of the bow, negative lead includes more wake.
const close={angle:1.23,elevation:.53,range:.85,lead:-.085};

function nextLeg(shot){
  // Draw only at the end of a hold. Replays use the same path at any FPS.
  const random=()=>{
    shot.seed=(Math.imul(1664525,shot.seed)+1013904223)>>>0;
    return shot.seed/4294967296;
  };
  const from=shot.to,side=Math.sign(from.angle);
  let to;
  if(shot.leg===0){
    to={angle:.79,elevation:.64,range:2.35,lead:-.58};
  }else if(shot.leg===1||(Math.abs(from.angle)<1.1&&random()<.58)){
    // Cross ahead of the boat, clear of the rooster tail.
    to={angle:-side*(1.12+.32*random()),elevation:.32+.16*random(),range:.98+.21*random(),lead:.06};
  }else if(Math.abs(from.angle)>2&&random()<.58){
    // Rise above the beam for a plan view of the spray fans.
    to={angle:side*(1.28+.28*random()),elevation:1.04+.18*random(),range:1.6+.3*random(),lead:-.22};
  }else if(from.range>1.55){
    // Descend alongside after a wide shot.
    to={angle:side*(from.elevation>1?.94:1.31+.47*random()),elevation:.36+.19*random(),range:.93+.16*random(),lead:.07};
  }else if(Math.abs(from.angle)<1.65&&random()<.5){
    // Ease back to the aft quarter while the boat runs into the frame.
    to={angle:side*(2.08+.36*random()),elevation:.54+.28*random(),range:1.24+.3*random(),lead:.15};
  }else{
    to={angle:side*(.56+.48*random()),elevation:.6+.4*random(),range:1.84+1.12*random(),lead:-.24-.41*random()};
  }
  shot.from=from;shot.to=to;
  shot.depart=shot.next;
  shot.duration=3.35+1.55*Math.abs(to.angle-from.angle)+1.2*random();
  shot.next+=shot.duration+1.65+(to.range<1.55?3.9:1.55)*random();
  shot.leg++;
}

function helicopter(shot,pilot,age,L,fit){
  const {focus,forward,here}=pilot;
  while(age>=shot.next)nextLeg(shot);
  const {from,to}=shot;
  const u=(age-shot.depart)/shot.duration;
  // Gain separation before sweeping round. On the way back in, finish
  // the pan first. Each axis eases to rest independently between moves.
  const crossing=from.angle*to.angle<0;
  const out=to.range>from.range;
  const travel=smootherstep(u,out||crossing?0:.14,out?.86:1);
  const sweep=smootherstep(u,out?.11:0,out||crossing?1:.91);
  const lift=smootherstep(u,0,1);
  const arc=Math.sin(Math.PI*lift);
  // Keep the original opening fly-in from the aft quarter.
  const t=clamp(age/5.5,0,1),far=(1-t)**3*(1+3*t);
  const bearing=shot.course+lerp(from.angle,to.angle,sweep)+1.36*Math.sqrt(far)+pilot.yaw;
  const elevation=clamp(lerp(from.elevation,to.elevation,lift)+arc*(crossing?.22:.07)-.15*far+pilot.pitch,.12,1.42);
  const range=lerp(from.range,to.range,travel)+6.6*far;
  const arm=L*range*fit*Math.max(.78,pilot.distance);
  const flat=arm*Math.cos(elevation);
  here.set(focus.x+Math.sin(bearing)*flat,shot.y+Math.sin(elevation)*arm,
    focus.z-Math.cos(bearing)*flat);
  // The lens stays wide. Adjust composition separately from the aircraft's
  // path, reducing lead while crossing the bow or zooming in manually.
  const lead=lerp(from.lead,to.lead,smootherstep(u,.06,.94));
  focus.addScaledVector(forward,L*lead*(crossing?1-.86*arc:1)*Math.min(1,pilot.distance));
  // Lead into a pan, then bank back through level as the pilot arrests it.
  const turn=Math.sign(to.angle-from.angle);
  const lean=turn*Math.sin(2*Math.PI*lift);
  const entry=Math.sin(2*Math.PI*smootherstep(t,0,1));
  shot.pan=turn*arc;
  return shot.bank*1.35+.23*entry-(crossing?.255:.19)*lean;
}

// A fast lens pull with a small overshoot and a slower release. Ratios
// multiply focal length so the centre of a zoom doesn't race past the hull.
function punch(t,start,hold,end){
  const rise=smootherstep(t,start,start+.82);
  const settle=smootherstep(t,start+.78,start+1.12);
  return (1.07*rise-.07*settle)*(1-smootherstep(t,hold,end));
}

function lens(shot,age){
  if(!shot.leg){
    return 1+1.42*punch(age,.85,2.24,3.98)+.24*punch(age,5.67,7.23,8.52);
  }
  const t=age-shot.depart,end=shot.next-shot.depart;
  const cross=shot.from.angle*shot.to.angle<0;
  const wide=shot.to.range>1.55;
  const start=shot.duration*(cross?.21:wide?.61:.45);
  const release=cross?shot.duration*.86:end-.25;
  const strength=cross?1.12:wide?.98:.47;
  return 1+strength*punch(t,start,release-1.42,release);
}

// Evaluate the actual framing once the camera is canted. Leave the operator
// free to miss centre, but ease out of a zoom before the ends of the hull
// leave the shot. Use the same keel datum as the model and cockpit.
function frameLimit(shot,camera,group,body,boat,aspect){
  const inverse=shot.inverse.copy(camera.quaternion).invert();
  const point=shot.corner;
  let extent=0;
  for(let i=0;i<8;i++){
    point.set(((i&1)-.5)*boat.beam,(i&2?1.2:0)*boat.height,((i>>2)-.5)*boat.length)
      .applyQuaternion(body.q).add(group.position).sub(camera.position).applyQuaternion(inverse);
    const edge=Math.max(Math.abs(point.x)/aspect,Math.abs(point.y));
    extent=Math.max(extent,edge/Math.max(.01,-point.z));
  }
  return extent/.945;
}

function operateCamera(shot,camera,group,body,boat,aspect,focus,age,roll){
  // Gimbal drift, corrections after a pan, and higher-frequency airframe
  // vibration. All phases follow the simulation clock, including on pause.
  const sin=Math.sin;
  const zoom=lens(shot,age);
  const shake=.68+.22*sin(3.2*age)+.14*sin(1.7*age+.5);
  const rotor=sin(43*age+.54*sin(3*age));
  const drift=.067*sin(1.43*age+.3)+.039*sin(2.81*age)+.009*sin(6.7*age);
  const correction=.079*shot.pan+.74*shot.bank;
  const yaw=(drift+correction)*Math.min(1,aspect)/Math.sqrt(zoom)
    +shake*(.006*sin(12.3*age)+.002*rotor);
  const pitch=(.029*sin(1.91*age-1)+.017*sin(3.36*age)+.018*shot.pan)/Math.sqrt(zoom)
    +shake*(.005*sin(15.7*age)+.0023*sin(47*age));
  const cant=.098*sin(.94*age+.32)+.047*sin(2.33*age)+shake*(.011*sin(9*age)+.004*rotor);
  const depth=focus.distanceTo(camera.position);
  camera.rotateY(yaw);
  camera.rotateX(pitch);
  camera.rotateZ(clamp(roll+cant,-.36,.36));
  focus.set(0,0,-depth).applyQuaternion(camera.quaternion).add(camera.position);

  const target=Math.tan(degToRad(33))/zoom;
  const limit=frameLimit(shot,camera,group,body,boat,aspect);
  // Round off the transition between the requested zoom and framing limit.
  const overlap=Math.max(0,.085-Math.abs(target-limit));
  const tangent=Math.max(target,limit)+overlap*overlap/(4*.085);
  return Math.min(74,radToDeg(2*Math.atan(tangent)));
}

// Both rigs run on simulation time. A paused replay can still be reframed.
export function raceCamera(pilot,camera,group,body,boat,aspect,sea,dt){
  const {focus,forward,here,mode,distance}=pilot,L=boat.length;
  const speed=Math.hypot(body.v.x,body.v.z),moving=speed>.12*L;
  const course=moving?Math.atan2(body.v.x,-body.v.z):Math.atan2(forward.x,-forward.z);
  const now=sea?.time??((pilot.shot?.last??0)+dt);
  let shot=pilot.shot;
  if(pilot.snap||shot?.body!==body||now<shot.last)shot=null;
  const elapsed=shot?now-shot.last:0;
  const fit=Math.max(1,(mode===11?1.48:1.35)/Math.max(.32,aspect));
  const eye=helmEye(boat,here).applyQuaternion(body.q).add(group.position).y;
  let roll=0;

  if(mode===10){
    // Leave the camera planted in plan view. Reposition only between passes
    // or when a change of heading would run the boat through the lens.
    const side=Math.max(.56*L,1.14*boat.beam,.76*L*fit);
    if(shot){
      const dx=shot.x-focus.x,dz=shot.z-focus.z;
      const ahead=dx*shot.fx+dz*shot.fz,range=Math.hypot(dx,dz);
      if(elapsed>0&&((!shot.moving&&moving)||ahead < -shot.lead||
        range<Math.max(.51*L,.86*boat.beam)||range>shot.reach))shot.cut=true;
    }
    if(!shot||shot.cut){
      const sign=shot?-shot.sign:1,fx=Math.sin(course),fz=-Math.cos(course);
      const lead=moving?clamp(speed*1.45,1.45*side,5*L*fit):.42*L;
      const x=focus.x+fx*lead-fz*side*sign,z=focus.z+fz*lead+fx*side*sign;
      shot=pilot.shot={body,sign,moving,lead,fx,fz,x,z,reach:Math.hypot(side,lead)+L,
        aimY:focus.y,y:eye,water:{}};
    }
    shot.y=lerp(shot.y,eye,1-Math.exp(-elapsed*6));
    here.set(shot.x,shot.y,shot.z);
  }else{
    if(!shot)shot=pilot.shot={body,start:now,course,bank:0,y:focus.y,aimY:focus.y,water:{},
      seed:0x42a1,leg:0,from:close,to:close,depart:0,duration:1,next:8.6,
      corner:new Vector3(),inverse:new Quaternion()};
    const lag=wrap(course-shot.course);
    shot.course+=clamp(lag*(1-Math.exp(-elapsed*3.1)),-elapsed,elapsed);
    shot.bank=lerp(shot.bank,clamp(-lag*.43,-.105,.105),1-Math.exp(-elapsed*3.8));
    shot.y=lerp(shot.y,focus.y,1-Math.exp(-elapsed*2.7));
    roll=helicopter(shot,pilot,now-shot.start,L,fit);
  }

  shot.last=now;
  shot.aimY=lerp(shot.aimY,focus.y,1-Math.exp(-elapsed*7));
  focus.y=shot.aimY;
  const surface=sea?.sample(here.x,here.z,shot.water).h??0;
  const ground=sea?.bedHeight?.(here.x,here.z)??-Infinity;
  here.y=Math.max(here.y,surface+clamp(.045*L,.16,.85),ground+.65);
  camera.position.copy(here);
  camera.up.set(0,1,0);
  camera.lookAt(focus);
  if(mode===10)return clamp(69*distance,40,90);
  return operateCamera(shot,camera,group,body,boat,aspect,focus,now-shot.start,roll);
}
