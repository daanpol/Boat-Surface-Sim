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
  const {RATE,DT,TAU,Noise,Line,Modes,Svf,Tones,lowCoef,lag,clamp,mix,step01}=kit;
  const GAMMA=1.33,AIR=1.4,PA20=101325/20; // one atmosphere in output units
  const BLOCK=16;
  const turns=rpm=>rpm/60*TAU;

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
      this.mouth=this.area[this.n-1];
      this.radius=Math.sqrt(this.mouth/Math.PI);
      this.lost=this.echo=this.before=0;
    }
  }

  class PistonEngine{
    constructor(spec,seed=1){
      this.spec=spec;
      const noise=this.noise=new Noise(seed),v=spec.voice;
      this.revs=spec.kind==='petrol2'?1:2;             // turns per working cycle
      this.diesel=spec.kind==='diesel4';
      this.cylinders(spec.geometry,v,noise);
      this.pipes(spec.exhaust,spec.geometry.bank);
      this.airbox(spec.intake);
      // Block, covers, cowl. Short knocks and ticks make them ring.
      this.modes=new Modes(v.modes);
      this.tapFast=this.tapSlow=this.rattle=0;
      this.kFast=Math.exp(-DT/.00012);this.kSlow=Math.exp(-DT/(v.knockTime??.0009));
      // Turbulence has most of its energy at low frequencies.
      this.kHiss=lowCoef(v.hiss??2600);this.hissGain=Math.sqrt(3*(2-this.kHiss)/this.kHiss);
      this.hiss=0;
      this.whines=new Tones(v.whines??[],noise);
      this.step=new Float64Array(BLOCK);this.blow=new Float64Array(BLOCK);this.gulp=new Float64Array(BLOCK);
      this.slow=this.lap=this.cover=0;
      this.state={rpm:spec.idle,load:.15,throttle:0,boost:0,belt:0,cut:0,wet:1,way:0,map:.4,running:true,glide:.02};
      this.jump();
    }
    cylinders(g,v,noise){
      const n=this.n=g.bank.length,cycle=this.revs*360,valve=g.valves;
      this.swept=Math.PI/4*g.bore**2*g.stroke;
      this.clear=this.swept/(g.compression-1);
      this.rod=g.stroke/2/g.rod;
      this.evo=valve.evo/cycle;this.evc=valve.evc/cycle;this.ivo=valve.ivo/cycle;this.ivc=valve.ivc/cycle;
      this.offset=Float64Array.from({length:n},(_,k)=>g.angles?g.angles[k]/cycle:k/n);
      this.co=this.offset.map(o=>Math.cos(TAU*o*this.revs));
      this.so=this.offset.map(o=>Math.sin(TAU*o*this.revs));
      this.stage=new Uint8Array(n).fill(2);            // 0 closed after the fire, 1 a valve is open, 2 compression
      this.p=new Float64Array(n).fill(1);
      this.burnt=new Float64Array(n).fill(1);          // how well the present cycle burns
      this.missed=new Uint8Array(n);
      this.level=Float64Array.from({length:n},()=>1+v.uneven*noise.normal());
      this.turn=0;
      this.push=this.pushMean=this.lead=0;
    }
    pipes(e,bank){
      const n=this.n,banks=Array.from(bank,Number);
      this.runOut=e.runner.map(l=>new Line(l,330));
      this.runBack=e.runner.map(l=>new Line(l,330));
      this.runLost=new Float64Array(n);this.runDelay=new Float64Array(n);
      // Runners meet in one collector per bank.
      this.bank=Int32Array.from(banks);
      this.groups=Array.from({length:Math.max(...banks)+1},(_,b)=>Int32Array.from(banks.map((x,k)=>x===b?k:-1).filter(k=>k>=0)));
      this.tails=this.groups.map((_,b)=>new Tail(e.tail,b?1+(e.skew??.05):1));
      this.popping=new Float64Array(this.groups.length);
      this.fuel=0;
      this.kMouth=lowCoef(1.2*343/(TAU*this.tails[0].radius));
      this.kFar=lowCoef(e.edge??5200);
      this.exLow=this.exFar=0;
      this.deep=new Svf(e.deep??300,.7);this.deep2=new Svf((e.deep??300)*1.5,.7);
      this.bubble=new Svf(420,1.1);
      this.spray=0;
    }
    // One runner stands for all, then a plenum, a throttle and a duct.
    airbox(i){
      this.inOut=new Line(i.runner[0],330);this.inBack=new Line(i.runner[0],330);
      this.duct=new Line(i.duct[0],330);this.ductBack=new Line(i.duct[0],330);
      this.inDelay=Math.max(2,i.runner[0]/350*RATE);this.ductDelay=Math.max(2,i.duct[0]/345*RATE);
      const radius=Math.sqrt(i.duct[1]/Math.PI);
      this.plenum=this.pullMean=this.ductEcho=this.ductBefore=this.inLow=0;
      this.drawing=0;
      this.kDuctEcho=lowCoef(.75*345/(TAU*radius));this.kDuctMouth=lowCoef(1.2*343/(TAU*radius));
      this.kBox=lowCoef(i.box??7000);this.inBox=this.inHiss=0;
      this.kBreath=lowCoef(i.breath??3000);
    }

    // Targets from the powertrain, once per frame.
    set(state){Object.assign(this.state,state)}
    // Take over the state at once, after a pause or a reset.
    jump(){
      const s=this.state;
      this.w=this.goal=turns(s.rpm);this.load=s.load;this.map=s.map;this.open=s.throttle;
      this.boost=s.boost;this.belt=s.belt;this.wet=s.wet;this.way=s.way;
      this.heat=clamp(s.load,.05,1);
      this.control();
    }

    // Everything that changes slowly.
    control(){
      const {spec,state:s,noise}=this,dt=BLOCK*DT,v=spec.voice,e=spec.exhaust,follow=(k,to,tau)=>{this[k]+=lag(tau,dt)*(to-this[k])};
      const full=turns(spec.rated),idle=turns(spec.idle);
      follow('goal',turns(s.rpm),s.glide);
      follow('load',s.load,.012);follow('map',s.map,.02);
      follow('boost',s.boost,.04);follow('belt',s.belt,.05);
      follow('wet',s.wet,.025);follow('way',s.way,.2);
      follow('open',clamp(.85*s.throttle+.15*this.load+.015,0,1),.03);
      const rev=this.rev=this.w/full;
      follow('heat',clamp(this.load*(.3+.7*rev),0,1),.3);
      const warm=Math.sqrt(this.heat),c=this.c=mix(e.speed[0],e.speed[1],warm);
      // The stream carries waves along on their way out and holds them back
      // on their way in.
      const stream=.22*this.load*Math.min(1.1,rev);
      this.outward=1/(1+stream);this.inward=1/(1-stream);
      for(let k=0;k<this.n;k++)this.runDelay[k]=Math.max(2,e.runner[k]/(c*1.07)*RATE);
      for(const t of this.tails)for(let i=0;i<t.n;i++)t.delay[i]=Math.max(2,t.length[i]/c*RATE);
      this.kEcho=lowCoef(.75*c/(TAU*this.tails[0].radius));
      // Cool, wet, slow gas swallows the top end, a hot stream does not.
      this.kPipe=lowCoef(mix(e.damp[0],e.damp[1],this.heat));
      this.flowOut=c*1.16;
      // Near idle little fresh charge meets much old gas and burns badly.
      this.idling=clamp((.36-this.load)/.24,0,1)*clamp((2.6-this.w/idle)/1.3,0,1);
      this.missing=v.miss*this.idling;
      this.spread=v.spread*(1+3*this.idling);
      this.swing=v.sway*Math.min(1,(idle/Math.max(1,this.w))**2)*this.w;
      this.lift=clamp((.2-this.load)/.12,0,1)*clamp((rev-.3)/.3,0,1);   // closed throttle at speed
      this.water(e,noise,dt);
      const g=this.whines.gain,list=this.whines.list;
      for(let k=0;k<g.length;k++){
        const t=list[k],drive=t.by==='boost'?this.boost/(spec.boost?.bar||1):t.by==='belt'?this.belt:
          t.by==='load'?.25+.75*this.load:1;
        g[k]=t.gain*Math.pow(rev,t.rise??1.5)*clamp(drive,0,1.2);
        // A turbocharger turns with its pressure, not with the crank.
        t.speed=t.by==='boost'&&t.free?Math.pow(clamp(this.boost/spec.boost.bar,.02,1.2),.42)/Math.max(.05,rev):1;
      }
    }
    // Water at the mouth. drowned: 0 free in the air, 1 the mouth is under.
    water(e,noise,dt){
      this.slow+=lag(.3,dt)*(noise.normal()*7-this.slow);        // waves that lap at the transom
      this.lap+=lag(.035,dt)*(noise.normal()*3.2-this.lap);      // slugs of water in the pipe
      const weak=1-clamp(this.load*2.2,0,1)*clamp(this.rev*1.6,0,1);
      let d=0;
      if(e.mouth==='hub')d=clamp(e.under*this.wet*(1-.35*this.way*(e.free??0)),0,1);
      else if(e.mouth==='line')d=clamp((e.under+.35*this.slow*.5)*(1-this.way*1.25)+.12*this.slow*.5,0,1);
      this.cover+=lag(.03,dt)*(d-this.cover);
      // Cooling water shares the pipe: it sputters while the stream is weak.
      this.choked=clamp(1-(e.water??0)*weak*(.45+.5*this.lap),.12,1.25);
      this.wetness=(e.water??0)*(.25+.75*weak);
    }

    // Cylinder k lights. How well does it burn?
    fire(k){
      const {noise,spec,state:s}=this,v=spec.voice;
      let q;
      if(!s.running||s.cut>.5&&!this.diesel)q=0;
      else if(this.missed[k]){q=1.12+.1*noise.white();this.missed[k]=0}
      else if(noise.unit()<this.missing)q=.02+.35*noise.unit();
      else q=(1+this.spread*noise.normal())*(1-v.lope*this.idling*noise.unit());
      this.burnt[k]=q=q<0?0:q>1.4?1.4:q;
      if(q<.4){this.missed[k]=s.running?1:0;this.fuel=Math.min(4,this.fuel+this.load)}
      // The pressure rise shakes the block. A diesel knocks at idle too.
      this.tapSlow+=v.knock*(this.diesel?.55+.45*this.load:.1+.9*this.load)*q*this.level[k]*(.75+.5*noise.unit());
      this.push+=q*(.1+this.load);
    }

    // The exhaust valve opens on what the fire has left in the cylinder.
    release(k){
      const {spec,map,noise}=this,b=spec.burn,v=spec.voice;
      const q=this.burnt[k]*this.level[k]*(this.diesel?this.load:1-.3*this.idling);
      this.p[k]=map*b.fill*(b.cold+(b.hot-b.cold)*q);
      // Unburnt mixture lights in the hot pipe after a lift or a cut.
      const chance=v.crackle*(this.lift*.5+Math.min(1,this.fuel)*.5)*this.heat;
      if(chance>0&&noise.unit()<chance){
        this.popping[this.bank[k]]+=v.pop*(.15+.85*noise.unit()**3);
        this.fuel=Math.max(0,this.fuel-.7);
      }
    }

    // Adds n samples to out.exhaust, out.intake and out.mech. The turns of
    // the crank per sample go to `shaft` for whoever hangs on it.
    render(n,out,shaft){
      for(let at=0;at<n;at+=BLOCK){
        const count=Math.min(BLOCK,n-at);
        this.control();
        this.gas(at,count,out);
        this.metal(at,count,out);
        if(shaft)shaft.set(count===BLOCK?this.step:this.step.subarray(0,count),at);
      }
    }

    gas(at,count,out){
      const {noise,spec,n,stage,p,co,so,offset,evo,evc,ivo,ivc,swept,clear,rod}=this;
      const {runOut,runBack,runDelay,runLost,groups,tails,kPipe,kEcho,popping,outward,inward,map}=this;
      const {kHiss,hissGain,kMouth,kFar,deep,deep2,bubble,cover,choked}=this;
      const v=spec.voice,e=spec.exhaust,inlet=spec.intake,valves=spec.geometry.valves;
      const c=this.c,cycle=TAU*this.revs;
      const Yrun=e.area*c/GAMMA,Yin=inlet.runner[1]*350/AIR,Yduct=inlet.duct[1]*345/AIR;
      const Gout=this.flowOut*Math.sqrt(2/GAMMA),Gin=350*Math.sqrt(2/AIR),choke=.58*this.flowOut;
      const Ythr=Yduct*Math.pow(this.open,1.3)*(inlet.pass??1),Ygap=2*Yduct*Ythr/(Yduct+Ythr);
      const steep=.88*(v.steep??1),kGoal=lag(.004),kFill=AIR/inlet.plenum*DT,wasOut=evc-evo,wasIn=ivc-ivo;
      const decay=Math.exp(-this.w*DT/1.1),radiate=RATE*PA20/(4*Math.PI*c);
      const free=(1-cover)*(1-cover),under=cover>.002,relief=e.relief??0,jet=v.jet;
      const breath=inlet.hiss*3e3;
      for(let s=0;s<count;s++){
        // Crank. Every fire pushes it, every compression holds it back.
        this.w+=kGoal*(this.goal-this.w);
        this.push*=decay;
        this.pushMean+=(this.push-this.pushMean)*DT*6;
        this.lead+=(this.push-this.pushMean)*this.w*DT*2.2-this.lead*DT*14;
        const w=this.w+this.swing*this.lead,dTurn=w/TAU*DT;
        this.step[s]=dTurn;
        let turn=this.turn+dTurn/this.revs;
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
          if(st===2){if(f<.5&&f<evo){st=stage[k]=0;this.fire(k)}}
          if(st===0){if(f>=evo){st=stage[k]=1;this.release(k);this.tapFast+=v.valve*.4*this.rev}}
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
              a+=z*(1+v.rasp*hiss);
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
            if(f>=ivc&&f>=evc){stage[k]=2;this.tapFast+=v.valve*this.rev*(.6+.8*noise.unit())}
          }
          runOut[k].write(a);
        }
        this.drawing=drawing;

        // Exhaust: collectors, tail pieces, mouths.
        let ex=0,blow=0,inside=0;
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
          const u=a-t.echo,M=u/GAMMA,d=(u-t.before)*t.mouth;
          t.before=u;
          ex+=b?d*e.far:d;
          blow+=M*M*(M<0?-M:M);inside+=a+t.echo;
        }
        // Above the size of the mouth a pipe no longer radiates like a point.
        // The stream tears the air beside it: jet noise, loud with its speed.
        this.exLow+=kMouth*(ex*radiate-this.exLow);
        let y=(this.exLow+jet*blow*hiss)*choked;
        if(under){
          // Through water only the low end gets out, and the gas rises in
          // bubbles that burst with every pulse.
          const low=deep2.tick(deep.tick(y));
          bubble.tick(noise.white()*(this.spray+=.004*(Math.abs(this.exLow)-this.spray)));
          y=y*free+cover*(low*e.leak+e.bubbles*bubble.band*1.6)+relief*this.exLow*(1-free);
        }
        this.exFar+=kFar*(y-this.exFar);
        out.exhaust[at+s]+=this.exFar;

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
        // Air rushes past the valves and the throttle in gulps.
        this.inHiss+=this.kBreath*(noise.white()-this.inHiss);
        this.inBox+=this.kBox*(this.inLow+this.inHiss*breath*pull*(pull<0?-pull:pull)-this.inBox);
        out.intake[at+s]+=this.inBox;
        this.gulp[s]=pull;
      }
    }

    metal(at,count,out){
      const {noise,modes,kFast,kSlow,step}=this,v=this.spec.voice,mech=out.mech;
      const rattle=v.rattle*Math.pow(Math.min(1.2,this.rev),1.6)*(.4+.6*this.load);
      for(let s=0;s<count;s++){
        const r=noise.white(),hit=r*(this.tapFast+this.tapSlow+rattle)+.35*this.tapSlow;
        this.tapFast*=kFast;this.tapSlow*=kSlow;
        mech[at+s]+=modes.tick(hit);
      }
      this.whines.add(v.whineTo==='intake'?out.intake:mech,at,count,step);
    }
  }
  return {PistonEngine,BLOCK};
}
