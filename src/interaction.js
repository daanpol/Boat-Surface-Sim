import {DataTexture,RedFormat,FloatType,Vector3,Vector4} from 'three';
import {getFFT} from './fft.js';
import {WakeKernel,gravity as g} from './wake-kernel.js';

// Hull radiation in a local, Earth-fixed patch. State is free-surface
// displacement eta [m] and surface velocity potential phi [m²/s].
// Each nonzero Fourier mode obeys eta_t = D phi + q, phi_t = -g eta - p/rho.
// D = k tanh(kh) for a horizontal bed at depth h, tending to k offshore.
// q is the projected volume flux from the moving, wetted shell. The pressure
// footprint is a bounded empirical approximation to the running pressure head.
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
function plan(N){
  getFFT(N); // rejects sizes that are no power of two
  return {N,cells:N*N,half:N/2,mask:N-1};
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

// Translate a world-space field without wrapping it around the patch. One
// move serves all rows. Cells that crossed an edge land in the next row and
// are cleared with the newly exposed strips.
function shiftField({N,cells},field,dx,dz){
  if(Math.abs(dx)>=N||Math.abs(dz)>=N){field.fill(0);return}
  const from=dz*N+dx;
  field.copyWithin(Math.max(0,-from),Math.max(0,from),Math.min(cells,cells+from));
  if(dz)field.fill(0,dz>0?cells-dz*N:0,dz>0?cells:-dz*N);
  if(dx)for(let row=0;row<cells;row+=N)field.fill(0,row+(dx>0?N-dx:0),row+(dx>0?N:-dx));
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
    this.version=0; // counts every change of the fields
    this.forward=new Vector3();
    this.gauge={h:0,vx:0,vy:0,vz:0};
    this.rect=new Vector4();
    this.stats={crest:0,trough:0};
    this._drop=new Float64Array(4);
    this._stack=new Float64Array(9*18);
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
    this.cancelWork();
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
    this.blur=this.kernel=null;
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

  // Results that a worker still computes for the present fields are void.
  cancelWork(){this.version++;this.completed=null}

  reset(){
    this.cancelWork();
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
  dispose(){
    this.reset();this.map.dispose();
    this.work?.worker.terminate();this.work=null;
  }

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

  // Reuse the wave rotations while the representative depth changes by less
  // than one percent. The long-wave phase speed then differs by about 0.5%.
  // Which depth is in use belongs to the state of the trial, not to the
  // tables, because either thread can compute the next step.
  _setup(body,dt,depth=Infinity){
    if(this.body!==body){
      this.reset();this.bindBody(body);
    }
    if(this.dt===dt&&(depth===this.depth||Math.abs(depth-this.depth)<.01*depth))return;
    this.dt=dt;this.depth=depth;
  }
  // The solver with the tables for this hull and depth, built on first need.
  _solver(){
    const kernel=this.kernel??=new WakeKernel(this.size);
    kernel.tune(this.dt,this.depth,this.dx,this.sourceScale,this.body.length);
    return kernel;
  }
  get rotation(){return this._solver().rotation}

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
    // Count in whole cells of the world. A cell then has the same bed to the
    // last bit, whichever way the patch came there.
    const west=Math.round(x*this.inv)-half,north=Math.round(z*this.inv)-half;
    const start=dx>0?N-dx:0,end=dx>0?N:-dx;
    for(let j=0;j<N;j++){
      const full=refresh||j+dz<0||j+dz>=N;
      const last=full?N:end;
      for(let i=full?0:start;i<last;i++){
        const h=-sea.bedHeight((west+i)*this.dx,(north+j)*this.dx);
        limit[j*N+i]=clamp(.35*h,0,this.maxH);
      }
    }
    bed.current=limit.includes(0)?connectedWater(this.grid,bed,sx,sz):limit;
    return bed.current;
  }

  // Midpoint deposition and the binomial filter spread a small pressure
  // panel without making the source depend on which cell contains its centre.
  _splat(x,z,flux,head){
    const drop=this._drop;
    drop[0]=x;drop[1]=z;drop[2]=flux;drop[3]=head;
    this._deposit();
  }
  // The same for the four numbers in _drop. Thousands of drops per step would
  // each leave four boxed numbers behind as arguments.
  _deposit(){
    const N=this.size,drop=this._drop,x=drop[0],z=drop[1],flux=drop[2],head=drop[3];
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
  // The triangles wait on a stack, nine numbers each: three corners, flux,
  // head and the number of cuts so far. The caller puts down the first one.
  _spread(){
    const T=this._stack,drop=this._drop,deepest=this.size>256?16:10;
    let top=9;
    while(top){
      top-=9;
      let ax=T[top],az=T[top+1],bx=T[top+2],bz=T[top+3],cx=T[top+4],cz=T[top+5];
      const q=T[top+6],p=T[top+7],depth=T[top+8];
      const ab=(ax-bx)**2+(az-bz)**2,bc=(bx-cx)**2+(bz-cz)**2,ca=(cx-ax)**2+(cz-az)**2;
      if(depth>=deepest||Math.max(ab,bc,ca)<2.7){
        drop[0]=(ax+bx+cx)/3;drop[1]=(az+bz+cz)/3;drop[2]=q;drop[3]=p;
        this._deposit();
        continue;
      }
      if(bc>ab&&bc>=ca){const x=ax,z=az;ax=bx;az=bz;bx=cx;bz=cz;cx=x;cz=z}
      else if(ca>ab){const x=bx,z=bz;bx=cx;bz=cz;cx=x;cz=z}
      const mx=(ax+bx)*.5,mz=(az+bz)*.5;
      // The first half goes on top.
      T[top]=mx;T[top+1]=mz;T[top+2]=bx;T[top+3]=bz;
      T[top+9]=ax;T[top+10]=az;T[top+11]=mx;T[top+12]=mz;
      for(let half=0;half<2;half++,top+=9){
        T[top+4]=cx;T[top+5]=cz;T[top+6]=q*.5;T[top+7]=p*.5;T[top+8]=depth+1;
      }
    }
  }

  // Called once per clipped, wet pressure triangle with the columns of the
  // corner offsets from the CG and seven numbers: area, upward normal, speed
  // along the normal, horizontal velocity, mean depth and time. Velocities
  // already include rotation and local water motion.
  panel(x,z,a,b,c,push){
    const area=push[0],ny=push[1],vn=push[2],vx=push[3],vz=push[4],depth=push[5],dt=push[6];
    const speed2=vx*vx+vz*vz;
    if(Math.abs(vn)<1e-6&&speed2<1e-9)return;
    const fr2=speed2/(g*this.body.length);
    const influence=1/(1+(depth/this.reach)**2);
    const k=area*this.inv*this.inv*dt*influence;
    const q=.55*vn*k;
    const pressure=-g*depth*ny*(1.15*fr2/(.5+fr2))*k;
    const u=this.inv,T=this._stack;
    T[0]=this.x0+u*x[a];T[1]=this.z0+u*z[a];T[2]=this.x0+u*x[b];T[3]=this.z0+u*z[b];
    T[4]=this.x0+u*x[c];T[5]=this.z0+u*z[c];T[6]=q;T[7]=pressure;T[8]=0;
    this._spread();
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
    const step=this.inv,dx=this.sourceScale,half=this.grid.half,drop=this._drop;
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
        drop[0]=u+fx*lead*step;drop[1]=v+fz*lead*step;drop[2]=ahead;drop[3]=0;
        this._deposit();
        drop[0]=u-fx*back*step;drop[1]=v-fz*back*step;drop[2]=-ahead;
        this._deposit();
        // A fraction of the displaced sheet continues outboard. Give it
        // a wider path as the bow opens, and return its flux inside the
        // shoulder. Leave these waves in the same Earth-fixed solver.
        const spread=side*body.beam*(.172+.54*range)*step;
        const sheet=q*(.93+.78*plane)*normal/(normal+Math.sqrt(g*draft)*.58);
        drop[0]=u-fz*spread+fx*lead*step*.57;drop[1]=v+fx*spread+fz*lead*step*.57;drop[2]=sheet;
        this._deposit();
        drop[0]=u-fz*spread*.48-fx*back*step*1.42;drop[1]=v+fx*spread*.48-fz*back*step*1.42;drop[2]=-sheet;
        this._deposit();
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
  // Returns the width of the halo in cells.
  _smooth(field){
    const N=this.size,t=this.blur??=new Float32Array(N*N+N);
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
        const sums=t.subarray(N*N);sums.fill(0,left,right+1);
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
      return 3*radius;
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
    return passes;
  }

  advance(dt,body,sea){
    if(!this.enabled || !(dt>0))return;
    this.version++;
    if(this.completed){
      const result=this.completed;
      this.completed=null;
      result();
      return;
    }
    const {N,cells,half}=this.grid;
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
    const {height:eta,potential:phi,rise:q,pressure:p}=this;
    const limit=hasBed?this._limits(sea):null;
    const kernel=this._solver();
    kernel.height.set(eta);kernel.potential.set(phi);
    kernel.rise.fill(0);kernel.pressure.fill(0);
    if(limit)kernel.limit.set(limit);
    if(this.pending){
      // Clip dry sources both before and after the deposition filter.
      if(limit)for(let i=0;i<cells;i++)if(!limit[i])q[i]=p[i]=0;
      const halo=Math.max(this._smooth(q),this._smooth(p));
      const from=N*clamp(this.zMin-halo,0,N),to=N*clamp(this.zMax+halo+1,0,N);
      kernel.rise.set(q.subarray(from,to),from);kernel.pressure.set(p.subarray(from,to),from);
      q.fill(0,from,to);p.fill(0,from,to);
      this.pending=false;
    }
    const {crest,trough,energy}=kernel.step({speed:this.maxV,
      ceiling:limit?this.maxH:Math.min(this.maxH,.35*depth),
      // Only a disconnected wet mask can contain dry cells. Avoid six
      // redundant neighbour reads on an entirely submerged patch.
      bed:!!limit,dry:!!limit&&limit===this.bed.wet});
    eta.set(kernel.height);phi.set(kernel.potential);
    this.vertical.set(kernel.vertical);this.east.set(kernel.east);this.south.set(kernel.south);
    this.active=true;
    if(crest-trough<1.e-6&&energy<1.e-8){
      this.active=false;
      eta.fill(0);phi.fill(0);r.z=0;
      this.stats.crest=this.stats.trough=0;
      return;
    }
    this.stats.crest=crest;this.stats.trough=trough;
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
