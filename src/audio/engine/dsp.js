// Building blocks of the engine voices. This function runs inside the audio
// thread, in Node tests and in the offline renderer. It is handed over as
// source text, so it may use its arguments and language globals only.
//
// Everything runs at 48 kHz. Pressures inside pipes are in atmospheres
// relative to the surrounding air, output is in units of 20 Pa.
export function dspKit(){
  const RATE=48000,DT=1/RATE,TAU=2*Math.PI;

  // White noise from a linear congruential generator, one per voice, so a
  // render is repeatable and never touches the random numbers of the page.
  class Noise{
    constructor(seed){this.s=(seed*2654435761+12345)|0}
    white(){return (this.s=(Math.imul(this.s,1664525)+1013904223)|0)*4.656612873077393e-10}
    // Bell shaped, unit variance. For amplitudes and timing, not for sound.
    normal(){return (this.white()+this.white()+this.white()+this.white())*.8660254}
    unit(){return .5+.5*this.white()}
  }

  const lowCoef=hz=>1-Math.exp(-TAU*Math.min(hz,RATE*.49)*DT);
  // Share of the way that a first-order lag covers in `seconds`.
  const lag=(tau,seconds=DT)=>tau>0?1-Math.exp(-seconds/tau):1;
  const clamp=(x,a,b)=>x<a?a:x>b?b:x;
  const mix=(a,b,t)=>a+(b-a)*t;
  const step01=(x,a,b)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};

  // One direction of a pipe. The delay may change from sample to sample.
  // Hot gas under pressure carries sound faster, so a strong pulse runs into
  // its own front and steepens to a shock. This makes an open exhaust crack.
  class Line{
    constructor(metres,slowest=300){
      let n=64;
      while(n<metres/slowest*RATE+8)n*=2;
      this.b=new Float32Array(n);this.m=n-1;this.i=0;this.last=0;
    }
    write(x){this.b[this.i=(this.i+1)&this.m]=x}
    // delay in samples, counted from the most recent write
    read(delay){
      const at=this.i-delay+this.m+1,k=at|0,f=at-k,b=this.b,m=this.m;
      return b[k&m]+f*(b[(k+1)&m]-b[k&m]);
    }
    // Arrival time depends on the height of the wave that arrives.
    shock(delay,steep){
      let v=1+steep*this.last;
      v=v<.72?.72:v>1.5?1.5:v;
      const x=this.read(delay/v);
      return this.last=x;
    }
  }

  // A bank of ringing modes: engine block, covers, cowl, pipe walls.
  class Modes{
    constructor(list){ // [[hz, decay in seconds, gain], ...]
      const n=this.n=list.length;
      this.a=new Float64Array(n);this.r=new Float64Array(n);this.g=new Float64Array(n);
      this.y=new Float64Array(n);this.z=new Float64Array(n);
      list.forEach(([hz,decay,gain],k)=>{
        const r=Math.exp(-DT/decay);
        this.a[k]=2*r*Math.cos(TAU*hz*DT);this.r[k]=r*r;
        // Unit energy per unit impulse, whatever the pitch and the decay.
        this.g[k]=gain*Math.sqrt(1-r*r)*1.4;
      });
    }
    tick(x){
      const {a,r,g,y,z,n}=this;
      let sum=0;
      for(let k=0;k<n;k++){
        const v=a[k]*y[k]-r[k]*z[k]+g[k]*x;
        z[k]=y[k];y[k]=v;sum+=v;
      }
      return sum;
    }
  }

  // Two-pole state variable filter, stable while its corner moves.
  class Svf{
    constructor(hz,q=.7){this.a=this.b=0;this.low=this.band=this.high=0;this.set(hz,q)}
    set(hz,q){
      const g=Math.tan(Math.PI*Math.min(hz,RATE*.45)*DT),k=1/q;
      this.k=k;this.c1=1/(1+g*(g+k));this.c2=g*this.c1;this.c3=g*this.c2;
    }
    tick(x){
      const v3=x-this.b,v1=this.c1*this.a+this.c2*v3,v2=this.b+this.c2*this.a+this.c3*v3;
      this.a=2*v1-this.a;this.b=2*v2-this.b;
      this.low=v2;this.band=this.k*v1;this.high=x-this.k*v1-v2;
      return v2;
    }
  }

  const TABLE=Float32Array.from({length:4097},(_,i)=>Math.sin(TAU*i/4096));
  const wave=turn=>{const x=(turn-Math.floor(turn))*4096,k=x|0;return TABLE[k]+(x-k)*(TABLE[k+1]-TABLE[k])};

  // Whines of gears, belts, blowers and turbochargers. A real one is never a
  // steady line: its pitch trembles, its strength breathes, and an uneven
  // wheel adds sidebands. Entry: {order, gain, rich:[level of each harmonic],
  // rough, beat:[order, depth]}. Orders count against the shaft that turns.
  class Tones{
    constructor(list,noise){
      this.noise=noise;
      this.list=list.map(t=>({rich:[1],rough:1,beat:[0,0],...t,phase:noise.unit(),turn:0,drift:0,breath:0,speed:1}));
      this.gain=new Float64Array(list.length);
    }
    // step: shaft turns per sample. gain[k] is set by the owner.
    add(out,at,n,step){
      const {noise}=this;
      for(let k=0;k<this.list.length;k++){
        const g=this.gain[k];
        if(g<1e-6)continue;
        const t=this.list[k],{rich,order}=t,[beat,depth]=t.beat;
        t.drift+=.012*(noise.normal()-t.drift);t.breath+=.02*(noise.normal()-t.breath);
        const pitch=order*t.speed*(1+.02*t.rough*t.drift),loud=g*Math.max(.1,1+.22*t.rough*t.breath*7);
        let {phase,turn}=t;
        for(let s=0;s<n;s++){
          const d=step[s];
          phase+=d*pitch;turn+=d*beat;
          let y=wave(phase);
          y*=rich[0];
          for(let h=1;h<rich.length;h++)y+=rich[h]*wave(phase*(h+1)+.13*h);
          out[at+s]+=y*loud*(depth?1+depth*wave(turn):1);
        }
        t.phase=phase-Math.floor(phase);t.turn=turn-Math.floor(turn);
      }
    }
  }

  return {RATE,DT,TAU,Noise,Line,Modes,Svf,Tones,wave,lowCoef,lag,clamp,mix,step01};
}
