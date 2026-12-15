import {Vector3, MathUtils} from 'three';
const {clamp,smoothstep}=MathUtils;
const g=9.80665;
const vector=()=>new Vector3();
const empty={depth:null,clearance:null,grounded:false,groundN:0,shallowDragN:0,squatN:0};

// Extra quadrature points keep a ridge under a long, flat panel from
// slipping through the gap between the welded hull vertices.
function samples(body){
  const out=[],seen=new Set();
  const spacing=Math.max(.31,body.length/34,Math.sqrt(body.area/1900));
  const add=(x,y,z)=>{
    const key=Math.round(1000*x)+','+Math.round(1000*y)+','+Math.round(1000*z);
    if(!seen.has(key)){out.push(new Vector3(x,y,z));seen.add(key)}
  };
  for(const p of body.vertices)add(p.lx,p.ly,p.lz);
  for(const p of body.foils?.bottom??[])add(p.x,p.y,p.z);
  function divide(a,b,c,depth){
    if(depth>13||out.length>16000)return;
    const ab=a.distanceToSquared(b),bc=b.distanceToSquared(c),ca=c.distanceToSquared(a);
    const longest=Math.max(ab,bc,ca);
    if(longest<spacing*spacing)return;
    if(longest===bc)[a,b,c]=[b,c,a];
    else if(longest===ca)[a,b,c]=[c,a,b];
    const m=a.clone().lerp(b,.5);
    add(m.x,m.y,m.z);
    divide(a,m,c,depth+1);
    divide(m,b,c,depth+1);
  }
  const point=p=>new Vector3(p.lx,p.ly,p.lz);
  for(const f of body.faces)divide(point(f.a),point(f.b),point(f.c),0);
  return out;
}

// Contact impulse along one direction, including rotation about the CG.
// Store I^-1 (r x direction) once per constraint for the iterative solve.
function axis(){return {d:vector(),w:vector(),inv:0,lambda:0}}
function prepare(axis,arm,body){
  const {w,d}=axis;
  w.crossVectors(arm,d);
  body._angularVelocity(w,body.q,w);
  axis.inv=1/(1/body.mass+body._r.crossVectors(w,arm).dot(d));
  axis.lambda=0;
}
function apply(body,axis,next){
  const change=next-axis.lambda;
  axis.lambda=next;
  body.v.addScaledVector(axis.d,change/body.mass);
  body.omega.addScaledVector(axis.w,change);
}

export class Grounding{
  constructor(body){
    this.points=samples(body);
    this.cells=Array.from({length:28},()=>({arm:vector(),n:axis(),u:axis(),v:axis()}));
    this.contacts=[];
    this.r=vector();this.dv=vector();this.sample={};
  }
  // One deepest sample per region provides separated support points
  // without making the friction depend on the triangle count.
  scan(body,sea,points,correct){
    const {cells,r}=this,{pos,q,cg}=body;
    let low=Infinity;
    for(const c of cells)c.gap=Infinity;
    for(const list of [this.points,points]){
      if(!list)continue;
      for(const p of list){
        r.copy(p).sub(cg).applyQuaternion(q);
        const b=sea.bedHeight(pos.x+r.x,pos.z+r.z);
        const gap=pos.y+r.y-b;
        low=Math.min(low,gap);
        if(gap>.022)continue;
        const ix=clamp(Math.floor(2+4*p.x/body.beam),0,3);
        const iz=clamp(Math.floor(3.5+7*p.z/body.length),0,6);
        const c=cells[4*iz+ix];
        if(gap<c.gap){c.gap=gap;c.arm.copy(r)}
      }
    }
    const s=body.stats;
    s.clearance=Math.max(0,low);
    s.grounded=low<=.001;
    if(!s.grounded)s.groundN=0;
    this.contacts.length=0;
    if(!correct||low>.022)return;
    // Split position correction avoids a fictitious restitution kick
    // when a trial starts below the terrain or the depth is changed.
    const lift=Math.max(0,-low);
    pos.y+=lift;
    for(const c of cells){
      c.gap+=lift;
      if(c.gap>.022)continue;
      const x=pos.x+c.arm.x,z=pos.z+c.arm.z,k=.125;
      c.n.d.set(sea.bedHeight(x-k,z)-sea.bedHeight(x+k,z),2*k,
                sea.bedHeight(x,z-k)-sea.bedHeight(x,z+k)).normalize();
      c.u.d.set(c.n.d.y,-c.n.d.x,0).normalize();
      c.v.d.crossVectors(c.n.d,c.u.d);
      for(const ax of [c.n,c.u,c.v])prepare(ax,c.arm,body);
      this.contacts.push(c);
    }
  }
  // Sequential, unilateral, zero-restitution constraints. A friction
  // disk limits the *total* sliding impulse, independent of heading.
  solve(body,h){
    const {contacts,dv}=this;
    if(!contacts.length)return 0;
    for(let i=0;i<32;i++)for(let j=0;j<contacts.length;j++){
      const {arm,n,u,v,gap}=contacts[i%2?contacts.length-1-j:j];
      dv.crossVectors(body.omega,arm).add(body.v);
      const closing=dv.dot(n.d)+Math.max(0,gap-.0002)*n.d.y/h;
      apply(body,n,Math.max(0,n.lambda-closing*n.inv));
      dv.crossVectors(body.omega,arm).add(body.v);
      const x=dv.dot(u.d),z=dv.dot(v.d);
      const mu=.56-.19*smoothstep(x*x+z*z,.0004,.16);
      const a=u.lambda-x*u.inv,b=v.lambda-z*v.inv;
      const scale=Math.min(1,mu*n.lambda/Math.max(1e-12,Math.hypot(a,b)));
      apply(body,u,a*scale);
      apply(body,v,b*scale);
    }
    let impulse=0;
    for(const c of contacts)impulse+=c.n.lambda;
    return impulse;
  }
}

// Subcritical pressure follows the Froude-depth dependence of the Tuck
// number. Smooth the critical peak, limit sinkage, and unload the hull
// as it planes. Added drag is an empirical open-water estimate.
export function depthLoads(body,sea,dt){
  const s=body.stats;
  s.squatN=s.shallowDragN=0;
  const {x,z}=body.pos;
  const bed=sea.bedHeight(x,z);
  const water=body.bottom.sample;
  sea.sample(x,z,water);
  s.depth=Math.max(0,water.h-bed);
  if(!s.wetted||s.buoyancy<=0||s.depth<.01)return;
  const vx=body.v.x-water.vx,vz=body.v.z-water.vz;
  const speed=Math.hypot(vx,vz);
  if(speed<.00001)return;
  const L=body.length,T=body.designDraft;
  const displacement=body.mass/body.rho;
  const f2=speed*speed/(g*s.depth);
  const blockage=clamp(T/s.depth,0,1);
  const near=1-smoothstep(s.depth/L,.28,1.05);
  const support=Math.min(1,s.buoyancy/s.weight)*near;
  const tuck=f2/Math.sqrt(Math.abs(1-f2)+.12);
  const sink=1.5*displacement/(L*L)*tuck/(1+Math.pow(f2/1.26,3));
  const area=Math.min(body.beam*L,body._waterplane);
  s.squatN=body.rho*g*area*Math.min(.30*T,sink)*support;
  // Pressure acts at the centroid of the immersed horizontal projection.
  // Keep the moment finite when a single patch re-enters.
  const norm=s.squatN/Math.max(.001,body._waterplane);
  body.force.y-=s.squatN;
  body.torque.x+=norm*body._wpZ;
  body.torque.z-=norm*body._wpX;
  const hump=Math.exp(-((Math.sqrt(f2)-.97)**2)/.14);
  const drag=s.weight*support*blockage*f2/(1+f2)*(.032+.29*hump);
  s.shallowDragN=dt>0?Math.min(drag,.4*body.mass*speed/dt):drag;
  body.force.x-=s.shallowDragN*vx/speed;
  body.force.z-=s.shallowDragN*vz/speed;
}

export function prepareBottom(body,sea,dt){
  sea.prepareStep?.(body,dt);
  const active=sea.bedHeight&&Number.isFinite(sea.bedHeight(body.pos.x,body.pos.z));
  if(active)body.bottom??=new Grounding(body);
  else Object.assign(body.stats,empty);
  body.hasBed=!!active;
}
