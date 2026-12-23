// Audio thread. The helicopter that carries the camera: from the cabin with
// the door open, and from anywhere else. Rotor speed, blade loading and the
// strength of the blade slap come from the simulated aircraft.
export function heli(K){
  const {exp,sin,max,min}=Math;
  const rate=K.rate,N=K.block;

  // Pressure of one blade passage in the cabin: a push, a pull, and the box
  // of the cabin answering at 38 Hz.
  const push=new Float32Array(Math.round(.12*rate));
  for(let i=0;i<push.length;i++){
    const t=i/rate-.014,a=t/.0068;
    push[i]=-1.65*a*exp(-a*a)+(t>0?.42*sin(K.TAU*38*t)*exp(-t/.026)*min(1,t/.004):0);
  }
  // A blade that cuts the vortex of the one before: a crack of a millisecond
  // with a ragged tail.
  const crack=new Float32Array(Math.round(.03*rate)),dice=new K.Dice(9);
  for(let i=0,low=0;i<crack.length;i++){
    const t=i/rate-.0016,a=t/.00042;
    low+=.4*(dice.span(-1,1)-low);
    crack[i]=-2.1*a*exp(-a*a)+(t>0?.55*low*exp(-t/.0055):0);
  }

  K.Heli=class{
    constructor(clips){
      this.clips=clips;this.dice=new K.Dice(3);
      this.phase=0;this.blade=0;this.hits=Array.from({length:8},()=>({on:false}));this.env=0;
      this.tail=0;
      const g=(name,seed,len)=>{const v=new K.Grains(seed,len);v.name=name;return v};
      this.motor=[g('turbine-a',61,1.6),g('turbine-b',62,1.8)];
      this.cabin=[g('cabin',63,1.7),g('cabin',64,2)];
      this.over=g('overhead',65,1.5);this.far=g('turbine-a',66,1.4);
      this.inside=new K.Glide(0,.08);this.outside=new K.Glide(0,.1);
      this.chuff=[new K.Svf(700,.5),new K.Svf(820,.5)];this.high=new K.Svf(700,.5);
      this.sway=new K.Wander(this.dice,.7);
      this.n=K.fresh();this.b=K.fresh();this.e=K.fresh();
    }
    load(){for(const v of [...this.motor,...this.cabin,this.over,this.far])v.use(this.clips[v.name])}
    render(f,rotor,engine,L,R){
      this.inside.set(f.inside);this.outside.set(f.outside);
      const i0=this.inside.step(),i1=this.inside.next,o0=this.outside.step(),o1=this.outside.next;
      const near=i0>1e-6||i1>1e-6,far=o0>1e-6||o1>1e-6;
      if(!near&&!far)return;
      const {n,b,e,dice}=this,turn=f.turn*(1+.003*this.sway.step());
      // One event per blade. The blades never track quite alike.
      const step=f.bladeHz*turn/rate;let {phase,env}=this;
      const fade=exp(-1/(rate*.017));
      for(let i=0;i<N;i++){
        phase+=step;
        if(phase>=1){
          phase-=1;this.blade=(this.blade+1)%f.blades;
          const uneven=[1,.87,.95,.9,.97][this.blade%5]*dice.span(.94,1.06);
          env+=uneven;
          const h=this.hits.find(h=>!h.on)??this.hits[0];
          Object.assign(h,{on:true,at:-i,g:uneven,c:uneven*f.slap*dice.span(.4,1.4)});
        }
        e[i]=env;env*=fade;
      }
      this.phase=phase;this.env=env;
      b.fill(0);
      for(const h of this.hits){
        if(!h.on)continue;
        for(let i=max(0,-h.at);i<N;i++){
          const j=h.at+i;
          if(j>=push.length)break;
          b[i]+=f.load*h.g*push[j]+(j<crack.length?h.c*crack[j]:0);
        }
        h.at+=N;if(h.at>=push.length)h.on=false;
      }
      if(near){
        K.mix(L,b,.36*i0,.36*i1);K.mix(R,b,.4*i0,.4*i1);
        // Air chopped by the blades comes in through the open door.
        for(const [i,x,g] of [[0,L,.72],[1,R,1.1]]){
          dice.noise(n);this.chuff[i].set((620+520*f.load)*(i?1.12:1));this.chuff[i].band(n);
          for(let j=0;j<N;j++)n[j]*=e[j];
          K.mix(x,n,.21*g*i0*f.load,.21*g*i1*f.load);
          this.motor[i].add(x,.052*i0*f.whine,.052*i1*f.whine,turn*1.02);
          this.cabin[i].add(x,.062*i0,.062*i1,turn*(i?1.01:.99));
        }
      }
      if(far){
        K.mix(rotor,b,.62*o0,.62*o1);
        this.over.add(rotor,.42*o0,.42*o1,turn);
        // The blades chop the air: a swish at every passage.
        dice.noise(n);this.chuff[0].set(900+700*f.load);this.chuff[0].band(n);
        for(let j=0;j<N;j++)n[j]*=e[j];
        K.mix(rotor,n,.42*o0*f.load,.42*o1*f.load);
        this.far.add(engine,.30*o0*f.whine,.30*o1*f.whine,turn);
        // Tail rotor, a buzz of short pulses.
        const w=K.TAU*f.tailHz*turn/rate;let p=this.tail;
        for(let i=0;i<N;i++){
          p+=w;const s=sin(p);
          engine[i]+=o1*.085*(s+.7*sin(2*p+.4)+.5*sin(3*p+1)+.3*s*s*s);
        }
        this.tail=p%K.TAU;
      }
    }
  };
}
