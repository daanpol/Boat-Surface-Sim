import {GroundEffect} from './ground-effect.js';
import {FlightSurfaces} from './flight.js';
import {hasProxy} from './ray-shadows.js';
import {Box3, Matrix4, Vector3} from 'three';

// Approximate air resistance from two body-fixed silhouettes. Rasterise once
// in boat coordinates, retaining the two windward depths of each occupied
// pixel. Overlapping geometry is counted once. Openings remain open.
const rhoAir=1.225,delta=.60;
const rows=112,band=14;
const nx=5,nz=13;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));

function partsOf(boat){
  const parts=[],bounds=new Box3(),box=new Box3();
  // New boats bring a closed low mesh for this. The crew is no hull.
  const proxies=hasProxy(boat.group);
  function visit(o,parent){
    // A rotating canard has its own moving airfoil force.
    if(o.userData?.canard||o.name==='crew'||(!o.visible && o!==boat.group))return;
    if(o.matrixAutoUpdate)o.updateMatrix();
    const m=new Matrix4().multiplyMatrices(parent,o.matrix);
    if(o.isMesh&&o.geometry?.attributes.position&&(!proxies||o.userData.trace===true)){
      const g=o.geometry;
      if(!g.boundingBox)g.computeBoundingBox();
      const n=o.isInstancedMesh?o.count:1;
      for(let i=0;i<n;i++){
        const mat=o.isInstancedMesh?new Matrix4():m;
        if(o.isInstancedMesh){o.getMatrixAt(i,mat);mat.premultiply(m)}
        box.copy(g.boundingBox).applyMatrix4(mat);
        if(box.isEmpty()||!Number.isFinite(box.min.lengthSq()+box.max.lengthSq()))continue;
        bounds.union(box);
        parts.push({pos:g.attributes.position,index:g.index,mat});
      }
    }
    for(const child of o.children)visit(child,m);
  }
  if(boat.group)visit(boat.group,new Matrix4());
  if(!parts.length)bounds.setFromArray(boat.triangles);
  return {parts,bounds};
}

class Profile {
  constructor(columns,min,max,base,top){
    this.width=(max-min)/columns;
    this.height=(top-base)/rows;
    this.min=min;this.base=base;this.columns=columns;
    this.lo=new Float32Array(columns*rows).fill(Infinity);
    this.hi=new Float32Array(columns*rows).fill(-Infinity);
  }
  // Raster coordinates at cell centres. The depth coordinate stays in metres.
  triangle(u,y,d,b,v,e,c,w,f){
    const U=(u-this.min)/this.width-.5, V=(y-this.base)/this.height-.5;
    const B=(b-u)/this.width, C=(c-u)/this.width;
    const Y=(v-y)/this.height, Z=(w-y)/this.height;
    const det=B*Z-C*Y;
    if(Math.abs(det)<1e-12)return;
    const x0=Math.max(0,Math.ceil(U+Math.min(0,B,C)));
    const x1=Math.min(this.columns-1,Math.floor(U+Math.max(0,B,C)));
    const y0=Math.max(0,Math.ceil(V+Math.min(0,Y,Z)));
    const y1=Math.min(rows-1,Math.floor(V+Math.max(0,Y,Z)));
    for(let i=x0;i<=x1;i++){
      const dx=i-U;
      for(let j=y0;j<=y1;j++){
        const dy=j-V,p=(dx*Z-dy*C)/det,q=(dy*B-dx*Y)/det;
        if(p< -1e-8||q< -1e-8||p+q>1.00000001)continue;
        const depth=d+p*(e-d)+q*(f-d),idx=i*rows+j;
        this.lo[idx]=Math.min(this.lo[idx],depth);
        this.hi[idx]=Math.max(this.hi[idx],depth);
      }
    }
  }
  // Merge short runs into narrow strips. Retain separate runs above holes
  // and at abrupt changes of depth such as cabin edges and deck openings.
  strips(limit){
    const result=[];
    for(let i=0;i<this.columns;i++){
      const u=this.min+(i+.5)*this.width;
      const base=i*rows;
      for(let j=0;j<rows;){
        if(!Number.isFinite(this.lo[base+j])){j++;continue}
        const start=j;
        let lo=0,hi=0;
        while(j<rows&&j-start<band){
          const k=base+j;
          if(!Number.isFinite(this.lo[k])||Math.abs(this.lo[k]-this.lo[base+start])>limit||
              Math.abs(this.hi[k]-this.hi[base+start])>limit)break;
          lo+=this.lo[k];hi+=this.hi[k];j++;
        }
        const n=j-start;
        result.push({u,mid:this.base+(start+j)*.5*this.height,h:n*this.height,
          width:this.width,lo:lo/n,hi:hi/n,area:0,x:0,y:0,z:0});
      }
    }
    return result;
  }
}

function silhouettes(boat){
  const {parts,bounds}=partsOf(boat),{min,max}=bounds;
  const front=new Profile(80,min.x,max.x,min.y,max.y);
  const side=new Profile(128,min.z,max.z,min.y,max.y);
  const a=new Vector3(),b=new Vector3(),c=new Vector3();
  function add(){
    front.triangle(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z);
    side.triangle(a.z,a.y,a.x,b.z,b.y,b.x,c.z,c.y,c.x);
  }
  for(const {pos,index,mat} of parts){
    const n=index?index.count:pos.count;
    for(let i=0;i+2<n;i+=3){
      a.fromBufferAttribute(pos,index?index.getX(i):i).applyMatrix4(mat);
      b.fromBufferAttribute(pos,index?index.getX(i+1):i+1).applyMatrix4(mat);
      c.fromBufferAttribute(pos,index?index.getX(i+2):i+2).applyMatrix4(mat);
      add();
    }
  }
  if(!parts.length){
    const p=boat.triangles;
    for(let i=0;i<p.length;i+=9){
      a.fromArray(p,i);b.fromArray(p,i+3);c.fromArray(p,i+6);add();
    }
  }
  return {front:front.strips(.1*boat.length),side:side.strips(.1*boat.beam)};
}

export class WindLoad {
  constructor(boat){
    if(boat.tunnel)this.tunnel=new GroundEffect(boat.tunnel);
    if(boat.hydroplane)this.flight=new FlightSurfaces();
    const p=silhouettes(boat);
    this.front=p.front;this.side=p.side;
    this.width=boat.beam;this.length=boat.length;
    this.levels=new Float64Array(nx*nz);
    this.water={};this.point=new Vector3();this.up=new Vector3();
    this.right=new Vector3();this.aft=new Vector3();
    this.rel=new Vector3();this.force=new Vector3();this.torque=new Vector3();
  }

  // Sample an inexpensive moving cut plane across the hull footprint.
  // Bilinear interpolation includes incident waves and the boat's own wake.
  _surface(body,sea){
    const p=this.point,w=this.width,l=this.length;
    if(!sea?.sample){this.levels.fill(0);return}
    const y=body.designDraft??body.cg.y;
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      p.set(w*(i/(nx-1)-.5),y,l*(j/(nz-1)-.5))
        .sub(body.cg).applyQuaternion(body.q).add(body.pos);
      this.levels[j*nx+i]=sea.sample(p.x,p.z,this.water).h;
    }
  }
  _level(x,z){
    const u=clamp(x/this.width+.5,0,1)*(nx-1);
    const v=clamp(z/this.length+.5,0,1)*(nz-1);
    const i=Math.min(nx-2,u|0),j=Math.min(nz-2,v|0);
    const a=u-i,b=v-j,k=i+j*nx,h=this.levels;
    return (1-b)*((1-a)*h[k]+a*h[k+1])+b*((1-a)*h[k+nx]+a*h[k+nx+1]);
  }

  // Both exposed areas are needed before resolving oblique flow. Cache each
  // exposed centroid relative to the CG, including the lever from heel/trim.
  _expose(body,profile,axis,side){
    const p=this.point,up=this.up,o=body.omega;
    const breeze=this.rel.dot(axis);
    // (omega x r) . axis = r . (axis x omega)
    const wx=-axis.z*o.y,wy=axis.z*o.x-axis.x*o.z,wz=axis.x*o.y;
    let area=0;
    for(const s of profile){
      const d=(s.lo+s.hi)*.5;
      p.set(side?d:s.u,s.mid,side?s.u:d).sub(body.cg).applyQuaternion(body.q);
      const depth=breeze-p.x*wx-p.y*wy-p.z*wz>=0?s.lo:s.hi;
      const x=side?depth:s.u,z=side?s.u:depth;
      p.set(x,s.mid,z).sub(body.cg).applyQuaternion(body.q);
      const clear=body.pos.y+p.y-this._level(x,z);
      const h=clamp(.5*s.h+clear/Math.max(1e-8,Math.abs(up.y)),0,s.h);
      s.area=s.width*h;
      if(h===0)continue;
      p.addScaledVector(up,(up.y>=0?.5:-.5)*(s.h-h));
      s.x=p.x;s.y=p.y;s.z=p.z;
      area+=s.area;
    }
    return area;
  }

  // Blendermann (1994), Table 1, speedboat. See also Heins et al. (2017),
  // doi:10.1016/j.apm.2017.02.028, Table 2 and Eqs. 18, 21a,b.
  // Evaluate the angle law at each strip using wind - (v + omega x r).
  // Geometry supplies the moment arms instead of the empirical moment laws.
  _load(body,profile,side,head,tail,beam,headFactor,tailFactor){
    const F=this.force,T=this.torque,o=body.omega;
    const a=this.aft,r=this.right,axis=side?r:a;
    for(const s of profile){
      if(s.area===0)continue;
      const x=this.rel.x-o.y*s.z+o.z*s.y;
      const z=this.rel.z-o.x*s.y+o.y*s.x;
      const u=x*a.x+z*a.z,v=x*r.x+z*r.z; // +u travels toward the stern
      const speed2=u*u+v*v;
      if(speed2<1e-18)continue;
      const cd=side?beam:u>=0?head:tail;
      const sin2=2*u*v/speed2;
      const divisor=1-(u>=0?headFactor:tailFactor)*sin2*sin2;
      const load=.5*rhoAir*s.area*cd*Math.sqrt(speed2)*(side?v:u)/divisor;
      const fx=load*axis.x,fz=load*axis.z;
      F.x+=fx;F.z+=fz;
      T.x+=s.y*fz;T.y+=s.z*fx-s.x*fz;T.z-=s.y*fx;
    }
  }

  // Passing a null accumulator refreshes the instruments without applying a
  // second force. Local axes are +X starboard, -Z bow. Bearing is travel-to.
  apply(out,body,env,sea){
    const s=body.stats,r=this.right,a=this.aft,F=this.force,T=this.torque;
    const angle=(env.windDirection??env.direction??0)*Math.PI/180;
    const speed=env.wind??0;
    this.rel.set(speed*Math.sin(angle)-body.v.x,0,-speed*Math.cos(angle)-body.v.z);
    s.apparentWind=this.rel.length();
    this.up.set(0,1,0).applyQuaternion(body.q);
    a.set(0,0,1).applyQuaternion(body.q);
    a.y=0;
    if(a.lengthSq()<1e-10){
      r.set(1,0,0).applyQuaternion(body.q);
      a.set(-r.z,0,r.x);
    }
    a.normalize();r.set(a.z,0,-a.x);
    F.set(0,0,0);T.set(0,0,0);
    this._surface(body,sea);
    s.airFrontArea=this._expose(body,this.front,a,false);
    s.airSideArea=this._expose(body,this.side,r,true);
    if(env.windage!==false){
      const head=Math.max(0,env.airCdFront??.55),tail=Math.max(0,env.airCdAft??.60);
      const beam=Math.max(0,env.airCdSide??.90);
      // CD_l = CD_lAF A_F/A_L. Without a positive lateral reference
      // or both silhouettes, bypass the oblique cross-force correction.
      const scale=beam*s.airSideArea;
      const ratio=scale>1e-12?s.airFrontArea/scale:0;
      const h=ratio>0 ? .5*delta*(1-head*ratio):0;
      const t=ratio>0 ? .5*delta*(1-tail*ratio):0;
      this._load(body,this.front,false,head,tail,beam,h,t);
      this._load(body,this.side,true,head,tail,beam,h,t);
    }
    this.tunnel?.apply(body,env,sea,this.rel,F,T);
    this.flight?.apply(body,env,sea,this.rel,F,T);
    body.foils?.air(body,env,sea,F,T);
    s.airForward=-F.dot(a);s.airSide=F.dot(r);
    s.airYaw=-T.y;s.airHeel=-T.dot(a);
    if(out){out.force.add(F);out.torque.add(T)}
    return s;
  }
}
