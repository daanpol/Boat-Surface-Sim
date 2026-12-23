// Audio thread. Each file in this folder exports one self-contained function
// that adds its parts to the shared namespace K. The functions travel to the
// worklet as source text, so they may use nothing from outside but K. The
// same code runs in Node for the tests and the offline renders.
//
// Signals are sound pressure: 1.0 = 20 Pa = 120 dB SPL.
export function prims(K){
  const {PI,sin,tan,exp,min,max}=Math;
  const rate=K.rate,N=K.block=128;
  K.TAU=2*PI;
  K.gain=db=>Math.pow(10,db/20);
  K.clamp=(x,a,b)=>x<a?a:x>b?b:x;
  // Share of a step taken per block for a time constant in seconds.
  K.ease=seconds=>1-exp(-N/(rate*max(1e-4,seconds)));
  // One pole low-pass coefficient for a corner in Hz.
  K.pole=hz=>1-exp(-K.TAU*min(hz,.45*rate)/rate);
  K.fresh=()=>new Float32Array(N);

  // Uniform white noise and random numbers from one integer, repeatable.
  K.Dice=class{
    constructor(seed=1){this.s=(seed*2654435761+12345)|0}
    next(){this.s=(Math.imul(this.s,1664525)+1013904223)|0;return (this.s>>>0)*2.3283064365386963e-10}
    span(a,b){return a+(b-a)*this.next()}
    // Exponential spacing, the waiting time of independent events.
    wait(mean){return -mean*Math.log(1-this.next()*.99999)}
    noise(out){
      let s=this.s;
      for(let i=0;i<out.length;i++){s=(Math.imul(s,1664525)+1013904223)|0;out[i]=s*4.656612873077393e-10}
      this.s=s;
    }
    add(out,g){
      let s=this.s;
      for(let i=0;i<out.length;i++){s=(Math.imul(s,1664525)+1013904223)|0;out[i]+=g*s*4.656612873077393e-10}
      this.s=s;
    }
  };

  // A control value that glides between frames. step() gives the value at the
  // start of a block, next is the value at its end.
  K.Glide=class{
    constructor(value=0,seconds=.018){this.now=this.next=this.to=value;this.k=K.ease(seconds)}
    set(v){this.to=v}
    snap(v){this.to=this.now=this.next=v}
    step(){
      this.now=this.next;
      this.next+=(this.to-this.next)*this.k;
      if(Math.abs(this.next-this.to)<1e-9)this.next=this.to;
      return this.now;
    }
    get quiet(){return this.next<1e-7&&this.to<1e-7&&this.now<1e-7}
  };

  // State variable filter (trapezoidal). Stable while its corner moves.
  K.Svf=class{
    constructor(hz=1000,q=.7){this.a=this.b=0;this.hz=0;this.set(hz,q)}
    set(hz,q=this.q){
      if(hz===this.hz&&q===this.q)return;
      this.hz=hz;this.q=q;
      const g=tan(PI*min(.47,max(hz,1)/rate)),k=this.k=1/q;
      this.a1=1/(1+g*(g+k));this.a2=g*this.a1;this.a3=g*this.a2;
    }
    clear(){this.a=this.b=0}
    low(x){
      const {a1,a2,a3}=this;let {a,b}=this;
      for(let i=0;i<x.length;i++){
        const v3=x[i]-b,v1=a1*a+a2*v3,v2=b+a2*a+a3*v3;
        a=2*v1-a;b=2*v2-b;x[i]=v2;
      }
      this.keep(a,b);
    }
    // Band-pass with unit gain at the centre.
    band(x){
      const {a1,a2,a3,k}=this;let {a,b}=this;
      for(let i=0;i<x.length;i++){
        const v3=x[i]-b,v1=a1*a+a2*v3,v2=b+a2*a+a3*v3;
        a=2*v1-a;b=2*v2-b;x[i]=k*v1;
      }
      this.keep(a,b);
    }
    high(x){
      const {a1,a2,a3,k}=this;let {a,b}=this;
      for(let i=0;i<x.length;i++){
        const v0=x[i],v3=v0-b,v1=a1*a+a2*v3,v2=b+a2*a+a3*v3;
        a=2*v1-a;b=2*v2-b;x[i]=v0-k*v1-v2;
      }
      this.keep(a,b);
    }
    // Tiny states would become denormal numbers, which are slow.
    keep(a,b){this.a=a>1e-15||a<-1e-15?a:0;this.b=b>1e-15||b<-1e-15?b:0}
  };

  // out += x * a gain that moves from g0 to g1 over the block.
  K.mix=(out,x,g0,g1)=>{
    const d=(g1-g0)/N;
    for(let i=0,g=g0;i<N;i++){out[i]+=x[i]*g;g+=d}
  };
  K.scale=(x,g0,g1)=>{
    const d=(g1-g0)/N;
    for(let i=0,g=g0;i<N;i++){x[i]*=g;g+=d}
  };
  K.zero=x=>{x.fill(0)};

  // Slow random movement between -1 and 1 with a given number of turns per
  // second. Smooth, never periodic. One value per block.
  K.Wander=class{
    constructor(dice,hz){this.dice=dice;this.hz=hz;this.a=dice.span(-1,1);this.b=dice.span(-1,1);this.t=dice.next()}
    step(speed=1){
      this.t+=this.hz*speed*N/rate;
      while(this.t>=1){this.t-=1;this.a=this.b;this.b=this.dice.span(-1,1)}
      const u=this.t*this.t*(3-2*this.t);
      return this.a+(this.b-this.a)*u;
    }
  };

  // Half a sine for equal power grains.
  const arch=new Float32Array(1026);
  for(let i=0;i<1026;i++)arch[i]=sin(PI*min(i,1024)/1024);

  // Endless texture from a short recording. Three overlapping grains start at
  // random places, so no loop can be recognised. Unit rms at gain 1.
  K.Grains=class{
    constructor(seed,seconds=.9){
      this.dice=new K.Dice(seed);this.seconds=seconds;this.clip=null;
      this.heads=[0,1,2].map(()=>({at:0,age:0,len:1,on:false}));this.wait=0;
    }
    use(clip){this.clip=clip}
    start(h,speed){
      const {data}=this.clip,len=this.seconds*rate*this.dice.span(.75,1.3);
      const room=data.length-len*max(1,speed)*1.6-4;
      h.on=true;h.age=0;h.len=len;
      h.at=room>0?this.dice.next()*room:0;
    }
    add(out,g0,g1,speed=1){
      const clip=this.clip;
      if(!clip||(g0<1e-7&&g1<1e-7))return false;
      const {data,level}=clip,last=data.length-2;
      this.wait-=N;
      if(this.wait<=0){
        const free=this.heads.find(h=>!h.on);
        if(free){this.start(free,speed);this.wait+=free.len*.5;if(this.wait<=0)this.wait=free.len*.5}
      }
      const k0=g0/level,dk=(g1-g0)/level/N;
      for(const h of this.heads){
        if(!h.on)continue;
        let {at,age}=h;
        const du=1024/h.len;
        for(let i=0,g=k0;i<N;i++,g+=dk){
          if(at>=last||age>=h.len){h.on=false;break}
          const j=at|0,f=at-j,u=age*du,m=u|0;
          out[i]+=g*(arch[m]+(arch[m+1]-arch[m])*(u-m))*(data[j]+(data[j+1]-data[j])*f);
          at+=speed;age++;
        }
        h.at=at;h.age=age;
      }
      return true;
    }
  };

  // One-shots. A pool of voices with pitch, a low-pass and a start delay in
  // samples. Each voice writes into the buffer it was given.
  K.Shots=class{
    constructor(count=20){this.voices=Array.from({length:count},()=>({on:false,low:0,low2:0}))}
    play(clip,out,{gain=1,speed=1,cut=20000,delay=0,from=0}={}){
      if(!clip||!(gain>1e-7))return;
      let v=this.voices.find(v=>!v.on);
      // Take over the voice that has played longest when all are busy.
      if(!v)v=this.voices.reduce((a,b)=>b.at/b.data.length>a.at/a.data.length?b:a);
      v.on=true;v.data=clip.data;v.out=out;v.at=from*rate;v.speed=speed;v.gain=gain/clip.level;
      v.wait=max(0,Math.round(delay));v.k=cut>=18000?1:K.pole(cut);v.low=v.low2=0;
    }
    render(){
      for(const v of this.voices){
        if(!v.on)continue;
        const {data,out,speed,gain,k}=v,last=data.length-2;
        let {at,low,low2}=v,i=0;
        if(v.wait>=N){v.wait-=N;continue}
        i=v.wait;v.wait=0;
        for(;i<N;i++){
          if(at>=last){v.on=false;break}
          const j=at|0;
          low+=k*(data[j]+(data[j+1]-data[j])*(at-j)-low);
          low2+=k*(low-low2);
          out[i]+=gain*low2;
          at+=speed;
        }
        v.at=at;v.low=low;v.low2=low2;
      }
    }
    stop(){for(const v of this.voices)v.on=false}
  };
}
