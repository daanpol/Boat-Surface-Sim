// A boat that can be moved by hand, a sea that can be shaped, and the real
// camera code. Shared by the camera tests.
import {PerspectiveCamera,Quaternion,Vector3} from 'three';
import {Pilot} from '../src/pilot.js';

const Y=new Vector3(0,1,0);
export const boats={
  unlimited:{length:9.2,beam:4.35,height:1.04,designDraft:.3},f1:{length:5.2,beam:2.2,height:.705,designDraft:.25},
  cat:{length:10.36,beam:3.05,height:1.39,designDraft:.45},offshore:{length:12.65,beam:2.44,height:1.39,designDraft:.5},
  aquarama:{length:8.78,beam:2.6,height:1.26,designDraft:.42},pwc:{length:3.32,beam:1.25,height:.81,designDraft:.25},
  warpath:{length:12.5,beam:2.49,height:1.55,designDraft:.5},b24:{length:7.3,beam:2.54,height:1.04,designDraft:.35},
  sport:{length:5.94,beam:2.54,height:1.14,designDraft:.3},aster:{length:11.9,beam:3.5,height:1.9,designDraft:.535}
};
export function rig(id,mode,aspect=16/9){
  const pilot=Object.assign(Object.create(Pilot.prototype),{
    keys:new Set(),input:{throttle:0},returnAt:Infinity,focus:new Vector3(),forward:new Vector3(),here:new Vector3()
  });
  pilot.view(mode);
  const camera=new PerspectiveCamera(38,aspect,.05,15000);
  camera.viewportWidth=Math.round(900*aspect);camera.viewportHeight=900;
  const boat={fleetId:id,...boats[id]};
  const group={position:new Vector3(0,-boat.designDraft,0),quaternion:new Quaternion()};
  const body={q:group.quaternion,v:new Vector3(),omega:new Vector3(),pos:group.position,stats:{wetted:9}};
  const sea={time:0,wave:()=>0,sample(x,z,out){out.h=this.wave(x,z,this.time);return out}};
  const env={wind:4,windDirection:90};
  let heading=0;
  // Speed along the heading in m/s, turn rate in rad/s clockwise, climb in m/s.
  function run(seconds,{speed,turn=0,climb=0,fps=60,each}={}){
    const n=Math.max(1,Math.round(seconds*fps)),dt=seconds/n;
    for(let i=0;i<n;i++){
      sea.time+=dt;heading+=turn*dt;
      body.q.setFromAxisAngle(Y,-heading);body.omega.set(0,-turn,0);
      if(speed!==undefined)body.v.set(0,0,-speed).applyQuaternion(body.q);
      body.v.y=climb;
      group.position.addScaledVector(body.v,dt);
      aim(dt);each?.(sea.time);
    }
  }
  function aim(dt=0){pilot.aim(camera,dt||1/60,group,body,boat,0,false,sea,env);return camera.position}
  const project=(x,y,z)=>{
    const p=new Vector3(x,y,z).applyQuaternion(body.q).add(group.position).project(camera);
    return {x:.5+p.x/2,y:.5-p.y/2,inside:p.z<1&&Math.abs(p.x)<1&&Math.abs(p.y)<1};
  };
  return {pilot,camera,boat,group,body,sea,env,run,aim,project,
    // Share of the picture height above the horizon, straight ahead of the lens.
    horizon(){
      const d=camera.getWorldDirection(new Vector3()).setY(0).normalize().multiplyScalar(1e5);
      return .5-d.add(camera.position).setY(camera.position.y).project(camera).y/2;
    },
    behind:()=>Math.hypot(camera.position.x-group.position.x,camera.position.z-group.position.z)};
}
