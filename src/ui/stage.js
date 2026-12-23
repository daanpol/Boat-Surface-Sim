// A quiet camera for the title and the boat screen, until src/pilot.js brings
// its own (pilot.aimStage). The horizon keeps one height on the page, because
// the wordmark stands in the water there.
import {Vector3} from 'three';

export const horizon=.3725;
const look=new Vector3(),forward=new Vector3();
export const stageSea={wave:.1,period:3.6,wind:2.6,direction:200,windLinked:true,waveEnabled:true,waveEnabled2:false,waveEnabled3:false,swell:.6,
  choppiness:.5,steepness:.6,spread:1,hour:17.75,cycle:0,islands:false,seabed:'deep',waterColor:'atlantic',cloud:'cumulus',cloudCover:.8,haze:.9,fog:.06,
  rain:0,lightning:0,exposure:0,xray:false};
// Small boats look smaller, but not lost: the frame follows part of the length.
export const reach=length=>length**.6*12.7**.4;

export function aimStage(camera,pilot,dt,group,boat,frame,calm){
  const w=camera.viewportWidth,h=camera.viewportHeight,L=boat.length;
  const title=pilot.stage==='title',wide=w-frame.left-frame.right;
  if(!calm&&performance.now()>pilot.returnAt)pilot.yaw+=dt*(title?.006*Math.cos(performance.now()/9000):.09);
  const pitch=Math.max(0,Math.min(1.2,pilot.pitch));
  forward.set(0,0,-1).applyQuaternion(group.quaternion);
  const bearing=Math.atan2(-forward.x,-forward.z)+pilot.yaw;
  const fov=title?30:24,focal=h/2/Math.tan(fov*Math.PI/360);
  const scale=(title?.64:.8)*wide/reach(L)*pilot.distance**-1,range=focal/scale;
  const eye=(title?1.9:2.7)+range*Math.sin(pitch);
  look.set(group.position.x,.09*L,group.position.z);
  const flat=range*Math.cos(pitch);
  camera.position.set(look.x+Math.sin(bearing)*flat,eye,look.z+Math.cos(bearing)*flat);
  camera.up.set(0,1,0);camera.lookAt(look);camera.fov=fov;camera.near=.1;
  // Shift the picture so the horizon and the boat land where the page wants.
  const below=focal*(eye-look.y)/flat,middle=frame.top+(h-frame.top-frame.bottom)*.56;
  const x=frame.left+wide*(title?.62:.5),y=pitch<.12?horizon*h+below:Math.min(horizon*h+below,middle);
  camera.setViewOffset(w,h,w/2-x,h/2-y,w,h);
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
}
