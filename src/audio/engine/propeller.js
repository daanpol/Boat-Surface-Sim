// Propeller, waterjet pump and the gears of the leg. Self-contained.
//
// A surface propeller hits the water with every blade. No two hits are alike:
// each blade is a little different and the water it meets is torn. Below the
// surface the blades only hum and boil. A pump pushes a steady rush of water
// through its vanes and screams when it swallows air.
export function propellerKit(kit){
  const {RATE,DT,Noise,Modes,Svf,Tones,lowCoef,lag,clamp,mix}=kit;

  class Propeller{
    // spec: {blades:[4], gear, surface 0..1, pump, turns (per minute at full
    //        power), thump, splash, boil, modes, whines}
    constructor(spec,seed){
      this.spec=spec;
      const noise=this.noise=new Noise(seed+901);
      this.screws=spec.blades.map((blades,i)=>({blades,phase:noise.unit(),way:i?-1:1,
        own:Float64Array.from({length:blades},()=>1+.16*noise.normal())}));
      this.modes=new Modes(spec.modes??[[140,.012,.6],[290,.008,.8],[560,.005,.8],[980,.003,.6]]);
      this.whines=new Tones(spec.whines??[],noise);
      this.shaft=new Float64Array(128);
      this.fast=this.slow=this.boil=this.gasp=0;
      this.wash=new Svf(spec.pump?2100:1500,.6);this.foam=new Svf(4200,.7);
      this.kFast=Math.exp(-DT/.00030);this.kSlow=Math.exp(-DT/.0014);
      this.grain=0;
      this.now={wet:1,load:0,share:0};
    }
    // crank: engine turns per sample. state: wet, load, slip, gear.
    render(n,at,out,crank,state){
      const {spec,noise,modes,screws,wash,foam,kFast,kSlow,now,shaft}=this,seconds=n*DT;
      now.wet+=lag(.02,seconds)*(clamp(state.wet,0,1)-now.wet);
      now.load+=lag(.03,seconds)*((state.gear?state.load:0)-now.load);
      const ratio=(state.gear?1:.0)/spec.gear;
      let sum=0;
      for(let s=0;s<n;s++){shaft[s]=crank[at+s]*ratio;sum+=shaft[s]}
      const rpm=sum/n*RATE*60,share=rpm/spec.turns;
      now.share+=lag(.02,seconds)*(share-now.share);
      const {wet,load}=now,pace=Math.pow(clamp(now.share,0,1.25),2.4);
      // How much of the blade work shows at the surface.
      const torn=wet*(1-wet)*4,open=clamp(spec.surface*wet+torn*.7,0,1);
      const hit=spec.thump*pace*(.3+.7*load)*open;
      const splash=spec.splash*pace*(.3+.7*load)*clamp(open+.08*wet,0,1);
      const boil=spec.boil*pace*(.35+.65*load)*(.25*wet+.75*torn+(spec.pump?.6*wet:0));
      const air=spec.air??.02,whirr=air*pace*(1-wet);
      const g=this.whines.gain,list=this.whines.list;
      for(let k=0;k<g.length;k++)g[k]=list[k].gain*Math.pow(clamp(now.share,0,1.2),list[k].rise??1.6)*(.25+.75*load);
      for(let s=0;s<n;s++){
        let knock=0;
        for(let i=0;i<screws.length;i++){
          const q=screws[i],before=q.phase;
          q.phase+=shaft[s]*q.blades;
          if((q.phase|0)!==(before|0)){
            const b=(q.phase|0)%q.blades;
            if(q.phase>=q.blades)q.phase-=q.blades;
            // Torn water: every blade bites a different piece of it.
            const bite=q.own[b]*(1+.3*noise.normal());
            knock+=bite;this.fast+=bite;this.slow+=bite;
          }
        }
        this.fast*=kFast;this.slow*=kSlow;
        const r=noise.white();
        this.grain+=.5*(r-this.grain);
        wash.tick(r);foam.tick(noise.white());
        out[at+s]+=hit*modes.tick(knock)+splash*(this.grain*this.fast*1.6+foam.band*this.slow*.8)+
          boil*(wash.band*(.75+.35*this.slow)+foam.band*.35)+whirr*wash.band*(.6+.4*this.slow);
      }
      this.whines.add(out,at,n,shaft);
    }
  }
  return {Propeller};
}
