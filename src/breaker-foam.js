import {DataTexture,LinearFilter,MathUtils,RGFormat,Vector4} from 'three';

const {clamp,smoothstep}=MathUtils;
const size=512,pitch=.3125,span=size*pitch;
const maxAge=9,capacity=8192;

// Keep short streaks of white water where a lip actually hit. Store the
// impact in metres in a frame drifting slowly with the surface film.
// Reprojecting the deposits also works for a stationary boat or a camera
// cut. No screen-space history, no allocation proportional to ocean size.
export class BreakerFoam {
  constructor(){
    this.field=new Uint8Array(size*size*2);
    this.map=new DataTexture(this.field,size,size,RGFormat);
    this.map.magFilter=this.map.minFilter=LinearFilter;
    this.map.name='Breaking wave foam and fresh aeration';
    this.map.needsUpdate=true;
    this.rect=new Vector4();
    this.samples=[];
    this.active=new Map();
    this.reset();
  }

  reset(){
    this.active.clear();
    if(this.used)this.field.fill(0);
    this.used=this.cursor=0;
    this.time=undefined;
    this.flowX=this.flowZ=0;
    this.rect.set(0,0,0,0);
  }

  _write(id,time,x,z,s,across){
    let p=this.samples[this.cursor];
    if(!p)this.samples.push(p={});
    else if(this.active.get(p.id)===p)this.active.delete(p.id);
    this.cursor=(this.cursor+1)%capacity;
    this.used=Math.min(capacity,this.used+1);
    p.id=id;p.time=time;p.x=x;p.z=z;
    p.dx=s.dx;p.dz=s.dz;p.radius=s.radius;p.speed=s.speed;
    p.strength=s.strength;p.across=across;
    this.active.set(id,p);
    return p;
  }

  _deposit(s,across,time){
    const x=s.x-this.flowX,z=s.z-this.flowZ;
    let last=this.active.get(s.id);
    // Sample the trail as the front moves about one foam radius.
    // Interpolate to the same simulation instants at low frame rates.
    // A changed sea state can reuse a patch id at a different location.
    // Do not paint a strip between disconnected impacts.
    if(!last||last.time!==this.time||time-last.time>.4||
       Math.max(Math.abs(x-last.x),Math.abs(z-last.z))>.65+2*s.speed*(time-last.time)){
      last=this._write(s.id,time,x,z,s,across);
      last.until=time;
      return;
    }
    while(time>last.until){
      const f=(last.until-last.time)/(time-last.time);
      last.x+=(x-last.x)*f;
      last.z+=(z-last.z)*f;
      last.strength+=(s.strength-last.strength)*f;
      last.time=last.until;
      const t=last.until,strength=last.strength;
      last=this._write(s.id,t,last.x,last.z,s,across);
      last.strength=strength;
      last.until=t+clamp(Math.max(.45,s.radius)/Math.max(.1,s.speed),.1,.29);
    }
    last.x=x;last.z=z;last.time=time;
    last.strength=s.strength;last.radius=s.radius;last.across=across;
  }

  _splat(s,age,life,wx,wz){
    const density=255*clamp(1.2*s.strength,0,1)*(1-age/life)**2;
    if(density<2)return false;
    // After collapse, keep a fraction of the forward momentum briefly.
    // The impact footprint broadens across the ridge. Wind stretches and
    // advects the remnant in its own direction, independent of wave travel.
    const impulse=.052*s.speed*(1-Math.exp(-3.8*age));
    const x=s.x+this.flowX+s.dx*impulse-this.rect.x;
    const z=s.z+this.flowZ+s.dz*impulse-this.rect.y;
    if(Math.max(Math.abs(x),Math.abs(z))>span*.55)return false;
    const radius=s.radius*(1.23+.46*smoothstep(age,0,.60));
    const width=Math.max(1.7*pitch,radius,.078*s.speed)+.12*Math.sqrt(age);
    const across=Math.max(1.9*s.radius,s.across);
    const stretch=.024*Math.min(age,2.4);
    const u=wx*stretch,v=wz*stretch;
    // Invert the sum of an isotropic core and two outer products once.
    // Its diagonal entries also bound the ellipse on the texture axes.
    const xx=width*width+(s.dz*across)**2+u*u;
    const zz=width*width+(s.dx*across)**2+v*v;
    const xz=u*v-s.dx*s.dz*across*across;
    const inv=pitch*pitch/(xx*zz-xz*xz);
    const cx=x/pitch+size*.5-.5,cz=z/pitch+size*.5-.5;
    const rx=Math.sqrt(xx)/pitch,rz=Math.sqrt(zz)/pitch;
    const i0=Math.max(0,Math.ceil(cx-rx)),i1=Math.min(size-1,Math.floor(cx+rx));
    const j0=Math.max(0,Math.ceil(cz-rz)),j1=Math.min(size-1,Math.floor(cz+rz));
    if(i0>i1||j0>j1)return false;
    const fresh=density*(1-smoothstep(age,.03,.69));
    const data=this.field;
    for(let j=j0;j<=j1;j++){
      const dz=j-cz;
      for(let i=i0,k=2*(j*size+i0);i<=i1;i++,k+=2){
        const dx=i-cx;
        const h=1-inv*(zz*dx*dx+dz*(xx*dz-2*xz*dx));
        if(h<=0)continue;
        const w=h*h*(3-2*h);
        if(data[k]<w*density)data[k]=w*density;
        if(data[k+1]<w*fresh)data[k+1]=w*fresh;
      }
    }
    return true;
  }

  update(sea,camera,sites){
    const {conditions:e,time}=sea;
    const dt=time-this.time;
    const off=sea.grid||e.wave<=0||e.breaking===0;
    if(off||dt<0||dt>maxAge){
      this.reset();
      if(off)return;
    }
    const eye=camera?.position;
    if(!eye){this.rect.z=0;return}
    const wind=sea.uniforms.windDir.value;
    const wx=(e.wind??0)*wind.x,wz=(e.wind??0)*wind.y;
    if(this.time!==undefined){
      this.flowX+=.018*dt*wx;
      this.flowZ+=.018*dt*wz;
    }
    const x=pitch*Math.round(eye.x/pitch),z=pitch*Math.round(eye.z/pitch);
    const life=clamp(e.foamLife??5,.5,maxAge);
    if(time!==this.time){
      let prev=null;
      for(const s of sites){
        if(!s.impact||s.strength<.045)continue;
        let across=0;
        if(prev&&prev.group===s.group&&Math.abs(prev.index-s.index)===1){
          // Connect only adjacent sections on the same plunging lip.
          across=Math.min(3*s.radius,Math.hypot(s.x-prev.x,s.z-prev.z));
          const p=this.active.get(prev.id);
          if(p)p.across=Math.max(p.across,across);
        }
        this._deposit(s,across,time);
        prev=s;
      }
      this.time=time;
      for(const [id,p] of this.active)if(p.time!==time)this.active.delete(id);
    }
    // Keep every impact even on fast displays. At 30 Hz a typical front
    // advances under a quarter of a texel. The fragment waves and bubbles
    // continue moving at display rate, with immediate updates on a cut.
    if(this.rect.z>0&&!e.xray&&life===this.life&&time-this.painted<1/30-1e-6&&
       Math.abs(x-this.rect.x)<1&&Math.abs(z-this.rect.y)<1)return;
    this.painted=time;
    this.life=life;
    this.rect.set(x,z,0,0);
    if(e.xray||!this.used)return;
    this.field.fill(0);
    let visible=false;
    for(let i=0;i<this.used;i++){
      const s=this.samples[(this.cursor+capacity-1-i)%capacity],age=time-s.time;
      if(age>=maxAge){this.used=i;break}
      if(age<life&&this._splat(s,age,life,wx,wz))visible=true;
    }
    if(visible){
      this.rect.z=1/span;
      this.map.needsUpdate=true;
    }
  }

  dispose(){this.map.dispose()}
}
