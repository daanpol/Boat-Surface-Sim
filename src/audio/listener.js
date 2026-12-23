import {MathUtils,Vector3} from 'three';
import {helmOf} from './boats.js';
const {clamp}=MathUtils;

// Where the ear is, what stands around it and how fast it really moves. Only
// tracking shots are differentiated. Dragging the orbit, cuts and resets
// would otherwise create wind and pitch that no microphone could hear.
//
// place   helm, deck (bow and stern cameras on the hull), follow (a boat that
//         keeps company), shore (a tripod or a gliding boom) or heli
// air     share of the free stream that reaches the ear
// solid   share of the blows and of the engine that comes through the hull
const views={
  0:{place:'follow',air:.30},1:{place:'follow',air:.36},2:{place:'follow',air:.36},4:{place:'follow',air:.32},5:{place:'follow',air:.32},
  3:{place:'helm'},6:{place:'shore',air:.8},7:{place:'follow',air:0},8:{place:'deck',air:.62},9:{place:'deck',air:.5},
  10:{place:'shore',air:.8},11:{place:'heli',air:.55},
  12:{place:'follow',air:.3},13:{place:'deck',air:.62},14:{place:'shore',air:.8},15:{place:'follow',air:.34}
};
const helms={bare:{air:.92,solid:.62,room:.1},screen:{air:.8,solid:.72,room:.3},canopy:{air:.16,solid:1,room:1}};

export class Listener{
  constructor(){
    this.eye=new Vector3();this.right=new Vector3();this.up=new Vector3();this.back=new Vector3();
    this.velocity=new Vector3();this.wind=new Vector3();
    this.reset();
  }
  reset(){this.shot=undefined;this.mode=undefined;this.time=undefined}
  // Returns the state that the scene builder needs. `cut` asks for a short
  // cross-fade because the ear has jumped.
  sample({pilot,camera,body,boat,env,sea}){
    const {mode,shot}=pilot,view=views[mode]??views[0],helm=helmOf(boat);
    const inside=view.place==='helm',shell=inside?helm.shell:'';
    const {air,solid=0,room=0}=inside?helms[shell]:view;
    const dt=sea.time-(this.time??NaN),physical=view.place==='shore'||view.place==='heli';
    const same=mode===this.mode&&shot===this.shot&&body===this.body&&dt>=0&&dt<.5;
    const speed=this.velocity,eye=camera.position;
    if(view.place==='shore')speed.set(0,0,0);
    else speed.copy(body.v);
    let tracked=false;
    if(physical&&same&&dt>0){
      const v=this.wind.subVectors(eye,this.eye).divideScalar(dt);
      if(v.lengthSq()<135**2){speed.copy(v);tracked=true}
    }else if(physical&&same&&this.last)speed.copy(this.last);
    this.last=(this.last??new Vector3()).copy(speed);
    this.right.set(1,0,0).applyQuaternion(camera.quaternion);
    this.up.set(0,1,0).applyQuaternion(camera.quaternion);
    this.back.set(0,0,1).applyQuaternion(camera.quaternion);
    const angle=(env.windDirection??env.direction??0)*Math.PI/180,wind=env.wind??0;
    // Air relative to the ear. Its direction is the way the air moves.
    const flow=this.wind.set(wind*Math.sin(angle)-speed.x,0,-wind*Math.cos(angle)-speed.z);
    const airspeed=flow.length();
    // Positive when the right ear faces the stream.
    const cross=clamp(-flow.dot(this.right)/Math.max(3,airspeed),-1,1);
    const depth=sea.uniforms.eyeDepth.value;
    const cut=!(same||this.mode===undefined&&this.time===undefined)||this.time===undefined;
    this.mode=mode;this.shot=shot;this.body=body;this.time=sea.time;this.eye.copy(eye);
    return {mode,place:view.place,inside,shell,helm,physical,tracked,cut,
      helmet:inside?helm.helmet:0,mask:inside&&helm.mask,
      exposure:air*(shell==='screen'?1-.45*helm.shelter:1),shelter:inside?helm.shelter:0,solid,room,
      airspeed,cross,speed,wind:flow,depth,under:depth>0,bank:view.place==='heli'?clamp((shot?.bank??0)*10,-1,1):0};
  }
}
