// Audio thread. Water that runs along the hull, breaks at the stern, laps at
// rest and rolls around the boat. Levels arrive as pressure at 1 m.
export function water(K){
  const {max,exp}=Math;
  const rate=K.rate,N=K.block;

  // Movement of a stream of water: a slow swell, splashes and a fine flutter.
  class Flow{
    constructor(seed,slow=1.3,mid=6.5,fine=21){
      const d=new K.Dice(seed);
      this.a=new K.Wander(d,slow);this.b=new K.Wander(d,mid);this.c=new K.Wander(d,fine);this.last=1;
    }
    step(depth,speed=1){
      const from=this.last;
      const s=.55*this.a.step(speed)+.45*this.b.step(speed)+.38*this.c.step(speed);
      this.last=exp(depth*1.15*s);
      return from;
    }
  }

  K.Water=class{
    constructor(clips){
      this.clips=clips;this.dice=new K.Dice(31);
      const g=(name,seed,len)=>{const v=new K.Grains(seed,len);v.name=name;return v};
      this.fast=[g('rush',11,.8),g('rush',12,.93)];
      this.slow=[g('bow-a',13,1.25),g('bow-b',14,1.4)];
      this.churn=[g('rush',15,1.1),g('bow-b',16,1.7),g('rush',17,1.3)];
      this.plume=g('rush',18,.7);
      this.laps=[g('lap',19,2.7),g('lap',20,3.1)];
      this.skin=[g('skin',21,1.3),g('skin',22,1.5)];
      this.bed=[g('bow-a',25,1.5),g('bow-b',26,1.8)];
      this.under=[g('sub',23,1.9),g('sub',24,2.3)];
      this.grains=[...this.fast,...this.slow,...this.churn,this.plume,...this.laps,...this.skin,...this.under,...this.bed];
      this.glides={};
      for(const k of ['rush','bow','hiss','churn','plume','wake','vent','lap','skin','sea','under','bed'])this.glides[k]=new K.Glide(0,.035);
      this.flows={p:new Flow(41),s:new Flow(42),bow:new Flow(43,1.8,8,24),stern:new Flow(44,.9,4.2,14),plume:new Flow(45,1.1,5,17),skin:new Flow(46,1.6,9,28),wake:new Flow(47,.5,2,7),bedL:new Flow(51,.6,3,12),bedR:new Flow(52,.7,3.4,13)};
      this.bright=[new K.Svf(6000,.6),new K.Svf(6000,.6)];
      this.spray=[new K.Svf(3400,.55),new K.Svf(3700,.55)];
      this.deep=new K.Svf(260,.7);this.air=new K.Svf(1500,.6);this.gulp=new K.Wander(new K.Dice(48),23);this.gulped=0;
      this.far=[new K.Svf(520,.6),new K.Svf(560,.6)];this.farHiss=[new K.Svf(2600,.5),new K.Svf(2900,.5)];
      this.swell=[new K.Wander(new K.Dice(49),.17),new K.Wander(new K.Dice(50),.21)];
      this.foam=[new K.Svf(4300,.5),new K.Svf(4700,.5)];
      this.caps=[0,1].map(()=>({t:9,rise:.3,fall:1,g:0,hz:3000,f:new K.Svf(3000,.55)}));
      this.b=K.fresh();this.n=K.fresh();
    }
    load(){for(const v of this.grains)v.use(this.clips[v.name])}
    // A crest that breaks somewhere around the boat.
    cap(i,e){Object.assign(this.caps[i],{t:0,rise:e.rise,fall:e.fall,g:e.gain,hz:e.hz})}
    render(f,out,L,R,ambL,ambR){
      const {bow,chineP,chineS,stern,wake,caps}=out,{dice,b,n,glides:G,flows:F}=this;
      for(const k in G)G[k].set(f[k]??0);
      // Along the chines. The spray adds the bright part of the sound.
      const r0=G.rush.step(),r1=G.rush.next,h0=G.hiss.step(),h1=G.hiss.next;
      for(const [i,x,flow] of [[0,chineP,F.p],[1,chineS,F.s]]){
        const a=flow.step(f.flutter),z=flow.last;
        if(r1>1e-6||r0>1e-6){
          b.fill(0);
          this.fast[i].add(b,r0*a,r1*z,f.pitch*(i?1.03:.98));
          this.bright[i].set(f.bright);this.bright[i].low(b);
          K.mix(x,b,1,1);
        }
        if(h1>1e-6||h0>1e-6){
          dice.noise(n);this.spray[i].set(f.sprayHz*(i?1.07:1));this.spray[i].high(n);
          K.mix(x,n,1.5*h0*a*a,1.5*h1*z*z);
        }
      }
      // The bow wave and the root of the spray.
      const s0=G.bow.step(),s1=G.bow.next,fa=F.bow.step(f.flutter),fz=F.bow.last;
      if(s1>1e-6||s0>1e-6){
        this.slow[0].add(bow,.75*s0*fa,.75*s1*fz,f.pitch);
        this.slow[1].add(bow,.65*s0*fz,.65*s1*fa,f.pitch*.94);
      }
      // Behind the transom: low boil, gurgle, and the tail that rains down.
      const c0=G.churn.step(),c1=G.churn.next,ca=F.stern.step(.9),cz=F.stern.last;
      if(c1>1e-6||c0>1e-6){
        dice.noise(n);this.deep.set(f.boilHz);this.deep.low(n);
        K.mix(stern,n,2.6*c0*ca,2.6*c1*cz);
        this.churn[0].add(stern,.6*c0*ca,.6*c1*cz,.56);
        this.churn[1].add(stern,.45*c0,.45*c1,.74);
      }
      const p0=G.plume.step(),p1=G.plume.next,pa=F.plume.step(.8),pz=F.plume.last;
      if(p1>1e-6||p0>1e-6){
        this.plume.add(stern,p0*pa,p1*pz,1.14);
        dice.noise(n);this.air.set(2100);this.air.high(n);
        K.mix(stern,n,.55*p0*pa,.55*p1*pz);
      }
      // Air drawn down by the propeller comes in gulps.
      const v0=G.vent.step(),v1=G.vent.next,u0=this.gulped;
      const u=max(0,this.gulp.step(f.gulp)*1.5+.35);this.gulped=u*u;
      if(v1>1e-6||v0>1e-6){
        b.fill(0);this.churn[2].add(b,v0*(.35+u0),v1*(.35+this.gulped),.42);
        K.mix(stern,b,1,1);
        dice.noise(n);
        K.mix(stern,n,.16*v0*u0,.16*v1*this.gulped);
      }
      const w0=G.wake.step(),w1=G.wake.next,wa=F.wake.step(.8),wz=F.wake.last;
      if(w1>1e-6||w0>1e-6){dice.noise(n);K.mix(wake,n,.5*w0*wa,.5*w1*wz)}
      const b0=G.bed.step(),b1=G.bed.next;
      if(b1>1e-6||b0>1e-6)for(const [i,x,flow] of [[0,L,F.bedL],[1,R,F.bedR]]){
        const a=flow.step(.9),z=flow.last;
        this.bed[i].add(x,b0*a,b1*z,1.12);
        dice.noise(n);this.foam[i].band(n);K.mix(x,n,.55*b0*a,.55*b1*z);
      }
      const l0=G.lap.step(),l1=G.lap.next;
      if(l1>1e-6||l0>1e-6){this.laps[0].add(chineP,l0,l1,f.lapPitch);this.laps[1].add(chineS,l0,l1,f.lapPitch*.93)}
      // Heard through the shell, close to the ears of the crew.
      const k0=G.skin.step(),k1=G.skin.next,ka=F.skin.step(f.flutter*1.2),kz=F.skin.last;
      if(k1>1e-6||k0>1e-6){this.skin[0].add(L,k0*ka,k1*kz,f.skinPitch);this.skin[1].add(R,k0*ka,k1*kz,f.skinPitch*.96)}
      const q0=G.under.step(),q1=G.under.next;
      if(q1>1e-6||q0>1e-6){this.under[0].add(L,q0,q1,.9);this.under[1].add(R,q0,q1,.86)}
      // The open sea around, broad and slow.
      const o0=G.sea.step(),o1=G.sea.next;
      if(o1>1e-6||o0>1e-6)for(const [i,x] of [[0,ambL],[1,ambR]]){
        const a=.72+.4*this.swell[i].step(f.swellRate);
        dice.noise(n);this.far[i].set(f.seaHz);this.far[i].low(n);K.mix(x,n,1.5*o0*a,1.5*o1*a);
        dice.noise(n);this.farHiss[i].band(n);K.mix(x,n,.32*o0*a*a,.32*o1*a*a);
      }
      this.caps.forEach((c,i)=>{
        if(c.t>c.rise+c.fall*3)return;
        const env=t=>t<c.rise?(t/c.rise)**2:exp(-(t-c.rise)/c.fall*2.2);
        const e0=env(c.t);c.t+=N/rate;const e1=env(c.t);
        dice.noise(n);c.f.set(c.hz*(.45+.55*e0));c.f.low(n);
        K.mix(caps[i],n,2*c.g*e0,2*c.g*e1);
      });
    }
  };
}
