// Audio thread. The way of a sound from its source to the two ears: travel
// time, Doppler, air absorption, the mirror image in the water, head shadow.
export function space(K){
  const {asin,acos,cos,min,max,abs}=Math;
  const rate=K.rate,N=K.block;
  const SIZE=1<<17,MASK=SIZE-1;     // 2.7 s at 48 kHz, 930 m of air
  const EARS=256,EMASK=EARS-1;
  const radius=.0875;               // head, metres
  const shelf=rate*radius/343;      // bilinear constant of the head shadow
  const tmp=K.fresh();
  // Ripples scatter the short waves, so the image in the water is dull.
  const rough=K.pole(1900);

  // One way from source to listener. It follows the distance with a second
  // order glide, so the pitch moves smoothly at any frame rate. Distances
  // are metres, direction is x to the right, y up and z to the back.
  K.Path=class{
    constructor(){
      this.d=1;this.v=0;this.live=false;
      this.gain=new K.Glide(0);this.cut=20000;this.air=new K.Svf(20000,.62);
      this.x=0;this.y=0;this.z=-1;
      this.mirror=new K.Glide(0);this.extra=0;this.image=0;
      this.ears=new Float32Array(EARS);this.at=0;
      this.itd=0;this.aL=1;this.aR=1;this.tL=1;this.tR=1;
      this.xl=this.yl=this.xr=this.yr=0;
      this.fade=new K.Glide(1,.012);
    }
    // Jump to the target without a glide, at a cut or for a new source.
    snap(p){
      this.d=max(.05,p.dist);this.v=p.speed;
      this.gain.snap(p.gain);this.mirror.snap(p.mirror);this.extra=p.extra;
      this.cut=p.cut;this.air.clear();this.air.set(p.cut);
      this.x=p.x;this.y=p.y;this.z=p.z;
      this.ears.fill(0);this.xl=this.yl=this.xr=this.yr=0;
      this.itd=this.aim();this.aL=this.tL;this.aR=this.tR;this.live=true;
    }
    // Interaural delay in samples (Woodworth) and the level of the high
    // frequencies at each ear (Brown and Duda).
    aim(){
      const s=K.clamp(this.x,-1,1),a=asin(s);
      this.tR=1.05+.95*cos(min(Math.PI,acos(s)*1.2));
      this.tL=1.05+.95*cos(min(Math.PI,acos(-s)*1.2));
      return radius/343*(a+s)*.5*rate;
    }
    follow(p,late,dt){
      const target=max(.05,p.dist+p.speed*late),w=30,e=target-this.d,k=.16;
      this.v+=(w*w*e+2*w*(p.speed-this.v))*dt;
      const from=this.d;
      this.d=max(.05,this.d+this.v*dt);
      this.x+=(p.x-this.x)*k;this.y+=(p.y-this.y)*k;this.z+=(p.z-this.z)*k;
      this.gain.set(p.gain);this.mirror.set(p.mirror);
      this.extra+=(p.extra-this.extra)*k;
      this.cut*=Math.pow(p.cut/this.cut,k);
      return from;
    }
    // Reads the ring from its write position w, adds to both ears and to the
    // send buffer. A frozen way keeps its last course while it fades out.
    render(ring,w,p,late,c,outL,outR,send,sendGain,frozen){
      const dt=N/rate;
      let from=this.d;
      if(frozen)this.d=max(.05,this.d+this.v*dt);
      else from=this.follow(p,late,dt);
      const g0=this.gain.step()*this.fade.step(),g1=this.gain.next*this.fade.next;
      const m0=this.mirror.step(),dm=(this.mirror.next-m0)/N;
      if(g0<1e-7&&g1<1e-7)return;
      const scale=rate/c,limit=SIZE-N-8,x=tmp;
      const d=min(limit,from*scale+2),dr=1-(min(limit,this.d*scale+2)-d)/N;
      // Cubic read of the direct sound, linear read of the mirror image.
      const e=min(limit-d,this.extra*scale);
      let r=w-d,m=m0,image=this.image;
      for(let i=0;i<N;i++){
        const j=Math.floor(r),f=r-j;
        const a=ring[(j-1)&MASK],b=ring[j&MASK],q=ring[(j+1)&MASK],h=ring[(j+2)&MASK];
        const s1=.5*(q-a),s2=a-2.5*b+2*q-.5*h,s3=.5*(h-a)+1.5*(b-q);
        let y=((s3*f+s2)*f+s1)*f+b;
        if(m>1e-4){
          const t=r-e,k=Math.floor(t),o=ring[k&MASK];
          image+=rough*(o+(ring[(k+1)&MASK]-o)*(t-k)-image);
          y+=m*image;
        }
        x[i]=y;r+=dr;m+=dm;
      }
      this.image=abs(image)>1e-15?image:0;
      this.air.set(this.cut);this.air.low(x);
      if(send&&sendGain>1e-6)K.mix(send,x,g0*sendGain,g1*sendGain);
      const itd=this.aim(),i0=this.itd,di=(itd-i0)/N;
      this.itd=itd;
      this.aL+=(this.tL-this.aL)*.2;this.aR+=(this.tR-this.aR)*.2;
      // Head shelf H = (1 + a s/2w)/(1 + s/2w), bilinear.
      const den=1/(1+shelf),a1=(1-shelf)*den;
      const l0=(1+this.aL*shelf)*den,l1=(1-this.aL*shelf)*den;
      const r0=(1+this.aR*shelf)*den,r1=(1-this.aR*shelf)*den;
      const ears=this.ears,dg=(g1-g0)/N;
      let at=this.at,g=g0,s=i0,{xl,yl,xr,yr}=this;
      for(let i=0;i<N;i++){
        ears[at]=x[i];
        // 40 samples of common delay keep both reads in the past.
        const pl=at-40-s,pr=at-40+s,jl=Math.floor(pl),jr=Math.floor(pr);
        const u=ears[jl&EMASK],v=ears[jr&EMASK];
        const L=u+(ears[(jl+1)&EMASK]-u)*(pl-jl),R=v+(ears[(jr+1)&EMASK]-v)*(pr-jr);
        yl=l0*L+l1*xl-a1*yl;xl=L;
        yr=r0*R+r1*xr-a1*yr;xr=R;
        outL[i]+=g*yl;outR[i]+=g*yr;
        at=(at+1)&EMASK;g+=dg;s+=di;
      }
      this.at=at;this.xl=xl;this.xr=xr;
      this.yl=abs(yl)>1e-15?yl:0;this.yr=abs(yr)>1e-15?yr:0;
    }
  };

  // A place that makes sound. Voices add to x, render() sends it on its way.
  // At a camera cut the old way fades out while the new one fades in. Both
  // read the same history, so the sound itself has no gap.
  K.Emitter=class{
    constructor(){
      this.x=K.fresh();this.ring=new Float32Array(SIZE);this.w=0;this.age=0;this.stale=false;
      this.p={gain:0,dist:1,speed:0,x:0,y:0,z:-1,cut:20000,mirror:0,extra:0,room:0};
      this.now=new K.Path();this.old=null;this.spare=new K.Path();
    }
    clear(){this.stale=true;this.x.fill(0);this.now.live=false;this.now.gain.snap(0);this.old=null;this.p.gain=0}
    set(values,offset,cut){
      const p=this.p;
      p.gain=values[offset];p.dist=values[offset+1];p.speed=values[offset+2];
      p.x=values[offset+3];p.y=values[offset+4];p.z=values[offset+5];
      p.cut=values[offset+6];p.mirror=values[offset+7];p.extra=values[offset+8];p.room=values[offset+9];
      this.age=0;
      const now=this.now;
      if(!now.live){
        if(p.gain>0){now.fade.snap(1);now.snap(p);now.gain.snap(0)}
        return;
      }
      if((cut||abs(p.dist-now.d)>9+.25*abs(p.speed))&&!this.old){
        const next=this.spare;
        this.old=now;now.fade.set(0);
        next.snap(p);next.fade.snap(0);next.fade.set(1);
        this.now=next;this.spare=null;
      }
    }
    render(c,outL,outR,send){
      const {ring,x,p,w}=this,late=min(.12,this.age),now=this.now;
      // A place that is not in use costs nothing. Its history starts anew.
      if(!now.live&&!this.old){this.stale=true;x.fill(0);return}
      if(this.stale){ring.fill(0);this.stale=false}
      for(let i=0;i<N;i++)ring[(w+i)&MASK]=x[i];
      if(now.live){
        now.render(ring,w,p,late,c,outL,outR,send,p.room,false);
        if(p.gain===0&&now.gain.quiet)now.live=false;
      }
      if(this.old){
        this.old.render(ring,w,p,late,c,outL,outR,null,0,true);
        if(this.old.fade.next<.0008){this.spare=this.old;this.spare.live=false;this.old=null}
      }
      this.w=(w+N)&MASK;this.age+=N/rate;
      x.fill(0);
    }
  };
}
