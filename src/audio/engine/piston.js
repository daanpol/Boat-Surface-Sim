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
  const {RATE,DT,TAU,Noise,Line,Modes,lowCoef,lag,clamp,mix}=kit;
  const GAMMA=1.33,AIR=1.4,PA20=101325/20; // one atmosphere in output units
  const BLOCK=16;

  // Pipe pieces behind a collector, up to the mouth. A step in area reflects,
  // so a silencer, a cone or the leg of an outboard are just pieces of
  // different width.
  class Tail{
    constructor(pieces,stretch){
      this.n=pieces.length;
      this.length=pieces.map(p=>p[0]*stretch);
      this.area=pieces.map(p=>p[1]);
      this.out=this.length.map(l=>new Line(l,300));
      this.back=this.length.map(l=>new Line(l,300));
      this.delay=new Float64Array(this.n);
      this.step=Float64Array.from(pieces.slice(1),(p,i)=>(pieces[i][1]-p[1])/(pieces[i][1]+p[1]));
      this.radius=Math.sqrt(this.area[this.n-1]/Math.PI);
      this.lost=this.echo=this.before=this.speed=0;
    }
  }

  class PistonEngine{
    constructor(spec,seed=1){
      this.spec=spec;
      const noise=this.noise=new Noise(seed),g=spec.geometry,v=g.valves,e=spec.exhaust,i=spec.intake,s=spec.voice;
      const n=this.n=g.bank.length;
      this.revs=spec.kind==='petrol2'?1:2;             // turns per working cycle
      const cycle=this.revs*360;
      // Cylinders.
      this.swept=Math.PI/4*g.bore**2*g.stroke;
      this.clear=this.swept/(g.compression-1);
      this.rod=g.stroke/2/g.rod;
      this.evo=v.evo/cycle;this.evc=v.evc/cycle;this.ivo=v.ivo/cycle;this.ivc=v.ivc/cycle;
      this.offset=Float64Array.from({length:n},(_,k)=>g.angles?g.angles[k]/cycle:k/n);
      this.co=this.offset.map(o=>Math.cos(TAU*o*this.revs));
      this.so=this.offset.map(o=>Math.sin(TAU*o*this.revs));
      this.stage=new Uint8Array(n).fill(2);            // 0 closed after the fire, 1 a valve is open, 2 compression
      this.p=new Float64Array(n).fill(1);
      this.burnt=new Float64Array(n).fill(1);          // how well the present cycle burns
      this.missed=new Uint8Array(n);
      this.level=Float64Array.from({length:n},()=>1+s.uneven*noise.normal());
      this.turn=0;this.w=this.goal=spec.idle/60*TAU;
      this.push=this.pushMean=this.lead=0;
      // Exhaust runners meet in one collector per bank.
      this.runOut=e.runner.map(l=>new Line(l,330));
      this.runBack=e.runner.map(l=>new Line(l,330));
      this.runLost=new Float64Array(n);
      this.runDelay=new Float64Array(n);
      const bank=Array.from(g.bank,Number);
      this.groups=Array.from({length:Math.max(...bank)+1},(_,b)=>Int32Array.from(bank.map((x,k)=>x===b?k:-1).filter(k=>k>=0)));
      this.bank=Int32Array.from(bank);
      this.tails=this.groups.map((_,b)=>new Tail(e.tail,b?1+(e.skew??.05):1));
      this.popping=new Float64Array(this.groups.length);
      this.fuel=0;
      // Intake: one runner stands for all, a plenum, a throttle, a duct.
      this.inOut=new Line(i.runner[0],330);this.inBack=new Line(i.runner[0],330);
      this.duct=new Line(i.duct[0],330);this.ductBack=new Line(i.duct[0],330);
      this.inDelay=Math.max(2,i.runner[0]/350*RATE);this.ductDelay=Math.max(2,i.duct[0]/345*RATE);
      this.ductRadius=Math.sqrt(i.duct[1]/Math.PI);
      this.plenum=this.pullMean=this.ductEcho=this.ductBefore=this.drawing=0;
      this.kDuctEcho=lowCoef(.75*345/(TAU*this.ductRadius));
      this.kDuctMouth=lowCoef(1.2*343/(TAU*this.ductRadius));
      // Block and covers.
      this.modes=new Modes(s.modes);
      this.tapFast=this.tapSlow=0;
      this.kFast=Math.exp(-DT/.00012);this.kSlow=Math.exp(-DT/.0009);
      this.kPipe=lowCoef(e.damp??9000);
      this.kMouth=lowCoef(1.2*343/(TAU*this.tails[0].radius));
      // Turbulence has most of its energy at low frequencies.
      this.kHiss=lowCoef(s.hiss??2600);this.hissGain=Math.sqrt(3*(2-this.kHiss)/this.kHiss);
      this.hiss=0;
      this.kFar=lowCoef(s.edge??5200);
      this.exLow=this.exFar=this.inLow=0;
      this.state={rpm:spec.idle,load:.15,throttle:0,boost:0,cut:0,wet:1,slip:0,map:.4,glide:.02};
      this.jump();
    }

    // Targets from the powertrain, once per frame.
    set(state){Object.assign(this.state,state)}
    // Take over the state at once, after a pause or a reset.
    jump(){
      const s=this.state;
      this.w=this.goal=s.rpm/60*TAU;this.load=s.load;this.map=s.map;this.open=s.throttle;
      this.heat=clamp(s.load,.05,1);
      this.control();
    }

    // Everything that changes slowly.
    control(){
      const {spec,state:s}=this,dt=BLOCK*DT,voice=spec.voice,full=spec.rated/60*TAU;
      this.goal+=lag(s.glide,dt)*(s.rpm/60*TAU-this.goal);
      this.load+=lag(.012,dt)*(s.load-this.load);
      this.map+=lag(.02,dt)*(s.map-this.map);
      this.open+=lag(.03,dt)*(clamp(.85*s.throttle+.15*this.load+.015,0,1)-this.open);
      const rev=this.rev=this.w/full;
      this.heat+=lag(.3,dt)*(clamp(this.load*(.3+.7*rev),0,1)-this.heat);
      const [cold,hot]=spec.exhaust.speed,c=this.c=mix(cold,hot,Math.sqrt(this.heat));
      // The stream carries waves along on their way out and holds them back
      // on their way in.
      const stream=.22*this.load*Math.min(1.1,rev);
      const {runner}=spec.exhaust;
      for(let k=0;k<this.n;k++)this.runDelay[k]=Math.max(2,runner[k]/(c*1.07)*RATE);
      this.outward=1/(1+stream);this.inward=1/(1-stream);
      for(const t of this.tails){
        for(let i=0;i<t.n;i++)t.delay[i]=Math.max(2,t.length[i]/c*RATE);
      }
      this.kEcho=lowCoef(.75*c/(TAU*this.tails[0].radius));
      this.flowOut=c*1.16;
      // Near idle little fresh charge meets much old gas and burns badly.
      this.idling=clamp((.36-this.load)/.24,0,1)*clamp((2.6-this.w/(spec.idle/60*TAU))/1.3,0,1);
      this.missing=voice.miss*this.idling;
      this.spread=voice.spread*(1+3*this.idling);
      this.swing=voice.sway*Math.min(1,(spec.idle/60*TAU/Math.max(1,this.w))**2)*this.w;
      this.lift=clamp((.2-this.load)/.12,0,1)*clamp((rev-.3)/.3,0,1);   // closed throttle at speed
    }

    // Cylinder k lights. How well does it burn?
    fire(k){
      const {noise,spec}=this,v=spec.voice;
      let q;
      if(this.state.cut>.5&&spec.kind!=='diesel4')q=0;
      else if(this.missed[k]){q=1.12+.1*noise.white();this.missed[k]=0}
      else if(noise.unit()<this.missing)q=.02+.35*noise.unit();
      else q=(1+this.spread*noise.normal())*(1-v.lope*this.idling*noise.unit());
      this.burnt[k]=q=q<0?0:q>1.4?1.4:q;
      if(q<.4){this.missed[k]=1;this.fuel=Math.min(4,this.fuel+this.load)}
      // The pressure rise shakes the block. A diesel knocks at idle too.
      this.tapSlow+=v.knock*(spec.kind==='diesel4'?.5+.5*this.load:.12+.88*this.load)*q*this.level[k];
      this.push+=q*(.1+this.load);
    }

    // The exhaust valve opens on what the fire has left in the cylinder.
    release(k){
      const {spec,map,noise}=this,b=spec.burn,v=spec.voice;
      const q=this.burnt[k]*this.level[k]*(spec.kind==='diesel4'?this.load:1);
      this.p[k]=map*b.fill*(b.cold+(b.hot-b.cold)*q);
      // Unburnt mixture lights in the hot pipe after a lift or a cut.
      const chance=v.crackle*(this.lift*.5+Math.min(1,this.fuel)*.5)*this.heat;
      if(chance>0&&noise.unit()<chance){
        this.popping[this.bank[k]]+=v.pop*(.15+.85*noise.unit()**3);
        this.fuel=Math.max(0,this.fuel-.7);
      }
    }

    render(n,out){
      for(let at=0;at<n;at+=BLOCK){
        this.control();
        this.block(at,Math.min(BLOCK,n-at),out);
      }
    }

    block(at,count,out){
      const {noise,spec,n,stage,p,co,so,offset,evo,evc,ivo,ivc,swept,clear,rod}=this;
      const {runOut,runBack,runDelay,runLost,groups,tails,modes,kPipe,kEcho,kFast,kSlow,popping}=this;
      const voice=spec.voice,e=spec.exhaust,inlet=spec.intake,valves=spec.geometry.valves;
      const c=this.c,cycle=TAU*this.revs;
      const Yrun=e.area*c/GAMMA,Yin=inlet.runner[1]*350/AIR,Yduct=inlet.duct[1]*345/AIR;
      const Gout=this.flowOut*Math.sqrt(2/GAMMA),Gin=350*Math.sqrt(2/AIR),choke=.58*this.flowOut;
      const Ythr=Yduct*Math.pow(this.open,1.3),Ygap=2*Yduct*Ythr/(Yduct+Ythr);
      const steep=.88*(voice.steep??1),{outward,inward,map}=this;
      const kGoal=lag(.004),kFill=AIR/inlet.plenum*DT,wasOut=evc-evo,wasIn=ivc-ivo;
      const decay=Math.exp(-this.w*DT/1.1),{kHiss,hissGain,kMouth,kFar}=this,radiate=RATE*PA20/(4*Math.PI*c);
      for(let s=0;s<count;s++){
        // Crank. Every fire pushes it, every compression holds it back.
        this.w+=kGoal*(this.goal-this.w);
        this.push*=decay;
        this.pushMean+=(this.push-this.pushMean)*DT*6;
        this.lead+=(this.push-this.pushMean)*this.w*DT*2.2-this.lead*DT*14;
        const w=this.w+this.swing*this.lead;
        let turn=this.turn+w/cycle*DT;
        if(turn>=1)turn-=1;
        this.turn=turn;
        const C=Math.cos(turn*cycle),S=Math.sin(turn*cycle);

        this.hiss+=kHiss*(noise.white()-this.hiss);
        const hiss=this.hiss*hissGain;
        const inWave=this.inBack.read(this.inDelay);
        let pull=0,drawing=0;
        // Valves that share the runner see each other's stream.
        const shared=this.drawing>1?this.drawing:1;
        for(let k=0;k<n;k++){
          let f=turn-offset[k];
          if(f<0)f+=1;
          let st=stage[k];
          if(st===2){if(f<.5){st=stage[k]=0;this.fire(k)}}
          if(st===0){if(f>=evo){st=stage[k]=1;this.release(k);this.tapFast+=voice.valve*.4*this.rev}}
          runLost[k]+=kPipe*(runBack[k].read(runDelay[k]*inward)-runLost[k]);
          let a=runLost[k]*.97;
          if(st===1){
            const cc=C*co[k]+S*so[k],ss=S*co[k]-C*so[k],P=p[k];
            const V=clear+.5*swept*(1-cc+.5*rod*ss*ss);
            let flow=P*.5*swept*w*ss*(1+rod*cc);
            if(f<evc){
              const x=2*(f-evo)/wasOut-1,h=1-x*x,A=valves.out*h*Math.sqrt(h);
              const G=A*Gout,gate=G*G/Yrun,D=P-1-2*a,r=Math.sqrt(gate*gate+4*G*G*(D<0?-D:D));
              let U=D<0?.5*(gate-r):.5*(r-gate);
              const port=1+2*a,most=A*choke*P/(port>.4?port:.4);
              if(U>most)U=most;
              const z=U/Yrun;
              flow+=U*(port+z);
              // The jet past the valve is turbulent.
              a+=z*(1+voice.rasp*hiss);
            }
            if(f>ivo){
              const x=2*(f-ivo)/wasIn-1,h=1-x*x;
              if(h>0){
                let port=map+2*inWave;
                if(port<.1)port=.1;
                const A=valves.in*h*Math.sqrt(h),G=A*Gin,gate=G*G*shared/Yin,D=port-P,r=Math.sqrt(gate*gate+4*G*G*(D<0?-D:D));
                const U=D<0?.5*(gate-r):.5*(r-gate);
                pull+=U;flow-=U*port;drawing++;
              }
            }
            const q=P-GAMMA/V*flow*DT;
            p[k]=q<.05?.05:q>12?12:q;
            if(f>=ivc){stage[k]=2;this.tapFast+=voice.valve*this.rev*(.6+.8*noise.unit())}
          }
          runOut[k].write(a);
        }
        this.drawing=drawing;

        // Exhaust: collectors, tail pieces, mouths.
        let ex=0,blow=0;
        for(let b=0;b<groups.length;b++){
          const g=groups[b],t=tails[b],m=g.length,last=t.n-1,Yt=t.area[0]*c/GAMMA;
          let sum=0;
          for(let j=0;j<m;j++)sum+=runOut[g[j]].shock(runDelay[g[j]]*outward,steep);
          let pop=0;
          if(popping[b]>1e-4){pop=popping[b]*(.7+.6*noise.white());popping[b]*=.982}
          const inT=t.back[0].read(t.delay[0]*inward);
          const join=2*(sum*Yrun+(inT+pop)*Yt)/(m*Yrun+Yt);
          for(let j=0;j<m;j++)runBack[g[j]].write(join-runOut[g[j]].last);
          t.out[0].write(join-inT);
          let a=t.out[0].shock(t.delay[0]*outward,steep);
          for(let i=0;i<last;i++){
            const r=t.step[i],y=t.back[i+1].read(t.delay[i+1]*inward);
            t.out[i+1].write(a*(1+r)-r*y);
            t.back[i].write(r*a+(1-r)*y);
            a=t.out[i+1].shock(t.delay[i+1]*outward,steep);
          }
          t.lost+=kPipe*(a-t.lost);a=t.lost;
          t.echo+=kEcho*(-.93*a-t.echo);
          t.back[last].write(t.echo);
          const u=a-t.echo,M=u/GAMMA,d=(u-t.before)*t.area[last];
          t.before=u;
          ex+=b?d*e.far:d;
          blow+=M*M*(M<0?-M:M);
        }
        // Above the size of the mouth a pipe no longer radiates like a point.
        // The stream tears the air beside it: jet noise, loud with its speed.
        this.exLow+=kMouth*(ex*radiate-this.exLow);
        this.exFar+=kFar*(this.exLow+voice.jet*blow*hiss-this.exFar);

        // Intake. Only the pulsation counts, the mean stream is silent.
        this.pullMean+=(pull-this.pullMean)*DT*12;
        this.inOut.write(inWave-(pull-this.pullMean)/Yin);
        const arrive=this.inOut.read(this.inDelay),fromDuct=this.ductBack.read(this.ductDelay);
        const through=Ygap*(fromDuct-.5*this.plenum);
        this.plenum+=kFill*(Yin*(2*arrive-this.plenum)+through);
        this.inBack.write((this.plenum-arrive)*.96);
        this.duct.write(fromDuct-through/Yduct);
        const am=this.duct.read(this.ductDelay);
        this.ductEcho+=this.kDuctEcho*(-.94*am-this.ductEcho);
        this.ductBack.write(this.ductEcho);
        const ui=am-this.ductEcho,di=(ui-this.ductBefore)*RATE*inlet.duct[1]/(4*Math.PI*345)*PA20;
        this.ductBefore=ui;
        this.inLow+=this.kDuctMouth*(di-this.inLow);

        // Block.
        const hit=noise.white()*(this.tapFast+this.tapSlow)+.35*this.tapSlow;
        this.tapFast*=kFast;this.tapSlow*=kSlow;

        out.exhaust[at+s]=this.exFar;
        out.intake[at+s]=this.inLow;
        out.mech[at+s]=modes.tick(hit);
        out.prop[at+s]=0;
      }
    }
  }
  return {PistonEngine};
}
