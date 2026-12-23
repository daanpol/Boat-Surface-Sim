// The driving cameras behind the boat. A spring arm with its own stiffness in
// length, bearing and height carries the lens. The horizon is held at a fixed
// height in the picture and the boat moves below it: it squats, leaps, slides
// and pulls away while the view stays calm.
import {MathUtils} from 'three';
import {Spring,ease,soft,noise,horizonTilt,wrap} from './motion.js';
import {rigOf} from './rigs.js';

const {clamp,lerp,smoothstep,degToRad}=MathUtils;
const rigs={
  // width: share of the picture that the beam fills at rest. slope: how steeply
  // the lens looks down on the stern. lens: at rest and at full pace.
  near:{width:.32,extra:0,slope:.30,lens:[50,69],horizon:.405},
  far:{width:.18,extra:.18,slope:.26,lens:[46,63],horizon:.39}
};

// The side away from the rooster tail: windward, or the outside of a steady
// turn. Held until the other side has been clearly better for a while.
function chooseSide(s,track,env,dt){
  const a=((env.windDirection??env.direction??0)-180)*Math.PI/180,wind=env.wind??0;
  const from=wind*Math.sin(a-track.path);
  const want=soft(from/5,1)-1.6*clamp(track.turn/.35,-1,1);
  if(!s.sign)s.sign=want<0?-1:1;
  s.wait=want*s.sign<-.3?s.wait+dt:0;
  if(s.wait>1.4){s.sign=-s.sign;s.wait=0}
  return s.sign;
}

// Turn of the view towards the course: the next mark, or the bend being driven.
function lookAhead(track,bearing,trial){
  const running=smoothstep(track.speed,5,14);
  let look=.42*track.turn;
  const g=trial?.target;
  if(g){
    const gates=trial.course.gates,n=gates[(trial.next+1)%gates.length];
    const d=Math.hypot(g.x-track.x,g.z-track.z),k=.55*(1-smoothstep(d,1.2*track.speed,4*track.speed+30));
    const off=wrap(Math.atan2(lerp(g.x,n.x,k)-track.x,track.z-lerp(g.z,n.z,k))-bearing);
    look=.5*look+.42*off*(1-smoothstep(Math.abs(off),1.1,1.9));
  }
  return running*soft(look,.21);
}

export function chase(pilot,camera,group,body,boat,aspect,sea,env,far){
  const {track,around}=pilot,rig=far?rigs.far:rigs.near,own=rigOf(boat);
  let s=pilot.arm;
  if(!s||track.cut||pilot.snap){
    s=pilot.arm={yaw:new Spring(track.path),look:new Spring(),lag:new Spring(),height:new Spring(NaN),side:new Spring(),
      free:1,wait:0,sign:0};
  }
  const dt=track.dt,pace=clamp(track.speed/own.pace,0,1.15),open=1-(1-Math.min(1,pace))**1.7;
  const air=own.top-(boat.designDraft??.25*boat.height);

  // Lens. It opens with speed while the arm shortens a little, so the boat
  // keeps most of its size and the water near the edges runs faster.
  const rest=rig.lens[0],fov=lerp(rest,rig.lens[1],open)*(env.chaseLens??1);
  const half=Math.tan(degToRad(rest)/2),squeeze=(half/Math.tan(degToRad(fov)/2))**.55;
  const gap=boat.beam/(2*rig.width*(own.width??1)*half*Math.max(.6,aspect))+rig.extra*boat.length;

  // Length: acceleration leaves the camera behind, braking brings it up.
  s.lag.step(clamp(track.surge/7.3,-.2*gap,.3*gap),dt,2.7);
  const arm=Math.max(.5*boat.length+.6,(.5*boat.length+gap*squeeze+s.lag.x)*pilot.distance);

  // Bearing: a loose spring round the bend, at most 20 degrees behind.
  if(dt)s.yaw.turn(track.path,dt,4.4,0);
  const trail=wrap(track.path+soft(wrap(s.yaw.x-track.path),.36));
  const back=pilot.down('lookBack')?Math.PI:0,bearing=trail+pilot.yaw+back;
  s.look.step(back?0:lookAhead(track,trail,pilot.trial),dt,2.6);

  // Beside the tail, once there is one.
  const out=own.tail*(.42*boat.beam+.9)*smoothstep(track.speed,6,18)*(far?1.35:1);
  const aside=out?s.side.step(chooseSide(s,track,env,dt)*out,dt,1.5):s.side.step(0,dt,1.5);
  const look=s.look.x-.6*Math.atan2(aside,arm);

  const sin=Math.sin(bearing),cos=Math.cos(bearing),lift=pilot.pitch;
  // 1.2 to 2.2 boat heights above the water, higher from farther away.
  const eye=clamp(.6*boat.height+gap*rig.slope,(own.low??1.2)*air,2.2*air)*clamp(pilot.distance,.75,1.6);
  const flat=arm*Math.cos(lift)-eye*Math.sin(lift),rise=eye*Math.cos(lift)+arm*Math.sin(lift);
  let x=track.x-flat*sin+aside*cos,z=track.z+flat*cos+aside*sin;
  const free=around.reach(track.x,track.z,x,z,track.level.x+rise);
  s.free=free<s.free?lerp(s.free,free,ease(16,dt||1)):lerp(s.free,free,ease(1.5,dt));
  x=lerp(track.x,x,s.free);z=lerp(track.z,z,s.free);

  // Height: over the water under the lens and on its way, and high enough to
  // look over the crest between lens and boat.
  const deck=track.y+.75*boat.height;
  let floor=-Infinity;
  for(const k of [-.35,0,.3,.6,.85]){
    const h=around.floor(lerp(x,track.x,k),lerp(z,track.z,k),sea);
    floor=Math.max(floor,k<=0?h+.55+.22*air:(h+.2-k*deck)/(1-k));
  }
  floor=Math.min(floor,track.level.x+rise+3);
  const want=Math.max(track.level.x+rise,floor);
  if(!Number.isFinite(s.height.x))s.height.set(want);
  s.height.step(want,dt,want>s.height.x?6.5:3.2);
  const y=Math.max(s.height.x,around.floor(x,z,sea)+.3+.08*air);

  // The boat may slide off the middle, but not to the edge.
  let turned=bearing+look;
  if(!back){
    const off=wrap(Math.atan2(track.x-x,z-track.z)-turned),limit=Math.atan(.34*aspect*Math.tan(degToRad(fov)/2));
    if(Math.abs(off)>limit)turned+=off-Math.sign(off)*limit;
  }

  // Engine, wind and blows. Small, and gone at rest.
  const t=track.time,gain=env.cameraShake??1,rough=gain*(.0011*pace*pace+.0003*Math.abs(pilot.input?.throttle??0));
  const hit=gain*track.jolt,ring=Math.sin(58*t)*hit;
  const tremble=k=>rough*(noise(27*t,k)+.6*noise(11*t,k+7));

  // Horizon at its place. Give way only when the boat would leave the picture.
  let tilt=horizonTilt(rig.horizon,fov);
  if(!lift&&!pilot.yaw){
    const seen=Math.atan2(y-(track.y+.5*air),Math.hypot(x-track.x,z-track.z)),edge=Math.tan(degToRad(fov)/2);
    const above=seen-Math.atan(-.02*edge),below=seen-Math.atan(.66*edge);
    if(tilt>above)tilt=above;else if(tilt<below)tilt=below;
    s.tilt=dt&&s.tilt!==undefined?lerp(s.tilt,tilt,ease(9,dt)):tilt;tilt=s.tilt;
  }else s.tilt=undefined;
  camera.position.set(x,y+.02*boat.height*ring,z);
  camera.rotation.set(-(tilt+lift)+tremble(1)+.011*ring,-turned+.6*tremble(2),
    -soft(.3*track.bank+.05*track.turn*pace,.07)+.004*noise(1.1*t,5)*pace*gain+.006*hit*noise(17*t,6),'YXZ');
  pilot.focus.set(track.x,track.level.x+.5*air,track.z);
  return fov;
}
