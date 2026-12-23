import {DataTexture,RedFormat,FloatType,Vector3,Vector4} from 'three';
import {getFFT} from './fft.js';

// Hull radiation in a local, Earth-fixed patch. State is free-surface
// displacement eta [m] and surface velocity potential phi [m²/s].
// Each nonzero Fourier mode obeys eta_t = D phi + q, phi_t = -g eta - p/rho.
// D = k tanh(kh) for a horizontal bed at depth h, tending to k offshore.
// q is the projected volume flux from the moving, wetted shell. The pressure
// footprint is a bounded empirical approximation to the running pressure head.
const g=9.80665;
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const plans=new Map();
function plan(N){
  if(plans.has(N))return plans.get(N);
  const {reversal,inverse}=getFFT(N);
  const cells=N*N,half=N/2,mask=N-1;
  // At 4096² a single index can require 24 bits. Keep only the 1D
  // permutations and build oscillator tables lazily in the solver thread.
  const p={N,cells,half,mask,reversal,inverse,shift:Math.log2(N)};
  if(N<=512)plans.set(N,p);
  return p;
}

function oscillators(grid){
  if(grid.K)return;
  const {N,half}=grid;
  // Reflection symmetry folds all four quadrants onto one. Coefficient
  // offsets (three scalars per radius) also exceed 16 bits on large grids.
  const offsets=new Int32Array(2*half*half+1).fill(-1),radii=[];
  const mode=new Uint32Array((half+1)**2),sponge=new Float32Array(half+1);
  for(let z=0,i=0;z<=half;z++){
    const u=clamp((z/half-.66)/.32,0,1);
    sponge[z]=u*u*(3-2*u);
    for(let x=0;x<=half;x++,i++){
      const radius2=x*x+z*z;
      if(offsets[radius2]<0){
        offsets[radius2]=3*radii.length;
        radii.push(2*Math.PI/N*Math.sqrt(radius2));
      }
      mode[i]=offsets[radius2];
    }
  }
  Object.assign(grid,{mode,sponge,K:Float32Array.from(radii)});
}

// All regridding is in metres. Integrate the overlap of cell footprints
// when coarsening or transferring pending flux. Outside the old patch the
// perturbation is zero. At a 2:1 reduction this is the original 1:2:1 filter.
function overlaps(from,to,step,offset){
  return Array.from({length:to},(_,i)=>{
    const centre=i*step+offset,a=centre-.5*step,b=centre+.5*step,weights=[];
    for(let j=Math.max(0,Math.floor(a+.5));j<from&&j<b+.5;j++)
      weights.push(j,(Math.min(b,j+.5)-Math.max(a,j-.5))/step);
    return weights;
  });
}
function resample(old,field,from,to,step,offsetX,offsetZ,X,Z,flux){
  if(step>1.0000001||flux){
    for(let z=0;z<to;z++)for(let j=0;j<Z[z].length;j+=2){
      const start=Z[z][j]*from,w=Z[z][j+1];
      for(let x=0;x<to;x++){
        const weights=X[x];let v=0;
        for(let k=0;k<weights.length;k+=2)v+=old[start+weights[k]]*weights[k+1];
        field[z*to+x]+=w*v;
      }
    }
    return;
  }
  for(let z=0;z<to;z++){
    const v=z*step+offsetZ,j=Math.floor(v);
    if(j<0||j>=from-1)continue;
    for(let x=0;x<to;x++){
      const u=x*step+offsetX,k=Math.floor(u);
      if(k>=0&&k<from-1)field[z*to+x]=interp(old,j*from+k,u-k,v-j,from);
    }
  }
}

// Translate a world-space field without wrapping it around the patch.
function shiftField({N,cells},field,dx,dz,empty=0){
  if(Math.abs(dx)>=N||Math.abs(dz)>=N){field.fill(empty);return}
  const start=Math.max(0,-dx),end=Math.min(N,N-dx);
  const first=dz<0?N-1:0, inc=dz<0?-1:1;
  for(let z=first;z>=0&&z<N;z+=inc){
    const row=z*N,src=(z+dz)*N;
    if(src<0||src>=cells){field.fill(empty,row,row+N);continue}
    field.copyWithin(row+start,src+start+dx,src+end+dx);
    if(dx<0)field.fill(empty,row,row+start);
    if(dx>0)field.fill(empty,row+end,row+N);
  }
}

// An FFT acts on the entire patch. Restrict its input and output to the
// connected water around the hull so an intervening beach cannot excite
// a separate lagoon. A grounded CG uses the closest remaining wet cell.
function connectedWater({N,cells,mask},bed,x,z){
  const {limit,wet,queue}=bed;
  wet.fill(0);
  let seed=z*N+x;
  if(!limit[seed]){
    let best=Infinity;
    for(let i=0;i<cells;i++){
      if(!limit[i])continue;
      const d=((i&mask)-x)**2+(Math.floor(i/N)-z)**2;
      if(d<best){best=d;seed=i}
    }
    if(best===Infinity)return wet;
  }
  // Mark a complete horizontal run on insertion. Each run contributes
  // two endpoints to the queue and is scanned at most once.
  let count=0;
  function run(i){
    let a=i,b=i;
    while((a&mask)&&limit[a-1])a--;
    while((b&mask)!==mask&&limit[b+1])b++;
    for(let j=a;j<=b;j++)wet[j]=limit[j];
    queue[count++]=a;queue[count++]=b;
  }
  run(seed);
  for(let j=0;j<count;j+=2){
    const a=queue[j],b=queue[j+1];
    if(a>=N)for(let i=a-N;i<=b-N;i++)if(limit[i]&&!wet[i])run(i);
    if(b<cells-N)for(let i=a+N;i<=b+N;i++)if(limit[i]&&!wet[i])run(i);
  }
  return wet;
}

export class HullWaves {
  constructor(size=256,spacing=0){
    this.enabled=true;
    this.forward=new Vector3();
    this.gauge={h:0,vx:0,vy:0,vz:0};
    this.rect=new Vector4();
    this.stats={crest:0,trough:0};
    this.setSize(size,spacing);
    this.reset();
  }

  // Preserve the original pressure footprint and dissipation independently
  // of grid width. A shortened patch must still enclose the running hull.
  cellSize(body,size=this.size,spacing=this.spacing){
    const ref=Math.max(body.length/30,body.beam/11,.015);
    return spacing?Math.max(spacing,2.4*Math.max(body.length,body.beam)/size):
      Math.max(size>256 ? .02 : 0,ref*128/size);
  }

  setSize(size,spacing=this.spacing??0,buffers){
    if(size===this.size&&spacing===this.spacing&&this.grid)return;
    if(!Number.isFinite(spacing)||spacing<0||(spacing>0&&spacing<.02)||spacing>.4)
      throw new RangeError('Grid spacing must be automatic or 0.02–0.40 m.');
    const next=plan(size),{N,cells}=next;
    const oldN=this.size,r=this.rect,oldDx=this.dx;
    const dx=this.body?this.cellSize(this.body,N,spacing):0;
    const x=dx?Math.round(r.x/dx)*dx:0,z=dx?Math.round(r.y/dx)*dx:0;
    const step=dx/oldDx;
    const ox=oldN/2-step*N/2+(x-r.x)/oldDx,oz=oldN/2-step*N/2+(z-r.y)/oldDx;
    const live=this.active||this.pending;
    const X=live&&overlaps(oldN,N,step,ox),Z=live&&overlaps(oldN,N,step,oz);
    // Stage all buffers before replacing the current trial.
    const fields={};
    for(const key of ['height','potential','vertical','east','south','rise','pressure']){
      const flux=key==='rise'||key==='pressure';
      fields[key]=buffers?.[key]??new Float32Array(cells);
      if(flux?this.pending:this.active)resample(this[key],fields[key],oldN,N,step,ox,oz,X,Z,flux);
    }
    this.cancelWork?.();
    this.cancelWork=null;
    Object.assign(this,fields);
    this.grid=next;this.size=N;this.spacing=spacing;
    this.dx=dx;this.inv=dx?1/dx:0;this.span=N*dx;
    r.set(x,z,this.active?dx:0,N);
    this.xMin=this.zMin=0;this.xMax=this.zMax=N-1;
    this.dt=0;this.bed=null;
    if(this.active){
      let hi=0,lo=0;
      for(let i=0;i<cells;i++){const h=this.height[i];hi=Math.max(hi,h);lo=Math.min(lo,h)}
      this.stats.crest=hi;this.stats.trough=lo;
    }
    this.blur=this.transform=this.scratch=this.rotation=this.beach=null;
    // A pressure deposit usually occupies only a fraction of a large patch.
    // Recompute its bounds after resizing so the first solve is local too.
    if(this.pending&&N>256){
      this.pending=false;
      for(let i=0;i<cells;i++){
        if(!(this.rise[i]||this.pressure[i]))continue;
        const x=i%N,z=Math.floor(i/N);
        if(!this.pending){
          this.xMin=this.xMax=x;this.zMin=this.zMax=z;this.pending=true;
        }else{
          this.xMin=Math.min(this.xMin,x);this.xMax=Math.max(this.xMax,x);
          this.zMin=Math.min(this.zMin,z);this.zMax=z;
        }
      }
    }
    // Keep references in the ocean shader, CSV export and gauge valid.
    if(this.map){
      this.map.dispose();
      this.map.image={data:this.height,width:N,height:N};
    }else this.map=new DataTexture(this.height,N,N,RedFormat,FloatType);
    this.map.needsUpdate=true;
  }

  reset(){
    this.cancelWork?.();this.cancelWork=null;
    this.rect.set(0,0,0,this.size);
    this.stats.crest=this.stats.trough=0;
    this.active=false;
    this.body=null;this.pending=false;this.bed=null;
    for(const a of [this.height,this.potential,this.vertical,this.east,this.south,this.rise,this.pressure])a.fill(0);
    this.map.needsUpdate=true;
  }
  setEnabled(on){
    if(this.enabled!==!!on){this.enabled=!!on;this.reset()}
  }
  dispose(){this.reset();this.map.dispose()}

  bindBody(body){
    this.body=body;
    this.dx=this.cellSize(body);
    this.sourceScale=Math.max(body.length/30,body.beam/11,.015);
    this.inv=1/this.dx;this.span=this.size*this.dx;
    this.maxH=Math.max(.31*this.sourceScale,Math.min(body.beam*.27,body.designDraft*1.14));
    this.maxV=Math.sqrt(g*this.maxH)*1.6;
    this.reach=Math.max(2*this.sourceScale,body.beam*.49);
    this.dt=0;
  }

  _setup(body,dt,depth=Infinity){
    const {N,cells}=this.grid;
    if(this.body!==body){
      this.reset();this.bindBody(body);
    }
    if(N>=1024&&!this.active&&!this.pending)return;
    oscillators(this.grid);
    const {sponge,K}=this.grid;
    if(!this.rotation){
      this.rotation=new Float32Array(3*K.length);
      this.beach=new Float32Array(sponge.length);
      this.transform=new Float32Array(2*cells);
      this.scratch=new Float32Array(2*cells);
      // The old transform is unused while smoothing pressure sources.
      this.blur=this.transform.subarray(0,cells);
    }
    // Reuse rotations while the representative depth changes by less than
    // one percent. The long-wave phase speed then differs by about 0.5%.
    if(this.dt===dt&&(depth===this.depth||Math.abs(depth-this.depth)<.01*depth))return;
    const timeScale=Math.sqrt(12/body.length);
    // For kh > 20 tanh rounds to one, so a change of bed depth alone
    // leaves these short-wave rotations exactly the same.
    const minDepth=this.dt===dt?Math.min(depth,this.depth):0;
    if(this.dt!==dt)for(let i=0;i<sponge.length;i++){
      this.beach[i]=sponge[i]===1?0:Math.exp(-dt*12*timeScale*sponge[i]);
    }
    this.dt=dt;this.depth=depth;
    for(let i=0;i<K.length;i++){
      const k=K[i]*this.inv;
      if(k*minDepth>20)continue;
      const D=depth===Infinity?k:k*Math.tanh(k*depth);
      const omega=Math.sqrt(g*D);
      // Dissipation depends on wavelength in metres. Refining the
      // lattice must not change the damping of the existing modes.
      const k0=k*this.sourceScale;
      const decay=Math.exp(-dt*timeScale*(.155+.12*k0**2+.064*k0**4));
      const b=D?decay*Math.sin(omega*dt)/omega:0;
      // Coefficients include the inverse-transform normalisation.
      this.rotation[3*i]=i?decay*Math.cos(omega*dt)/cells:0;
      this.rotation[3*i+1]=.5*(D+g)*b/cells;
      this.rotation[3*i+2]=.5*(D-g)*b/cells;
    }
  }

  // Shift by whole cells, never rotating the old wake with the new heading.
  // Clear the newly exposed strip instead of wrapping old waves around.
  _move(cx,cz){
    const dx=Math.round((cx-this.rect.x)*this.inv),dz=Math.round((cz-this.rect.y)*this.inv);
    if((dx||dz)&&(this.active||this.pending)){
      for(const field of [this.height,this.potential,this.rise,this.pressure])shiftField(this.grid,field,dx,dz);
      this.xMin-=dx;this.xMax-=dx;this.zMin-=dz;this.zMax-=dz;
    }
    this.rect.x=cx;this.rect.y=cz;
  }

  // Sample only newly exposed strips. Leave 65% of the still-water
  // column for incident waves. This is a local breaking limit, while
  // dispersion uses a single representative depth for the whole FFT.
  _limits(sea){
    const {N,half,cells}=this.grid;
    const {bankDepth,islands}=sea.conditions??{};
    const {x,y:z}=this.rect;
    const pos=this.body.pos;
    const sx=half+Math.round((pos.x-x)*this.inv),sz=half+Math.round((pos.z-z)*this.inv);
    const bed=this.bed??={limit:new Float32Array(cells),wet:new Float32Array(cells),queue:new Uint32Array(cells)};
    const {limit}=bed;
    const dx=Math.round((x-bed.x)*this.inv),dz=Math.round((z-bed.z)*this.inv);
    const refresh=bed.sea!==sea||bed.bankDepth!==bankDepth||bed.islands!==islands||
      bed.sample!==sea.bedHeight||Math.abs(dx)>=N||Math.abs(dz)>=N;
    if(refresh){
      bed.sea=sea;bed.bankDepth=bankDepth;bed.islands=islands;bed.sample=sea.bedHeight;
    }else if(dx||dz)shiftField(this.grid,limit,dx,dz);
    else if(bed.current[sz*N+sx]||(sx===bed.sx&&sz===bed.sz))return bed.current;
    bed.x=x;bed.z=z;
    bed.sx=sx;bed.sz=sz;
    const start=dx>0?N-dx:0,end=dx>0?N:-dx;
    for(let j=0;j<N;j++){
      const full=refresh||j+dz<0||j+dz>=N;
      const last=full?N:end;
      for(let i=full?0:start;i<last;i++){
        const h=-sea.bedHeight(x+(i-half)*this.dx,z+(j-half)*this.dx);
        limit[j*N+i]=clamp(.35*h,0,this.maxH);
      }
    }
    bed.current=limit.includes(0)?connectedWater(this.grid,bed,sx,sz):limit;
    return bed.current;
  }

  // Midpoint deposition and the binomial filter spread a small pressure
  // panel without making the source depend on which cell contains its centre.
  _splat(x,z,flux,head){
    const N=this.size;
    const ix=Math.floor(x),iz=Math.floor(z);
    if(ix<2||iz<2||ix>=N-3||iz>=N-3)return;
    const j=iz*N+ix,u=x-ix,v=z-iz;
    const a=(1-u)*(1-v),b=u*(1-v),c=(1-u)*v,d=u*v;
    const q=this.rise,p=this.pressure;
    q[j]+=a*flux;q[j+1]+=b*flux;q[j+N]+=c*flux;q[j+N+1]+=d*flux;
    p[j]+=a*head;p[j+1]+=b*head;p[j+N]+=c*head;p[j+N+1]+=d*head;
    if(!this.pending){
      this.xMin=ix;this.xMax=ix+1;this.zMin=iz;this.zMax=iz+1;
    }else{
      this.xMin=Math.min(this.xMin,ix);this.xMax=Math.max(this.xMax,ix+1);
      this.zMin=Math.min(this.zMin,iz);this.zMax=Math.max(this.zMax,iz+1);
    }
    this.pending=true;
  }

  // Long triangles on imported meshes need area quadrature. Bisect the
  // longest projected edge rather than concentrating a barge on two points.
  _spread(ax,az,bx,bz,cx,cz,q,p,depth){
    const ab=(ax-bx)**2+(az-bz)**2,bc=(bx-cx)**2+(bz-cz)**2,ca=(cx-ax)**2+(cz-az)**2;
    if(depth>=(this.size>256?16:10) || Math.max(ab,bc,ca)<2.7){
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
    const limit=body.stats.contactLimit??0,plane=body.stats.planing??0;
    if(front==null||front>=limit||!body.bowCount)return;
    const f=this.forward.set(0,0,-1).applyQuaternion(body.q);
    const horiz=Math.hypot(f.x,f.z);
    if(horiz<.45)return;
    const fx=f.x/horiz,fz=f.z/horiz,lines=body.waterline;
    const draft=Math.min(body.designDraft,.26*body.beam);
    const reach=Math.min(.29*body.length,1.08*body.beam,limit-front);
    if(!(draft>0&&reach>0))return;
    const step=this.inv,dx=this.sourceScale,half=this.grid.half;
    const tx=half-this.rect.x*step,tz=half-this.rect.y*step;
    for(let i=0;i<body.bowCount;i++){
      const e=body.bowContacts[i],j=e.offset;
      const speed=e.vx*fx+e.vz*fz;
      if(speed<1e-5||e.impact<1e-6||Math.min(e.az,e.bz)>=front+reach)continue;
      const ax=lines[j],az=lines[j+2],x=lines[j+3]-ax,z=lines[j+5]-az;
      const span=Math.abs(z*fx-x*fz),len=Math.hypot(x,z);
      if(span<1e-7)continue;
      const slices=Math.min(Math.max(128,this.size/2),Math.ceil(len*step*2));
      // Stagnation head from the velocity normal to the local waterline.
      // Bound the unresolved sheet by the immersed scale of the bow.
      const normal=speed*span/len;
      const head=normal*normal/(2*g);
      const incidence=Math.min(1,e.impact/Math.sqrt(g*draft)*1.95);
      const lift=.86*draft*head/(head+.43*draft)*incidence;
      const flow=lift*speed*span*step*step*dt/slices;
      // Displacing, the crest leads the bow. On plane, redirect the
      // sheet outboard and aft from the receding wet entry instead.
      const lead=(body.stats.bowLead??0)+dx*(1.35-1.85*plane)+.55*speed*dt;
      const back=dx*2.35;
      for(let k=0;k<slices;k++){
        const a=(k+.5)/slices,range=(e.az+a*(e.bz-e.az)-front)/reach;
        if(range>=1)continue;
        const q=flow*(1-range*range)**2;
        const side=Math.sign(e.ax+a*(e.bx-e.ax));
        const out=side*dx*(.56+.9*plane);
        const u=tx+(ax+a*x-fz*out)*step,v=tz+(az+a*z+fx*out)*step;
        const ahead=q*(1-.78*plane);
        this._splat(u+fx*lead*step,v+fz*lead*step,ahead,0);
        this._splat(u-fx*back*step,v-fz*back*step,-ahead,0);
        // A fraction of the displaced sheet continues outboard. Give it
        // a wider path as the bow opens, and return its flux inside the
        // shoulder. Leave these waves in the same Earth-fixed solver.
        const spread=side*body.beam*(.172+.54*range)*step;
        const sheet=q*(.93+.78*plane)*normal/(normal+Math.sqrt(g*draft)*.58);
        this._splat(u-fz*spread+fx*lead*step*.57,v+fx*spread+fz*lead*step*.57,sheet,0);
        this._splat(u-fz*spread*.48-fx*back*step*1.42,v+fx*spread*.48-fz*back*step*1.42,-sheet,0);
      }
    }
  }

  // Measure only the generated rise immediately outside the wet bow.
  // A larger crest in the old wake must not be reported as a bow wave.
  bowRise(body){
    const front=body.stats.forwardContactZ;
    if(!this.active||front==null||front>=(body.stats.contactLimit??0))return 0;
    const f=this.forward.set(0,0,-1).applyQuaternion(body.q);
    const horiz=Math.max(.45,Math.hypot(f.x,f.z));
    const factor=.25*this.sourceScale/horiz,lead=body.stats.bowLead??0;
    const samples=Math.ceil(lead/this.sourceScale);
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
        for(let l=0;l<=samples;l++){
          const d=Math.min(lead,l*this.sourceScale)/horiz;
          s.h=s.vx=s.vy=s.vz=0;
          high=Math.max(high,this.add(x+t*dx-f.z*out+f.x*d,z+t*dz+f.x*out+f.z*d,s).h);
        }
      }
    }
    return high;
  }

  // The binomial filter supplies a finite footprint for each source.
  // Three fine-grid passes give 0.245 m RMS spread for a 12 m hull,
  // against 0.283 m at 128². Only touch the source box and its halo.
  _smooth(field){
    const t=this.blur,N=this.size;
    // Approximate the same physical Gaussian at fine pitches with three
    // sliding box passes. Work per active cell is independent of radius.
    const width=this.sourceScale/this.dx;
    if(width>2.1){
      const radius=Math.min(N/8,Math.max(1,Math.round(.612372*width-.5)));
      const norm=1/(2*radius+1);
      for(let d=1;d<=3;d++){
        const left=Math.max(0,this.xMin-d*radius),right=Math.min(N-1,this.xMax+d*radius);
        const top=Math.max(0,this.zMin-d*radius),bottom=Math.min(N-1,this.zMax+d*radius);
        for(let j=top;j<=bottom;j++){
          const row=j*N;let sum=0;
          for(let k=Math.max(0,left-radius);k<Math.min(N,left+radius);k++)sum+=field[row+k];
          for(let k=left;k<=right;k++){
            if(k+radius<N)sum+=field[row+k+radius];
            t[row+k]=sum*norm;
            if(k>=radius)sum-=field[row+k-radius];
          }
        }
        // Keep the vertical running sums contiguous too.
        const sums=this.transform.subarray(N*N,N*N+N);sums.fill(0,left,right+1);
        for(let j=top;j<=Math.min(N-1,top+radius-1,bottom);j++)
          for(let k=left;k<=right;k++)sums[k]+=t[j*N+k];
        for(let j=top;j<=bottom;j++){
          for(let k=left;k<=right;k++){
            if(j+radius<=bottom)sums[k]+=t[(j+radius)*N+k];
            field[j*N+k]=sums[k]*norm;
            if(j-radius>=top)sums[k]-=t[(j-radius)*N+k];
          }
        }
      }
      return;
    }
    const passes=width>1.5?3:1;
    for(let d=1;d<=passes;d++){
      const left=Math.max(1,this.xMin-d),right=Math.min(N-2,this.xMax+d);
      const top=Math.max(1,this.zMin-d),bottom=Math.min(N-2,this.zMax+d);
      for(let j=top-1;j<=bottom+1;j++){
        const end=j*N+right;
        for(let i=j*N+left;i<=end;i++)t[i]=.25*(field[i-1]+field[i+1]+2*field[i]);
      }
      for(let j=top;j<=bottom;j++){
        const end=j*N+right;
        for(let i=j*N+left;i<=end;i++)field[i]=.25*(t[i-N]+t[i+N]+2*t[i]);
      }
    }
  }

  advance(dt,body,sea){
    if(!this.enabled || !(dt>0))return;
    if(this.completed){
      const result=this.completed;
      this.completed=null;
      result();
      return;
    }
    const {N,cells,half,reversal,shift:bits,mask,inverse}=this.grid;
    const depth=Number.isFinite(sea?.waveDepth)?Math.max(0,sea.waveDepth):Infinity;
    this._setup(body,dt,Math.max(depth,.01));
    const hasBed=depth!==Infinity&&typeof sea.bedHeight==='function';
    if(!hasBed)this.bed=null;
    const r=this.rect,v=body.v;
    const speed2=v.x*v.x+v.z*v.z;
    const shift=Math.min(.58*body.length/Math.sqrt(speed2+.125*g*body.length),
      Math.max(0,.33*this.span-.5*body.length)/Math.sqrt(speed2+1e-12));
    this._move(Math.round((body.pos.x-v.x*shift)*this.inv)*this.dx,
               Math.round((body.pos.z-v.z*shift)*this.inv)*this.dx);
    // Sources computed in the next panel pass act over the next interval.
    this.x0=half+(body.pos.x+v.x*dt*1.5-r.x)*this.inv;
    this.z0=half+(body.pos.z+v.z*dt*1.5-r.y)*this.inv;
    if(!this.pending&&!this.active)return;
    const {mode}=this.grid;
    const eta=this.height,phi=this.potential,q=this.rise,p=this.pressure;
    const a=this.transform,b=this.scratch,m=this.rotation;
    const limit=hasBed?this._limits(sea):null;
    const maxH=limit?this.maxH:Math.min(this.maxH,.35*depth);
    // Clip dry sources both before and after the deposition filter.
    if(limit&&this.pending)for(let i=0;i<cells;i++)if(!limit[i])q[i]=p[i]=0;
    if(this.pending){this._smooth(q);this._smooth(p)}
    const strength=dt*this.maxV;
    for(let i=0;i<cells;i++){
      const j=2*(reversal[i&mask]+N*reversal[i>>bits]);
      if(limit&&!limit[i]){a[j]=a[j+1]=0;continue}
      q[i]=clamp(q[i],-strength,strength);
      const head=dt*g*(limit?limit[i]:maxH);
      p[i]=clamp(p[i],-head,head);
      a[j]=eta[i]+.5*q[i];
      a[j+1]=phi[i]-.5*p[i];
    }
    // A real/imaginary pair packs eta and phi. The counter-propagating
    // Fourier coefficient separates them. Rotate each gravity oscillator
    // exactly, reversing frequency indices for the second positive FFT.
    inverse(a);
    // Visit each pair together. The two coefficients have the same
    // radius, so both rotations can share the three oscillator values.
    for(let z=0;z<=half;z++){
      const v=(-z)&mask,src=2*z*N,opp=2*v*N;
      const dst=2*N*reversal[v],back=2*N*reversal[z];
      const row=z*(half+1),last=z===v?half:N-1;
      for(let x=0;x<=last;x++){
        const u=(-x)&mask,i=src+2*x,k=opp+2*u;
        const j=dst+2*reversal[u],l=back+2*reversal[x];
        const ar=a[i],ai=a[i+1],br=a[k],bi=a[k+1];
        const j0=mode[row+Math.min(x,N-x)],co=m[j0],s=m[j0+1],t=m[j0+2];
        b[j]=co*ar+s*ai+t*bi;
        b[j+1]=co*ai-s*ar+t*br;
        b[l]=co*br+s*bi+t*ai;
        b[l+1]=co*bi-s*br+t*ar;
      }
    }
    inverse(b);
    let hi=0,lo=0,energy=0;
    const maxV=this.maxV,invDt=1/dt;
    for(let i=0;i<cells;i++){
      const damping=this.beach[Math.max(Math.abs((i&mask)-half),Math.abs((i>>bits)-half))];
      const ceiling=limit?limit[i]:maxH;
      if(!ceiling){eta[i]=phi[i]=this.vertical[i]=0;continue}
      const h=clamp(b[2*i]+.5*q[i],-ceiling,ceiling)*damping;
      // q represents the volume occupied by the hull, not incident
      // vertical fluid velocity. Return only the potential-flow part.
      const w=(b[2*i]-.5*q[i]-eta[i])*invDt;
      this.vertical[i]=clamp(w,-maxV,maxV)*damping;
      eta[i]=h;
      phi[i]=(b[2*i+1]-.5*p[i])*damping;
      energy+=phi[i]*phi[i];
      hi=Math.max(hi,eta[i]);lo=Math.min(lo,eta[i]);
    }
    const factor=.5*this.inv,east=this.east,south=this.south;
    // Only a disconnected wet mask can contain dry cells. Avoid six
    // redundant neighbour reads on an entirely submerged patch.
    const dry=limit&&limit===this.bed.wet;
    for(let i=N;i<cells-N;i++){
      east[i]=dry&&!(limit[i]&&limit[i-1]&&limit[i+1])?0:clamp((phi[i+1]-phi[i-1])*factor,-maxV,maxV);
      south[i]=dry&&!(limit[i]&&limit[i-N]&&limit[i+N])?0:clamp((phi[i+N]-phi[i-N])*factor,-maxV,maxV);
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
  add(x,z,out,weight=1){
    if(!this.active)return out;
    const {N,half}=this.grid;
    const u=(x-this.rect.x)*this.inv+half,v=(z-this.rect.y)*this.inv+half;
    if(u<0||v<0||u>=N-1||v>=N-1)return out;
    const ix=u|0,iz=v|0,i=iz*N+ix;
    const a=u-ix,b=v-iz;
    out.h+=weight*interp(this.height,i,a,b,N);
    out.vx+=weight*interp(this.east,i,a,b,N);
    out.vy+=weight*interp(this.vertical,i,a,b,N);
    out.vz+=weight*interp(this.south,i,a,b,N);
    return out;
  }
  // The same for the first n columns of a WaterPoints.
  addMany(p,n,weight=1){
    if(!this.active)return;
    const {N,half}=this.grid,{height,east,vertical,south,inv}=this,{x:cx,y:cz}=this.rect;
    for(let k=0;k<n;k++){
      const u=(p.x[k]-cx)*inv+half,v=(p.z[k]-cz)*inv+half;
      if(!(u>=0&&v>=0&&u<N-1&&v<N-1))continue;
      const ix=u|0,iz=v|0,i=iz*N+ix,a=u-ix,b=v-iz;
      p.h[k]+=weight*interp(height,i,a,b,N);
      p.vx[k]+=weight*interp(east,i,a,b,N);
      p.vy[k]+=weight*interp(vertical,i,a,b,N);
      p.vz[k]+=weight*interp(south,i,a,b,N);
    }
  }
}
function interp(f,i,a,b,N){
  return (1-b)*(f[i]*(1-a)+f[i+1]*a)+b*(f[i+N]*(1-a)+f[i+N+1]*a);
}
