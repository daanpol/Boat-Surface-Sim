// A free turbine engine. Self-contained like dspKit.
//
// No cylinders: a burner that roars, air that is torn by blades and in the
// tailpipe, and wheels whose blades sing at their passing rates. The gas
// producer (n1) and the power turbine (n2) turn on their own, so their lines
// slide past each other whenever the boat jumps or the driver lifts.
export function turbineKit(kit){
  const {RATE,DT,Noise,Line,Svf,Tones,lowCoef,lag,clamp,mix}=kit;
  const BLOCK=16;

  class TurbineEngine{
    constructor(spec,seed=1){
      this.spec=spec;
      const noise=this.noise=new Noise(seed),v=spec.voice;
      this.gasTones=new Tones(v.gas,noise);this.powerTones=new Tones(v.power,noise);
      this.step1=new Float64Array(BLOCK);this.step=new Float64Array(BLOCK);
      this.roar=new Svf(420,.6);this.roar2=new Svf(520,.6);this.rumble=new Svf(90,.7);
      this.tear=new Svf(2600,.55);this.inlet=new Svf(3800,.5);
      this.pipe=new Line(v.pipe[0],300);this.echo=0;
      this.flutter=this.gust=this.dc=0;
      this.state={rpm:spec.idle,n1:60,n2:30,load:.06,running:true,wet:1};
      this.light=0;this.was=true;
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
      const gas=Math.pow(clamp(this.n1,0,1.1),3.2),burn=this.fire*(.12+.88*this.load);
      this.gas=gas;this.burn=burn;
      this.flutter+=lag(.018,dt)*(noise.normal()*2.6-this.flutter);
      this.gust+=lag(.14,dt)*(noise.normal()*6-this.gust);
      this.roar.set(mix(260,560,this.load),.62);this.roar2.set(mix(420,980,this.load),.55);
      this.tear.set(mix(1500,3000,this.load),.5);
      this.delay=Math.max(3,2*v.pipe[0]/mix(480,640,this.load)*RATE/2);
      const w1=this.n1*spec.gas.rpm/60*DT,w2=this.n2*spec.rated/60*DT;
      this.step1.fill(w1);this.step.fill(w2);
      const tone=(tones,share)=>{
        for(let k=0;k<tones.list.length;k++){
          const t=tones.list[k];
          tones.gain[k]=t.gain*Math.pow(clamp(share,0,1.15),t.rise??4)*(t.by==='load'?.3+.7*this.load:1);
        }
      };
      tone(this.gasTones,this.n1);tone(this.powerTones,this.n2);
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
      const {noise,spec,roar,roar2,rumble,tear,inlet,pipe}=this,v=spec.voice;
      const alive=1+.2*this.flutter+.13*this.gust;
      const deep=v.roar*this.burn*Math.max(.2,alive)+v.roar*1.3*this.light;
      const tearing=v.tear*this.gas*(.35+.65*this.load),air=v.inlet*this.gas,low=v.rumble*this.burn*(1+.25*this.gust);
      for(let s=0;s<count;s++){
        const a=noise.white(),b=noise.white();
        roar.tick(a);roar2.tick(roar.band+.35*roar.low);rumble.tick(a);tear.tick(b);inlet.tick(noise.white());
        // Hot gas leaves in shreds: strong bursts, weak gaps.
        const rip=tear.band*(1+.9*Math.abs(roar.band));
        let y=deep*(roar2.low*1.1+.25*roar2.band)+tearing*rip+low*rumble.band;
        // The short wide tailpipe colours everything that comes out.
        const back=pipe.read(this.delay);
        this.echo+=.35*(-.42*(y+back)-this.echo);
        pipe.write(this.echo);
        y+=back*.8;
        out.exhaust[at+s]+=y;
        out.intake[at+s]+=air*(inlet.band+.3*inlet.low);
      }
      this.gasTones.add(out.intake,at,count,this.step1);
      this.powerTones.add(out.mech,at,count,this.step);
    }
  }
  return {TurbineEngine};
}
