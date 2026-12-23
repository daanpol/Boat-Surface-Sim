// Audio thread. Sounds of the interface. Real objects of a boat, short and
// dry. They play while the trial stands still and never pass its mix.
export function cues(K){
  const {exp,min,max,sin,PI}=Math;
  const rate=K.rate,N=K.block;

  // Most are a few blows on small metal or plastic parts:
  // [seconds, strength, scrape 0..1, [[Hz, seconds to -20 dB, gain], ...]].
  const bell=[[612,.9,.5],[1231,.7,.8],[1478,.5,.55],[1836,.42,.5],[2466,.3,.35],[3310,.2,.25],[4680,.1,.2]];
  const table={
    move:[[0,.26,.5,[[2350,.006,.8],[4700,.004,.5]]]],
    change:[[0,.15,.5,[[2900,.005,.7],[5600,.003,.4]]]],
    select:[[0,.30,.7,[[1250,.010,.7],[3150,.007,.6]]],[.017,.46,.5,[[640,.014,1],[1760,.010,.6],[4100,.005,.35]]]],
    back:[[0,.26,.6,[[980,.011,.8],[2700,.007,.5]]],[.02,.18,.5,[[1700,.008,.6],[3900,.004,.4]]]],
    denied:[[0,.5,.25,[[172,.022,1.3],[391,.014,.6]]]],
    light:[[0,.34,.8,[[860,.014,.8],[2240,.009,.6],[5100,.005,.3]]],[.008,.22,.3,[[240,.02,1]]]],
    mark:[[0,.24,.3,[[430,.014,1],[1180,.008,.5]]]],
    missed:[[0,.42,.25,[[151,.024,1.3],[342,.015,.6]]],[.13,.46,.25,[[138,.026,1.3],[318,.016,.6]]]],
    lap:[[0,.3,.25,bell]],
    record:[[0,.32,.25,bell],[.24,.36,.25,bell]]
  };

  // A pressure horn: a diaphragm that beats against its seat, two trumpets.
  class Horn{
    constructor(seconds,dice){this.t=0;this.end=seconds;this.dice=dice;this.p=[0,0];this.body=[new K.Svf(880,1.4),new K.Svf(2100,1.1)];this.x=K.fresh();this.y=K.fresh()}
    render(L,R){
      const {x,y,p,end}=this;
      for(let i=0;i<N;i++){
        const t=this.t+i/rate,on=min(1,t/.022)*(t>end?exp(-(t-end)/.03):1),bend=1-.05*exp(-t/.018)-(t>end?.6*(t-end):0);
        let s=0;
        for(let k=0;k<2;k++){p[k]+=(k?466:370)*bend/rate;p[k]-=p[k]|0;const u=p[k];s+=u<.36?sin(PI*u/.36)*1.7-.45:-.45}
        x[i]=on*(s*.5+.22*this.dice.span(-1,1)*(.4+(p[0]<.36?1:0)));
      }
      y.set(x);this.body[0].band(y);K.mix(L,y,.34,.34);K.mix(R,y,.3,.3);
      y.set(x);this.body[1].band(y);K.mix(L,y,.17,.17);K.mix(R,y,.2,.2);
      this.t+=N/rate;return this.t<end+.3;
    }
  }
  // The alarm of a depth sounder: a buzzer in a plastic case, two calls.
  class Buzzer{
    constructor(){this.t=0;this.p=0;this.f=new K.Svf(1350,1.6);this.x=K.fresh()}
    render(L,R){
      for(let i=0;i<N;i++){
        const t=this.t+i/rate,u=t%.19,on=t<.38?min(1,u*500)*min(1,max(0,(.115-u)*400)):0;
        this.p+=452/rate;this.p-=this.p|0;
        this.x[i]=on*((this.p<.5?1:-1)*.55+(this.p<.12?.9:0));
      }
      this.f.band(this.x);K.mix(L,this.x,.2,.2);K.mix(R,this.x,.2,.2);
      this.t+=N/rate;return this.t<.6;
    }
  }
  // A canvas shutter on a rail: cloth and rollers, then the stop.
  class Shutter{
    constructor(clip,dice){
      this.t=0;this.dice=dice;this.f=new K.Svf(1500,.6);this.x=K.fresh();this.shots=new K.Shots(1);this.b=K.fresh();
      this.end=dice.span(.13,.18);this.shots.play(clip,this.b,{gain:.05,speed:1.5,from:dice.span(1,8)});
      this.stop=new K.Solid();this.stop.set([[310,.05,.5,-.1],[890,.035,.35,.1],[2300,.02,.2,0]]);this.hit=false;
    }
    render(L,R){
      const {x,b,end}=this;b.fill(0);this.shots.render();
      for(let i=0;i<N;i++){
        const t=this.t+i/rate,e=t<end?(t/end)**.6*(1-t/end*.25):exp(-(t-end)/.012);
        x[i]=e*(.055*this.dice.span(-1,1)*(1+.6*sin(K.TAU*(70+340*t)*t))+b[i]);
      }
      if(!this.hit&&this.t>=end){this.hit=true;this.stop.hit[0]=.42;this.shots.stop()}
      this.f.set(900+5200*min(1,this.t/end));this.f.band(x);
      K.mix(L,x,1,1);K.mix(R,x,1,1);this.stop.render(L,R,1,1,null);
      this.t+=N/rate;return this.t<end+.35;
    }
  }

  K.Cues=class{
    constructor(clips){this.clips=clips;this.dice=new K.Dice(5);this.blows=[];this.objects=[]}
    play(name,value){
      if(name==='go'||name==='finish')this.objects.push(new Horn(name==='go'?.42:1.5,this.dice));
      else if(name==='warn')this.objects.push(new Buzzer());
      else if(name==='shutter')this.objects.push(new Shutter(this.clips.cloth,this.dice));
      // A knob sounds a little higher near its end.
      const bend=name==='change'&&value>=0?.86+.3*min(1,value):1;
      for(const [at,g,scrape,modes] of table[name]??[]){
        const solid=new K.Solid(),big=modes===bell;
        solid.set(modes.map(([hz,t,a],i)=>[hz*bend*this.dice.span(.985,1.015),t*3,a*(big?.16:.5),i%2?.15:-.15]));
        this.blows.push({at:Math.round(at*rate),g:g*this.dice.span(.9,1.08),scrape,solid,left:Math.round(rate*(big?4:.5))});
      }
    }
    get busy(){return this.blows.length+this.objects.length>0}
    render(L,R){
      if(this.objects.length)this.objects=this.objects.filter(o=>o.render(L,R));
      for(const v of this.blows){
        if(v.at>=0&&v.at<N){
          const h=v.solid.hit;h[v.at]+=v.g;
          for(let i=v.at+1,e=v.g*v.scrape*.5;i<min(N,v.at+60);i++,e*=.93)h[i]+=e*this.dice.span(-1,1);
        }
        v.at-=N;v.left-=N;
        v.solid.render(L,R,1,1,null);
      }
      if(this.blows.length)this.blows=this.blows.filter(v=>v.left>0);
    }
  };
}
