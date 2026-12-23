// One engine with everything that hangs on it: four mono stems, level trims,
// a clock that can run slower than real time, sleep, and a soft landing after
// pauses. Self-contained like dspKit. `state` comes from the powertrain.
export function voiceKit(kit,{PistonEngine,TurbineEngine,Propeller,Grains}){
  const {RATE,lag,clamp}=kit,STEMS=['exhaust','intake','mech','prop'],WORK=128;

  class Voice{
    // def: {spec, screw, trim:{exhaust,intake,mech,prop}, seed, rate}
    constructor(def){
      this.def=def;
      this.pace=1;this.slip=RATE/(def.rate??RATE);
      this.state={gear:0,slip:0,wet:1,load:0};
      this.asleep=false;this.fade=0;
      this.work=Object.fromEntries(STEMS.map(k=>[k,new Float32Array(WORK+4)]));
      this.view=Object.fromEntries(STEMS.map(k=>[k,this.work[k].subarray(4)]));
      this.shaft=new Float64Array(WORK);
      this.at=WORK;                                    // read position between two rendered blocks
      this.build();
    }
    build(){
      const {spec,screw,seed=1,grains}=this.def;
      this.mean={exhaust:0,intake:0,mech:0,prop:0};
      this.engine=spec.kind==='turbine'?new TurbineEngine(spec,seed):spec.kind==='electric'?null:new PistonEngine(spec,seed);
      this.screw=screw?new Propeller(screw,seed):null;
      this.grains=grains&&Grains?new Grains(grains,seed):null;
      if(this.state.rpm)this.set(this.state,true);
    }
    set(state,jump=false){
      Object.assign(this.state,state);
      if(state.pace)this.pace=state.pace;
      this.engine?.set(state);this.grains?.set(state);
      if(jump){this.engine?.jump();this.grains?.jump?.()}
    }
    sleep(on){this.asleep=on}
    make(){
      const {work,shaft,state,def}=this;
      for(const k of STEMS){
        const b=work[k];
        // The last samples of the previous block lead the interpolation.
        b[0]=b[WORK];b[1]=b[WORK+1];b[2]=b[WORK+2];b[3]=b[WORK+3];
        b.fill(0,4);
      }
      this.engine?.render(WORK,this.view,shaft);
      if(!this.engine)shaft.fill(state.rpm/60/RATE);
      this.grains?.render(WORK,this.view,shaft);
      for(let i=0;i<WORK&&this.screw;i+=32)this.screw.render(32,i,this.view.prop,shaft,state);
      for(const k of STEMS){
        // Blows on ringing parts all push the same way: take out the constant.
        const g=def.trim?.[k]??1,b=work[k];
        let sound=0,mean=this.mean[k];
        for(let i=4;i<WORK+4;i++){mean+=.002*(b[i]-mean);b[i]=g*(b[i]-mean);sound+=b[i]}
        this.mean[k]=mean;
        if(!Number.isFinite(sound)){this.repair();return}
      }
    }
    // Never let one bad number silence an engine for good.
    repair(){for(const k of STEMS)this.work[k].fill(0);this.build();this.fade=0}

    // Fills n samples of each stem at the rate of the context.
    render(n,out){
      const {work}=this,goal=this.asleep?0:1;
      if(!goal&&this.fade<=0){for(const k of STEMS)out[k].fill(0,0,n);return false}
      const step=this.pace*this.slip,ramp=1/(.04*RATE/this.slip);
      const E=work.exhaust,I=work.intake,M=work.mech,P=work.prop,e=out.exhaust,i=out.intake,m=out.mech,p=out.prop;
      let {at,fade}=this;
      for(let s=0;s<n;s++){
        while(at>=WORK){at-=WORK;this.make()}
        if(fade!==goal)fade+=clamp(goal-fade,-ramp,ramp);
        const g=fade*fade*(3-2*fade),k=at|0,f=at-k;
        if(f===0){e[s]=g*E[k+1];i[s]=g*I[k+1];m[s]=g*M[k+1];p[s]=g*P[k+1]}
        else{
          // Cubic interpolation between four samples.
          const a=-.5*f+f*f-.5*f*f*f,b=1-2.5*f*f+1.5*f*f*f,c=.5*f+2*f*f-1.5*f*f*f,d=-.5*f*f+.5*f*f*f;
          e[s]=g*(a*E[k]+b*E[k+1]+c*E[k+2]+d*E[k+3]);i[s]=g*(a*I[k]+b*I[k+1]+c*I[k+2]+d*I[k+3]);
          m[s]=g*(a*M[k]+b*M[k+1]+c*M[k+2]+d*M[k+3]);p[s]=g*(a*P[k]+b*P[k+1]+c*P[k+2]+d*P[k+3]);
        }
        at+=step;
      }
      this.at=at;this.fade=fade;
      return true;
    }
  }
  return {Voice,STEMS};
}
