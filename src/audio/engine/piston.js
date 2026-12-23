// A piston engine as a source of sound. Self-contained like dspKit.
//
// Every cylinder is a real volume with a piston. When its exhaust valve
// opens, the hot charge blows down through a compressible nozzle into its own
// runner, the piston pushes out the rest, and the waves run through runners,
// collectors and tail pipes with their lengths, areas and gas temperature.
// Nothing here is a loop: cycle to cycle variation, missed fires, a cut by the
// rev limiter or a closed throttle change the pressure in the cylinder, and
// the sound follows from that.
export function pistonKit(kit){
  const {RATE,DT,TAU,Noise,Line,Modes,Svf,lowCoef,lag,clamp,mix,step01}=kit;
  const GAMMA=1.33,ATM=101325,UNIT=ATM/20;
  const BLOCK=32;

  // Series of pipe pieces behind a collector, up to the mouth. A step in area
  // reflects, so a chamber, a cone or the leg of an outboard are just a few
  // pieces of different width.
  class Tail{
    constructor(pieces,slowest){
      this.n=pieces.length;
      this.length=pieces.map(p=>p[0]);
      this.area=pieces.map(p=>p[1]);
      this.out=pieces.map(p=>new Line(p[0],slowest));
      this.back=pieces.map(p=>new Line(p[0],slowest));
      this.delay=new Float64Array(this.n);
      this.step=pieces.slice(1).map((p,i)=>(pieces[i][1]-p[1])/(pieces[i][1]+p[1]));
      this.radius=Math.sqrt(this.area[this.n-1]/Math.PI);
      this.reflect=this.prev=this.lost=this.speed=0;
    }
    tune(c,wide=1){
      for(let i=0;i<this.n;i++)this.delay[i]=Math.max(2,this.length[i]/c*RATE);
      this.kr=lowCoef(.75*c/(TAU*this.radius)*wide);
    }
  }

  class PistonEngine{
    constructor(spec,seed=1){
      this.spec=spec;
      const noise=this.noise=new Noise(seed);
      const g=spec.geometry,n=this.n=g.bank.length;
      this.stroke=spec.kind==='petrol2'?1:2;            // revolutions per working cycle
      this.swept=Math.PI/4*g.bore**2*g.stroke;
      this.clear=this.swept/(g.compression-1);
      this.rod=g.stroke/2/g.rod;
      const turn=this.stroke*360;
      const v=g.valves;
      this.evo=v.evo/turn;this.evc=v.evc/turn;this.ivo=v.ivo/turn;this.ivc=v.ivc/turn;
      this.outArea=v.out;this.inArea=v.in;
      this.turn=0;this.w=0;this.wTarget=0;
      this.offset=Float64Array.from({length:n},(_,k)=>(g.angles?g.angles[k]/turn:k/n));
      this.co=this.offset.map(o=>Math.cos(TAU*o*this.stroke));
      this.so=this.offset.map(o=>Math.sin(TAU*o*this.stroke));
      this.stage=new Uint8Array(n).fill(2);
      this.p=new Float64Array(n).fill(1);
      this.q=new Float64Array(n).fill(1);              // how well the present cycle burns
      this.fresh=new Float64Array(n);                  // memory of a missed fire
      this.level=Float64Array.from({length:n},()=>1+spec.voice.uneven*noise.normal());
      this.lead=Float64Array.from({length:n},()=>1+.35*spec.voice.uneven*noise.normal());
      // Runners, one per cylinder, meet in collectors.
      const e=spec.exhaust;
      this.runOut=e.runner.map(l=>new Line(l,330));
      this.runBack=e.runner.map(l=>new Line(l,330));
      this.runLength=e.runner;
      this.runDelay=new Float64Array(n);
      this.runLoss=new Float64Array(n);
      this.bank=Array.from(g.bank,Number);
      this.groups=Array.from({length:Math.max(...this.bank)+1},(_,b)=>this.bank.map((x,k)=>x===b?k:-1).filter(k=>k>=0));
      this.tails=this.groups.map((_,b)=>new Tail(e.tail.map(([l,a])=>[l*(1+(b?e.skew??.04:0)),a]),300));
      this.runArea=e.area;
      this.pops=new Float64Array(this.groups.length);
      this.popShape=new Float64Array(this.groups.length);
      this.mouthDelay=new Line(1.2,300);
      this.wetFilter=new Svf(900,.6);this.hubFilter=new Svf(300,.6);this.hubFilter2=new Svf(420,.7);
      this.bubble=new Svf(420,.9);
      // Intake.
      const i=spec.intake;
      this.inOut=new Line(i.runner[0],330);this.inBack=new Line(i.runner[0],330);
      this.duct=new Line(i.duct[0],330);this.ductBack=new Line(i.duct[0],330);
      this.inDelay=i.runner[0]/350*RATE;this.ductDelay=i.duct[0]/345*RATE;
      this.plenum=0;this.ductReflect=this.ductPrev=0;
      this.ductRadius=Math.sqrt(i.duct[1]/Math.PI);
      this.kDuct=lowCoef(.75*345/(TAU*this.ductRadius));
      this.hiss=new Svf(3600,.8);
      // Mechanical noise.
      this.modes=new Modes(spec.voice.modes);
      this.tick1=this.tick2=0;
      this.k1=Math.exp(-DT/.00012);this.k2=Math.exp(-DT/.0009);
      this.whine=spec.voice.whine??[];
      this.crank=0;
      this.breath=0;this.slow=0;this.gargle=0;this.spit=0;
      this.lp=new Float64Array(8);
      this.kLoss=lowCoef(9000);
      this.dc=new Float64Array(4);
      this.state={rpm:spec.idle,load:.15,throttle:0,boost:0,limiter:0,wet:1,slip:0,map:.4};
      this.map=.4;this.load=.15;this.heat=.2;this.cutClock=0;this.cut=0;
      this.kick=0;
      this.snap();
      this.control();
    }

    // Targets from the powertrain, about sixty times a second.
    set(state){Object.assign(this.state,state)}
    snap(){
      const s=this.state;
      this.w=this.wTarget=s.rpm/60*TAU;
      this.load=s.load;this.map=s.map;
    }

    // Everything that changes slowly, every 32 samples.
    control(){
      const {spec,state:s}=this,dt=BLOCK*DT,voice=spec.voice;
      const kw=lag(s.glide??.02,dt);
      this.wTarget+=kw*(s.rpm/60*TAU-this.wTarget);
      this.load+=lag(.012,dt)*(s.load-this.load);
      this.map+=lag(.02,dt)*(s.map-this.map);
      this.heat+=lag(.25,dt)*(clamp(this.load*(.35+.65*this.w/(spec.rated/60*TAU)),0,1)-this.heat);
      const rev=this.w/(spec.rated/60*TAU);
      this.rev=rev;
      const [cold,hot]=spec.exhaust.speed;
      const c=this.c=mix(cold,hot,Math.sqrt(this.heat));
      for(let k=0;k<this.n;k++)this.runDelay[k]=Math.max(2,this.runLength[k]/(c*1.06)*RATE);
      for(const t of this.tails)t.tune(c);
      this.cPort=c*1.14;
      // Idle is uneven because little fresh charge meets much old gas.
      this.idleness=clamp((.34-this.load)/.26,0,1)*clamp((2.4-this.w/(spec.idle/60*TAU))/1.2,0,1);
      this.miss=voice.miss*this.idleness;
      this.spread=voice.spread*(1+3.2*this.idleness);
      // The rev limiter cuts the spark in short bursts.
      const L=s.limiter;
      if(L>.02){
        this.cutClock+=dt*mix(17,11,L);
        if(this.cutClock>=1)this.cutClock-=1;
        this.cut=this.cutClock<L?1:0;
      }else this.cut=this.cutClock=0;
      this.steep=voice.steep??1;
      // Slow wander of water in the pipe and of the governor.
      this.slow+=lag(.5,dt)*(this.noise.normal()-this.slow);
      this.wet=clamp(s.wet,0,1);
    }

    // The mixture of cylinder k lights. Decide how well it burns.
    fire(k){
      const {noise,spec}=this,v=spec.voice;
      let q=1+this.spread*noise.normal();
      if(this.cut&&spec.kind!=='diesel4'){q=0}
      else if(this.fresh[k]>0){q=1.12+.08*noise.white();this.fresh[k]=0}
      else if(noise.unit()<this.miss)q=.05+.4*noise.unit();
      else if(this.idleness>.2)q*=1-.35*this.idleness*noise.unit()*v.lope;
      q=q<0?0:q>1.5?1.5:q;
      if(q<.5)this.fresh[k]=1;
      this.q[k]=q;
      // Pressure rise shakes the block. A diesel knocks at low speed too.
      const knock=v.knock*(spec.kind==='diesel4'?.35+.65*this.load:.15+.85*this.load)*q;
      this.tick2+=knock*this.level[k];
      this.kick+=q*this.load;
    }

    // Exhaust valve opens: the state of the gas that is left in the cylinder.
    release(k){
      const {spec,map}=this,b=spec.burn;
      const q=this.q[k]*this.level[k];
      const share=spec.kind==='diesel4'?this.load:1;
      this.p[k]=map*b.fill*(b.cold+(b.hot-b.cold)*q*share);
      if(q<.5&&this.load>.25)this.fuel=Math.min(3,(this.fuel??0)+.5);
      const v=spec.voice;
      // Unburnt mixture lights in the hot pipe after a lift or a cut.
      const chance=v.crackle*((this.fuel??0)*.35+(this.overrun??0))*this.heat;
      if(chance>0&&this.noise.unit()<chance){
        const g=this.bank[k];
        this.pops[g]=(.25+1.1*this.noise.unit()**2)*v.pop;
        this.popShape[g]=1;
        this.fuel=Math.max(0,(this.fuel??0)-1);
      }
    }

    render(n,out){
      for(let at=0;at<n;at+=BLOCK){
        this.control();
        this.block(at,Math.min(BLOCK,n-at),out);
      }
    }

    block(at,count,out){
      const {noise,spec,n,stage,p,co,so,offset,evo,evc,ivo,ivc,outArea,inArea,swept,clear,rod,bank}=this;
      const {runOut,runBack,runDelay,groups,tails,runArea,modes,tick1,k1,k2,kLoss,level}=this;
      const voice=spec.voice,e=spec.exhaust,inlet=spec.intake;
      const cPort=this.cPort,c=this.c;
      const Yrun=runArea*c/GAMMA,cycle=TAU*this.stroke;
      const Gout=cPort*Math.sqrt(2/GAMMA),Gin=347*Math.sqrt(2/1.4);
      const Yin=inlet.runner[1]*347/1.4,Yduct=inlet.duct[1]*345/1.4;
      const steepRun=this.steep*.86,throttle=clamp(this.state.throttle*.9+.1*this.load+.02,0,1);
      const Ythr=Yduct*Math.pow(throttle,1.4);
      const mapIn=this.map,over=1/(1+0);
      const kGlide=lag(.006);
      const wetStack=e.mouth==='stack',hub=e.mouth==='hub'||e.mouth==='muffled';
      const wet=this.wet;
      for(let s=0;s<count;s++){
        // Crank. Each fire gives the shaft a push, compression slows it.
        this.w+=kGlide*(this.wTarget-this.w);
        const sway=voice.sway*(this.kick-this.kickMean);
        this.kick-=this.kick*this.w*DT*.55;
        this.kickMean+=(this.kick-this.kickMean)*DT*9;
        const w=this.w*(1+(sway>.2?.2:sway<-.2?-.2:sway||0));
        let turn=this.turn+w/cycle*DT;
        if(turn>=1)turn-=1;
        this.turn=turn;
        const theta=turn*cycle,C=Math.cos(theta),S=Math.sin(theta);

        // Intake runner end at the plenum.
        let pull=0;
        const inWave=this.inBack.read(this.inDelay);
        for(let k=0;k<n;k++){
          let f=turn-offset[k];
          if(f<0)f+=1;
          let st=stage[k];
          if(st===2&&f<.5){st=stage[k]=0;this.fire(k)}
          if(st===0&&f>=evo){st=stage[k]=1;this.release(k);this.tick1+=voice.valve*.35*this.rev}
          const back=runBack[k].read(runDelay[k]);
          const lossy=this.runLoss[k]+=kLoss*(back-this.runLoss[k]);
          let sent=lossy*.965;
          if(st===1){
            const cc=C*co[k]+S*so[k],ss=S*co[k]-C*so[k];
            const V=clear+.5*swept*(1-cc+.5*rod*ss*ss),dV=.5*swept*w*ss*(1+rod*cc);
            let P=p[k],flow=P*dV;
            if(f<evc){
              const x=2*(f-evo)/(evc-evo)-1,h=1-x*x,A=outArea*h*Math.sqrt(h);
              const G=A*Gout,gate=G*G/Yrun,port=1+2*sent,D=P-port;
              let U=D>=0?.5*(Math.sqrt(gate*gate+4*G*G*D)-gate):-.5*(Math.sqrt(gate*gate-4*G*G*D)-gate);
              const choke=A*cPort*.58*P/(port>.3?port:.3);
              if(U>choke)U=choke;
              const a=U/Yrun;
              // The jet through the narrow valve is turbulent.
              sent+=a*(1+voice.rasp*noise.white()*Math.abs(a));
              flow+=U*(port+a);
            }
            if(f>ivo){
              const x=2*(f-ivo)/(ivc-ivo)-1,h=1-x*x;
              if(h>0){
                const A=inArea*h*Math.sqrt(h);
                const G=A*Gin,gate=G*G/Yin,port=mapIn+2*inWave,D=port-P;
                const U=D>=0?.5*(Math.sqrt(gate*gate+4*G*G*D)-gate):-.5*(Math.sqrt(gate*gate-4*G*G*D)-gate);
                pull+=U;
                flow-=U*port;
              }
            }
            P-=GAMMA/V*flow*DT;
            p[k]=P<.05?.05:P;
            if(f>=ivc){stage[k]=2;this.tick1+=voice.valve*this.rev*(.7+.6*noise.unit())}
          }
          runOut[k].write(sent);
        }

        // Exhaust: collectors, tails, mouths.
        let mouths=0,flowNoise=0;
        for(let b=0;b<groups.length;b++){
          const g=groups[b],t=tails[b],Yt=t.area[0]*c/GAMMA;
          let sum=0;
          for(let j=0;j<g.length;j++){
            const k=g[j],x=runOut[k].shock(runDelay[k],steepRun);
            sum+=x;
          }
          let pop=0;
          if(this.popShape[b]>1e-4){
            pop=this.pops[b]*this.popShape[b]*(.65+.35*noise.white());
            this.popShape[b]*=.9835;
          }
          const inT=t.back[0].read(t.delay[0]);
          const pJ=2*(sum*Yrun+Yt*(inT+pop))/(g.length*Yrun+Yt);
          for(let j=0;j<g.length;j++){
            const k=g[j];
            runBack[k].write(pJ-runOut[k].last);
          }
          t.out[0].write(pJ-inT);
          let a=t.out[0].shock(t.delay[0],steepRun*.8);
          for(let i=0;i+1<t.n;i++){
            const r=t.step[i],y=t.back[i+1].read(t.delay[i+1]);
            t.out[i+1].write(a*(1+r)-r*y);
            t.back[i].write(r*a+(1-r)*y);
            a=t.out[i+1].shock(t.delay[i+1],steepRun*.8);
          }
          t.lost+=kLoss*(a-t.lost);
          a=t.lost;
          t.reflect+=t.kr*(-a*.94-t.reflect);
          t.back[t.n-1].write(t.reflect);
          const u=a-t.reflect;
          const M=u/GAMMA;
          const jet=voice.jet*M*Math.abs(M)*noise.white();
          const x=u+jet;
          const d=(x-t.prev)*RATE*t.area[t.n-1]/(4*Math.PI*c);
          t.prev=x;
          mouths+=b?d*e.far:d;
          flowNoise+=Math.abs(M);
        }
        mouths*=UNIT;
        // Above the size of the mouth the pipe no longer radiates like a point.
        this.lp[0]+=this.kMouth*(mouths-this.lp[0]);
        let ex=this.lp[0];

        // Intake mouth.
        const arrive=this.inOut.read(this.inDelay);
        // At the valves the runner end is closed apart from the flow drawn in.
        this.inOut.write(inWave-pull/Yin);
        const fromDuct=this.ductBack.read(this.ductDelay);
        const Urun=Yin*(2*arrive-this.plenum);
        const Uthr=2*Yduct*Ythr/(Yduct+Ythr)*(fromDuct-.5*this.plenum);
        this.plenum+=1.4/inlet.plenum*(Urun+Uthr)*DT;
        this.plenum*=.9995;
        this.inBack.write((this.plenum-arrive)*.96);
        this.duct.write(fromDuct-Uthr/Yduct);
        const am=this.duct.read(this.ductDelay);
        this.ductReflect+=this.kDuct*(-am*.95-this.ductReflect);
        this.ductBack.write(this.ductReflect);
        const ui=am-this.ductReflect;
        const di=(ui-this.ductPrev)*RATE*inlet.duct[1]/(4*Math.PI*345)*UNIT;
        this.ductPrev=ui;
        this.lp[1]+=this.kDuctMouth*(di-this.lp[1]);
        const inn=this.lp[1];

        // Mechanical noise.
        const r=noise.white();
        const excite=r*(this.tick1+this.tick2)+this.tick2*.4;
        this.tick1*=k1;this.tick2*=k2;
        let me=modes.tick(excite);

        out.exhaust[at+s]=ex;
        out.intake[at+s]=inn;
        out.mech[at+s]=me;
        out.prop[at+s]=0;
      }
    }
  }
  return {PistonEngine};
}
