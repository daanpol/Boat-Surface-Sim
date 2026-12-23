// A racing drone that keeps company with the boat: slow orbits, sometimes low
// over the wake, sometimes high. It leans into its own turns and has no hands.
import {MathUtils} from 'three';
import {Spring,noise,sway,ease} from './motion.js';
import {rigOf} from './rigs.js';
const {clamp,lerp,degToRad}=MathUtils;

export function drone(pilot,camera,group,body,boat,aspect,sea,env){
  const {track,around}=pilot,L=boat.length**.75*10**.25,dt=track.dt;
  let s=pilot.shot;
  if(track.cut||pilot.snap||s?.kind!=='drone'){
    const random=pilot.random,side=pilot.side??(random()<.5?1:-1);
    s=pilot.shot={kind:'drone',side,seed:Math.floor(random()*1e4),start:track.time,from:side*(.5+2.1*random()),spin:side*(random()<.35?-1:1)*(.07+.10*random()),
      low:random()<.45,range:1.25+.8*random(),x:new Spring(track.x,track.speed*Math.sin(track.path)),z:new Spring(track.z,-track.speed*Math.cos(track.path)),
      path:new Spring(track.path),y:new Spring(NaN),roll:0};
  }
  const age=track.time-s.start;
  // The pilot flies with the boat, a touch late in every change.
  const vx=body.v.x,vz=body.v.z;
  s.x.step(track.x,dt,2.6,vx);s.z.step(track.z,dt,2.6,vz);s.path.turn(track.path,dt,1.7);
  const t=track.time,b=s.path.x+s.from+s.spin*age+.10*sway(.21*t,s.seed)-pilot.yaw;
  const range=L*pilot.distance*(s.range+.22*sway(.17*t,s.seed+2))*Math.max(1,1.1/aspect);
  const rise=clamp((s.low?.10:.42)+.10*sway(.19*t,s.seed+4)+pilot.pitch,.05,1.3);
  const x=s.x.x+Math.sin(b)*range*Math.cos(rise),z=s.z.x-Math.cos(b)*range*Math.cos(rise);
  const want=Math.max(track.level.x+.4*boat.height+range*Math.sin(rise),around.floor(x,z,sea)+1.1,around.over(x,z,45,4));
  if(!Number.isFinite(s.y.x))s.y.set(want);
  s.y.step(want,dt,want>s.y.x?3.4:1.6);
  const y=Math.max(s.y.x,around.floor(x,z,sea)+.6),air=.42*rigOf(boat).top,ty=track.level.x+air+.5*(track.y+(boat.designDraft??0)-track.level.x);
  const dx=s.x.x+.5*(track.x-s.x.x)-x,dz=s.z.x+.5*(track.z-s.z.x)-z,flat=Math.hypot(dx,dz);
  s.roll+=(clamp(.35*s.spin-.22*track.turn,-.18,.18)-s.roll)*ease(1.8,dt||(age?0:9));
  camera.position.set(x,y,z);
  const fov=lerp(46,54,clamp(track.speed/40,0,1)),shake=(env.cameraShake??1)*.0009;
  // Leave room ahead of the bow and keep some sky.
  const lead=.10*Math.sin(Math.atan2(dx,-dz)-track.path);
  camera.rotation.set(Math.atan2(ty-y,flat)+.08*degToRad(fov)+shake*noise(19*t,s.seed),-Math.atan2(dx,-dz)+lead*degToRad(fov)*aspect+shake*noise(17*t,s.seed+1),
    s.roll+.02*sway(.4*t,s.seed+6),'YXZ');
  pilot.focus.set(track.x,ty,track.z);
  return fov;
}
