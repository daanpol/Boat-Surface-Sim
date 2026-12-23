// Cameras bolted to the boat: small, wide, shaken by the engine, wet. Places
// in hull metres, looking point likewise, lens angle vertical.
import {MathUtils,Quaternion,Vector3} from 'three';
import {noise} from './motion.js';
import {rigOf} from './rigs.js';
const {clamp}=MathUtils;

const special={
  unlimited:[
    {name:'Cowl',at:[0,2.06,-1.12],look:[0,1.05,-9],fov:72},
    {name:'Tail',at:[.62,1.75,1.3],look:[-.25,1.15,6.5],fov:76},
    {name:'Sponson',at:[1.72,1.18,-3.9],look:[-.1,1.05,.2],fov:68}],
  f1:[
    {name:'Mast',at:[0,1.72,1.35],look:[0,.8,-4],fov:72},
    {name:'Toe',at:[.78,.88,-2.2],look:[-.12,.82,.4],fov:68},
    {name:'Sponson',at:[1.36,.62,.95],look:[.75,.5,-5],fov:74}],
  pwc:[
    {name:'Nose',at:[.16,1.22,-1.75],look:[0,1.28,.25],fov:70},
    {name:'Tail',at:[.32,1.72,2.35],look:[-.08,1.02,-1.6],fov:70},
    {name:'Side',at:[.98,.72,.55],look:[.25,.75,-3],fov:74}]
};
export function mountsOf(boat){
  const {length:L,beam:B,height:H}=boat,top=rigOf(boat).top;
  return special[boat.fleetId]??[
    {name:'Bow',at:[.17*B,H+.42,-.37*L],look:[-.03*B,H+.12,.3*L],fov:62},
    {name:'Stern',at:[.24*B,top+.28,.5*L+.35],look:[-.04*B,.8*H,-.42*L],fov:68},
    {name:'Gunwale',at:[.5*B+.34,.86*H,.27*L],look:[.4*B,.62*H,-.7*L],fov:74}
  ];
}
const look=new Vector3(),shake=new Quaternion();

export function onboard(pilot,camera,group,body,boat,env){
  const {track}=pilot,mounts=mountsOf(boat),m=mounts[(pilot.mount??0)%mounts.length];
  const gain=env.cameraShake??1,pace=clamp(track.speed/rigOf(boat).pace,0,1.1),t=track.time;
  const rough=gain*(.0024*pace+.0009*Math.abs(pilot.input?.throttle??0)),blow=gain*track.jolt;
  camera.position.fromArray(m.at).applyQuaternion(body.q).add(group.position);
  camera.position.y+=.018*blow*Math.sin(61*t);
  camera.up.set(0,1,0).applyQuaternion(body.q);
  camera.lookAt(look.fromArray(m.look).applyQuaternion(body.q).add(group.position));
  camera.rotateY(pilot.yaw);camera.rotateX(-pilot.pitch);
  shake.set(rough*noise(31*t,1)+.016*blow*Math.sin(53*t),rough*noise(27*t,2),rough*noise(23*t,3)+.012*blow*Math.sin(47*t+1),1).normalize();
  camera.quaternion.multiply(shake);
  pilot.focus.copy(look);
  return clamp(m.fov*pilot.distance,25,100);
}
