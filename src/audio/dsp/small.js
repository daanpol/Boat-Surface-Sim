// Audio thread. Small close sounds: breath in the mask, a radio that opens
// and closes, and the switches of the menus.
export function small(K){
  const {exp,min}=Math;
  const rate=K.rate,N=K.block;

  K.Crew=class{
    constructor(clips){
      this.clips=clips;this.shots=new K.Shots(3);this.dice=new K.Dice(121);
      this.b=K.fresh();this.n=K.fresh();this.hiss=null;this.band=new K.Svf(1500,.7);this.last=-1;
    }
    breathe(e){
      let i=(this.dice.next()*4)|0;if(i===this.last)i=(i+1)%4;this.last=i;
      this.shots.play(this.clips['breath-'+i],this.b,{gain:e.gain,speed:e.speed,cut:e.cut});
    }
    // Squelch: a click, a burst of noise, a click.
    radio(e){this.hiss={t:0,len:e.length,g:e.gain}}
    render(L,R){
      const {b,n}=this;
      this.shots.render();
      const h=this.hiss;
      if(h){
        this.dice.noise(n);
        for(let i=0;i<N;i++){
          const t=h.t+i/rate,edge=min(1,t*900)*min(1,Math.max(0,(h.len-t)*500));
          n[i]=n[i]*edge*h.g+(t<.0016||(t>h.len&&t<h.len+.0012)?h.g*1.8*this.dice.span(.3,1):0);
        }
        this.band.band(n);K.mix(b,n,1,1);
        h.t+=N/rate;if(h.t>h.len+.02)this.hiss=null;
      }
      K.mix(L,b,1,1);K.mix(R,b,1,1);b.fill(0);
    }
  };

  // Switchgear. Every sound is a few blows on small metal or plastic parts:
  // [seconds, strength, noise share, [[Hz, seconds, gain], ...]].
  const parts={
    move:[[0,.30,.5,[[2350,.016,.8],[4700,.010,.5]]]],
    slide:[[0,.16,.4,[[3100,.012,.7],[6100,.007,.4]]]],
    select:[[0,.34,.7,[[1250,.028,.7],[3150,.018,.6]]],[.017,.42,.5,[[860,.034,.9],[2550,.02,.6],[5200,.01,.3]]]],
    back:[[0,.38,.5,[[720,.034,.9],[2100,.02,.5]]],[.021,.24,.5,[[1500,.02,.6],[3600,.012,.4]]]],
    toggle:[[0,.5,.8,[[420,.03,.8],[1320,.04,.7],[3050,.026,.6],[5400,.014,.3]]]],
    start:[[0,.7,.5,[[118,.09,1.5],[460,.05,.7],[1480,.03,.5]]],[.064,.95,.7,[[92,.16,1.9],[380,.07,.8],[1160,.05,.6],[2900,.03,.45]]]],
    gate:[[0,.3,.4,[[1174,.09,.7],[2349,.06,.35],[3520,.03,.2]]],[.055,.36,.3,[[1760,.13,.7],[3520,.07,.3]]]],
    lap:[[0,.36,.4,[[880,.16,.7],[1760,.1,.4]]],[.085,.36,.3,[[1174,.16,.7],[2349,.1,.35]]],[.17,.44,.3,[[1760,.3,.8],[3520,.14,.3]]]],
    finish:[[0,.5,.4,[[587,.3,.8],[1174,.22,.5],[2349,.1,.3]]],[.12,.5,.3,[[880,.3,.8],[1760,.2,.4]]],[.24,.62,.3,[[1174,.7,.9],[2349,.4,.4],[3520,.2,.2]]]],
    count:[[0,.5,.3,[[196,.08,1],[784,.11,.9],[1568,.05,.3]]]],
    go:[[0,.7,.3,[[392,.2,.9],[1568,.34,.9],[3136,.14,.3]]]],
    warn:[[0,.5,.6,[[311,.09,1],[622,.06,.6]]],[.12,.5,.6,[[311,.09,1],[622,.06,.6]]]],
    camera:[[0,.26,.9,[[1900,.012,.6],[5200,.008,.4]]],[.038,.2,.9,[[1500,.014,.6],[4100,.008,.4]]]]
  };
  K.Menu=class{
    constructor(){this.dice=new K.Dice(5);this.live=[]}
    play(name,gain=1){
      for(const [at,g,noise,modes] of parts[name]??parts.move){
        const solid=new K.Solid();
        solid.set(modes.map(([hz,t,a],i)=>[hz*this.dice.span(.985,1.015),t*3,a*.5,i%2?.18:-.18]));
        this.live.push({at:Math.round(at*rate),g:g*gain,noise,solid,left:Math.round(rate*1.4)});
      }
    }
    render(L,R){
      if(!this.live.length)return;
      for(const v of this.live){
        if(v.at>=0&&v.at<N){
          const h=v.solid.hit;h[v.at]+=v.g;
          for(let i=v.at+1,e=v.g*v.noise*.5;i<Math.min(N,v.at+60);i++,e*=.93)h[i]+=e*this.dice.span(-1,1);
        }
        v.at-=N;v.left-=N;
        v.solid.render(L,R,1,1,null);
      }
      this.live=this.live.filter(v=>v.left>0);
    }
  };
}
