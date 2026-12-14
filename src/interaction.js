import {DataTexture,RedFormat,FloatType,Vector3,Vector4} from 'three';
import {inverse,reversal} from './spectral.js';

// Hull radiation in a local, Earth-fixed patch. State is free-surface
// displacement eta [m] and surface velocity potential phi [m²/s].
// Each nonzero Fourier mode obeys eta_t = k phi + q, phi_t = -g eta - p/rho.
// q is the projected volume flux from the moving, wetted shell. The pressure
// footprint is a bounded empirical approximation to the running pressure head.
const N=reversal.length, cells=N*N, half=N/2, mask=N-1, g=9.80665;
const rev=new Uint16Array(cells),negative=new Uint16Array(cells);
const K=new Float32Array(cells),sponge=new Float32Array(cells);
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
for(let z=0,i=0;z<N;z++)for(let x=0;x<N;x++,i++){
  rev[i]=2*(reversal[x]+N*reversal[z]);
  negative[i]=(-x&mask)+N*(-z&mask);
  K[i]=2*Math.PI/N*Math.hypot(Math.min(x,N-x),Math.min(z,N-z));
  const edge=Math.max(Math.abs(x-half),Math.abs(z-half))/half;
  const u=clamp((edge-.66)/.32,0,1);
  sponge[i]=u*u*(3-2*u);
}
const zeros=()=>new Float32Array(cells);

export class HullWaves {
  constructor(){
    this.enabled=true;
    this.height=zeros();this.potential=zeros();this.vertical=zeros();
    this.east=zeros();this.south=zeros();
    this.rise=zeros();this.pressure=zeros();this.blur=zeros();
    this.transform=new Float32Array(cells*2);
    this.scratch=new Float32Array(cells*2);
    this.rotation=new Float32Array(cells*3);
    this.beach=zeros();
    this.map=new DataTexture(this.height,N,N,RedFormat,FloatType);
    this.forward=new Vector3();
    this.gauge={h:0,vx:0,vy:0,vz:0};
    this.rect=new Vector4(0,0,0,N);
    this.stats={crest:0,trough:0};
    this.reset();
  }

  reset(){
    this.rect.set(0,0,0,N);
    this.stats.crest=this.stats.trough=0;
    this.active=false;
    this.body=null;this.pending=false;
    for(const a of [this.height,this.potential,this.vertical,this.east,this.south,this.rise,this.pressure])a.fill(0);
    this.map.needsUpdate=true;
  }
  setEnabled(on){
    if(this.enabled!==!!on){this.enabled=!!on;this.reset()}
  }
  dispose(){this.reset();this.map.dispose()}

  _setup(body,dt){
    if(this.body!==body){
      this.reset();this.body=body;
      this.dx=Math.max(body.length/30,body.beam/11,.015);
      this.inv=1/this.dx;this.span=N*this.dx;
      this.maxH=Math.max(.31*this.dx,Math.min(body.beam*.27,body.designDraft*1.14));
      this.maxV=Math.sqrt(g*this.maxH)*1.6;
      this.reach=Math.max(2*this.dx,body.beam*.49);
      this.dt=0;
    }
    if(this.dt===dt)return;
    const timeScale=Math.sqrt(12/body.length);
    this.dt=dt;
    for(let i=0;i<cells;i++){
      const k=K[i]*this.inv,omega=Math.sqrt(g*k);
      const decay=Math.exp(-dt*timeScale*(.155+.12*K[i]**2+.064*K[i]**4));
      const b=k?decay*Math.sin(omega*dt)/omega:0;
      // Coefficients include the inverse-transform normalisation.
      this.rotation[3*i]=i?decay*Math.cos(omega*dt)/cells:0;
      this.rotation[3*i+1]=.5*(k+g)*b/cells;
      this.rotation[3*i+2]=.5*(k-g)*b/cells;
      this.beach[i]=sponge[i]===1?0:Math.exp(-dt*12*timeScale*sponge[i]);
    }
  }

  // Shift by whole cells, never rotating the old wake with the new heading.
  // Clear the newly exposed strip instead of wrapping old waves around.
  _move(cx,cz){
    const dx=Math.round((cx-this.rect.x)*this.inv),dz=Math.round((cz-this.rect.y)*this.inv);
    if((dx||dz)&&(this.active||this.pending)){
      for(const field of [this.height,this.potential,this.rise,this.pressure]){
        if(Math.abs(dx)>=N||Math.abs(dz)>=N){field.fill(0);continue}
        const start=Math.max(0,-dx),end=Math.min(N,N-dx);
        const first=dz<0?N-1:0, inc=dz<0?-1:1;
        for(let z=first;z>=0&&z<N;z+=inc){
          const row=z*N,src=(z+dz)*N;
          if(src<0||src>=cells){field.fill(0,row,row+N);continue}
          field.copyWithin(row+start,src+start+dx,src+end+dx);
          if(dx<0)field.fill(0,row,row+start);
          if(dx>0)field.fill(0,row+end,row+N);
        }
      }
    }
    this.rect.x=cx;this.rect.y=cz;
  }

  // Midpoint deposition and the binomial filter spread a small pressure
  // panel without making the source depend on which cell contains its centre.
  _splat(x,z,flux,head){
    const ix=Math.floor(x),iz=Math.floor(z);
    if(ix<2||iz<2||ix>=N-3||iz>=N-3)return;
    const j=iz*N+ix,u=x-ix,v=z-iz;
    const a=(1-u)*(1-v),b=u*(1-v),c=(1-u)*v,d=u*v;
    const q=this.rise,p=this.pressure;
    q[j]+=a*flux;q[j+1]+=b*flux;q[j+N]+=c*flux;q[j+N+1]+=d*flux;
    p[j]+=a*head;p[j+1]+=b*head;p[j+N]+=c*head;p[j+N+1]+=d*head;
    this.pending=true;
  }

  // Long triangles on imported meshes need area quadrature. Bisect the
  // longest projected edge rather than concentrating a barge on two points.
  _spread(ax,az,bx,bz,cx,cz,q,p,depth){
    const ab=(ax-bx)**2+(az-bz)**2,bc=(bx-cx)**2+(bz-cz)**2,ca=(cx-ax)**2+(cz-az)**2;
    if(depth>=10 || Math.max(ab,bc,ca)<2.7){
      this._splat((ax+bx+cx)/3,(az+bz+cz)/3,q,p);return;
    }
    if(bc>ab&&bc>=ca){const x=ax,z=az;ax=bx;az=bz;bx=cx;bz=cz;cx=x;cz=z}
    else if(ca>ab){const x=bx,z=bz;bx=cx;bz=cz;cx=x;cz=z}
    const mx=(ax+bx)*.5,mz=(az+bz)*.5;
    this._spread(ax,az,mx,mz,cx,cz,q*.5,p*.5,depth+1);
    this._spread(mx,mz,bx,bz,cx,cz,q*.5,p*.5,depth+1);
  }

  // Called once per clipped, wet pressure triangle. Positions are relative
  // to the CG, velocities already include rotation and local water motion.
  panel(a,b,c,area,n,vn,vx,vz,depth,dt){
    const speed2=vx*vx+vz*vz;
    if(Math.abs(vn)<1e-6&&speed2<1e-9)return;
    const fr2=speed2/(g*this.body.length);
    const influence=1/(1+(depth/this.reach)**2);
    const k=area*this.inv*this.inv*dt*influence;
    const q=.55*vn*k;
    const pressure=-g*depth*n.y*(1.15*fr2/(.5+fr2))*k;
    const u=this.inv;
    this._spread(this.x0+u*a.x,this.z0+u*a.z,this.x0+u*b.x,this.z0+u*b.z,
      this.x0+u*c.x,this.z0+u*c.z,q,pressure,0);
  }

  // The linear submerged-panel source underestimates run-up at a fast
  // moving intersection. Redistribute water from just abaft that contact
  // to the front of each advancing edge. Each pair has zero net flux.
  // Integrate over transverse breadth, so splitting a face adds no water.
  bow(body,dt){
    const front=body.stats.forwardContactZ;
    if(front===null||front>=0||!body.bowCount)return;
    const f=this.forward.set(0,0,-1).applyQuaternion(body.q);
    const horiz=Math.hypot(f.x,f.z);
    if(horiz<.45)return;
    const fx=f.x/horiz,fz=f.z/horiz,lines=body.waterline;
    const draft=Math.min(body.designDraft,.26*body.beam);
    const reach=Math.min(.29*body.length,1.08*body.beam,-front);
    if(!(draft>0&&reach>0))return;
    const step=this.inv,dx=this.dx;
    const tx=half-this.rect.x*step,tz=half-this.rect.y*step;
    for(let i=0;i<body.bowCount;i++){
      const e=body.bowContacts[i],j=e.offset;
      const speed=e.vx*fx+e.vz*fz;
      if(speed<1e-5||e.impact<1e-6||Math.min(e.az,e.bz)>=front+reach)continue;
      const ax=lines[j],az=lines[j+2],x=lines[j+3]-ax,z=lines[j+5]-az;
      const span=Math.abs(z*fx-x*fz),len=Math.hypot(x,z);
      if(span<1e-7)continue;
      const slices=Math.min(128,Math.ceil(len*step*2));
      // Stagnation head from the velocity normal to the local waterline.
      // Bound the unresolved sheet by the immersed scale of the bow.
      const normal=speed*span/len;
      const head=normal*normal/(2*g);
      const incidence=Math.min(1,e.impact/Math.sqrt(g*draft)*1.95);
      const lift=.86*draft*head/(head+.43*draft)*incidence;
      const flow=lift*speed*span*step*step*dt/slices;
      const lead=dx*1.35+.55*speed*dt;
      const back=dx*2.35;
      for(let k=0;k<slices;k++){
        const a=(k+.5)/slices,range=(e.az+a*(e.bz-e.az)-front)/reach;
        if(range>=1)continue;
        const q=flow*(1-range*range)**2;
        const side=Math.sign(e.ax+a*(e.bx-e.ax));
        const out=side*dx*.56;
        const u=tx+(ax+a*x-fz*out)*step,v=tz+(az+a*z+fx*out)*step;
        this._splat(u+fx*lead*step,v+fz*lead*step,q,0);
        this._splat(u-fx*back*step,v-fz*back*step,-q,0);
        // A fraction of the displaced sheet continues outboard. Give it
        // a wider path as the bow opens, and return its flux inside the
        // shoulder. Leave these waves in the same Earth-fixed solver.
        const spread=side*body.beam*(.172+.54*range)*step;
        const sheet=q*.93*normal/(normal+Math.sqrt(g*draft)*.58);
        this._splat(u-fz*spread+fx*lead*step*.57,v+fx*spread+fz*lead*step*.57,sheet,0);
        this._splat(u-fz*spread*.48-fx*back*step*1.42,v+fx*spread*.48-fz*back*step*1.42,-sheet,0);
      }
    }
  }

  // Measure only the generated rise immediately outside the wet bow.
  // A larger crest in the old wake must not be reported as a bow wave.
  bowRise(body){
    const front=body.stats.forwardContactZ;
    if(!this.active||front==null||front>=0)return 0;
    const f=this.forward.set(0,0,-1).applyQuaternion(body.q);
    const factor=.25*this.dx/Math.max(.45,Math.hypot(f.x,f.z));
    const edge=front+.12*body.length,line=body.waterline,s=this.gauge;
    let high=0;
    for(let i=0;i<body.bowCount;i++){
      const e=body.bowContacts[i],j=e.offset;
      if(Math.min(e.az,e.bz)>edge)continue;
      const x=line[j],z=line[j+2],dx=line[j+3]-x,dz=line[j+5]-z;
      const count=Math.max(1,Math.min(128,Math.ceil(Math.hypot(dx,dz)*this.inv*2)));
      for(let k=0;k<=count;k++){
        const t=k/count;
        if(e.az+t*(e.bz-e.az)>edge)continue;
        const out=Math.sign(e.ax+t*(e.bx-e.ax))*factor;
        s.h=s.vx=s.vy=s.vz=0;
        high=Math.max(high,this.add(x+t*dx-f.z*out,z+t*dz+f.x*out,s).h);
      }
    }
    return high;
  }

  _smooth(field){
    const t=this.blur;
    for(let i=N;i<cells-N;i++)t[i]=.25*(field[i-1]+field[i+1]+2*field[i]);
    for(let i=N;i<cells-N;i++)field[i]=.25*(t[i-N]+t[i+N]+2*t[i]);
  }

  advance(dt,body){
    if(!this.enabled || !(dt>0))return;
    this._setup(body,dt);
    const r=this.rect,v=body.v;
    const shift=.58*body.length/Math.sqrt(v.x*v.x+v.z*v.z+.125*g*body.length);
    this._move(Math.round((body.pos.x-v.x*shift)*this.inv)*this.dx,
               Math.round((body.pos.z-v.z*shift)*this.inv)*this.dx);
    // Sources computed in the next panel pass act over the next interval.
    this.x0=half+(body.pos.x+v.x*dt*1.5-r.x)*this.inv;
    this.z0=half+(body.pos.z+v.z*dt*1.5-r.y)*this.inv;
    if(!this.pending&&!this.active)return;
    const eta=this.height,phi=this.potential,q=this.rise,p=this.pressure;
    const a=this.transform,b=this.scratch,m=this.rotation;
    if(this.pending){this._smooth(q);this._smooth(p)}
    const strength=dt*this.maxV;
    for(let i=0;i<cells;i++){
      const j=rev[i];
      q[i]=clamp(q[i],-strength,strength);
      p[i]=clamp(p[i],-dt*g*this.maxH,dt*g*this.maxH);
      a[j]=eta[i]+.5*q[i];
      a[j+1]=phi[i]-.5*p[i];
    }
    // A real/imaginary pair packs eta and phi. The counter-propagating
    // Fourier coefficient separates them. Rotate each gravity oscillator
    // exactly, reversing frequency indices for the second positive FFT.
    inverse(a);
    for(let i=0;i<cells;i++){
      const k=negative[i],j=rev[k];
      const ar=a[i*2],ai=a[i*2+1];
      const co=m[3*i],s=m[3*i+1],t=m[3*i+2];
      b[j]=co*ar+s*ai+t*a[k*2+1];
      b[j+1]=co*ai-s*ar+t*a[k*2];
    }
    inverse(b);
    let hi=0,lo=0,energy=0;
    const maxH=this.maxH,maxV=this.maxV,invDt=1/dt;
    for(let i=0;i<cells;i++){
      const damping=this.beach[i];
      const h=clamp(b[2*i]+.5*q[i],-maxH,maxH)*damping;
      // q represents the volume occupied by the hull, not incident
      // vertical fluid velocity. Return only the potential-flow part.
      const w=(b[2*i]-.5*q[i]-eta[i])*invDt;
      this.vertical[i]=clamp(w,-maxV,maxV)*damping;
      eta[i]=h;
      phi[i]=(b[2*i+1]-.5*p[i])*damping;
      energy+=phi[i]*phi[i];
      hi=Math.max(hi,eta[i]);lo=Math.min(lo,eta[i]);
    }
    const factor=.5*this.inv;
    for(let i=N;i<cells-N;i++){
      this.east[i]=clamp((phi[i+1]-phi[i-1])*factor,-maxV,maxV);
      this.south[i]=clamp((phi[i+N]-phi[i-N])*factor,-maxV,maxV);
    }
    this.pending=false;
    q.fill(0);p.fill(0);
    this.active=true;
    if(hi-lo<1.e-6&&energy<1.e-8){
      this.active=false;
      eta.fill(0);phi.fill(0);r.z=0;
      this.stats.crest=this.stats.trough=0;
      return;
    }
    this.stats.crest=hi;this.stats.trough=lo;
    r.z=this.dx;
    this.map.needsUpdate=true;
  }
  add(x,z,out){
    if(!this.active)return out;
    const u=(x-this.rect.x)*this.inv+half,v=(z-this.rect.y)*this.inv+half;
    if(u<0||v<0||u>=N-1||v>=N-1)return out;
    const ix=u|0,iz=v|0,i=iz*N+ix;
    const a=u-ix,b=v-iz;
    out.h+=interp(this.height,i,a,b);
    out.vx+=interp(this.east,i,a,b);
    out.vy+=interp(this.vertical,i,a,b);
    out.vz+=interp(this.south,i,a,b);
    return out;
  }
}
function interp(f,i,a,b){
  return (1-b)*(f[i]*(1-a)+f[i+1]*a)+b*(f[i+N]*(1-a)+f[i+N+1]*a);
}
