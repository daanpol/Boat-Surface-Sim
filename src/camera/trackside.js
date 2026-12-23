// A tripod beside the course: on a bridge, a pier, the shore, a buoy or a
// spectator boat. It never moves. The operator pans with the boat, a little
// late, and works the zoom, so the speed of the pass is the real one.
import {MathUtils,Vector3} from 'three';
import {Spring,sway,lensFor,ease,soft} from './motion.js';
import {forecast} from './route.js';
const {clamp,degToRad}=MathUtils;

const afloat=new Set(['boat','buoy']),at={},from=new Vector3();
// How well a place shows the next seconds, 0 to 1: near but not run over, the
// pass a few seconds away, nothing solid between.
export function rate(p,path,around,length){
  let near=Infinity,when=0;
  for(let t=0;t<=10;t+=.5){
    path(t,at);
    const d=Math.hypot(at.x-p.x,at.z-p.z);
    if(d<near){near=d;when=t}
  }
  if(near<Math.max(4,.65*length)||when<1.2)return 0;
  const size=Math.exp(-(Math.log(near/(2.6*length+8))**2)/1.1),timing=Math.exp(-((when-4)**2)/9);
  let clear=1;
  for(const t of [.35*when,when,1.3*when]){path(t,at);clear*=around.reach(at.x,at.z,p.x,p.z,Math.max(1.2,.4*p.y),.2)>.97?1:.25}
  return size*timing*clear;
}
// A floating place beside the coming path, where the chart leaves room.
function moor(path,track,length,around,sea,side,random){
  const lead=3.3+1.6*random(),kind=random()<.5?'buoy':'boat';
  for(const k of [1,-1,1.7,-1.7]){
    path(lead,at);
    const off=k*side*(Math.max(7,.9*length)+track.speed*(.10+.22*random())),h=at.heading;
    const p={x:at.x+off*Math.cos(h),z:at.z+off*Math.sin(h),y:kind==='buoy'?.9:2.5,kind,name:kind==='buoy'?'Buoy':'Camera boat'};
    const chart=around.course?.chart,ground=around.land(p.x,p.z,sea),wet=chart?chart.depth(p.x,p.z)>.6:!(ground>-.6);
    if(wet)return p;
    if(ground>.2&&ground<25)return {...p,y:ground+1.75,kind:'shore',name:'Shore'};
  }
  return null;
}
export function choosePlace(track,around,boat,sea,{path=forecast(track,around.course),last,side=1,random=Math.random}={}){
  let best=null,score=.16;
  for(const p of around.course?.cameras??[]){
    if(p===last)continue;
    const s=rate(p,path,around,boat.length);
    if(s>score){best=p;score=s}
  }
  if(best)return {place:best,score};
  const place=moor(path,track,boat.length,around,sea,side,random);
  return {place,score:place?rate(place,path,around,boat.length)*.8:0};
}

export function trackside(pilot,camera,group,body,boat,aspect,sea,env){
  const {track,around}=pilot,L=boat.length,dt=track.dt;
  let s=pilot.shot;
  if(track.cut||pilot.snap||s?.kind!=='trackside'||s.over){
    const random=pilot.random,side=s?.kind==='trackside'?-s.side:random()<.5?1:-1;
    const found=pilot.nextPlace??choosePlace(track,around,boat,sea,{path:pilot.path,last:s?.place,side,random});
    pilot.nextPlace=null;
    const place=found.place??{x:track.x+3*L*Math.cos(track.path)+L*Math.sin(track.path),z:track.z+3*L*Math.sin(track.path)-L*Math.cos(track.path),y:3,kind:'boat'};
    s=pilot.shot={kind:'trackside',place,side,start:track.time,seed:Math.floor(random()*1e4),yaw:new Spring(),pitch:new Spring(),lens:new Spring(NaN),
      blind:0,past:0,share:.34+.2*random()};
  }
  const {place:p}=s,age=track.time-s.start,floats=afloat.has(p.kind);
  let y=p.y;
  const water=sea?.sample(p.x,p.z,s.water??={}).h??0;
  if(floats){
    // A small float rides every wave, a boat takes the edge off them.
    s.ride=s.ride===undefined||!dt?water:s.ride+(water-s.ride)*ease(p.kind==='buoy'?7:3,dt);
    y=Math.max(s.ride+p.y,water+.35);
  }else y=Math.max(y,water+.5);
  from.set(p.x,y,p.z);

  // The operator leads the boat a little and corrects late.
  const v=body.v,ax=track.x+.12*L*Math.sin(track.path),az=track.z-.12*L*Math.cos(track.path),ay=track.level.x+.55*boat.height+.35*(track.y-track.level.x+(boat.designDraft??0));
  const dx=ax-p.x,dz=az-p.z,r2=dx*dx+dz*dz,range=Math.max(1,Math.sqrt(r2)),bearing=Math.atan2(dx,-dz);
  const pan=(v.z*dx-v.x*dz)/Math.max(4,r2),pitch=Math.atan2(ay-y,range);
  if(!Number.isFinite(s.lens.x)){s.yaw.set(bearing,pan);s.pitch.set(pitch)}
  const swing=Math.min(1.9,Math.abs(pan));
  s.yaw.turn(bearing,dt,7.5+3*swing,.94*pan);s.pitch.step(pitch,dt,6);

  // Zoom towards a steady size of the boat. The hand is slower than the pass.
  const angle=Math.abs(Math.sin(bearing-track.heading)),seen=Math.max(boat.beam,L*angle);
  const wanted=clamp(lensFor(seen+.8*boat.beam,range,s.share,Math.min(aspect,1.8)),p.fov??5,58);
  if(!Number.isFinite(s.lens.x))s.lens.set(Math.log(wanted*1.12));
  s.lens.step(Math.log(wanted),dt,1.7);
  const fov=Math.exp(s.lens.x),hand=degToRad(fov)*(env.cameraShake??1);
  const t=track.time,bob=floats?1:.35;
  camera.position.copy(from);
  camera.rotation.set(s.pitch.x+pilot.pitch*.5+hand*.028*sway(.8*t,s.seed+1)+(floats?.006*sway(.7*t,s.seed+3):0),
    -s.yaw.x+pilot.yaw+hand*(.034*sway(.7*t,s.seed)+.02*soft(swing,1)*sway(3.1*t,s.seed+5)),
    bob*.022*sway(.55*t,s.seed+4),'YXZ');
  pilot.focus.set(track.x,ay,track.z);

  // Ready for the next place once the boat has gone or is out of sight.
  const leaving=dx*Math.sin(track.path)-dz*Math.cos(track.path)>0;
  s.past=leaving&&range>Math.max(5*L,1.6*track.speed)?s.past+dt:0;
  s.blind=around.reach(track.x,track.z,p.x,p.z,1.2,.1)<.96?s.blind+dt:Math.max(0,s.blind-dt);
  s.done=age>2.5&&(s.past>.8||s.blind>1.4||range>70*L);
  if(s.done&&!pilot.program)s.over=true;
  return clamp(fov*pilot.distance,2.5,75);
}
