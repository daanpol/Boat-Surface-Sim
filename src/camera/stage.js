// Quiet cameras for the title, the choice of a boat and the pause screen. All
// shots are one orbit around a point of the hull: bearing, height angle,
// distance and lens, so every change glides. The lens is shifted, not tilted,
// which puts the horizon and the boat where the screen has room for them.
import {MathUtils,Vector3} from 'three';
import {Spring,noise,wrap} from './motion.js';
import {rigOf} from './rigs.js';

const {clamp,lerp,degToRad}=MathUtils;
// Point in shares of beam, height and length (bow -.5), bearing from the bow
// (starboard positive), height angle, distance in metres per metre of beam.
const details={
  bow:{at:[.05,.72,-.36],turn:.62,rise:.16,range:1.7,fov:34},
  helm:{at:[0,1.15,.1],turn:2.55,rise:.42,range:1.35,fov:38},
  engine:{at:[0,.75,.47],turn:2.72,rise:.24,range:1.35,fov:36},
  side:{at:[.4,.6,-.05],turn:1.25,rise:.07,range:1.5,fov:36},
  stern:{at:[0,.55,.4],turn:-2.5,rise:.12,range:2,fov:32}
};
const looks={title:.3725,boats:.44,paused:.42};
const point=new Vector3();

function shotOf(pilot,boat,t,window,aspect){
  const {stage}=pilot,own=rigOf(boat),d=stage==='boats'?details[pilot.detail]:null;
  if(d){
    const {at}=d;
    return {x:at[0]*boat.beam,y:at[1]*boat.height,z:at[2]*boat.length,turn:d.turn+pilot.yaw+.05*Math.sin(.21*t),
      rise:clamp(d.rise+pilot.pitch,-.02,1.3),range:d.range*boat.beam*pilot.distance/Math.min(1,window*aspect/1.1),fov:d.fov};
  }
  const mid={x:0,y:.42*own.top,z:0};
  if(stage==='title'){
    const turn=.98+.10*Math.sin(.043*t),fov=30,seen=boat.length*Math.sin(turn)+boat.beam*Math.cos(turn);
    return {...mid,turn,eye:1.9+.12*Math.sin(.067*t+1),range:seen/(2*.86*window*aspect*Math.tan(degToRad(fov)/2))+.5*boat.length*Math.cos(turn),fov};
  }
  // Small boats stay smaller than the Cigarette, but not by their full measure.
  const size=boat.length**.62*12.7**.38,paused=stage==='paused',fov=paused?34:28;
  const turn=paused?[.8,-2.35,2.5,-.65][pilot.stageCut%4]+.0075*(t-pilot.stageAt)*(pilot.stageCut%2?-1:1):.75+.055*t;
  return {...mid,turn:turn+pilot.yaw,rise:clamp((paused?[.07,.2,.09,.38][pilot.stageCut%4]:.11)+pilot.pitch,.015,1.35),
    range:pilot.distance*(size/(2*(paused?.62:.8)*window*aspect*Math.tan(degToRad(fov)/2))+.18*boat.length),fov};
}

export function stage(pilot,camera,dt,group,body,boat,sea,env){
  const w=camera.viewportWidth,h=camera.viewportHeight,f=pilot.frame??{left:0,top:0,right:0,bottom:0};
  const window=clamp((w-f.left-f.right)/w,.25,1),fresh=!pilot.set||pilot.set.stage!==pilot.stage||pilot.set.boat!==boat;
  if(fresh){
    pilot.set={stage:pilot.stage,boat,t:0,springs:{},y:new Spring(NaN)};
    pilot.stageCut=0;pilot.stageAt=0;pilot.shot={stage:pilot.stage};
    if(pilot.stage!=='title'){pilot.yaw=pilot.pitch=0;pilot.distance=1}
  }
  const s=pilot.set;let cut=fresh;
  s.t+=dt;
  if(pilot.stage==='paused'&&s.t-pilot.stageAt>14){pilot.stageCut++;pilot.stageAt=s.t;pilot.shot={stage:'paused'};cut=true}
  const goal=shotOf(pilot,boat,s.t,window,camera.aspect),now={};
  for(const k of ['x','y','z','turn','rise','range','fov']){
    const spring=s.springs[k]??=new Spring(),v=goal[k]??0;
    if(cut)spring.set(v);
    else if(k==='turn')spring.turn(v,dt,3.2);
    else spring.step(v,dt,3.2);
    now[k]=spring.x;
  }
  // Follow the place of the hull, but not its bobbing.
  const heading=Math.atan2(2*(body.q.x*body.q.z+body.q.w*body.q.y),1-2*(body.q.x**2+body.q.y**2));
  const water=group.position.y+(boat.designDraft??.3*boat.height);
  if(cut||!Number.isFinite(s.y.x))s.y.set(water);
  s.y.step(water,dt,.8);
  const sin=Math.sin(heading),cos=Math.cos(heading),px=now.x*cos+now.z*sin,pz=now.z*cos-now.x*sin;
  point.set(group.position.x+px,s.y.x+now.y-(boat.designDraft??0),group.position.z+pz);
  // Bearing 0 looks at the bow from ahead.
  const b=-heading+now.turn,flat=now.range*Math.cos(now.rise);
  let y=goal.eye===undefined?point.y+now.range*Math.sin(now.rise):s.y.x+goal.eye;
  const x=point.x+Math.sin(b)*flat,z=point.z-Math.cos(b)*flat;
  y=Math.max(y,(sea?.sample(x,z,s.water??={}).h??0)+.35);
  const tilt=goal.eye===undefined?Math.atan2(y-point.y,flat):0;
  // A breath of the hand that holds the camera.
  camera.position.set(x,y,z);
  camera.rotation.set(-tilt+.0012*noise(.23*s.t,3),wrap(-b+Math.PI)+.0016*noise(.19*s.t,4),0,'YXZ');
  const share=lerp(looks[pilot.stage]??.42,.5-Math.tan(tilt)/(2*Math.tan(degToRad(now.fov)/2)),goal.eye===undefined?1:0);
  const across=(f.left+(w-f.right))/2/w-.5;
  // Level shots shift the horizon to its line. Tilted ones centre the point in the window.
  const down=goal.eye===undefined?((f.top+(h-f.bottom))/2/h-.5):share-.5;
  camera.fov=now.fov;camera.near=.03;
  camera.setViewOffset(w,h,-across*w,-down*h,w,h);
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
  pilot.focus.copy(point);pilot.snap=false;
  return cut;
}
