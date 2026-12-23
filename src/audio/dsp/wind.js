// Audio thread. Air: turbulence at each ear, the beat behind a windscreen,
// cloth, singing rails. Levels are pressure at the ear.
export function wind(K){
  const {max,exp}=Math;
  const N=K.block;

  class Pink{
    constructor(seed){this.d=new K.Dice(seed);this.a=this.b=this.c=0}
    fill(x){
      this.d.noise(x);
      let {a,b,c}=this;
      for(let i=0;i<N;i++){
        const w=x[i];
        a=.99765*a+w*.099046;b=.963*b+w*.2965164;c=.57*c+w*1.0526913;
        x[i]=.62*(a+b+c+w*.1848);
      }
      this.a=a;this.b=b;this.c=c;
    }
  }

  class Ear{
    constructor(seed){
      this.pink=new Pink(seed);this.low=new K.Svf(300,.6);this.top=new K.Svf(4200,.5);
      this.rush=new K.Grains(seed+1,1.1);this.soft=new K.Grains(seed+2,2.1);this.cloth=new K.Grains(seed+3,.55);
      const d=new K.Dice(seed+4);
      this.beat=new K.Wander(d,1);this.slow=new K.Wander(d,.55);this.quick=new K.Wander(d,31);
      this.flap=new K.Wander(d,1);this.m=1;this.q=1;this.fl=0;
      this.cut=new K.Svf(16000,.6);this.x=K.fresh();this.y=K.fresh();
    }
    load(clips){this.rush.use(clips.wind);this.soft.use(clips.ear);this.cloth.use(clips.cloth)}
    render(f,out,g0,g1,c0,c1,near){
      const {x,y}=this;
      // Eddies shed by the screen or the head hit the ear at a few hertz to a
      // few tens of hertz. They move the level and the colour together.
      const m0=this.m,q0=this.q;
      const beat=this.beat.step(f.beatHz)*f.beat+.5*this.slow.step(1);
      this.m=exp(.85*beat);this.q=exp(.42*this.quick.step(1)+.5*beat);
      x.fill(0);
      this.pink.fill(y);this.low.set(f.hz*near*(.72+.4*this.m));this.low.low(y);
      K.mix(x,y,1.15*g0*m0,1.15*g1*this.m);
      this.rush.add(x,f.rush*g0*q0,f.rush*g1*this.q,f.pitch*near);
      this.soft.add(x,f.soft*g0*m0,f.soft*g1*this.m,f.pitch*.9);
      this.pink.d.noise(y);this.top.high(y);
      K.mix(x,y,f.hiss*g0*q0,f.hiss*g1*this.q);
      const l0=this.fl,l=max(0,this.flap.step(f.flapHz)*.9+.25);this.fl=l*l+.12*l;
      if(c1>1e-6||c0>1e-6)this.cloth.add(x,c0*l0,c1*this.fl,f.clothPitch);
      this.cut.set(f.cut);this.cut.low(x);
      K.mix(out,x,1,1);
    }
  }

  // A rail or a wire in the stream sings at a frequency set by the air speed.
  class Rail{
    constructor(seed){
      const d=new K.Dice(seed);this.d=d;this.p=0;this.g=new K.Glide(0,.12);
      this.drift=new K.Wander(d,1.7);this.swell=new K.Wander(d,.8);this.f=new K.Svf(500,24);this.n=K.fresh();
    }
    render(hz,gain,L,R,side){
      this.g.set(gain*max(0,.45+.9*this.swell.step()));
      const g0=this.g.step(),g1=this.g.next;
      if(g1<1e-6&&g0<1e-6)return;
      const {n}=this,f=hz*(1+.035*this.drift.step());
      this.d.noise(n);this.f.set(f,22);this.f.band(n);
      const dp=K.TAU*f/K.rate;
      for(let i=0;i<N;i++){n[i]=2.2*n[i]+.35*Math.sin(this.p);this.p+=dp}
      this.p%=K.TAU;
      K.mix(L,n,g0*(1-side),g1*(1-side));K.mix(R,n,g0*(1+side),g1*(1+side));
    }
  }

  K.Wind=class{
    constructor(){
      this.ears=[new Ear(101),new Ear(211)];this.rails=[new Rail(5),new Rail(6),new Rail(7)];
      this.gain=new K.Glide(0,.06);this.cloth=new K.Glide(0,.09);this.side=new K.Glide(0,.09);
    }
    load(clips){for(const e of this.ears)e.load(clips)}
    render(f,L,R){
      this.gain.set(f.gain);this.cloth.set(f.cloth);this.side.set(f.side);
      const g0=this.gain.step(),g1=this.gain.next,c0=this.cloth.step(),c1=this.cloth.next;
      const s0=this.side.step(),s1=this.side.next;
      if(g1<1e-7&&g0<1e-7)return;
      // The ear that faces the stream gets more level and more edge, the ear
      // in the lee gets the rumble of the wake of the head.
      this.ears[0].render(f,L,g0*(1-.42*s0),g1*(1-.42*s1),c0*(1-.3*s0),c1*(1-.3*s1),1-.24*s1);
      this.ears[1].render(f,R,g0*(1+.42*s0),g1*(1+.42*s1),c0*(1+.3*s0),c1*(1+.3*s1),1+.24*s1);
      f.rails.forEach(([hz,g,side],i)=>this.rails[i].render(hz,g,L,R,side));
    }
  };
}
