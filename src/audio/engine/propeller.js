// Propeller, waterjet pump and the gears of the leg. Self-contained.
//
// A surface propeller hits the water with every blade. No two hits are alike:
// each blade is a little different and the water it meets is torn. Below the
// surface the blades only hum and boil. A pump pushes a steady rush of water
// through its vanes and screams when it swallows air.
export function propellerKit(kit){
  const {RATE,DT,BLOCK,Noise,Modes,Svf,Tones,lag,clamp}=kit;

  class Propeller{
    // spec: {blades:[4], gear, surface 0..1, pump, turns (per minute at full
    //        power), thump, splash, boil, air, modes, whines}
    constructor(spec,seed){
      this.spec=spec;
      const noise=this.noise=new Noise(seed+901);
      this.screws=spec.blades.map(blades=>({blades,phase:noise.unit(),
        own:Float64Array.from({length:blades},()=>1+.16*noise.normal())}));
      this.modes=new Modes(spec.modes??[[140,.012,.6],[290,.008,.8],[560,.005,.8],[980,.003,.6]]);
      this.whines=new Tones(spec.whines??[],noise);
      for(const k of ['shaft','knock','a','b'])this[k]=new Float64Array(BLOCK);
      this.fast=this.slow=this.grain=0;
      this.wash=new Svf(spec.pump?2100:1500,.6);this.foam=new Svf(4200,.7);
      this.wet=1;this.load=0;this.share=0;
    }
    // Adds n (at most one block) samples to out. crank: engine turns per
    // sample. state: wet, load, gear.
    render(n,at,out,crank,state){
      const {spec,noise,screws,shaft,knock,a,b,wash,foam}=this,seconds=n*DT;
      this.wet+=lag(.02,seconds)*(clamp(state.wet,0,1)-this.wet);
      this.load+=lag(.03,seconds)*((state.gear?state.load:0)-this.load);
      const ratio=state.gear?1/spec.gear:0;
      let sum=0;
      for(let s=0;s<n;s++)sum+=shaft[s]=crank[at+s]*ratio;
      this.share+=lag(.02,seconds)*(sum/n*RATE*60/spec.turns-this.share);
      const {wet,load}=this,share=clamp(this.share,0,1.25),pace=share**2.4;
      // How much of the blade work shows at the surface.
      const torn=wet*(1-wet)*4,open=clamp(spec.surface*wet+torn*.7,0,1);
      const hit=spec.thump*pace*(.3+.7*load)*open;
      const splash=spec.splash*pace*(.3+.7*load)*clamp(open+.08*wet,0,1);
      const boil=spec.boil*pace*(.35+.65*load)*(.25*wet+.75*torn+(spec.pump?.6*wet:0));
      const whirr=(spec.air??.02)*pace*(1-wet);
      const {gain,list}=this.whines;
      for(let k=0;k<list.length;k++)gain[k]=list[k].gain*share**(list[k].rise??1.6)*(.25+.75*load);
      if(share<.004)return;
      const kFast=Math.exp(-DT/.0003),kSlow=Math.exp(-DT/.0014);
      noise.fill(a,n);noise.fill(b,n);
      wash.run(a,n);foam.run(b,n);
      let {fast,slow,grain}=this;
      for(let s=0;s<n;s++){
        let bite=0;
        for(let i=0;i<screws.length;i++){
          const q=screws[i],before=q.phase|0;
          q.phase+=shaft[s]*q.blades;
          if((q.phase|0)!==before){
            if(q.phase>=q.blades)q.phase-=q.blades;
            // Torn water: every blade bites a different piece of it.
            bite+=q.own[q.phase|0]*(1+.3*noise.normal());
          }
        }
        knock[s]=bite;
        fast=(fast+bite)*kFast;slow=(slow+bite)*kSlow;
        grain+=.5*(a[s]-grain);
        out[at+s]+=splash*(grain*fast*1.6+foam.band[s]*slow*.8)+
          boil*(wash.band[s]*(.75+.35*slow)+foam.band[s]*.35)+whirr*wash.band[s]*(.6+.4*slow);
      }
      this.fast=fast;this.slow=slow;this.grain=grain;
      this.modes.add(knock,n,out,at,hit);
      this.whines.add(out,at,n,shaft);
    }
  }
  return {Propeller};
}
