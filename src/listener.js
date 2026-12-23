import {MathUtils,Vector3} from 'three';
const {clamp}=MathUtils;
const enclosed=new Set(['b24','f1','unlimited']);

// Estimate the air velocity at the microphone. Only physical tracking
// shots are differentiated. Orbit dragging, cuts and reset jumps would
// otherwise create fictitious wind and Doppler spikes.
export class Listener {
  constructor(){
    this.eye=new Vector3();
    this.velocity=new Vector3();
    this.delta=new Vector3();
    this.reset();
  }
  reset(){
    this.shot=null;
    this.time=undefined;
  }
  sample({pilot,camera,body,boat,env,sea},right){
    const {mode,shot}=pilot, eye=camera.position;
    const helm=mode===3, heli=mode===11, flyby=mode===6||mode===10;
    const closed=helm&&enclosed.has(boat.fleetId), ski=helm&&boat.fleetId==='pwc';
    const dt=sea.time-this.time, depth=sea.uniforms.eyeDepth.value;
    const speed=this.velocity, delta=this.delta;
    let doppler=1;
    if(flyby)speed.set(0,0,0);
    else speed.copy(body.v);
    if((flyby||heli)&&shot&&shot===this.shot&&mode===this.mode&&dt>0&&dt<.5){
      delta.subVectors(eye,this.eye).divideScalar(dt);
      if(delta.lengthSq()<135**2){
        speed.copy(delta);
        const radial=delta.sub(body.v).dot(this.eye.subVectors(eye,body.pos).normalize());
        const c=depth>0?1480:343;
        doppler=c/(c+clamp(radial,-87,87));
      }
    }
    this.shot=shot;
    this.mode=mode;
    this.eye.copy(eye);
    this.time=sea.time;
    const angle=(env.windDirection??env.direction??0)*Math.PI/180, wind=env.wind??0;
    const air=delta.set(wind*Math.sin(angle)-speed.x,0,-wind*Math.cos(angle)-speed.z);
    const airspeed=air.length(), cross=clamp(-air.dot(right)/Math.max(3,airspeed),-1,1);
    const distance=eye.distanceTo(body.pos), near=1/Math.sqrt(1+(distance/18)**2);
    // Closed canopies transmit mainly vibration through the hull and seat.
    // Open helms have a windshield. The rider of the ski has neither.
    const exposure=closed?.13:ski?1.12:helm?.56:heli?.49:flyby?1:mode===8?.98:.72;
    const direct=closed?.43:ski?.94:helm?.57:heli?.66:mode===8?.76:mode===9?1.12:1;
    const structure=closed?.76:ski?.16:helm?.53:0;
    const cutoff=closed?1630:ski?9850:helm?3610:heli?6540:mode===8?8500:15900;
    return {helm,closed,heli,flyby,near,doppler,cross,airspeed,exposure,direct,structure,
      cutoff:cutoff*(.36+.64*near),bank:heli?clamp((shot?.bank??0)*10,-1,1):0,
      water:closed?.43:helm&&!ski?.81:heli?.49:1};
  }
}
