import {BufferAttribute,BufferGeometry,DynamicDrawUsage,MathUtils,Mesh,Vector3} from 'three';
import {breakerMaterial} from './breaker-light.js';
import {BreakerFoam} from './breaker-foam.js';

const {clamp,smoothstep}=MathUtils;
const g=9.80665;
const sq=x=>x*x;
function random(i){
  i=Math.imul(i^(i>>>16),0x7feb352d);
  i=Math.imul(i^(i>>>15),0x846ca68b);
  return ((i^(i>>>16))>>>0)/4294967296;
}

// Inspect the ocean at the time each patch would pitch forward. Seed in
// fixed material metres. Neither a camera cut nor a new frame rate starts
// a wave. Local shape, compression and forward relief decide if it breaks.
// The energy and dimensions are display estimates, not a breaking criterion
// for engineering loads. The single-valued pressure surface stays intact.
function locate(sea,qx,qz,age,id,amount,hs,c,sample){
  if(!sea.crestPoint(qx,qz,age,c,true)||c.h<.06*hs)return;
  // One bounded ascent along the dominant normal to the crest line.
  const shift=clamp(c.slope/c.curvature,-.55*hs,.55*hs);
  qx+=shift*c.dx;qz+=shift*c.dz;
  if(!sea.crestPoint(qx,qz,age,c,true))return;
  const index=c.squeeze+.26*Math.sqrt(c.curvature*hs);
  if(index<.19||c.h<.065*hs)return;
  const {dx,dz,x,z}=c;
  const run=Math.min(.65*hs,3.8);
  // Compare crest and toe at the same instant, in the incident sea.
  // Sampling the current wake here would change the throw mid-flight.
  if(!sea.crestPoint(qx+run*dx,qz+run*dz,age,sample,false,true))return;
  const relief=(c.h-sample.h)/run;
  const energy=smoothstep(index+.34*relief,.215,.61)*smoothstep(c.h/hs,.07,.29);
  if(energy<.042)return;
  const speed=clamp(c.speed,.9,11);
  const depth=-sea.bedHeight(x,z);
  const scale=Math.min(.39*hs,.52*speed*speed/g,.32*depth,1.42);
  const radius=scale*(.47+.53*Math.sqrt(energy))*(.91+.18*random(id+2))*Math.sqrt(amount);
  if(radius<.07)return;
  const duration=clamp(3.92*Math.sqrt(radius/g),.48,1.68);
  const halfWidth=radius*(4.4+3.1*random(id+3));
  const strength=Math.min(1,Math.sqrt(energy*amount));
  return {x,z,dx,dz,speed,radius,halfWidth,strength,duration,id,
    seed:random(id+4),skew:(random(id+5)-.5)*.49};
}

// The chosen peak occurs at 65% of the throw. After touchdown the
// aerated front slows rather than following the incident phase forever.
function advance(peak,age){
  const {duration,speed,x,z,dx,dz}=peak;
  const t=age+.65*duration;
  if(t<-.04*duration||t>1.3*duration+1.)return;
  const travel=speed*(age-.46*Math.max(0,t-duration));
  return {...peak,x:x+travel*dx,z:z+travel*dz,elapsed:t/duration};
}

// A closed cross-section with a broad back, a thinner outer arc, a
// rounded leading edge and the inner wall of the barrel. The ends and
// feet converge under the incident surface. All sheets share one draw.
const columns=25,back=6,arc=10,edge=3,perimeter=2*(back+arc)+edge+1;
const capacity=44,perRoll=columns*perimeter,indicesPer=(columns-1)*(perimeter-1)*6;
function sheetGeometry(){
  const geometry=new BufferGeometry();
  for(const [name,n] of [['position',3],['normal',3],['uv',2],['rollData',4]]){
    const attribute=new BufferAttribute(new Float32Array(capacity*perRoll*n),n);
    geometry.setAttribute(name,attribute.setUsage(DynamicDrawUsage));
  }
  const index=new Uint16Array(capacity*indicesPer);
  let k=0;
  for(let n=0;n<capacity;n++)for(let j=0;j<columns-1;j++){
    for(let i=0;i<perimeter-1;i++){
      const a=n*perRoll+j*perimeter+i,b=a+perimeter;
      index[k++]=a;index[k++]=b;index[k++]=a+1;
      index[k++]=a+1;index[k++]=b;index[k++]=b+1;
    }
  }
  geometry.setIndex(new BufferAttribute(index,1));
  geometry.setDrawRange(0,0);
  return geometry;
}

// Cross the two material tangents. Use one-sided differences at edges.
// Computing normals only on active columns bounds work on a quiet sea.
function normals(geo,start){
  const pos=geo.attributes.position.array,norm=geo.attributes.normal.array;
  for(let j=0;j<columns;j++)for(let i=0;i<perimeter;i++){
    const a=3*(start+j*perimeter+i);
    const l=j>0?a-3*perimeter:a,r=j+1<columns?a+3*perimeter:a;
    const b=i>0?a-3:a,t=i+1<perimeter?a+3:a;
    const u=pos[r]-pos[l],v=pos[r+1]-pos[l+1],w=pos[r+2]-pos[l+2];
    const x=pos[t]-pos[b],y=pos[t+1]-pos[b+1],z=pos[t+2]-pos[b+2];
    const nx=v*z-w*y,ny=w*x-u*z,nz=u*y-v*x;
    const inv=1/Math.sqrt(Math.max(1.e-20,nx*nx+ny*ny+nz*nz));
    norm[a]=nx*inv;norm[a+1]=ny*inv;norm[a+2]=nz*inv;
  }
}

export class Breakers{
  constructor(shared){
    this.mesh=new Mesh(sheetGeometry(),breakerMaterial(shared));
    this.mesh.name='Overturning wave fronts';
    this.mesh.frustumCulled=false;
    this.foam=new BreakerFoam();
    this.front=new Vector3();
    this.crest={};this.sample={};
    this.patches=new Map();
    this.events=[];this.sites=[];this.pool=[];this.impacts=[];
    this.reset();
  }

  reset(){
    this.patches.clear();
    this.events.length=this.sites.length=this.count=0;
    this.mesh.geometry.setDrawRange(0,0);
    this.mesh.visible=false;
    this.foam.reset();
  }

  _source(e,j,x,y,z,phase,radius,weight,impact){
    const age=(phase-(impact?1:.27))*e.duration;
    if(age<=0||weight<.025||age>(impact?.94:e.duration*.81))return;
    const index=this.sites.length+this.impacts.length;
    const p=this.pool[index]??(this.pool[index]={});
    p.group=e.id;p.index=j/3;
    p.id=Math.imul(e.id,14143)+j+(impact?73:0);
    p.x=x;p.y=y;p.z=z;p.radius=radius;
    p.dx=e.dx;p.dz=e.dz;p.speed=e.speed*(impact?.54:1);
    p.strength=weight*(impact?1-smoothstep(age,.23,.94):1-smoothstep(phase,.72,1.08));
    p.impact=impact;p.age=age;
    (impact?this.impacts:this.sites).push(p);
  }

  _roll(sea,e,draw){
    const geo=this.mesh.geometry,{position,uv,rollData}=geo.attributes;
    const start=this.count*perRoll;
    const {x,z,dx,dz,elapsed,id,seed,radius,halfWidth}=e;
    const hull=sea.uniforms.hullZone.value;
    const point=this.sample;
    this.impacts.length=0;
    let active=false;
    for(let j=0;j<columns;j++){
      const source=j%3===0;
      if(!draw&&!source)continue;
      const s=2*j/(columns-1)-1;
      // The tip plunges at different times across the front. Delay the
      // wings and twist the crest so that the line peels along the wave.
      const offset=e.skew*s+.23*s*s+.039*Math.sin(8*s+17*seed);
      const phase=elapsed-offset;
      const span=halfWidth*s;
      const bend=radius*(.21*Math.sin(6.7*s+seed*9)+.09*Math.sin(15*s+seed*22)-.54*s*s);
      const cx=x-dz*span+dx*bend,cz=z+dx*span+dz*bend;
      const separation=Math.hypot(cx-hull.x,cz-hull.y)-hull.z;
      const clearance=smoothstep(separation,-.45,1.2+radius*2);
      const depth=-sea.bedHeight(cx,cz);
      const wing=(1.-smoothstep(Math.abs(s),.52,1))*clearance*smoothstep(depth,.05,.35+radius);
      const weight=e.strength*wing;
      const r=radius*(.83+.14*Math.cos(4*s+seed)+.09*Math.sin(13*s+seed*28));
      const width=r*(1.505+.052*Math.sin(11*s+seed*12));
      const front=.17*r+width*Math.sin(2.29);
      const hitX=cx+dx*front,hitZ=cz+dz*front;
      const hit=sea.sample(hitX,hitZ,point).h;
      if(source)this._source(e,j,hitX,hit,hitZ,phase,r,weight,true);
      if(!draw&&!(source&&phase>.26&&phase<1.09))continue;
      const root=sea.sample(cx,cz,point).h;
      const backY=draw?sea.sample(cx-2.95*r*dx,cz-2.95*r*dz,point).h:root;
      const lift=smoothstep(phase,0,.49)*(1-smoothstep(phase,.94,1.31))*wing;
      const rise=r*(1.16+.1*Math.sin(9*s+seed*37));
      const crown=root+rise*lift;
      const fall=Math.max(.56*r,crown-hit);
      const turn=clamp((phase-.16)/.84,.01,1);
      const bury=(1-lift)*(.41*r+.087);
      active||=lift>.04;
      let at=start+j*perimeter;
      function vertex(a,y,v){
        position.setXYZ(at,cx+dx*a,y-bury,cz+dz*a);
        uv.setXY(at,s,v);
        rollData.setXYZW(at,weight,phase,r,seed);
        at++;
      }
      // Smoothly recruit the back of the pre-existing ridge.
      const floor=Math.min(root,backY)-.75*r-.15;
      if(draw)for(let k=0;k<back;k++){
        const f=k/back;
        const y=backY+(crown-backY)*smoothstep(f,0,1)-(.56*r+.14)*sq(1-f);
        vertex(r*(-2.95+3.12*f),Math.min(y,crown),.5*f);
      }
      // Flight time grows from root to tip. Gravity drives the quadratic
      // drop. The forward tangent reverses before impact, leaving a hollow
      // between the returning jet and the water below it.
      for(let k=draw?0:arc;k<=arc;k++){
        const u=turn*k/arc,theta=u*2.29;
        const height=crown-fall*u*u;
        const center=.17*r+width*Math.sin(theta);
        const thick=(.39-.285*k/arc)*r;
        const ex=Math.sin(theta),ey=Math.cos(theta);
        if(k===arc&&source)this._source(e,j,cx+center*dx,height-bury,cz+center*dz,phase,r,weight,false);
        if(!draw)break;
        vertex(center,height,.50+.50*k/arc);
        if(k===arc)for(let n=1;n<edge;n++){
          const a=Math.PI*n/edge;
          const normal=.5*thick*(Math.cos(a)-1),tangent=.5*thick*Math.sin(a);
          vertex(center+normal*ex+tangent*ey,height+normal*ey-tangent*ex,1);
        }
      }
      if(draw){
        for(let k=arc;k>=0;k--){
          const u=turn*k/arc,theta=u*2.29;
          const thick=(.39-.285*k/arc)*r;
          vertex(.17*r+(width-thick)*Math.sin(theta),crown-fall*u*u-thick*Math.cos(theta),.5+.5*k/arc);
        }
        // Tuck the inner face into the shoulder, below the incident sea.
        for(let k=1;k<=back;k++){
          const f=k/back;
          vertex(r*(.17-.82*f+.19*f*f),crown-.39*r+(floor-crown+.39*r)*f*f,.50*(1-f));
        }
      }
    }
    for(const p of this.impacts)this.sites.push(p);
    if(active&&draw){
      normals(geo,start);
      e.meshStart=start;
      this.count++;
    }
  }

  update(sea,camera){
    const {conditions:s,time}=sea;
    const amount=clamp(s.breaking??1,0,2);
    const hs=Math.min(sea.localHs,6);
    this.count=this.events.length=this.sites.length=0;
    const mesh=this.mesh,eye=camera.position;
    mesh.visible=false;mesh.geometry.setDrawRange(0,0);
    if(!amount||sea.grid||hs<.15||s.wave<=0){
      this.foam.reset();return;
    }
    if(s.xray||sea.uniforms.eyeDepth.value>0){
      this.foam.update(sea,camera,this.sites);return;
    }
    const front=camera.getWorldDirection(this.front);
    // Stabilize the lattice as local depth and therefore local Hs vary.
    const spacingHs=Math.min(s.wave,6);
    const pitch=clamp(2.94+.78*spacingHs,3.5,8);
    const extent=Math.min(78,48+8*hs);
    const reach=extent+14;
    const period=1.34+.31*spacingHs;
    // Each event is fixed in space and time. Cache even the rejected
    // troughs. Only rescan new cells as the camera and clock advance.
    const patches=this.patches;
    if(this.revision!==sea.waveRevision||this.shape!==s.crestShape||this.amount!==amount||patches.size>18000){
      patches.clear();
      this.revision=sea.waveRevision;this.shape=s.crestShape;this.amount=amount;
    }
    const epoch=Math.floor(time/period);
    if(epoch!==this.epoch){
      for(const [id,p] of patches)if(p.n<epoch-2||p.n>epoch+1)patches.delete(id);
      this.epoch=epoch;
    }
    const left=Math.floor((eye.x-reach)/pitch),right=Math.floor((eye.x+reach)/pitch);
    const top=Math.floor((eye.z-reach)/pitch),bottom=Math.floor((eye.z+reach)/pitch);
    for(let i=left;i<=right;i++)for(let j=top;j<=bottom;j++){
      const key=Math.imul(i,73856093)^Math.imul(j,19349663)^(i<0?0x9e3779b9:0);
      const offset=random(key+127);
      const slot=Math.floor(time/period-offset);
      for(let n=slot-1;n<=slot+1;n++){
        const age=time-period*(n+offset);
        if(age< -1.2||age>2.2)continue;
        const id=key^Math.imul(n,3145739)^(n<0?0x7f4a7c15:0);
        const qx=pitch*(i+random(id+25)),qz=pitch*(j+random(id+49));
        if(sq(qx-eye.x)+sq(qz-eye.z)>reach*reach)continue;
        let p=patches.get(id);
        if(!p||p.i!==i||p.j!==j||p.n!==n){
          p={i,j,n,peak:locate(sea,qx,qz,age,id,amount,hs,this.crest,this.sample)};
          patches.set(id,p);
        }
        if(!p.peak)continue;
        const e=advance(p.peak,age);
        if(!e)continue;
        const vx=e.x-eye.x,vz=e.z-eye.z;
        e.dist=Math.hypot(vx,vz);
        if(e.dist>=extent)continue;
        e.strength*=1-smoothstep(e.dist,extent*.72,extent);
        if(e.strength<.02)continue;
        e.facing=vx*front.x+vz*front.z;
        this.events.push(e);
      }
    }
    this.events.sort((a,b)=>a.dist-b.dist||a.id-b.id);
    const slope=Math.tan(camera.fov*Math.PI/360)*Math.hypot(1,camera.aspect);
    const minDot=Math.cos(Math.atan(slope));
    for(const e of this.events){
      const inView=e.facing+Math.abs(front.y)*(Math.abs(eye.y)+hs*2)+e.halfWidth+4>=e.dist*minDot;
      const draw=e.elapsed<1.82&&inView&&this.count<capacity;
      this._roll(sea,e,draw);
    }
    this.foam.update(sea,camera,this.sites);
    if(this.count){
      const geo=mesh.geometry;
      geo.setDrawRange(0,this.count*indicesPer);
      for(const a of Object.values(geo.attributes)){
        a.clearUpdateRanges();
        a.addUpdateRange(0,this.count*perRoll*a.itemSize);
        a.needsUpdate=true;
      }
      mesh.visible=true;
    }
  }

  dispose(){
    this.mesh.removeFromParent();this.mesh.geometry.dispose();
    this.mesh.material.dispose();this.foam.dispose();
  }
}
