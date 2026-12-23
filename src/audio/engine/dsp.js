// Building blocks of the engine voices. This function runs inside the audio
// thread, in Node tests and in the offline renderer. It is handed over as
// source text, so it may use its arguments and language globals only.
//
// Everything runs at 48 kHz in short blocks. Pressures inside pipes are in
// atmospheres relative to the surrounding air, output is in units of 20 Pa.
export function dspKit(){
  const RATE=48000,DT=1/RATE,TAU=2*Math.PI,BLOCK=32;

  // White noise from a linear congruential generator, one per voice, so a
  // render is repeatable and never touches the random numbers of the page.
  class Noise{
    constructor(seed){this.s=(Math.imul(seed,265443576)+12345)|0}
    white(){return (this.s=(Math.imul(this.s,1664525)+1013904223)|0)*4.656612873077393e-10}
    // Bell shaped, unit variance. For amplitudes and timing, not for sound.
    normal(){return (this.white()+this.white()+this.white()+this.white())*.8660254}
    unit(){return .5+.5*this.white()}
    fill(x,n){
      let s=this.s;
      for(let i=0;i<n;i++){s=(Math.imul(s,1664525)+1013904223)|0;x[i]=s*4.656612873077393e-10}
      this.s=s;
    }
  }

  const lowCoef=hz=>1-Math.exp(-TAU*Math.min(hz,RATE*.49)*DT);
  // Share of the way that a first-order lag covers in `seconds`.
  const lag=(tau,seconds=DT)=>tau>0?1-Math.exp(-seconds/tau):1;
  const clamp=(x,a,b)=>x<a?a:x>b?b:x;
  const mix=(a,b,t)=>a+(b-a)*t;
  // Smallest power of two that holds a delay over `metres` with room to swing.
  const lineSize=(metres,slowest)=>{let n=64;while(n<metres/slowest*RATE/.7+8)n*=2;return n};

  // A bank of ringing modes: engine block, covers, cowl, blades.
  class Modes{
    constructor(list){ // [[hz, decay in seconds, gain], ...]
      this.list=list.map(([hz,decay,gain])=>{
        const r=Math.exp(-DT/decay);
        // Unit energy per unit impulse, whatever the pitch and the decay.
        return {a:2*r*Math.cos(TAU*hz*DT),r:r*r,g:gain*Math.sqrt(1-r*r)*1.4,y:0,z:0};
      });
    }
    add(x,n,out,at,gain=1){
      for(const m of this.list){
        const {a,r}=m,g=m.g;
        let y=m.y,z=m.z;
        for(let s=0;s<n;s++){const v=a*y-r*z+g*x[s];z=y;y=v;out[at+s]+=gain*v}
        m.y=y;m.z=z;
      }
    }
  }

  // Two-pole state variable filter, stable while its corner moves. run()
  // leaves the low and the band output in two arrays.
  class Svf{
    constructor(hz,q=.7){this.a=this.b=0;this.low=new Float64Array(BLOCK);this.band=new Float64Array(BLOCK);this.set(hz,q)}
    set(hz,q){
      const g=Math.tan(Math.PI*Math.min(hz,RATE*.45)*DT),k=1/q;
      this.k=k;this.c1=1/(1+g*(g+k));this.c2=g*this.c1;this.c3=g*this.c2;
    }
    run(x,n){
      const {k,c1,c2,c3,low,band}=this;
      let {a,b}=this;
      for(let s=0;s<n;s++){
        const v3=x[s]-b,v1=c1*a+c2*v3,v2=b+c2*a+c3*v3;
        a=2*v1-a;b=2*v2-b;low[s]=v2;band[s]=k*v1;
      }
      this.a=a;this.b=b;
    }
  }

  const SIZE=8192,TABLE=Float32Array.from({length:SIZE},(_,i)=>Math.sin(TAU*i/SIZE));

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
      const {noise,list,gain}=this;
      for(let k=0;k<list.length;k++){
        const g=gain[k];
        if(g<1e-6)continue;
        const t=list[k],{rich,order}=t,[beat,depth]=t.beat;
        t.drift+=.02*(noise.normal()-t.drift);t.breath+=.03*(noise.normal()-t.breath);
        const pitch=order*t.speed*(1+.016*t.rough*t.drift),loud=g*Math.max(.1,1+1.3*t.rough*t.breath);
        const start=t.phase,turn0=t.turn;
        for(let h=0;h<rich.length;h++){
          const level=loud*rich[h],up=(h+1)*SIZE,off=h*1065;
          let phase=start,turn=turn0;
          for(let s=0;s<n;s++){
            const d=step[s];
            phase+=d*pitch;turn+=d*beat;
            out[at+s]+=level*TABLE[(phase*up+off)&(SIZE-1)]*(1+depth*TABLE[(turn*SIZE)&(SIZE-1)]);
          }
          if(!h){t.phase=phase-Math.floor(phase);t.turn=turn-Math.floor(turn)}
        }
      }
    }
  }

  return {RATE,DT,TAU,BLOCK,Noise,Modes,Svf,Tones,lineSize,lowCoef,lag,clamp,mix};
}
