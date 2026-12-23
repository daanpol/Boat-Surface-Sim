// The engines of the fleet, one table for the powertrain (src/powertrain.js)
// and for the voices. SI units, speeds in rpm, angles in crank degrees after
// the top dead centre at which the cylinder fires. Bore, stroke, firing order,
// speeds and gear ratios come from the makers (design/boats/<id>.md). Valve
// timing, pipe lengths, inertia and losses are typical for the class.
//
// Plain data only: an entry travels to the audio thread as it is.

// Share of the torque at rated power, over speed divided by rated speed.
const curves={
  petrol:[[0,.55],[.15,.78],[.3,.97],[.5,1.12],[.7,1.16],[.85,1.1],[1,1],[1.12,.8]],
  blown:[[0,.6],[.15,.92],[.3,1.1],[.5,1.2],[.7,1.19],[.85,1.11],[1,1],[1.12,.84]],
  race:[[0,.4],[.15,.62],[.3,.8],[.5,1],[.7,1.12],[.85,1.1],[1,1],[1.1,.84]],
  diesel:[[0,.5],[.17,.72],[.3,1.02],[.5,1.34],[.65,1.38],[.8,1.22],[1,1],[1.05,.55],[1.09,0]],
  twoStroke:[[0,.25],[.12,.34],[.3,.46],[.5,.62],[.7,.86],[.85,1.04],[.94,1.06],[1,1],[1.08,.76]]
};

// Bank of each cylinder in firing order. Chevrolet 1-8-4-3-6-5-7-2 and
// Mercury QC4v 1-8-7-2-6-5-4-3, odd numbers on the port bank: this uneven
// beat within each bank is the burble of a cross-plane V8.
const chevrolet='01101001',qc4v='01011010';

export const engines={
  // Apache 41 Warpath. Keith Eickert big block, Roots blower, two carburettors.
  big572:{
    name:'Supercharged 9.4 L big-block V8',kind:'petrol4',
    idle:920,rated:5800,limit:6150,cut:'hard',curve:curves.blown,watts:745700,
    inertia:.55,drag:[.08,.11],lag:.05,boost:{kind:'roots',bar:.6},egt:[380,760],
    geometry:{bore:.1158,stroke:.1111,rod:.162,compression:8.4,bank:chevrolet,
      valves:{evo:104,evc:396,ivo:328,ivc:614,out:.00108,in:.00145}}
  },
  // Volvo Penta 5.7 GXi, V24 class.
  sbc57:{
    name:'5.7 L small-block V8',kind:'petrol4',
    idle:640,rated:4900,limit:5250,cut:'soft',curve:curves.petrol,watts:261000,
    inertia:.3,drag:[.09,.1],lag:.06,egt:[330,720],
    geometry:{bore:.1016,stroke:.0884,rod:.1448,compression:9.4,bank:chevrolet,
      valves:{evo:112,evc:384,ivo:340,ivc:598,out:.00066,in:.0009}}
  },
  // Riva Aquarama Special. Crusader 454, hydraulic lifters, one carburettor.
  riva454:{
    name:'7.4 L Riva Crusader V8',kind:'petrol4',
    idle:650,rated:4100,limit:4550,cut:'hard',curve:curves.petrol,watts:261000,
    inertia:.45,drag:[.09,.09],lag:.07,egt:[320,690],
    geometry:{bore:.108,stroke:.1016,rod:.1558,compression:8.6,bank:chevrolet,
      valves:{evo:114,evc:380,ivo:344,ivc:592,out:.00078,in:.00105}}
  },
  // Cigarette 42X. Mercury Racing 860, four valves per cylinder.
  qc4v:{
    name:'9.0 L four-valve racing V8',kind:'petrol4',
    idle:720,rated:6700,limit:6950,cut:'soft',curve:curves.race,watts:641300,
    inertia:.4,drag:[.08,.12],lag:.055,egt:[340,780],
    geometry:{bore:.116,stroke:.107,rod:.17,compression:9.75,bank:qc4v,
      valves:{evo:114,evc:386,ivo:342,ivc:598,out:.00125,in:.0017}}
  },
  // Sea Ray SPX 190. Mercury 115 Pro XS.
  merc2100:{
    name:'2.1 L four-cylinder outboard',kind:'petrol4',
    idle:720,rated:5900,limit:6350,cut:'soft',curve:curves.petrol,watts:85760,
    inertia:.085,drag:[.09,.12],lag:.05,egt:[320,740],
    geometry:{bore:.09,stroke:.081,rod:.135,compression:10,bank:'0000',
      valves:{evo:122,evc:376,ivo:350,ivc:590,out:.00046,in:.00062}}
  },
  // MTI 340X. Mercury Racing 400R, 64 degree V10, one fire every 72 degrees.
  v10r:{
    name:'5.7 L V10 outboard',kind:'petrol4',
    idle:720,rated:6350,limit:6650,cut:'soft',curve:curves.race,watts:298280,
    inertia:.16,drag:[.08,.12],lag:.05,egt:[340,780],
    geometry:{bore:.092,stroke:.086,rod:.145,compression:10.5,bank:'0101010101',
      valves:{evo:118,evc:382,ivo:345,ivc:594,out:.0006,in:.00084}}
  },
  // Sea-Doo RXP-X 325. Rotax 1630 ACE, centrifugal blower, pump on the crank.
  rotax1630:{
    name:'1.6 L supercharged triple',kind:'petrol4',
    idle:1750,rated:8150,limit:8350,cut:'hard',curve:curves.blown,watts:242350,
    inertia:.036,drag:[.09,.14],lag:.04,boost:{kind:'centrifugal',bar:.95,ratio:5.9},egt:[380,820],
    geometry:{bore:.1,stroke:.0692,rod:.124,compression:8.4,bank:'000',
      valves:{evo:116,evc:382,ivo:346,ivc:594,out:.0008,in:.0011}}
  },
  // Aster 12. Volvo Penta D6, belt compressor below, turbocharger above.
  d6:{
    name:'5.5 L six-cylinder turbo diesel',kind:'diesel4',
    idle:620,rated:3500,limit:3620,cut:'governor',curve:curves.diesel,watts:298280,
    inertia:.7,drag:[.1,.08],lag:.08,boost:{kind:'turbo',bar:1.9,lag:.75,belt:.45,release:2850},egt:[160,560],
    geometry:{bore:.103,stroke:.11,rod:.18,compression:17,bank:'000000',
      valves:{evo:122,evc:378,ivo:348,ivc:578,out:.0008,in:.00095}}
  },
  // F1H2O tunnel boat. Mercury 2.5 L V6 two-stroke, a fire every 60 degrees.
  merc25:{
    name:'2.5 L two-stroke racing V6',kind:'petrol2',
    idle:1250,rated:9700,limit:10350,cut:'hard',curve:curves.twoStroke,watts:298280,
    inertia:.034,drag:[.07,.11],lag:.025,egt:[330,660],
    geometry:{bore:.0889,stroke:.0673,rod:.125,compression:7.2,bank:'010101',
      valves:{evo:87,evc:273,ivo:115,ivc:245,out:.00125,in:.0011}}
  },
  // H1 Unlimited. Lycoming T55 with a free power turbine.
  t55:{
    name:'T55 turboshaft',kind:'turbine',
    idle:3950,rated:15700,limit:17600,cut:'governor',watts:2237100,
    inertia:.85,egt:[380,640],gas:{idle:.6,spool:.95,coast:1.2}
  },
  thruster:{name:'Electric thruster',kind:'electric',idle:0,rated:3000,limit:3300,watts:6000,inertia:.03,drag:[.03,.04]}
};

// How each boat carries its engine.
//   gear    engine turns per propeller turn
//   speed   water speed in m/s at which the propeller is matched to full
//           power, taken from full throttle runs of the simulator
//   climb   how much harder the propeller holds the engine below that speed
//   lift    how far a throttleman backs off while the boat is in the air
//   exhaust, intake, block   openings in hull metres from the drive unit, for
//           the port engine (the starboard one is mirrored). wet: the exhaust
//           leaves under water while the boat runs.
export const boats={
  aster:{drive:'stern',engine:'d6',gear:1.59,blades:[3,4],diameter:.4,speed:17,climb:1.4,lift:0,
    exhaust:[[0,-.3,.45]],wet:true,intake:[[0,.35,-1.9]],block:[[0,.1,-1.6]]},
  warpath:{drive:'stern',engine:'big572',gear:1.33,blades:[4],diameter:.4,speed:35,climb:1.35,lift:.45,
    exhaust:[[-.05,.73,.25],[.32,.73,.25]],wet:false,intake:[[.1,.95,-2.3]],block:[[.1,.35,-1.75]]},
  b24:{drive:'stern',engine:'sbc57',gear:1.59,blades:[3,4],diameter:.38,speed:24.6,climb:1.3,lift:.35,
    exhaust:[[-.26,.3,.3],[.26,.3,.3]],wet:false,intake:[[0,.5,-1.4]],block:[[0,.2,-1.3]]},
  aquarama:{drive:'shaft',engine:'riva454',gear:1,blades:[3],diameter:.33,speed:25,climb:1.2,lift:0,
    exhaust:[[-.06,.3,.84]],wet:false,intake:[[.09,.75,-2.1]],block:[[.09,.35,-2.1]]},
  offshore:{drive:'stern',engine:'qc4v',gear:1.4,blades:[5],diameter:.39,speed:34.5,climb:1.4,lift:.45,
    exhaust:[[-.13,.6,.05],[.14,.6,.05]],wet:false,intake:[[0,.8,-1.9]],block:[[0,.3,-1.4]]},
  sport:{drive:'mercury',engine:'merc2100',gear:2.07,blades:[3],diameter:.34,speed:14.7,climb:1.2,lift:0,
    exhaust:[[0,-.5,.35]],wet:true,intake:[[0,.72,.1]],block:[[0,.55,.25]]},
  cat:{drive:'mercury',engine:'v10r',gear:1.6,blades:[5],diameter:.38,speed:24.1,climb:1.3,lift:.4,
    exhaust:[[0,-.5,.4]],wet:true,intake:[[0,.8,.1]],block:[[0,.6,.25]]},
  f1:{drive:'mercury',engine:'merc25',gear:1.87,blades:[4],diameter:.28,speed:30,climb:.9,lift:.2,
    exhaust:[[0,-.05,.4]],wet:false,intake:[[0,.5,-.35]],block:[[0,.5,.2]]},
  pwc:{drive:'jet',engine:'rotax1630',gear:1,blades:[4],diameter:.161,speed:42,climb:.12,lift:0,
    exhaust:[[.22,.16,-.05]],wet:false,intake:[[0,.62,-2]],block:[[0,.25,-1.5]]},
  unlimited:{drive:'arneson',engine:'t55',gear:1.72,blades:[3],diameter:.406,speed:57,climb:.9,lift:.45,
    exhaust:[[0,.95,-1.9]],wet:false,intake:[[0,1.64,-5.7]],block:[[0,.75,-3.6]]}
};
// Drives on other hulls. The engine stands ahead of the unit.
const inboard={exhaust:[[0,.45,.1]],wet:false,intake:[[0,.7,-1.6]],block:[[0,.3,-1.4]]};
const general={
  stern:{...inboard,engine:'sbc57',gear:1.59,blades:[3,4],diameter:.38,climb:.85,lift:0},
  shaft:{...inboard,engine:'riva454',gear:1.5,blades:[4],diameter:.45,climb:.75,lift:0,exhaust:[[0,.4,.8]]},
  arneson:{...inboard,engine:'qc4v',gear:1.4,blades:[5],diameter:.4,climb:.9,lift:.3},
  mercury:{...boats.sport,gear:1.85,diameter:.36},
  jet:{...inboard,engine:'sbc57',gear:1,blades:[5],diameter:.24,climb:.12,lift:0},
  electric:{engine:'thruster',gear:2,blades:[4],diameter:.2,climb:0,lift:0,
    exhaust:[[0,0,0]],wet:true,intake:[[0,0,0]],block:[[0,0,0]]}
};

// The installation behind one drive unit. A boat keeps its own engine while
// the drive type is the one it was built with. Everything else, imports and
// rebuilt boats too, gets an engine that fits the kind of drive and its power.
export function installation(type,boat,horsepower){
  const id=boat?.isAster?'aster':boat?.fleetId,own=boats[id];
  const speed=own?.speed??16+1.1*Math.min(20,boat?.length??8);
  let fit;
  if(own&&(own.drive===type||(id==='offshore'&&type==='arneson')))fit=own;
  else if(!Object.hasOwn(general,type))return null;
  else{
    fit={...general[type]};
    if(type==='mercury'&&horsepower>225)Object.assign(fit,boats.cat);
    else if(type==='stern'&&horsepower>420)Object.assign(fit,boats.offshore);
    else if(type==='jet'&&id==='aster')fit.engine='d6';
    else if(type==='jet'&&boat?.mass<1200)Object.assign(fit,boats.pwc);
  }
  return {...fit,speed,spec:engines[fit.engine]};
}
