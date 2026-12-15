import {Vector3,MathUtils} from 'three';
const {smoothstep,clamp}=MathUtils;
const density=1.225;

// Each tunnel is split fore/aft and across each half-width. Follow the
// actual tunnel roof stations rather than assuming a flat plate at the CG.
// Integrate on both sides to retain pressure differences during heel.
function lanes(lines){
  const first=lines[0],last=lines.at(-1),length=last.z-first.z;
  const lanes=[];
  for(const sign of [-1,1])for(const outboard of [false,true]){
    const x=sign*(outboard?.77:.29);
    const roof=r=>r.centre+(r.roof-r.centre)*(outboard?.934:.125);
    const cells=[];
    for(let i=1;i<lines.length;i++){
      const a=lines[i-1],b=lines[i],dz=b.z-a.z;
      const halfWidth=.5*(a.inner+b.inner),y=.5*(roof(a)+roof(b));
      const z=.5*(a.z+b.z);
      cells.push({x:x*halfWidth,y,z,dz,width:halfWidth*.5,
        rim:sign*halfWidth,pad:.5*(a.pad+b.pad),
        slope:clamp((roof(a)-roof(b))/dz,-.14,.20),station:(z-first.z)/length,
        arm:new Vector3(),gap:0});
    }
    lanes.push({length,cells});
  }
  return lanes;
}

// Quasi-steady pressure balance for a ram wing over a free surface.
// Inflow varies with the square root of the difference from stagnation
// pressure, leakage with the square root of cavity pressure. The discharge
// coefficients and pressure distribution are estimates for these models.
export class GroundEffect{
  constructor(lines){
    this.lanes=lanes(lines);
    this.span=2*lines[0].inner;
    this.aft=new Vector3();this.up=new Vector3();this.right=new Vector3();
    this.flow=new Vector3();this.arm=new Vector3();
    this.force=new Vector3();this.moment=new Vector3();this.water={};
  }
  gap(body,sea,arm,x,y,z){
    arm.set(x,y,z).sub(body.cg).applyQuaternion(body.q);
    const p=body.pos;
    if(!sea?.sample)return p.y+arm.y;
    sea.sample(p.x+arm.x,p.z+arm.z,this.water);
    return p.y+arm.y-this.water.h;
  }
  apply(body,env,sea,apparent,F,T){
    const {up,aft,right,arm,flow,force,moment,span}=this;
    const {stats:s,q,omega}=body;
    s.tunnelLift=s.tunnelDrag=s.tunnelPitch=s.tunnelRoll=s.tunnelGap=0;
    let area=0;
    up.set(0,1,0).applyQuaternion(q);
    right.set(1,0,0).applyQuaternion(q);
    aft.set(0,0,1).applyQuaternion(q);
    const enabled=env.groundEffect!==false&&env.windage!==false&&up.y>0;
    for(const {cells,length} of this.lanes){
      let leaks=0,seal=0;
      for(const c of cells){
        c.gap=this.gap(body,sea,c.arm,c.x,c.y,c.z);
        const slot=this.gap(body,sea,arm,c.rim,c.pad,c.z);
        leaks+=Math.max(0,slot)*c.dz*.5;
        s.tunnelGap+=c.gap*c.dz*c.width;
        area+=c.dz*c.width;
        seal+=c.dz/(1+(Math.max(0,slot)/(.094*span))**2);
      }
      if(!enabled)continue;
      const first=cells[0],last=cells.at(-1);
      const inlet=Math.max(0,first.gap)*first.width;
      const outlet=Math.max(0,last.gap)*last.width+.46*leaks;
      if(inlet<=0)continue;
      const ratio=outlet/(.84*inlet);
      const contraction=clamp((first.gap-last.gap)/Math.max(first.gap,.05),-.45,1);
      const cp=(.42+.47*contraction)*(.45+.55*seal/length)/(1+ratio*ratio);
      for(const c of cells){
        // A drowned panel cannot sustain a pneumatic load. At large
        // clearances or heel the open sides vent the pressure again.
        const fraction=smoothstep(c.gap,0,.038*span)*(1-smoothstep(c.gap,.12*span,.56*span));
        if(!fraction)continue;
        flow.crossVectors(omega,c.arm).negate().add(apparent);
        flow.y-=body.v.y;
        const u=flow.dot(aft);
        if(u<=0)continue;
        const cross=flow.dot(right),rise=flow.dot(up);
        const incidence=clamp(1+2.6*rise/u,0,1.56);
        const aligned=u*u/(u*u+2.8*cross*cross);
        const profile=.66+.51*Math.sin(Math.PI*c.station);
        const lift=.5*density*u*u*c.dz*c.width*cp*fraction*incidence*aligned*profile;
        const drag=lift*(.035+Math.max(0,c.slope));
        force.copy(up).multiplyScalar(lift).addScaledVector(aft,drag);
        moment.crossVectors(c.arm,force);
        F.add(force);T.add(moment);
        s.tunnelLift+=force.y;
        s.tunnelDrag+=drag;
        s.tunnelPitch+=moment.dot(right);
        s.tunnelRoll+=moment.dot(aft);
      }
    }
    if(area)s.tunnelGap/=area;
  }
}
