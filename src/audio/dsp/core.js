// Audio thread. The whole scene for one listener: takes the engines and one
// frame of numbers per picture, gives two ears.
export function core(K){
  const {max,min,exp}=Math;
  const N=K.block,S=K.slots,rate=K.rate;
  const pair=()=>[K.fresh(),K.fresh()];
  const buses=['engines','water','blow','wind','heli','places'];

  // The shell of a helmet: dull, with a hum near 280 Hz and a little leak.
  class Helmet{
    constructor(){this.on=new K.Glide(0,.05);this.low=[0,1].map(()=>new K.Svf(1250,.6));this.hum=[0,1].map(()=>new K.Svf(280,1.1));this.b=K.fresh()}
    render(to,L,R){
      this.on.set(to);
      const h0=this.on.step(),h1=this.on.next,dh=(h1-h0)/N;
      if(h0<1e-4&&h1<1e-4)return;
      for(const [i,x] of [[0,L],[1,R]]){
        const b=this.b;b.set(x);
        this.low[i].low(b);
        let h=h0;
        for(let j=0;j<N;j++){const wet=.17*x[j]+.62*b[j];x[j]+=(wet-x[j])*h;h+=dh}
        b.set(x);this.hum[i].band(b);
        h=h0;for(let j=0;j<N;j++){x[j]+=.75*h*b[j];h+=dh}
      }
    }
  }

  K.World=class{
    constructor(){this.clips={};this.boat=null;this.build()}
    // Also the way back when a voice ever delivers a bad number.
    build(){
      const {clips}=this;
      this.emitters=Array.from({length:S.count},()=>new K.Emitter());
      this.bus=Object.fromEntries([...buses,'room','ui','near'].map(k=>[k,pair()]));
      this.vol=Object.fromEntries(buses.map(k=>[k,new K.Glide(1,.03)]));
      this.loud=new K.Glide(0,.03);this.power=new K.Glide(0,.014);
      this.water=new K.Water(clips);this.hull=new K.Hull(clips);this.wind=new K.Wind();
      this.heli=new K.Heli(clips);this.weather=new K.Weather(clips);this.places=new K.Places(clips);
      this.crew=new K.Crew(clips);this.cues=new K.Cues(clips);this.cueGain=1;this.idle=99;
      this.room=new K.Room();this.echo=new K.Echo();
      this.helmet=new Helmet();this.lid=[0,1].map(()=>new K.Svf(20000,.6));this.lidHz=20000;
      this.floor=[0,1].map(()=>new K.Svf(27,.72));this.ear=new K.Ear();this.limiter=new K.Limiter();
      this.queue=[];this.frame=null;this.asleep=true;
      // Levels in dB re 20 Pa per bus, the gain of the ear, the least gain of the limiter.
      this.stats={level:-99,ear:0,limit:1};this.meter=Object.fromEntries([...buses,'room'].map(k=>[k,0]));this.tick=0;
    }
    message(m){
      if(m.clips){
        Object.assign(this.clips,m.clips);
        this.load();
      }
      if(m.boat){this.boat=m.boat;this.board()}
      if(m.frame)this.queue.push(m.frame);
      if(m.cue){this.cueGain=m.gain;this.cues.play(m.cue,m.value)}
      if(m.silence)this.power.set(0);
    }
    load(){this.water.load();this.wind.load(this.clips);this.heli.load();this.weather.load();this.places.load()}
    board(){if(this.boat){this.hull.shape(this.boat);this.room.set(this.boat.room)}}
    take(f){
      this.frame=f;
      this.power.set(f.on?1:0);
      if(!f.on)return;
      const cut=f.cut||this.asleep;
      for(let i=0;i<S.count;i++)this.emitters[i].set(f.emitters,i*S.width,cut);
      this.asleep=false;
      for(const k in this.vol)this.vol[k].set(f.volume[k]);
      this.loud.set(f.volume.master);
      this.room.wet.set(f.room);
      this.echo.set(f.echo);
      this.ear.range=f.range;
      const e=this.emitters;
      for(const v of f.events??[]){
        if(v.type==='slam')this.hull.slam(v,e[S.blow].x,e[S.chineP].x,e[S.chineS].x);
        else if(v.type==='cap')this.water.cap(v.i,v);
        else if(v.type==='bolt')this.weather.bolt(v);
        else if(v.type==='call')this.places.call(v,e[S[v.slot]].x);
        else if(v.type==='breath')this.crew.breathe(v);
        else if(v.type==='radio')this.crew.radio(v);
      }
    }
    sleep(){
      if(this.asleep)return;
      this.asleep=true;
      for(const e of this.emitters)e.clear();
      this.echo.clear();this.hull.shots.stop();this.places.shots.stop();
      this.ear.db=null;
    }
    // inputs: up to sixteen mono blocks. now: context time of this block.
    render(inputs,L,R,now){
      while(this.queue.length&&this.queue[0].at<=now+1e-6)this.take(this.queue.shift());
      const p0=this.power.step(),p1=this.power.next,f=this.frame;
      L.fill(0);R.fill(0);
      const {ui}=this.bus;
      if(!f||(p0<1e-4&&p1<1e-4)){
        this.sleep();
        // The interface works while the trial stands still.
        if(this.cues.busy){this.idle=0;this.cues.render(L,R);K.scale(L,this.cueGain,this.cueGain);K.scale(R,this.cueGain,this.cueGain)}
        else if(++this.idle>40)return;
        this.limiter.process(L,R);
        return;
      }
      for(const k in this.bus){this.bus[k][0].fill(0);this.bus[k][1].fill(0)}
      const {emitters:e,bus,hull,water}=this;
      const out={bow:e[S.bow].x,chineP:e[S.chineP].x,chineS:e[S.chineS].x,stern:e[S.stern].x,wake:e[S.wake].x,caps:[e[S.cap0].x,e[S.cap1].x]};
      for(let i=0;i<S.engines;i++){
        const x=inputs[i];
        if(!x)continue;
        const mount=f.mounts[i&3],o=e[i].x,run=hull.engine.run,t=this.echo.in,s=f.echoSend*[1,.5,.25,.2][i&3];
        for(let j=0;j<N;j++){o[j]+=x[j];run[j]+=mount*x[j];t[j]+=s*x[j]}
      }
      const near=bus.near;
      hull.render(f.hull,e[S.blow].x,out.chineP,out.chineS,bus.blow[0],bus.blow[1],bus.engines[0],bus.engines[1]);
      water.render(f.water,out,bus.water[0],bus.water[1],near[0],near[1]);
      if(f.echoSend>0)K.mix(this.echo.in,e[S.blow].x,f.echoSend*.7,f.echoSend*.7);
      this.wind.render(f.wind,bus.wind[0],bus.wind[1]);
      this.heli.render(f.heli,e[S.rotor].x,e[S.turbine].x,bus.heli[0],bus.heli[1]);
      this.weather.render(f.weather,bus.water[0],bus.water[1]);
      this.places.render(f.places,bus.places[0],bus.places[1]);
      for(const i of [0,1])K.mix(bus.water[i],near[i],1,1);
      for(let i=0;i<S.count;i++){
        const b=bus[S.bus[i]];
        e[i].render(f.c,b[0],b[1],this.room.in);
      }
      this.room.render(bus.room[0],bus.room[1]);
      this.echo.render(f.c,bus.room[0],bus.room[1]);
      if((++this.tick&7)===0)for(const k in this.meter)this.meter[k]+=(this.energy(...bus[k])/(2*N)-this.meter[k])*.06;
      // Level of the scene as it is, then the user's own balance.
      const [dl,dr]=this.det??=pair();dl.fill(0);dr.fill(0);
      const d0=this.duck??1,d1=this.duck=hull.duck;
      for(const k of buses){
        // Water and blows never make room for themselves. The ear hardly
        // reacts to a blow, it would close when the sea gets rough.
        const b=bus[k],v=this.vol[k],own=k==='water'||k==='blow',g0=v.step()*(own?1:d0),g1=v.next*(own?1:d1),w=k==='blow'?.22:1;
        for(const [i,to,det] of [[0,L,dl],[1,R,dr]]){K.mix(det,b[i],w,w);K.mix(to,b[i],g0,g1)}
      }
      const g0=this.vol.engines.now,g1=this.vol.engines.next;
      K.mix(L,bus.room[0],g0,g1);K.mix(R,bus.room[1],g0,g1);
      const before=this.energy(L,R);
      this.helmet.render(f.helmet,L,R);
      if(f.lid<19000||this.lidHz<19000){
        this.lidHz*=Math.pow(f.lid/this.lidHz,.07);
        for(const [i,x] of [[0,L],[1,R]]){this.lid[i].set(this.lidHz);this.lid[i].low(x)}
      }
      const loss=before>1e-14?this.energy(L,R)/before:1;
      this.loss=(this.loss??1)+(loss-(this.loss??1))*.05;
      this.ear.listen(dl,dr);
      this.ear.level+=10*Math.log10(max(1e-5,this.loss));
      const from=this.ear.db;this.ear.adapt();
      this.crew.render(ui[0],ui[1]);
      // Nothing below 27 Hz. No speaker plays it and the limiter would work for it.
      this.floor[0].high(L);this.floor[1].high(R);
      const a0=K.gain((from??this.ear.db))*this.loud.step()*p0,a1=K.gain(this.ear.db)*this.loud.next*p1;
      // Breath and radio are inside the helmet and pass the ear as well.
      K.mix(L,ui[0],1,1);K.mix(R,ui[1],1,1);
      K.scale(L,a0,a1);K.scale(R,a0,a1);
      ui[0].fill(0);ui[1].fill(0);
      this.idle=0;
      if(this.cues.busy){this.cues.render(ui[0],ui[1]);K.mix(L,ui[0],this.cueGain,this.cueGain);K.mix(R,ui[1],this.cueGain,this.cueGain)}
      this.limiter.process(L,R);
      if(!Number.isFinite(L[0]+R[0]+L[N-1]+R[N-1]+this.ear.db)){
        L.fill(0);R.fill(0);
        this.build();this.load();this.board();
        return;
      }
      this.stats.level=this.ear.level;this.stats.ear=this.ear.db;this.stats.limit=this.limiter.least;
    }
    levels(){return Object.fromEntries(Object.entries(this.meter).map(([k,v])=>[k,+(10*Math.log10(v+1e-12)+120).toFixed(1)]))}
    energy(L,R){let s=0;for(let i=0;i<N;i++)s+=L[i]*L[i]+R[i]*R[i];return s}
  };
}
