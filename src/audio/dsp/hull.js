// Audio thread. What the hull itself does: blows from the sea in layers, the
// patter of small chop, the engine felt through the structure.
export function hull(K){
  const {sin,exp,min,max,abs,tanh}=Math;
  const rate=K.rate,N=K.block;

  // Low blow. A falling tone and a push of rough air, both under a soft top.
  // No two are alike.
  class Thump{
    constructor(){this.on=false;this.s=1;this.lp=this.lq=0}
    start({delay=0,gain,hz,length,tone}){
      this.on=true;this.wait=delay*rate|0;this.g=gain;this.p=0;this.e=1;this.up=0;this.tone=tone;this.kn=1-exp(-K.TAU*hz*2.2/rate);this.amp=2.1/Math.sqrt(hz*2.2/9000);
      this.f=hz*1.9;this.to=hz;this.fall=1-exp(-1/(rate*.021));this.k=exp(-6.91/(rate*length));
    }
    add(out){
      if(this.wait>=N){this.wait-=N;return}
      let {p,e,f,up,s,lp,lq}=this;const {k,to,fall,g,tone,kn}=this,air=(1-tone)*this.amp;
      for(let i=this.wait;i<N;i++){
        f+=(to-f)*fall;p+=K.TAU*f/rate;e*=k;up+=(1-up)*.012;
        s=(Math.imul(s,1664525)+1013904223)|0;lp+=kn*(s*4.656612873077393e-10-lp);lq+=kn*(lp-lq);
        out[i]+=g*tanh(1.8*e*up*(tone*sin(p)+air*lq));
      }
      this.wait=0;this.s=s;this.lp=lp;this.lq=lq;this.p=p%K.TAU;this.e=e;this.f=f;this.up=up;
      if(e<.0008)this.on=false;
    }
  }

  K.Hull=class{
    constructor(clips){
      this.clips=clips;this.dice=new K.Dice(77);
      this.sea=new K.Solid();this.engine=new K.Solid();
      this.loose=new K.Loose(5);
      this.thumps=Array.from({length:6},()=>new Thump());
      this.shots=new K.Shots(26);
      this.low=K.fresh();this.pat=[K.fresh(),K.fresh()];
      this.inside=new K.Glide(0,.03);this.feel=new K.Glide(0,.05);
      this.chop=new K.Glide(0,.04);this.next=0;this.env=[0,0];
      this.band=[new K.Svf(1400,.55),new K.Svf(1650,.55)];
      this.body=[new K.Svf(420,.8),new K.Svf(460,.8)];
      this.duck=1;this.duckTo=1;
      this.size=1;
    }
    shape({modes,mounts,loose,size}){
      this.sea.set(modes);this.engine.set(mounts);this.loose.set(loose);this.size=size;
    }
    pick(name,count){
      // Never the same take twice in a row.
      let i=(this.dice.next()*count)|0;
      if(i===this.last?.[name])i=(i+1)%count;
      (this.last??={})[name]=i;
      return this.clips[name+'-'+i];
    }
    // One landing or wave. Pressures at 1 m from the point of impact, `in` is
    // the share that reaches the crew through the structure.
    slam(e,at,sprayP,sprayS){
      const {dice,shots}=this,delay=e.delay??0,wait=delay*rate;
      const pitch=(.92-.3*min(1,this.size/12))*dice.span(.86,1.14);
      if(e.crack>1e-4){
        shots.play(this.pick('slap',4),at,{gain:e.crack,speed:pitch*1.05,cut:1400+15000*e.bright,delay:wait});
        if(e.crack>.35)shots.play(this.pick('knock',6),at,{gain:e.crack*.7,speed:pitch*.8,cut:3000+9000*e.bright,delay:wait+rate*dice.span(.002,.012)});
        // The edge of the blow, a few samples wide, wakes the panels.
        this.pulses??=[];
        this.pulses.push({at:wait|0,g:e.crack*e.in,len:rate*(.0045-.003*e.bright)|0});
        // The keel meets the next crest a moment later.
        if(e.crack>.5)this.pulses.push({at:(wait+rate*dice.span(.03,.085))|0,g:.34*e.crack*e.in,len:rate*.004|0});
      }
      if(e.boom>1e-4){
        const t=this.thumps.find(t=>!t.on)??this.thumps[0];
        t.start({delay,gain:e.boom,hz:e.hz*dice.span(.82,1.2),length:e.length*dice.span(.8,1.25),tone:dice.span(.25,.75)});
      }
      if(e.splash>1e-4){
        shots.play(this.pick('plunge',4),dice.next()<.5?sprayP:sprayS,{gain:e.splash,speed:dice.span(.78,1.02),cut:5000+12000*e.bright,delay:wait});
        for(const side of [sprayP,sprayS])
          shots.play(this.pick('fall',4),side,{gain:e.fall,speed:dice.span(.72,1.05),cut:15000,delay:wait+rate*dice.span(.28,.8)});
      }
      if(e.tools>1e-4)
        shots.play(this.pick('tools',4),this.low,{gain:e.tools,speed:dice.span(.85,1.15),cut:9000,delay:wait+rate*dice.span(.012,.05)});
      this.duckTo=min(this.duckTo,1-.55*min(1,e.weight));
    }
    // f: frame values. Adds to the emitters and to the local pair L, R.
    render(f,at,chineP,chineS,L,R,engineL,engineR){
      const {dice}=this;
      // Ducking gives a blow its room. It opens again in a quarter second.
      this.duckTo+=(1-this.duckTo)*K.ease(.16);
      this.duck+=(this.duckTo-this.duck)*(this.duckTo<this.duck?K.ease(.006):K.ease(.09));
      this.inside.set(f.inside);this.feel.set(f.feel);this.chop.set(f.chop);
      const in0=this.inside.step(),in1=this.inside.next;
      // Patter of chop on the bottom. Each wavelet is one small slap with a
      // random strength. At speed they run together into a hard rattle.
      const c1=this.chop.next,c0=this.chop.step(),hit=this.sea.hit;
      if(c0>1e-6||c1>1e-6){
        const [pa,pb]=this.pat;dice.noise(pa);dice.noise(pb);
        let [ea,eb]=this.env;const ka=exp(-1/(rate*.0052)),kb=exp(-1/(rate*.0068));
        const spread=1/max(.5,f.chopRate);
        for(let i=0;i<N;i++){
          if(--this.next<=0){
            this.next=dice.wait(spread)*rate;
            const s=-Math.log(1-dice.next()*.9995)*.8,g=min(4,s*s*.6+.25*s)*c1;
            const side=dice.next();
            ea+=g*(side<.6?1:.25);eb+=g*(side>.4?1:.25);
            hit[i]+=g*f.chopIn*dice.span(.6,1.3);
          }
          pa[i]*=ea;pb[i]*=eb;ea*=ka;eb*=kb;
        }
        this.env[0]=ea>1e-12?ea:0;this.env[1]=eb>1e-12?eb:0;
        this.band[0].set(f.chopHz);this.band[1].set(f.chopHz*1.13);
        this.band[0].band(pa);this.band[1].band(pb);
        K.mix(chineP,pa,2.2,2.2);K.mix(chineS,pb,2.2,2.2);
      }
      for(const t of this.thumps)if(t.on)t.add(this.low);
      this.shots.render();
      if(this.pulses?.length){
        for(const p of this.pulses){
          if(p.at>=N){p.at-=N;continue}
          p.i??=0;
          for(let i=max(0,p.at);i<N&&p.i<p.len;i++,p.i++){
            const u=sin(Math.PI*p.i/p.len);
            hit[i]+=p.g*u*u*(1+.5*dice.span(-1,1))*8.5/p.len;
          }
          p.at=0;if(p.i>=p.len)p.done=true;
        }
        this.pulses=this.pulses.filter(p=>!p.done);
      }
      // The blow goes out into the air and comes up through the seat.
      K.mix(at,this.low,1,1);
      K.mix(L,this.low,in0,in1);K.mix(R,this.low,in0,in1);
      this.low.fill(0);
      this.sea.render(L,R,in0,in1,f.spill?at:null);
      const e0=this.feel.step(),e1=this.feel.next;
      this.engine.render(engineL,engineR,e0,e1,null);
      this.loose.render(f.up,f.shake,L,R,in0*f.rattle,in1*f.rattle);
    }
  };
}
