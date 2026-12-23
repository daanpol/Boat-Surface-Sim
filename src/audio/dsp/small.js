// Audio thread. Small close sounds: breath in the mask and a radio that
// opens and closes.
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
}
