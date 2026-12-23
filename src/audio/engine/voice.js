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
      this.shaft=new Float64Array(WORK);
      this.at=WORK;                                    // read position between two rendered blocks
      this.build();
    }
    build(){
      const {spec,screw,seed=1,grains}=this.def;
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
      this.engine?.render(WORK,this.view??=Object.fromEntries(STEMS.map(k=>[k,work[k].subarray(4)])),shaft);
      if(!this.engine)shaft.fill(state.rpm/60/RATE);
      this.grains?.render(WORK,this.view,shaft);
      for(let i=0;i<WORK&&this.screw;i+=32)this.screw.render(32,i,this.view.prop,shaft,state);
      for(const k of STEMS){
        const g=def.trim?.[k]??1,b=work[k];
        let sound=0;
        for(let i=4;i<WORK+4;i++){b[i]*=g;sound+=b[i]}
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
      for(let i=0;i<n;i++){
        while(this.at>=WORK){this.at-=WORK;this.make()}
        const k=this.at|0,f=this.at-k;
        this.fade+=clamp(goal-this.fade,-ramp,ramp);
        const g=this.fade*this.fade*(3-2*this.fade);
        if(f===0&&step===1){
          for(let q=0;q<4;q++)out[STEMS[q]][i]=g*work[STEMS[q]][k+2];
        }else{
          for(let q=0;q<4;q++){
            const b=work[STEMS[q]],a=b[k+1],p=b[k+2],r=b[k+3],z=b[k+4]??r;
            out[STEMS[q]][i]=g*(p+.5*f*(r-a+f*(2*a-5*p+4*r-z+f*(3*(p-r)+z-a))));
          }
        }
        this.at+=step;
      }
      return true;
    }
  }
  return {Voice,STEMS};
}
