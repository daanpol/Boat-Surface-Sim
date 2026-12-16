import {MathUtils,Vector3} from 'three';

const {smoothstep}=MathUtils;
const rad=Math.PI/180;
// The rear wing is drawn with its trailing edge above its leading edge.
export const rearWing={y:1.939,z:4.082,span:3.612,chord:.978,slope:.078};

// Exposed planform, separate from the additional pressure of a sealed
// tunnel. The centre chord starts behind the canard cutout. The outer
// chords include the two prongs, with allowance for the tapered tips.
export class FlightSurfaces {
  constructor(){
    this.strips=[];
    const add=(x,y,z,width,chord,tail=false)=>{
      this.strips.push({x,y,z,chord,area:width*chord,tail});
    };
    for(const sign of [-1,1]){
      for(let i=0;i<3;i++)add(sign*(i+.5)*.42,.66,.68,.42,7.84);
      for(let i=0;i<2;i++)add(sign*(1.26+(i+.5)*.41),.61,.045,.41,8.85);
      const {y,z,span,chord}=rearWing;
      for(let i=0;i<3;i++)add(sign*(i+.5)*span/6,y,z,span/6,chord*(1-.078*((i+.5)/3)**2),true);
    }
    this.arm=new Vector3();this.flow=new Vector3();this.force=new Vector3();
    this.moment=new Vector3();this.side=new Vector3();this.up=new Vector3();
    this.aft=new Vector3();this.water={};
  }
  apply(body,env,sea,apparent,F,T){
    const {arm,flow,force,moment,side,up,aft,water}=this;
    const {q,omega,cg,pos,stats:s}=body;
    s.deckLift=s.deckPitch=s.tailLift=s.tailPitch=s.deckAlpha=0;
    if(env.windage===false)return;
    side.set(1,0,0).applyQuaternion(q);
    let weight=0;
    for(const {x,y,z,chord,area,tail} of this.strips){
      const slope=tail?rearWing.slope:0;
      up.set(0,1,-slope).normalize().applyQuaternion(q);
      aft.crossVectors(side,up);
      arm.set(x,y,z).sub(cg).applyQuaternion(q);
      flow.crossVectors(omega,arm).negate().add(apparent);
      flow.y-=body.v.y;
      // The tail loads near quarter chord. On the short-span hull the
      // pressure centre moves forward with incidence. Broadside loads
      // move back to mid chord, and reversing flow swaps the edges.
      const axial=flow.dot(aft),rise=flow.dot(up);
      const incidence=Math.atan2(Math.abs(rise),Math.abs(axial));
      const shift=tail?.25:.085+.165*smoothstep(incidence,.064,.22);
      const offset=-shift*chord*Math.sign(axial)*(1-smoothstep(incidence,16*rad,65*rad));
      arm.addScaledVector(aft,offset);
      if(sea?.sample)sea.sample(pos.x+arm.x,pos.z+arm.z,water);
      const surface=sea?.sample?water.h:0;
      const dry=smoothstep(pos.y+arm.y-surface,0,.15);
      if(!dry)continue;
      // Use the velocity at the force application point, including pitch
      // rate. Lift does no work there. Drag and separated pressure oppose
      // motion even when falling vertically or travelling tail first.
      flow.crossVectors(omega,arm).negate().add(apparent);
      flow.y-=body.v.y;
      const u=flow.dot(aft),w=flow.dot(up),speed=Math.hypot(u,w);
      if(speed<.001)continue;
      const ca=u/speed,sa=w/speed;
      const alpha=Math.atan2(w,Math.abs(u));
      const pressure=.5*1.225*area*dry*speed*speed;
      const separated=smoothstep(Math.abs(alpha),tail?14*rad:19*rad,42*rad);
      const camber=tail?0:.026*ca;
      const cl=(tail?4.05:.86+1.49*smoothstep(Math.abs(alpha),.082,.30))*alpha+camber;
      const lift=cl*Math.sign(u)*(1-separated);
      const drag=(tail?.11:.32)*cl*cl*(1-separated);
      const normal=1.22*sa*separated;
      force.copy(up).multiplyScalar(pressure*(lift*ca+drag*sa+normal))
        .addScaledVector(aft,pressure*(drag*ca-lift*sa));
      moment.crossVectors(arm,force);
      F.add(force);T.add(moment);
      if(tail){
        s.tailLift+=force.y;s.tailPitch+=moment.dot(side);
      }else{
        s.deckLift+=force.y;s.deckPitch+=moment.dot(side);
        s.deckAlpha+=pressure*alpha/rad;weight+=pressure;
      }
    }
    if(weight)s.deckAlpha/=weight;
  }
}
