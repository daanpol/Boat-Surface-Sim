// A free turbine engine. Self-contained like dspKit.
//
// No cylinders: a burner that roars, air that is torn by blades and in the
// tailpipe, and wheels whose blades sing at their passing rates. The gas
// producer (n1) and the power turbine (n2) turn on their own, so their lines
// slide past each other whenever the boat jumps or the driver lifts.
export function turbineKit(kit){
  const {RATE,DT,BLOCK,Noise,Svf,Tones,lineSize,lag,clamp,mix}=kit;

  class TurbineEngine{
    constructor(spec,seed=1){
      this.spec=spec;
      const noise=this.noise=new Noise(seed),v=spec.voice;
      this.gasTones=new Tones(v.gas,noise);this.powerTones=new Tones(v.power,noise);
      for(const k of ['step1','step','a','b','c'])this[k]=new Float64Array(BLOCK);
      this.roar=new Svf(420,.6);this.roar2=new Svf(520,.6);this.rumble=new Svf(90,.7);
      this.tear=new Svf(2600,.55);this.inlet=new Svf(3800,.5);
      // Tailpipe, there and back.
      this.pipe=new Float32Array(lineSize(v.pipe*2,460));this.at=0;this.echo=0;
      this.flutter=this.gust=this.light=0;
      this.state={rpm:spec.idle,n1:60,n2:30,load:.06,running:true,wet:1};
      this.jump();
    }
    set(state){Object.assign(this.state,state)}
    jump(){
      const s=this.state;
      this.n1=s.n1/100;this.n2=s.rpm/this.spec.rated;this.load=s.load;this.was=s.running;
      this.fire=s.running?1:0;
      this.control();
    }
    control(){
      const {spec,state:s,noise}=this,dt=BLOCK*DT,v=spec.voice;
      this.n1+=lag(.04,dt)*(s.n1/100-this.n1);
      this.n2+=lag(.03,dt)*(s.rpm/spec.rated-this.n2);
      this.load+=lag(.05,dt)*(s.load-this.load);
      // The burner lights with a thump.
      if(s.running&&!this.was)this.light=1;
      this.was=s.running;
      this.light*=Math.exp(-dt/.35);
      this.fire+=lag(.25,dt)*((s.running?1:0)-this.fire);
      this.gas=Math.pow(clamp(this.n1,0,1.1),3.2);this.burn=this.fire*(.12+.88*this.load);
      this.flutter+=lag(.018,dt)*(noise.normal()*2.6-this.flutter);
      this.gust+=lag(.14,dt)*(noise.normal()*6-this.gust);
      this.roar.set(mix(260,560,this.load),.62);this.roar2.set(mix(420,980,this.load),.55);
      this.tear.set(mix(1500,3000,this.load),.5);
      this.delay=2*v.pipe/mix(480,640,this.load)*RATE;
      this.step1.fill(this.n1*spec.gas.rpm/60*DT);this.step.fill(this.n2*spec.rated/60*DT);
      const tune=(tones,share)=>tones.list.forEach((t,k)=>{
        tones.gain[k]=t.gain*Math.pow(clamp(share,0,1.15),t.rise??4)*(t.by==='load'?.3+.7*this.load:1);
      });
      tune(this.gasTones,this.n1);tune(this.powerTones,this.n2);
    }
    render(n,out,shaft){
      for(let at=0;at<n;at+=BLOCK){
        const count=Math.min(BLOCK,n-at);
        this.control();
        this.block(at,count,out);
        if(shaft)shaft.set(count===BLOCK?this.step:this.step.subarray(0,count),at);
      }
    }
    block(at,count,out){
      const {noise,spec,roar,roar2,rumble,tear,inlet,pipe,delay,a,b,c}=this,v=spec.voice,m=pipe.length-1;
      const deep=v.roar*this.burn*Math.max(.2,1+.2*this.flutter+.13*this.gust)+v.roar*1.3*this.light;
      const tearing=v.tear*this.gas*(.35+.65*this.load),air=v.inlet*this.gas,low=v.rumble*this.burn*(1+.25*this.gust);
      noise.fill(a,count);noise.fill(b,count);
      roar.run(a,count);rumble.run(a,count);tear.run(b,count);
      for(let s=0;s<count;s++)c[s]=roar.band[s]+.35*roar.low[s];
      roar2.run(c,count);
      noise.fill(c,count);inlet.run(c,count);
      let {echo,at:i}=this;
      for(let s=0;s<count;s++){
        i=(i+1)&0xfffffff;
        // Hot gas leaves in shreds: strong bursts, weak gaps.
        const rip=tear.band[s]*(1+.9*Math.abs(roar.band[s]));
        const y=deep*(roar2.low[s]*1.1+.25*roar2.band[s])+tearing*rip+low*rumble.band[s];
        // The short wide tailpipe colours everything that comes out.
        const q=i+m+1-delay,k=q|0,back=pipe[k&m]+(q-k)*(pipe[(k+1)&m]-pipe[k&m]);
        echo+=.35*(-.42*(y+back)-echo);
        pipe[i&m]=echo;
        out.exhaust[at+s]+=y+back*.8;
        out.intake[at+s]+=air*(inlet.band[s]+.3*inlet.low[s]);
      }
      this.echo=echo;this.at=i;
      this.gasTones.add(out.intake,at,count,this.step1);
      this.powerTones.add(out.mech,at,count,this.step);
    }
  }
  return {TurbineEngine};
}
