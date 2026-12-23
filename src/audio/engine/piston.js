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
  const {RATE,DT,TAU,BLOCK,Noise,Modes,Svf,Tones,lineSize,lowCoef,lag,clamp,mix}=kit;
  const GAMMA=1.33,AIR=1.4,PA20=101325/20; // one atmosphere in output units
  const turns=rpm=>rpm/60*TAU;

  // All pipes of an engine that run in the same direction share one buffer and
  // one write position. A wave arrives after the length of its pipe.
  class Lines{
    constructor(lengths,slowest){
      this.count=lengths.length;
      this.size=lineSize(Math.max(...lengths),slowest);
      this.b=new Float32Array(this.count*this.size);
      this.last=new Float64Array(this.count);          // what arrived a sample ago
      this.delay=new Float64Array(this.count);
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
      // Starter motor: its pinion on the ring gear, and the motor itself.
      this.whirr=new Tones([{order:142,gain:1,rich:[1,.55,.3,.12],rough:1.6,beat:[1,.2]},{order:47,gain:1,rich:[1,.4],rough:2}],noise);
      this.step=new Float64Array(BLOCK);this.white=new Float64Array(BLOCK);this.burst=new Float64Array(BLOCK);
      this.rough=new Float64Array(BLOCK);this.wild=new Float64Array(BLOCK);
      this.slow=this.lap=this.cover=this.starter=this.beat=0;
      this.leak=new Svf(2400,.8);
      this.state={rpm:spec.idle,load:.15,throttle:0,boost:0,belt:0,cut:0,wet:1,way:0,map:.4,running:true,cranking:false,catching:0,cold:0,outlet:.1,glide:.02};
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
      // Cylinders are never equal. A two-plane carburettor manifold feeds every
      // other one a little better, which beats twice per turn.
      this.level=Float64Array.from({length:n},(_,k)=>1+v.uneven*noise.normal()+(k%2?-1:1)*(v.planes??0));
      this.force=Float64Array.from({length:n},()=>Math.max(.4,1+.24*noise.normal()));
      const gulps=this.spec.intake.planes??0;
      this.draw=Float64Array.from({length:n},(_,k)=>1+1.5*v.uneven*noise.normal()+(k%2?-1:1)*gulps);
      this.turn=0;
      this.push=this.pushMean=this.lead=0;
    }
    pipes(e,bank){
      const banks=Array.from(bank,Number),slow=e.speed[0]*.95;
      this.runOut=new Lines(e.runner,slow);this.runBack=new Lines(e.runner,slow);
      this.runLost=new Float64Array(this.n);
      // Runners meet in one collector per bank. Pipe pieces follow up to the
      // mouth. A step in area reflects, so a silencer, a cone or the leg of an
      // outboard are just pieces of different width.
      this.bank=Int32Array.from(banks);
      const groups=this.groups=Math.max(...banks)+1,merge=e.trunk?1:0;
      this.members=Float64Array.from({length:groups},(_,b)=>banks.filter(x=>x===b).length);
      // With a trunk the pipes of both banks join once more, before a common
      // silencer and one outlet.
      const chains=Array.from({length:groups},(_,b)=>e.tail.map(([l,a])=>[l*(b?1+(e.skew??.05):1),a]));
      if(merge)chains.push(e.trunk);
      const flat=chains.flat();
      this.first=Int32Array.from(chains,(c,b)=>chains.slice(0,b).reduce((n,x)=>n+x.length,0));
      this.pieces=Int32Array.from(chains,c=>c.length);
      this.tailLength=flat.map(([l])=>l);this.areas=Float64Array.from(flat,([,a])=>a);
      this.steps=Float64Array.from(flat,([,a],k)=>k+1<flat.length?(a-flat[k+1][1])/(a+flat[k+1][1]):0);
      this.tailOut=new Lines(this.tailLength,slow);this.tailBack=new Lines(this.tailLength,slow);
      const ends=chains.length;
      this.tailLost=new Float64Array(ends);this.tailEcho=new Float64Array(ends);this.tailBefore=new Float64Array(ends);
      this.sum=new Float64Array(groups);this.join=new Float64Array(groups);
      const m=flat.length;
      this.radius=Math.sqrt(this.areas[m-1]/Math.PI);
      this.popping=new Float64Array(groups);
      this.fuel=0;
      this.kMouth=lowCoef(1.2*343/(TAU*this.radius));
      this.kFar=lowCoef(e.edge??5200);
      this.exLow=this.exFar=0;
      this.deep=new Svf(e.deep??300,.7);this.deep2=new Svf((e.deep??300)*1.5,.7);
      this.bubble=new Svf(e.gurgle??420,1.1);
      this.spray=0;
      this.at=0;
    }
    // One runner stands for all, then a plenum, a throttle and a duct.
    airbox(i){
      // 0 runner to plenum, 1 plenum to valves, 2 duct to mouth, 3 mouth to throttle
      this.air=new Lines([i.runner[0],i.runner[0],i.duct[0],i.duct[0]],330);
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
      const outward=1/(1+stream),inward=1/(1-stream);
      for(let k=0;k<this.n;k++){
        const d=e.runner[k]/(c*1.07)*RATE;
        this.runOut.delay[k]=Math.max(2,d*outward);this.runBack.delay[k]=Math.max(2,d*inward);
      }
      for(let k=0;k<this.tailLength.length;k++){
        const d=this.tailLength[k]/c*RATE;
        this.tailOut.delay[k]=Math.max(2,d*outward);this.tailBack.delay[k]=Math.max(2,d*inward);
      }
      this.kEcho=lowCoef(.75*c/(TAU*this.radius));
      // Cool, wet, slow gas swallows the top end, a hot stream does not.
      this.kPipe=lowCoef(mix(e.damp[0],e.damp[1],this.heat));
      this.flowOut=c*1.16;
      // Near idle little fresh charge meets much old gas and burns badly.
      this.idling=clamp((.36-this.load)/.24,0,1)*clamp((2.6-this.w/idle)/1.3,0,1);
      // A cold engine misses and stumbles for its first seconds.
      const cold=clamp(s.cold,0,1);
      this.missing=v.miss*this.idling+.22*cold*(1-.7*clamp(this.load*2-.3,0,1));
      this.spread=v.spread*(1+3*this.idling+4*cold);
      this.starter+=lag(.03,dt)*((s.cranking?1:0)-this.starter);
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
      else if(e.mouth==='line')d=clamp(.5-this.state.outlet/(2.4*this.radius),0,1);
      this.cover+=lag(.02,dt)*(d-this.cover);
      // A pipe that is closed by water throws its pulses back upright.
      this.back=-.93+(e.mouth==='line'?1.25:.35)*this.cover;
      // Cooling water shares the pipe: it sputters while the stream is weak.
      // A slow stream leaves the pipe in lumps, which carry further than the
      // even flow of the model.
      this.choked=clamp(1-(e.water??0)*weak*(.45+.5*this.lap),.12,1.25)*(1+(e.idle??.8)*this.idling);
      this.wetness=(e.water??0)*(.25+.75*weak);
    }

    // Cylinder k lights. How well does it burn?
    fire(k){
      const {noise,spec,state:s}=this,v=spec.voice;
      let q;
      if(!s.running)q=noise.unit()<s.catching*.45?.4+.8*noise.unit():0;
      else if(s.cut>.5&&!this.diesel)q=0;
      else if(this.missed[k]){q=1.12+.1*noise.white();this.missed[k]=0}
      else if(noise.unit()<this.missing)q=.02+.35*noise.unit();
      else q=(1+this.spread*noise.normal())*(1-v.lope*this.idling*noise.unit());
      this.burnt[k]=q=q<0?0:q>1.4?1.4:q;
      if(q<.4){this.missed[k]=s.running?1:0;this.fuel=Math.min(4,this.fuel+this.load)}
      // The pressure rise shakes the block. A diesel knocks at idle too.
      this.tapSlow+=v.knock*(this.diesel?.55+.45*this.load:.1+.9*this.load)*q*this.force[k]*(.85+.3*noise.unit());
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

    // Cylinders, valves and pipes, sample by sample, because everything here
    // answers to everything else. Local copies keep the loop fast.
    gas(at,count,out){
      const {noise,spec,n,stage,p,co,so,offset,evo,evc,ivo,ivc,swept,clear,rod,bank,runLost,sum,join,members,popping}=this;
      const {kPipe,kEcho,kHiss,hissGain,kMouth,kFar,map,cover,choked,revs,white,rough,step,rev}=this;
      const {pieces,areas,tailLost,tailEcho,tailBefore,back,draw,force}=this,jump=this.steps,groups=sum.length,{first}=this,chains=first.length,merge=chains>groups,mouth=areas[areas.length-1];
      const ro=this.runOut.b,rb=this.runBack.b,rl=this.runOut.last,rd=this.runOut.delay,re=this.runBack.delay,rn=this.runOut.size,rm=rn-1;
      const to=this.tailOut.b,tb=this.tailBack.b,tl=this.tailOut.last,td=this.tailOut.delay,te=this.tailBack.delay,tn=this.tailOut.size,tm=tn-1;
      const ab=this.air.b,an=this.air.size,am=an-1,d1=this.inDelay,d2=this.ductDelay;
      const v=spec.voice,e=spec.exhaust,inlet=spec.intake,valves=spec.geometry.valves,vOut=valves.out,vIn=valves.in;
      const c=this.c,cycle=TAU*revs,flowOut=this.flowOut;
      const Yrun=e.area*c/GAMMA,zRun=1/Yrun,Yt=areas[0]*c/GAMMA,Yend=areas[pieces[0]-1],Ytrunk=merge?areas[first[groups]]:0,Yin=inlet.runner[1]*350/AIR,zIn=1/Yin,Yduct=inlet.duct[1]*345/AIR,zDuct=1/Yduct;
      const Gout=flowOut*Math.sqrt(2/GAMMA),Gin=350*Math.sqrt(2/AIR),choke=.58*flowOut;
      const Ythr=Yduct*Math.pow(this.open,1.3)*(inlet.pass??1),Ygap=2*Yduct*Ythr/(Yduct+Ythr);
      const steep=.88*(v.steep??1),kGoal=lag(.004),kFill=AIR/inlet.plenum*DT,xOut=2/(evc-evo),xIn=2/(ivc-ivo);
      const decay=Math.exp(-this.w*DT/1.1),radiate=RATE*PA20/(4*Math.PI*c)*mouth,suck=RATE*inlet.duct[1]/(4*Math.PI*345)*PA20;
      const free=(1-cover)*(1-cover),relief=(e.relief??0)*(1-free),{jet,rasp}=v,far=e.far??1;
      const breath=inlet.hiss*3e3,{goal,swing,kDuctEcho,kDuctMouth,kBreath,kBox}=this,under=this.wild,open=1-this.cover>.998;
      let {w,push,pushMean,lead,turn,hiss,drawing,exLow,exFar,plenum,pullMean,ductEcho,ductBefore,inLow,inHiss,inBox}=this;
      const labour=.34*this.starter;
      let i=this.at;
      noise.fill(white,count);
      let C=Math.cos(turn*cycle),S=Math.sin(turn*cycle);
      for(let s=0;s<count;s++){
        i=(i+1)&0xfffffff;
        // Crank. Every fire pushes it, every compression holds it back.
        w+=kGoal*(goal-w);
        push*=decay;
        pushMean+=(push-pushMean)*DT*6;
        lead+=(push-pushMean)*w*DT*2.2-lead*DT*14;
        let now=w+swing*lead;
        // The starter labours against every compression.
        if(labour>.001){const x=.5+.5*Math.sin(cycle*turn*n/revs);now*=1-labour*x*x}
        const da=now*DT;
        step[s]=da/TAU;
        turn+=da/cycle;
        if(turn>=1)turn-=1;
        const c1=1-.5*da*da,s1=da*(1-da*da/6),C1=C*c1-S*s1;
        S=S*c1+C*s1;C=C1;

        hiss+=kHiss*(white[s]-hiss);
        const torn=1+rasp*hissGain*hiss;
        let q=i+an-d1,k0=q|0;
        const inWave=ab[an+(k0&am)]+(q-k0)*(ab[an+((k0+1)&am)]-ab[an+(k0&am)]);
        // Valves that share the runner see each other's stream.
        const shared=drawing>1?drawing*zIn:zIn;
        let pull=0;
        drawing=0;
        for(let k=0,base=0;k<n;k++,base+=rn){
          q=i+rn-re[k];k0=q|0;
          const b0=rb[base+(k0&rm)];
          const lost=runLost[k]+=kPipe*(b0+(q-k0)*(rb[base+((k0+1)&rm)]-b0)-runLost[k]);
          let a=lost*.97,f=turn-offset[k],st=stage[k];
          if(f<0)f+=1;
          if(st===2){if(f<.5&&f<evo){st=stage[k]=0;this.push=0;this.fire(k);push+=this.push}}
          if(st===0){if(f>=evo){st=stage[k]=1;this.release(k);this.tapFast+=v.valve*.4*rev}}
          if(st===1){
            const cc=C*co[k]+S*so[k],ss=S*co[k]-C*so[k],P=p[k];
            const V=clear+.5*swept*(1-cc+.5*rod*ss*ss);
            let flow=P*.5*swept*now*ss*(1+rod*cc);
            if(f<evc){
              const x=xOut*(f-evo)-1,h=1-x*x,A=vOut*h*Math.sqrt(h>0?h:0);
              const G=A*Gout,gate=G*G*zRun,D=P-1-2*a,r=Math.sqrt(gate*gate+4*G*G*(D<0?-D:D));
              let U=D<0?.5*(gate-r):.5*(r-gate);
              const port=1+2*a,most=A*choke*P/(port>.4?port:.4);
              if(U>most)U=most;
              const z=U*zRun;
              flow+=U*(port+z);
              // The jet past the valve is turbulent.
              a+=z*torn;
            }
            if(f>ivo){
              const x=xIn*(f-ivo)-1,h=1-x*x;
              if(h>0){
                let port=map+2*inWave;
                if(port<.1)port=.1;
                const A=vIn*h*Math.sqrt(h),G=A*Gin,gate=G*G*shared,D=port-P,r=Math.sqrt(gate*gate+4*G*G*(D<0?-D:D));
                const U=D<0?.5*(gate-r):.5*(r-gate);
                pull+=U*draw[k];flow-=U*port;drawing++;
              }
            }
            const next=P-GAMMA/V*flow*DT;
            p[k]=next<.05?.05:next>12?12:next;
            if(f>=ivc&&f>=evc){stage[k]=2;this.tapFast+=v.valve*rev*force[k]*(.8+.4*noise.unit())}
          }
          ro[base+(i&rm)]=a;
          // Hot gas under pressure carries sound faster, so a strong pulse
          // runs into its own front and steepens to a shock. This makes an
          // open exhaust crack.
          let fast=1+steep*rl[k];
          fast=fast<.72?.72:fast>1.5?1.5:fast;
          q=i+rn-rd[k]/fast;k0=q|0;
          const o0=ro[base+(k0&rm)];
          sum[bank[k]]+=rl[k]=o0+(q-k0)*(ro[base+((k0+1)&rm)]-o0);
        }

        // Collectors, tail pieces, mouths.
        let ex=0,blow=0;
        for(let b=0,t=0;b<chains;b++){
          let send=0,a=0;
          q=i+tn-te[t];k0=q|0;
          const y0=tb[t*tn+(k0&tm)],inT=y0+(q-k0)*(tb[t*tn+((k0+1)&tm)]-y0);
          if(b<groups){
            let pop=0;
            if(popping[b]>1e-4){pop=popping[b]*(.7+.6*noise.white());popping[b]*=.982}
            send=(join[b]=2*(sum[b]*Yrun+(inT+pop)*Yt)/(members[b]*Yrun+Yt))-inT;
            sum[b]=0;
          }else{
            // Both banks meet in front of the silencer.
            let meet=inT*Ytrunk;
            for(let g=0;g<groups;g++)meet+=tailLost[g]*Yend;
            meet*=2/(groups*Yend+Ytrunk);
            for(let g=0;g<groups;g++)tb[(first[g]+pieces[g]-1)*tn+(i&tm)]=meet-tailLost[g];
            send=meet-inT;
          }
          for(let last=t+pieces[b]-1;t<=last;t++){
            const base=t*tn;
            to[base+(i&tm)]=send;
            let fast=1+steep*tl[t];
            fast=fast<.72?.72:fast>1.5?1.5:fast;
            q=i+tn-td[t]/fast;k0=q|0;
            const o0=to[base+(k0&tm)];
            a=tl[t]=o0+(q-k0)*(to[base+((k0+1)&tm)]-o0);
            if(t<last){
              const r=jump[t],next=base+tn;
              q=i+tn-te[t+1];k0=q|0;
              const z0=tb[next+(k0&tm)],y=z0+(q-k0)*(tb[next+((k0+1)&tm)]-z0);
              send=a*(1+r)-r*y;
              tb[base+(i&tm)]=r*a+(1-r)*y;
            }
          }
          a=tailLost[b]+=kPipe*(a-tailLost[b]);
          if(merge&&b<groups)continue;
          const echo=tailEcho[b]+=kEcho*(back*a-tailEcho[b]);
          tb[(t-1)*tn+(i&tm)]=echo;
          const u=a-echo,M=u/GAMMA,d=u-tailBefore[b];
          tailBefore[b]=u;
          ex+=b&&!merge?d*far:d;
          blow+=M*M*(M<0?-M:M);
        }
        for(let k=0,base=0;k<n;k++,base+=rn)rb[base+(i&rm)]=join[bank[k]]-rl[k];
        // Above the size of the mouth a pipe no longer radiates like a point.
        // The stream tears the air beside it: jet noise, loud with its speed.
        exLow+=kMouth*(ex*radiate-exLow);
        const y=(exLow+jet*blow*hiss*hissGain)*choked;
        if(open){exFar+=kFar*(y-exFar);out.exhaust[at+s]+=exFar}
        else{under[s]=y;rough[s]=exLow}

        // Intake. Only the pulsation counts, the mean stream is silent.
        pullMean+=(pull-pullMean)*DT*12;
        ab[i&am]=inWave-(pull-pullMean)*zIn;
        q=i+an-d1;k0=q|0;
        const arrive=ab[k0&am]+(q-k0)*(ab[(k0+1)&am]-ab[k0&am]);
        q=i+an-d2;k0=q|0;
        const f0=ab[3*an+(k0&am)],fromDuct=f0+(q-k0)*(ab[3*an+((k0+1)&am)]-f0);
        const through=Ygap*(fromDuct-.5*plenum);
        plenum+=kFill*(Yin*(2*arrive-plenum)+through);
        ab[an+(i&am)]=(plenum-arrive)*.96;
        ab[2*an+(i&am)]=fromDuct-through*zDuct;
        const g0=ab[2*an+(k0&am)],out0=g0+(q-k0)*(ab[2*an+((k0+1)&am)]-g0);
        ductEcho+=kDuctEcho*(-.94*out0-ductEcho);
        ab[3*an+(i&am)]=ductEcho;
        const ui=out0-ductEcho;
        inLow+=kDuctMouth*((ui-ductBefore)*suck-inLow);
        ductBefore=ui;
        // Air rushes past the valves and the throttle in gulps.
        inHiss+=kBreath*(white[count-1-s]-inHiss);
        inBox+=kBox*(inLow+inHiss*breath*pull*(pull<0?-pull:pull)-inBox);
        out.intake[at+s]+=inBox;
      }
      this.at=i;
      if(!open)exFar=this.drown(at,count,out,exFar,free,relief);
      this.w=w;this.push=push;this.pushMean=pushMean;this.lead=lead;this.turn=turn;this.hiss=hiss;this.drawing=drawing;
      this.exLow=exLow;this.exFar=exFar;this.plenum=plenum;this.pullMean=pullMean;this.ductEcho=ductEcho;this.ductBefore=ductBefore;
      this.inLow=inLow;this.inHiss=inHiss;this.inBox=inBox;
    }
    // The mouth is under water. Only the low end gets through, and the gas
    // rises in bubbles that burst with every pulse.
    drown(at,count,out,exFar,free,relief){
      const {wild:y,rough,burst,noise,deep,deep2,bubble,cover,kFar}=this,e=this.spec.exhaust;
      deep.run(y,count);deep2.run(deep.low,count);
      for(let s=0;s<count;s++){
        this.spray+=.004*(Math.abs(rough[s])-this.spray);
        burst[s]=noise.white()*this.spray;
      }
      bubble.run(burst,count);
      const low=deep2.low,foam=bubble.band,x=out.exhaust;
      for(let s=0;s<count;s++){
        exFar+=kFar*(y[s]*free+cover*(low[s]*e.leak+e.bubbles*1.6*foam[s])+relief*rough[s]-exFar);
        x[at+s]+=exFar;
      }
      return exFar;
    }

    metal(at,count,out){
      const {noise,modes,kFast,kSlow,step,burst}=this,v=this.spec.voice;
      const rattle=v.rattle*Math.pow(Math.min(1.2,this.rev),1.6)*(.4+.6*this.load);
      let {tapFast,tapSlow}=this;
      noise.fill(burst,count);
      for(let s=0;s<count;s++){
        // Half of every blow is the same each time, half is grit.
        burst[s]=burst[s]*(.55*tapFast+.5*tapSlow+rattle)+.8*tapFast+.22*tapSlow;
        tapFast*=kFast;tapSlow*=kSlow;
      }
      this.tapFast=tapFast;this.tapSlow=tapSlow;
      modes.add(burst,count,out.mech,at);
      this.whines.add(v.whineTo==='intake'?out.intake:out.mech,at,count,step);
      // Closed throttle against a spinning turbocharger: the air has nowhere
      // to go, it stutters back through the compressor and hisses out.
      const surge=(v.flutter??0)*this.boost*this.boost*Math.max(0,1-2.2*this.open);
      if(surge>.004){
        this.beat+=count*DT*(23+16*this.boost);this.beat-=Math.floor(this.beat);
        const gust=surge*(.35+.65*Math.max(0,Math.sin(TAU*this.beat)));
        noise.fill(burst,count);this.leak.run(burst,count);
        for(let s=0;s<count;s++)out.intake[at+s]+=gust*(this.leak.band[s]+.3*this.leak.low[s]);
      }
      if(this.starter>.003){
        this.whirr.gain[0]=(v.starter??1)*this.starter;this.whirr.gain[1]=.6*this.whirr.gain[0];
        this.whirr.add(out.mech,at,count,step);
      }
    }
  }
  return {PistonEngine};
}
