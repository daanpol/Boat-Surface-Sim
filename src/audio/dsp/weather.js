// Audio thread. Rain on deck, canopy and sea, thunder, and the places along
// the course: birds, frogs, a crowd, a far bell.
export function weather(K){
  const {exp,sin,max,log}=Math;
  const rate=K.rate,N=K.block;

  // Single drops: a tick, then the ring of a bubble or a panel.
  class Drops{
    constructor(seed){this.d=new K.Dice(seed);this.next=0;this.v=Array.from({length:14},()=>({on:false}))}
    render(perSecond,gain,hz,L,R){
      this.next-=N/rate;
      while(this.next<0){
        this.next+=perSecond>0?this.d.wait(1/perSecond):1;
        if(!(perSecond>0))break;
        const v=this.v.find(v=>!v.on);
        if(!v)continue;
        const size=this.d.next();
        Object.assign(v,{on:true,w:K.TAU*hz*(.55+1.5*(1-size)*this.d.next()+.2)/rate,p:0,e:gain*(.12+size*size),k:exp(-1/(rate*(.0015+.0045*size))),
          up:1+this.d.next()*4/rate*9,l:this.d.span(.25,1),r:this.d.span(.25,1),wait:(this.d.next()*N)|0});
      }
      for(const v of this.v){
        if(!v.on)continue;
        let {p,e,w}=v;
        for(let i=v.wait;i<N;i++){p+=w;w*=v.up;e*=v.k;const y=e*(sin(p)+.25*this.d.span(-1,1));L[i]+=y*v.l;R[i]+=y*v.r}
        v.wait=0;v.p=p;v.e=e;v.w=w;
        if(e<1e-6)v.on=false;
      }
    }
  }

  K.Weather=class{
    constructor(clips){
      this.clips=clips;this.dice=new K.Dice(88);
      const g=(name,seed,len)=>{const v=new K.Grains(seed,len);v.name=name;return v};
      this.canopy=[g('canopy',71,1.2),g('canopy',72,1.5)];this.surface=[g('surface',73,1.3),g('surface',74,1.6)];
      this.drops=new Drops(75);
      this.shell=new K.Glide(0,.15);this.sea=new K.Glide(0,.15);this.rumble=new K.Glide(0,.03);
      this.roll=[new K.Svf(95,.7),new K.Svf(110,.7)];this.shake=new K.Wander(this.dice,5);
      this.shots=new K.Shots(6);this.n=K.fresh();this.cut=[new K.Svf(9000,.6),new K.Svf(9000,.6)];
      this.b=[K.fresh(),K.fresh()];
    }
    load(){for(const v of [...this.canopy,...this.surface])v.use(this.clips[v.name])}
    bolt(e){
      const name=e.near?'bolt-'+(e.pick%2):'roll-'+(e.pick%3);
      for(const [i,b] of this.b.entries())
        this.shots.play(this.clips[name],b,{gain:e.gain*(i?.92:1),speed:e.speed*(i?.985:1),cut:e.cut,delay:rate*i*.004});
    }
    render(f,L,R){
      this.shell.set(f.shell);this.sea.set(f.sea);this.rumble.set(f.thunder);
      const s0=this.shell.step(),s1=this.shell.next,w0=this.sea.step(),w1=this.sea.next,t0=this.rumble.step(),t1=this.rumble.next;
      for(const [i,x] of [[0,L],[1,R]]){
        const b=this.b[i];
        this.canopy[i].add(b,s0,s1,f.pitch);this.surface[i].add(b,w0,w1,1);
        if(t1>1e-6||t0>1e-6){
          this.dice.noise(this.n);this.roll[i].low(this.n);
          const a=.75+.45*this.shake.step();
          K.mix(b,this.n,4*t0*a,4*t1*a);
        }
      }
      if(f.drops>0)this.drops.render(f.drops,f.dropGain,f.dropHz,...this.b);
      this.shots.render();
      for(const [i,x] of [[0,L],[1,R]]){
        const b=this.b[i];
        this.cut[i].set(f.cut);this.cut[i].low(b);K.mix(x,b,1,1);b.fill(0);
      }
    }
  };

  // Beds are all around, single calls come from emitters.
  K.Places=class{
    constructor(clips){
      this.clips=clips;this.shots=new K.Shots(10);
      this.beds={};
      for(const [i,name] of ['frogs','peepers','cicada','crowd'].entries())
        this.beds[name]={v:[new K.Grains(81+2*i,2.6),new K.Grains(82+2*i,3.1)],g:new K.Glide(0,.4)};
      this.cut=[new K.Svf(12000,.6),new K.Svf(12000,.6)];this.b=K.fresh();
    }
    load(){for(const name in this.beds)for(const v of this.beds[name].v)v.use(this.clips[name])}
    call(e,out){this.shots.play(this.clips[e.clip],out,{gain:e.gain,speed:e.speed,cut:e.cut??18000})}
    render(f,L,R){
      this.shots.render();
      const on=Object.keys(this.beds).filter(k=>{this.beds[k].g.set(f[k]??0);this.beds[k].g.step();return !this.beds[k].g.quiet});
      if(!on.length)return;
      for(const [i,x] of [[0,L],[1,R]]){
        const {b}=this;b.fill(0);
        for(const k of on)this.beds[k].v[i].add(b,this.beds[k].g.now,this.beds[k].g.next,k==='crowd'?1:.97);
        this.cut[i].set(f.cut);this.cut[i].low(b);K.mix(x,b,1,1);
      }
    }
  };
}
