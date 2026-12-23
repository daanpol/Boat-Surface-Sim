import {Data3DTexture,LinearFilter,MathUtils,RedFormat,Vector3} from 'three';

// Cell centres at (i + .5) / resolution. Each R8 texel represents
// extinction, 0 to 8 per metre. The renderer integrates it along the ray.
const grids=[[40,18,40],[56,26,56],[72,30,72]];
const maxRadius=6;

// Compact, separable kernel. Normalising on the actual grid preserves the
// optical area of a parcel, including parcels smaller than a voxel.
function weights(w,offset,centre,radius,n){
  const r=Math.min(maxRadius,Math.sqrt(1.75+radius*radius));
  const start=Math.max(1,Math.ceil(centre-r)),end=Math.min(n-2,Math.floor(centre+r));
  let total=0;
  for(let i=start;i<=end;i++){
    const u=(i-centre)/r;
    total+=w[offset+i-start]=(1-u*u)**2;
  }
  w[offset+13]=start;w[offset+14]=end;
  return total;
}

// Quantised pitch keeps the lattice anchored to the world as the boat
// moves. Three spare cells on either side allow for filtering and snapping.
function pitch(extent,n,minimum){
  return 2**(Math.ceil(4*Math.log2(Math.max(minimum,extent/(n-6))))/4);
}

export class MistField {
  constructor(){
    this.min=new Vector3();
    this.span=new Vector3(1,1,1);
    this.texture=new Data3DTexture();
    this.texture.format=RedFormat;
    this.texture.minFilter=this.texture.magFilter=LinearFilter;
    this.texture.generateMipmaps=false;
    this.texture.unpackAlignment=1;
    this.sites=new Float32Array(3072*3*5);
    this.weights=new Float32Array(48);
    this._resize(1);
  }

  _resize(quality){
    if(quality===this.quality)return;
    if(this.quality!==undefined)this.texture.dispose();
    const [width,height,depth]=grids[quality];
    this.quality=quality;
    this.density=new Float32Array(width*height*depth);
    this.texture.image={data:new Uint8Array(this.density.length),width,height,depth};
  }

  _site(x,y,z,r,area){
    if(!(area>0))return;
    const s=this.sites,i=this.used;
    s[i]=x;s[i+1]=y;s[i+2]=z;s[i+3]=r;s[i+4]=area;
    this.used+=5;
    this.area+=area;
    this.moment+=area*r;
    this.x0=Math.min(this.x0,x-r);this.x1=Math.max(this.x1,x+r);
    this.y0=Math.min(this.y0,y-r);this.y1=Math.max(this.y1,y+r);
    this.z0=Math.min(this.z0,z-r);this.z1=Math.max(this.z1,z+r);
  }

  _spindrift(pool){
    const b=pool.buffer.array,eye=pool.eye;
    for(let i=0;i<10*pool.count;i+=10){
      // Only nearby suspended mist enters the volume. The shader keeps
      // heavy drops and smoothly recovers the full billboard in the far field.
      if(b[i+7]!==1||!(b[i+8]>0&&b[i+3]>0))continue;
      const x=b[i],y=b[i+1],z=b[i+2];
      const distance2=(x-eye.x)**2+(y-eye.y)**2+(z-eye.z)**2;
      if(distance2>=36*36)continue;
      const blend=1-MathUtils.smoothstep(Math.sqrt(distance2),20,36);
      const vx=b[i+4],vy=b[i+5],vz=b[i+6];
      const speed=Math.sqrt(vx*vx+vy*vy+vz*vz),d=b[i+3];
      const streak=Math.min(6.7*d,.245*speed);
      // Integrate along the same moving streak as the crest mesh.
      // Midpoint samples of a parabolic taper sum to (2n² + 1)/(3n).
      const n=1+Math.ceil(streak/d),length=d+streak;
      const scale=length/Math.max(.00001,speed);
      const weight=.11*blend*b[i+8]*d*length*(3*n)/(2*n*n+1);
      if(this.used+5*n>this.sites.length){
        const more=new Float32Array(this.sites.length*2);
        more.set(this.sites);this.sites=more;
      }
      for(let j=0;j<n;j++){
        const t=(j+.5)/n-.5,a=scale*t;
        this._site(x+a*vx,y+a*vy,z+a*vz,.76*d,weight*(1-4*t*t));
      }
    }
  }

  // Integrate the breaking chine sheet between the heavy water and its
  // entrained edge. Distribute a fixed optical area across this thickness,
  // so stretching in a crosswind opens up the plume instead of whitening it.
  _bowFans(fans){
    const b=fans.buffer.array,stride=fans.buffer.stride;
    for(let i=0,k=0;i<fans.count;i++,k+=stride){
      const age=b[k+9],time=b[k+10],d=b[k+3],alpha=b[k+7];
      if(!(alpha>.002&&d>0))continue;
      const x=b[k],y=b[k+1],z=b[k+2];
      const dx=b[k+16],dy=b[k+17],dz=b[k+18];
      const slip=Math.sqrt(dx*dx+dy*dy+dz*dz);
      const speed=Math.sqrt(b[k+4]**2+b[k+5]**2+b[k+6]**2);
      const stretch=Math.min(3.2*d,time*speed,b[k+11]*speed);
      const shedding=MathUtils.smoothstep(time,.003,.085);
      const edge=(.15+.49*shedding)*(.80+.20*b[k+8]);
      const area=alpha*d*(d+.38*stretch)*(.065+.133*shedding)*(1-.84*age*age);
      const r=.77*d+.12*stretch;
      const spread=Math.min(.56,.135*slip);
      this._site(x,y,z,r,area*(1-edge));
      this._site(x+.43*dx,y+.43*dy,z+.43*dz,1.14*r+spread,area*edge*.56);
      this._site(x+.89*dx,y+.89*dy,z+.89*dz,1.31*r+spread,area*edge*.44);
    }
  }

  _collect(pool){
    this.used=this.area=this.moment=0;
    this.x0=this.y0=this.z0=Infinity;
    this.x1=this.y1=this.z1=-Infinity;
    if(!pool.flight)return this._spindrift(pool);
    const b=pool.buffer.array,f=pool.flight.array;
    const fans=pool.isBow?pool.fans:null;
    const capacity=15*(pool.count+(fans?.count??0));
    if(this.sites.length<capacity)this.sites=new Float32Array(2*capacity);
    if(fans?.count)this._bowFans(fans);
    for(let j=0,i=0,k=0;j<pool.count;j++,i+=10,k+=8){
      const x=b[i],y=b[i+1],z=b[i+2],d=b[i+3],mode=b[i+7],alpha=b[i+8];
      if(!(alpha>.001&&d>0))continue;
      const age=f[k+7],dx=f[k+4],dy=f[k+5],dz=f[k+6];
      // Distant single beads remain in the full-resolution mesh. Their
      // tiny kernels would otherwise stretch the voxel grid far astern.
      if(fans&&mode<.5&&f[k+3]>.42)continue;
      // Infer optical cross section from the current draw diameter and
      // fading opacity. The factors assign a fraction of each parcel to
      // unresolved mist while leaving the visible drops to the mesh.
      // The dense water is now resolved in the fan pass. At race speed
      // leave a thinner aerosol veil so it doesn't hide the blade sheets.
      const speed2=f[k]*f[k]+f[k+1]*f[k+1]+f[k+2]*f[k+2];
      const resolved=pool.fans?.count?MathUtils.smoothstep(speed2,9*9,24*24):0;
      const area=alpha*d*d*(1-(fans?.55:.63)*resolved);
      const fine=.13+.35*age;
      const drift=Math.sqrt(dx*dx+dy*dy+dz*dz);
      if(mode<.5){
        this._site(x+.7*dx,y+.7*dy,z+.7*dz,4*d+.11*drift,.85*area);
        continue;
      }
      if(mode>1.5){
        // Stretch the wet sheet relative to the moving outlet. The
        // upstream end cannot extend back past its time of emission.
        const vx=b[i+4]-f[k],vy=b[i+5]-f[k+1],vz=b[i+6]-f[k+2];
        const speed=Math.sqrt(vx*vx+vy*vy+vz*vz);
        const time=Math.min(.058,4*d/Math.max(.01,speed))*(1-.65*age);
        const back=Math.min(f[k+3],.3*time),front=.22*time;
        const a=area*(.48+.18*speed*time/d);
        this._site(x-back*vx,y-back*vy,z-back*vz,1.3*d,.5*a*(1-fine));
        this._site(x+front*vx,y+front*vy,z+front*vz,1.3*d,.5*a*(1-fine));
        this._site(x+.72*dx,y+.72*dy,z+.72*dz,1.75*d+.17*drift,a*fine);
      }else{
        const a=area*(.26+.08*age);
        this._site(x,y,z,.77*d,a*(1-fine));
        this._site(x+.76*dx,y+.76*dy,z+.76*dz,d+.18*drift,a*fine);
      }
    }
  }

  update(pool,quality=1){
    if(!pool.mesh.visible||!(pool.count||(pool.isBow&&pool.fans.count)))return false;
    this._collect(pool);
    if(!this.used)return false;
    this._resize(quality);
    const {width:nx,height:ny,depth:nz,data}=this.texture.image;
    // At first emission even a single droplet can fill the box. Scale the
    // minimum pitch with the area-weighted radius, preserving the width
    // of an isolated puff while bounding the work in a dense jet.
    const minPitch=this.moment/(3.5*this.area);
    const dx=pitch(this.x1-this.x0,nx,minPitch),dy=pitch(this.y1-this.y0,ny,minPitch);
    const dz=pitch(this.z1-this.z0,nz,minPitch);
    this.span.set(dx*nx,dy*ny,dz*nz);
    this.min.set((Math.round(.5*(this.x0+this.x1)/dx)-nx/2)*dx,
      (Math.round(.5*(this.y0+this.y1)/dy)-ny/2)*dy,
      (Math.round(.5*(this.z0+this.z1)/dz)-nz/2)*dz);
    const {x,y,z}=this.min,w=this.weights,s=this.sites,a=this.density;
    const scale=255/(8*dx*dy*dz);
    a.fill(0);
    for(let i=0;i<this.used;i+=5){
      const r=s[i+3];
      const sx=weights(w,0,(s[i]-x)/dx-.5,r/dx,nx);
      const sy=weights(w,16,(s[i+1]-y)/dy-.5,r/dy,ny);
      const sz=weights(w,32,(s[i+2]-z)/dz-.5,r/dz,nz);
      const gain=scale*s[i+4]/(sx*sy*sz);
      const x0=w[13]|0,y0=w[29]|0,z0=w[45]|0;
      const x1=w[14]|0,y1=w[30]|0,z1=w[46]|0;
      for(let k=z0;k<=z1;k++){
        const g=gain*w[32+k-z0];
        for(let j=y0;j<=y1;j++){
          const v=g*w[16+j-y0],row=(k*ny+j)*nx;
          for(let u=x0;u<=x1;u++)a[row+u]+=v*w[u-x0];
        }
      }
    }
    let occupied=false;
    for(let i=0;i<data.length;i++){
      data[i]=Math.min(255,a[i]+.5);
      if(data[i])occupied=true;
    }
    if(occupied)this.texture.needsUpdate=true;
    return occupied;
  }

  dispose(){this.texture.dispose()}
}
