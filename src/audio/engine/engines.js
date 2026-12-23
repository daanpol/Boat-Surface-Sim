import {trims} from './trims.js';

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
// Crusader 1-2-7-5-6-3-4-8, the engine that turns the other way.
const reverse='01001011';

// Ringing parts, [Hz, decay in s, gain]: an iron V8, an alloy powerhead under
// its cowl, a diesel in an engine room (bands of recording 21).
const block8=[[310,.016,.25],[620,.011,.5],[960,.008,.8],[1540,.006,1.2],[2350,.005,1.6],[3500,.0035,1.9],[5100,.0026,2.1],[7400,.0018,2]];
const cowl=[[240,.014,.25],[460,.01,.5],[820,.007,.8],[1420,.0055,1.2],[2300,.0042,1.4],[3600,.003,1.4],[5600,.0022,1.4],[8200,.0015,1.1]];
const iron=[[170,.02,.12],[380,.013,.35],[590,.011,.9],[1080,.008,1.4],[1950,.0062,2.2],[3050,.0045,2.3],[4900,.003,2.2],[7600,.002,2]];

export const engines={
  // Apache 41 Warpath. Keith Eickert big block, Roots blower, two carburettors.
  big572:{
    name:'Supercharged 9.4 L big-block V8',kind:'petrol4',
    idle:920,rated:5800,limit:6150,cut:'hard',curve:curves.blown,watts:745700,
    inertia:.55,drag:[.08,.11],lag:.05,boost:{kind:'roots',bar:.6},egt:[380,760],
    geometry:{bore:.1158,stroke:.1111,rod:.162,compression:8.4,bank:chevrolet,
      valves:{evo:104,evc:396,ivo:328,ivc:614,out:.00108,in:.00145}},
    burn:{fill:1.05,cold:.93,hot:4.7},
    // Headers to a four inch collector, long chrome tail pipes to the transom.
    exhaust:{runner:[.74,.82,.68,.9,.78,.72,.86,.7],area:.00204,tail:[[2.45,.0127]],far:.75,speed:[430,560],damp:[2600,9000],edge:5200,
      mouth:'stack',water:.35},
    intake:{runner:[.3,.0024],plenum:.012,duct:[.25,.02],hiss:.0018,box:7000,pass:.4},
    voice:{uneven:.07,spread:.035,miss:.08,lope:.35,sway:.04,rasp:.045,jet:5,crackle:.03,pop:.5,
      knock:.5,valve:.4,rattle:.05,modes:block8,whineTo:'intake',
      whines:[{order:6.6,gain:.55,by:'boost',rise:1.5,rich:[1,.62,.36,.16],rough:1.2,beat:[1.1,.3]},{order:47,gain:.05,by:'boost',rise:1.3,rich:[1,.3],rough:.8,beat:[1.1,.2]}]}
  },
  // Volvo Penta 5.7 GXi, V24 class.
  sbc57:{
    name:'5.7 L small-block V8',kind:'petrol4',
    idle:640,rated:4900,limit:5250,cut:'soft',curve:curves.petrol,watts:261000,
    inertia:.3,drag:[.09,.1],lag:.06,egt:[330,720],
    geometry:{bore:.1016,stroke:.0884,rod:.1448,compression:9.4,bank:chevrolet,
      valves:{evo:112,evc:384,ivo:340,ivc:598,out:.00066,in:.0009}},
    burn:{fill:1,cold:.93,hot:4.6},
    exhaust:{runner:[.2,.34,.26,.42,.24,.38,.3,.46],area:.0012,tail:[[1.55,.0095]],far:.8,speed:[410,530],damp:[2200,8500],edge:5000,
      mouth:'stack',water:.4},
    intake:{runner:[.34,.0016],plenum:.007,duct:[.3,.0065],hiss:.006,box:5200},
    voice:{uneven:.055,spread:.03,miss:.03,lope:.22,sway:.04,rasp:.05,jet:4.5,crackle:.02,pop:.4,
      knock:.45,valve:.3,rattle:.045,modes:block8,whines:[{order:17,gain:.02,by:'load',rough:1}]}
  },
  // Riva Aquarama Special. Crusader 454, hydraulic lifters, one carburettor.
  riva454:{
    name:'7.4 L Riva Crusader V8',kind:'petrol4',
    idle:650,rated:4100,limit:4550,cut:'hard',curve:curves.petrol,watts:261000,
    inertia:.45,drag:[.09,.09],lag:.07,egt:[320,690],
    geometry:{bore:.108,stroke:.1016,rod:.1558,compression:8.6,bank:chevrolet,partner:reverse,
      valves:{evo:114,evc:380,ivo:344,ivc:592,out:.00078,in:.00105}},
    burn:{fill:1,cold:.93,hot:4.5},
    // A cooled log manifold per bank, two pipes of unequal length join in
    // front of a silencer of 0.84 x 0.19 m, one outlet at the waterline.
    // Fitted by tune.mjs to an Aquarama Special under way on Lago Maggiore.
    exhaust:{runner:[.265,.16,.26,.24,.36,.34,.44,.52],area:.00097,tail:[[.8,.0045]],skew:.51,trunk:[[.175,.0079],[.84,.014],[1.06,.008]],speed:[385,473],damp:[770,7000],edge:4390,
      mouth:'line',deep:330,leak:.6,bubbles:.3,gurgle:240,relief:.12,water:.35,idle:1.8},
    intake:{runner:[.28,.0019],plenum:.006,duct:[.12,.012],hiss:.0036,box:4200,planes:.45},
    voice:{uneven:.044,planes:.2,spread:.028,miss:.02,lope:.2,sway:.035,rasp:.027,jet:3.5,crackle:.008,pop:.25,starter:2,
      knock:.4,valve:.2,rattle:.035,modes:block8,whines:[{order:24,gain:.012,by:'load',rough:1}]}
  },
  // Cigarette 42X. Mercury Racing 860, four valves per cylinder.
  qc4v:{
    name:'9.0 L four-valve racing V8',kind:'petrol4',
    idle:720,rated:6700,limit:6950,cut:'soft',curve:curves.race,watts:641300,
    inertia:.4,drag:[.08,.12],lag:.055,egt:[340,780],
    geometry:{bore:.116,stroke:.107,rod:.17,compression:9.75,bank:qc4v,
      valves:{evo:114,evc:386,ivo:342,ivc:598,out:.00125,in:.0017}},
    burn:{fill:1.08,cold:.93,hot:4.8},
    exhaust:{runner:[.66,.72,.69,.75,.67,.73,.7,.76],area:.0018,tail:[[1.35,.0123]],far:.78,speed:[420,570],damp:[2300,9500],edge:5600,
      mouth:'stack',water:.4},
    intake:{runner:[.26,.0034],plenum:.012,duct:[.35,.011],hiss:.0042,box:7500},
    voice:{uneven:.05,spread:.026,miss:.045,lope:.25,sway:.035,rasp:.045,jet:5,crackle:.03,pop:.5,
      knock:.5,valve:.35,rattle:.06,modes:block8,whines:[{order:19,gain:.035,by:'load',rough:1.1,rich:[1,.3]},{order:46,gain:.02,by:'load',rise:1.6}]}
  },
  // Sea Ray SPX 190. Mercury 115 Pro XS.
  merc2100:{
    name:'2.1 L four-cylinder outboard',kind:'petrol4',
    idle:720,rated:5900,limit:6350,cut:'soft',curve:curves.petrol,watts:85760,
    inertia:.085,drag:[.09,.12],lag:.05,egt:[320,740],
    geometry:{bore:.09,stroke:.081,rod:.135,compression:10,bank:'0000',
      valves:{evo:122,evc:376,ivo:350,ivc:590,out:.00046,in:.00062}},
    burn:{fill:1,cold:.93,hot:4.6},
    // Cast manifold, mid section, silencer chamber of the leg, propeller hub.
    exhaust:{runner:[.1,.2,.16,.08],area:.00095,tail:[[.5,.0028],[.34,.011],[.32,.0036]],speed:[390,500],damp:[1700,5200],edge:4200,
      mouth:'hub',under:.93,free:.1,deep:270,leak:.6,bubbles:.4,relief:.05,water:.3},
    intake:{runner:[.42,.0011],plenum:.0035,duct:[.22,.0028],hiss:.015,box:3400},
    voice:{uneven:.045,spread:.028,miss:.01,lope:.16,sway:.05,rasp:.03,jet:1,crackle:.004,pop:.2,
      knock:.5,valve:.35,rattle:.06,modes:cowl,whines:[{order:13,gain:.03,by:'load',rough:1.2,rich:[1,.35]},{order:26,gain:.014,by:'load',rough:1}]}
  },
  // MTI 340X. Mercury Racing 400R, 64 degree V10, one fire every 72 degrees.
  v10r:{
    name:'5.7 L V10 outboard',kind:'petrol4',
    idle:720,rated:6350,limit:6650,cut:'soft',curve:curves.race,watts:298280,
    inertia:.16,drag:[.08,.12],lag:.05,egt:[340,780],
    geometry:{bore:.092,stroke:.086,rod:.145,compression:10.5,bank:'0101010101',
      valves:{evo:118,evc:382,ivo:345,ivc:594,out:.0006,in:.00084}},
    burn:{fill:1.04,cold:.93,hot:4.7},
    exhaust:{runner:[.1,.14,.18,.2,.26,.26,.32,.3,.14,.1],area:.0012,tail:[[.6,.0042],[.3,.012],[.34,.0048]],far:.85,speed:[400,540],damp:[2000,7000],edge:4800,
      mouth:'hub',under:.82,free:.75,deep:460,leak:.8,bubbles:.2,relief:.08,water:.3},
    intake:{runner:[.38,.0016],plenum:.008,duct:[.3,.0066],hiss:.0048,box:4600},
    voice:{uneven:.03,spread:.024,miss:.012,lope:.16,sway:.03,rasp:.03,jet:1.5,crackle:.012,pop:.3,
      knock:.45,valve:.3,rattle:.06,modes:cowl,whines:[{order:14,gain:.035,by:'load',rough:1.2,rich:[1,.35]},{order:29,gain:.018,by:'load',rough:1}]}
  },
  // MTI 340X, choice. Mercury Racing 500R: 4.6 L 64 degree V8, 32 valves,
  // belt driven twin screw blower with charge cooler, 6,000 to 6,600 rpm,
  // 1.60:1 (mercuryracing.com, boatingmag.com). Bore and stroke are those of
  // the V8 family. Boost, blower ratio and firing order are estimates: the
  // maker does not publish them.
  merc500r:{
    name:'Supercharged 4.6 L V8 outboard',kind:'petrol4',
    idle:720,rated:6350,limit:6680,cut:'soft',curve:curves.blown,watts:372850,
    inertia:.13,drag:[.09,.13],lag:.045,boost:{kind:'roots',bar:.62},egt:[360,800],
    geometry:{bore:.092,stroke:.0865,rod:.145,compression:9.4,bank:chevrolet,
      valves:{evo:116,evc:384,ivo:344,ivc:594,out:.00064,in:.0009}},
    burn:{fill:1.04,cold:.93,hot:4.7},
    // Short manifolds, down through the leg, out through the hub. Four unevenly
    // spaced beats per bank make it burble where the V10 sings.
    exhaust:{runner:[.12,.26,.18,.3,.2,.34,.14,.24],area:.0013,tail:[[.62,.0046],[.3,.0125],[.36,.0052]],far:.72,skew:.09,speed:[410,560],damp:[2200,7600],edge:4800,
      mouth:'hub',under:.8,free:.85,deep:480,leak:.95,bubbles:.2,relief:.12,water:.3},
    intake:{runner:[.16,.0019],plenum:.006,duct:[.34,.0072],hiss:.0042,box:5600,pass:.4},
    voice:{uneven:.06,spread:.028,miss:.02,lope:.22,sway:.035,rasp:.035,jet:2,crackle:.02,pop:.35,
      knock:.5,valve:.3,rattle:.06,modes:cowl,whineTo:'intake',
      // Twin screw: four lobes on the male rotor at 1.65 times crank speed.
      whines:[{order:6.6,gain:.5,by:'boost',rise:1.7,rich:[1,.7,.5,.3,.16],rough:1,beat:[1.65,.22]},{order:41,gain:.12,by:'boost',rise:1.5,rich:[1,.3],rough:.8,beat:[1.65,.25]},
        {order:14,gain:.035,by:'load',rough:1.2,rich:[1,.35]}]}
  },
  // Miss GEICO. Mercury Racing 1650 Race: the 9.0 L QC4v with two turbos.
  // Speed range and boost are estimates from the published 1350 and 1550.
  qc4vTurbo:{
    name:'9.0 L twin-turbo racing V8',kind:'petrol4',
    idle:900,rated:6500,limit:6800,cut:'soft',curve:curves.blown,watts:1230400,
    inertia:.42,drag:[.08,.13],lag:.05,boost:{kind:'turbo',bar:1.45,lag:.42},egt:[380,900],
    geometry:{bore:.116,stroke:.107,rod:.17,compression:8,bank:qc4v,
      valves:{evo:112,evc:388,ivo:342,ivc:596,out:.0013,in:.00175}},
    burn:{fill:1.02,cold:.95,hot:4.5},
    // Each bank blows through its turbine into a short open stack.
    exhaust:{runner:[.3,.36,.32,.4,.34,.38,.3,.36],area:.0019,tail:[[.1,.0023],[.75,.0113]],far:.8,speed:[430,600],damp:[2600,8000],edge:5200,
      mouth:'stack',water:0},
    intake:{runner:[.24,.0034],plenum:.014,duct:[.5,.013],hiss:.003,box:7000,pass:.25},
    voice:{uneven:.05,spread:.026,miss:.05,lope:.26,sway:.03,rasp:.05,jet:6,crackle:.05,pop:.7,flutter:1,
      knock:.55,valve:.35,rattle:.06,modes:block8,whineTo:'intake',
      whines:[{order:15.4,gain:.3,by:'boost',free:true,rise:0,rich:[1,.2],rough:.8},{order:92,gain:.14,by:'boost',free:true,rise:0,rough:.8},{order:19,gain:.03,by:'load',rough:1.1,rich:[1,.3]}]}
  },
  // Vector V40R. Ilmor MV10-725 on the 8.4 L Dodge Viper block: 90 degree
  // banks on five common crank pins, so it fires 54 and 90 degrees apart.
  mv10:{
    name:'8.4 L Ilmor V10',kind:'petrol4',
    idle:760,rated:6200,limit:6500,cut:'soft',curve:curves.race,watts:540600,
    inertia:.38,drag:[.09,.12],lag:.055,egt:[340,780],
    geometry:{bore:.103,stroke:.1006,rod:.158,compression:10.2,bank:'0101010101',
      angles:[0,54,144,198,288,342,432,486,576,630],
      valves:{evo:108,evc:392,ivo:336,ivc:604,out:.00092,in:.00125}},
    burn:{fill:1.06,cold:.93,hot:4.7},
    // Tuned headers, five into one per bank, dry until close to the stern.
    exhaust:{runner:[.72,.7,.76,.78,.7,.72,.8,.76,.74,.8],area:.0016,tail:[[1.5,.0113]],far:.8,speed:[420,570],damp:[2600,9500],edge:5200,
      mouth:'stack',water:.2},
    intake:{runner:[.32,.0026],plenum:.012,duct:[.3,.011],hiss:.0036,box:6500},
    voice:{uneven:.045,spread:.026,miss:.03,lope:.22,sway:.03,rasp:.045,jet:5,crackle:.03,pop:.5,
      knock:.5,valve:.45,rattle:.06,modes:block8,whines:[{order:18,gain:.03,by:'load',rough:1.1,rich:[1,.3]}]}
  },
  // Sea-Doo RXP-X 325. Rotax 1630 ACE, centrifugal blower, pump on the crank.
  rotax1630:{
    name:'1.6 L supercharged triple',kind:'petrol4',
    idle:1750,rated:8150,limit:8350,cut:'hard',curve:curves.blown,watts:242350,
    inertia:.036,drag:[.09,.14],lag:.04,boost:{kind:'centrifugal',bar:.95,ratio:5.9},egt:[380,820],
    geometry:{bore:.1,stroke:.0692,rod:.124,compression:8.4,bank:'000',
      valves:{evo:116,evc:382,ivo:346,ivc:594,out:.0008,in:.0011}},
    burn:{fill:1.05,cold:.93,hot:4.7},
    // Cooled manifold, water box, resonator, outlet by the jet pump.
    exhaust:{runner:[.24,.2,.26],area:.00125,tail:[[.45,.0036],[.3,.026],[.55,.0044]],speed:[390,510],damp:[1800,6000],edge:4600,
      mouth:'line',under:.75,deep:360,leak:.7,bubbles:1,relief:.1,water:.4},
    intake:{runner:[.24,.0018],plenum:.006,duct:[.35,.004],hiss:.015,box:5200},
    voice:{uneven:.04,spread:.03,miss:.02,lope:.18,sway:.05,rasp:.05,jet:3,crackle:.012,pop:.3,
      knock:.5,valve:.3,rattle:.06,modes:cowl,whineTo:'intake',
      whines:[{order:41.3,gain:.34,by:'load',rise:2.2,rich:[1,.3,.1],rough:.9,beat:[5.9,.18]},{order:5.9,gain:.05,by:'load',rise:2,rough:1},{order:31,gain:.09,by:'load',rise:1.8,rich:[1,.4],rough:1.3,beat:[1,.2]}]}
  },
  // Aster 12. Volvo Penta D6, belt compressor below, turbocharger above.
  d6:{
    name:'5.5 L six-cylinder turbo diesel',kind:'diesel4',
    idle:620,rated:3500,limit:3620,cut:'governor',curve:curves.diesel,watts:298280,
    inertia:.7,drag:[.1,.08],lag:.08,boost:{kind:'turbo',bar:1.9,lag:.75,belt:.45,release:2850},egt:[160,560],
    geometry:{bore:.103,stroke:.11,rod:.18,compression:17,bank:'000000',
      valves:{evo:122,evc:378,ivo:348,ivc:578,out:.0008,in:.00095}},
    burn:{fill:1,cold:1.12,hot:3.5},
    // The turbine is a narrow nozzle and takes most of the beat out.
    exhaust:{runner:[.34,.26,.18,.2,.28,.36],area:.0013,tail:[[.1,.0011],[1.1,.0056],[.5,.0095]],speed:[370,480],damp:[1200,3200],edge:3000,
      mouth:'hub',under:.95,free:0,deep:230,leak:.7,bubbles:1.2,relief:.08,water:.45},
    intake:{runner:[.3,.0022],plenum:.008,duct:[.5,.0075],hiss:.006,box:4200,pass:.35},
    voice:{uneven:.035,spread:.02,miss:0,lope:.05,sway:.035,rasp:.04,jet:1.5,crackle:0,pop:0,steep:.8,
      knock:1.4,knockTime:.0011,valve:.25,rattle:.06,modes:iron,whineTo:'intake',
      whines:[{order:27.4,gain:.12,by:'boost',free:true,rise:0,rich:[1,.2],rough:.8},{order:164,gain:.05,by:'boost',free:true,rise:0,rough:.8},
        {order:13.8,gain:.3,by:'belt',rise:1.2,rich:[1,.6,.3],rough:1.3,beat:[2.3,.3]},{order:21.5,gain:.05,by:'load',rough:1.4,rich:[1,.3]}]}
  },
  // F1H2O tunnel boat. Mercury 2.5 L V6 two-stroke, a fire every 60 degrees.
  merc25:{
    name:'2.5 L two-stroke racing V6',kind:'petrol2',
    idle:1250,rated:9700,limit:10350,cut:'hard',curve:curves.twoStroke,watts:298280,
    inertia:.034,drag:[.07,.11],lag:.025,egt:[330,660],
    geometry:{bore:.0889,stroke:.0673,rod:.125,compression:7.2,bank:'010101',
      valves:{evo:87,evc:273,ivo:115,ivc:245,out:.00125,in:.0011}},
    burn:{fill:1,cold:.95,hot:6.4},
    // Short stacks behind the leg, tuned for the top.
    exhaust:{runner:[.08,.09,.085,.095,.08,.09],area:.0015,tail:[[.13,.0032],[.2,.0046],[.2,.0078]],far:.8,speed:[430,600],damp:[5000,12000],edge:8000,
      mouth:'stack',water:.12},
    intake:{runner:[.1,.003],plenum:.004,duct:[.45,.0075],hiss:.006,box:8000},
    voice:{uneven:.06,spread:.045,miss:.22,lope:.4,sway:.05,rasp:.06,jet:5,crackle:.03,pop:.5,
      knock:.5,valve:.12,rattle:.07,modes:cowl,whines:[{order:13,gain:.05,by:'load',rough:1.2,rich:[1,.35]},{order:26,gain:.03,by:'load',rough:1}]}
  },
  // H1 Unlimited. Lycoming T55 with a free power turbine.
  t55:{
    name:'T55 turboshaft',kind:'turbine',
    idle:3950,rated:15700,limit:17600,cut:'governor',watts:2237100,
    inertia:.85,egt:[380,640],gas:{idle:.6,spool:.95,coast:1.2,rpm:18720},
    // Orders of the compressor lines from the spool-up of a CH-47F on the
    // ground (recording 06). The gearbox turns with the power turbine.
    voice:{roar:4.4,tear:1.5,inlet:.5,rumble:1.2,pipe:1.25,
      gas:[{order:1,gain:.05,rise:2},{order:16,gain:.22,rise:4,rough:1.4,beat:[1,.25]},{order:25.8,gain:.2,rise:5,rough:1.6,beat:[1,.3]},{order:32.2,gain:.26,rise:5,rough:1.5,beat:[1,.25]},
        {order:35.7,gain:.15,rise:5,rough:1.7},{order:41.8,gain:.12,rise:5,rough:1.6}],
      power:[{order:1,gain:.1,rise:2,by:'load'},{order:2,gain:.05,rise:2,by:'load'},{order:9.3,gain:.05,rise:1.6,by:'load',rough:1.3,rich:[1,.4]},{order:31,gain:.12,rise:1.6,by:'load',rough:1.2,beat:[1,.35],rich:[1,.2]}]}
  },
  thruster:{name:'Electric thruster',kind:'electric',idle:0,rated:3000,limit:3300,watts:6000,inertia:.03,drag:[.03,.04]}
};

// How each boat carries its engine.
//   gear    engine turns per propeller turn
//   speed   water speed in m/s at which the propeller is matched to full
//           power, taken from full throttle runs of the simulator
//   climb   how much harder the propeller holds the engine below that speed
//   lift    how far a throttleman backs off while the boat is in the air
//   level   sound pressure at full power in dB, one metre from each opening.
//           Open race exhausts follow from the gas model within 2 dB, the
//           others from published pass-by and helm levels of the class
//   exhaust, intake, block   openings in hull metres from the drive unit, for
//           the port engine (the starboard one is mirrored). wet: the exhaust
//           leaves under water while the boat runs.
export const boats={
  aster:{drive:'stern',engine:'d6',gear:1.59,blades:[3,4],diameter:.4,speed:17,climb:1.4,lift:0,
    level:{exhaust:98,intake:107,mech:108,prop:97},
    exhaust:[[0,-.3,.45]],wet:true,intake:[[0,.35,-1.9]],block:[[0,.1,-1.6]],
    screw:{surface:.05,thump:.3,splash:.12,boil:.25,air:.02,whines:[{order:19,gain:.03,rough:1.1}]}},
  warpath:{drive:'stern',engine:'big572',gear:1.33,blades:[4],diameter:.4,speed:35,climb:1.35,lift:.45,
    level:{exhaust:131,intake:117,mech:107,prop:109},
    exhaust:[[-.05,.73,.25],[.32,.73,.25]],wet:false,intake:[[.1,.95,-2.3]],block:[[.1,.35,-1.75]],
    screw:{surface:.5,thump:.45,splash:1.1,boil:.4,air:.05,whines:[{order:17,gain:.06,rough:1.2,rich:[1,.3]}]}},
  b24:{drive:'stern',engine:'sbc57',gear:1.59,blades:[3,4],diameter:.38,speed:24.6,climb:1.3,lift:.35,
    level:{exhaust:126,intake:115,mech:105,prop:107},
    exhaust:[[-.26,.3,.3],[.26,.3,.3]],wet:false,intake:[[0,.5,-1.4]],block:[[0,.2,-1.3]],
    screw:{surface:.35,thump:.35,splash:.8,boil:.35,air:.04,whines:[{order:19,gain:.05,rough:1.2,rich:[1,.3]}]}},
  aquarama:{drive:'shaft',engine:'riva454',gear:1,blades:[3],diameter:.33,speed:25,climb:1.2,lift:0,
    level:{exhaust:112,intake:105,mech:97,prop:103},
    exhaust:[[-.22,.185,.647]],wet:false,intake:[[.09,.75,-2.1]],block:[[.09,.35,-2.1]],
    // Direct drive: the three blades beat at the third order of the crank.
    screw:{surface:.12,thump:.6,splash:.1,boil:.3,air:.02,whines:[{order:1,gain:.2,rise:2,rough:.8},{order:2,gain:.2,rise:2,rough:1},{order:3,gain:.4,rise:2,rough:1.2}]}},
  offshore:{drive:'stern',engine:'qc4v',gear:1.4,blades:[5],diameter:.39,speed:34.5,climb:1.4,lift:.45,
    level:{exhaust:126,intake:118,mech:107,prop:113},
    exhaust:[[-.13,.6,.05],[.14,.6,.05]],wet:false,intake:[[0,.8,-1.9]],block:[[0,.3,-1.4]],
    screw:{surface:.75,thump:.45,splash:1.2,boil:.4,air:.05,whines:[{order:17,gain:.06,rough:1.2,rich:[1,.3]}]}},
  sport:{drive:'mercury',engine:'merc2100',gear:2.07,blades:[3],diameter:.34,speed:14.7,climb:1.2,lift:0,
    level:{exhaust:98,intake:103,mech:97,prop:98},
    exhaust:[[0,-.5,.35]],wet:true,intake:[[0,.72,.1]],block:[[0,.55,.25]],
    screw:{surface:.05,thump:.25,splash:.15,boil:.25,air:.03,whines:[{order:27,gain:.03,rough:1.2}]}},
  cat:{drive:'mercury',engine:'v10r',gear:1.6,blades:[5],diameter:.38,speed:24.1,climb:1.3,lift:.4,
    level:{exhaust:109,intake:111,mech:103,prop:111},
    exhaust:[[0,-.5,.4]],wet:true,intake:[[0,.8,.1]],block:[[0,.6,.25]],
    screw:{surface:.8,thump:.4,splash:1.1,boil:.35,air:.05,whines:[{order:24,gain:.05,rough:1.2,rich:[1,.3]}]}},
  // Miss GEICO #113. Four polished stacks out of the deck, less than three
  // metres behind the canopy (boat-geico).
  geico:{drive:'arneson',engine:'qc4vTurbo',gear:1.15,blades:[6],diameter:.4,speed:58,climb:1.2,lift:.6,
    level:{exhaust:129,intake:121,mech:109,prop:117},
    exhaust:[[-.12,1,-2.3],[.12,1,-2.3]],wet:false,intake:[[0,.95,-2.6]],block:[[0,.35,-1.9]],
    screw:{surface:.95,thump:.5,splash:1.5,boil:.4,air:.06,whines:[{order:21,gain:.06,rough:1.2,rich:[1,.3]}]}},
  // Vector Martini Racing, 2014. Outlets low in the notch of the transom.
  vector:{drive:'stern',engine:'mv10',gear:1.5,blades:[6],diameter:.39,speed:46,climb:1.4,lift:.45,
    level:{exhaust:127,intake:117,mech:108,prop:113},
    exhaust:[[-.12,.35,.02],[.14,.35,.02]],wet:false,intake:[[0,.75,-1.7]],block:[[0,.3,-1.3]],
    screw:{surface:.8,thump:.45,splash:1.2,boil:.4,air:.05,whines:[{order:17,gain:.06,rough:1.2,rich:[1,.3]}]}},
  // Jackhammer #42, canopied 38 Valor. 132 mph at 6,600 rpm (boat-cat500).
  cat500:{drive:'mercury',engine:'merc500r',gear:1.6,blades:[5],diameter:.38,speed:50,climb:1.3,lift:.45,
    level:{exhaust:111,intake:114,mech:104,prop:113},
    exhaust:[[0,-.5,.4]],wet:true,intake:[[0,.8,.1]],block:[[0,.6,.25]],
    screw:{surface:.85,thump:.4,splash:1.2,boil:.35,air:.05,whines:[{order:24,gain:.05,rough:1.2,rich:[1,.3]}]}},
  f1:{drive:'mercury',engine:'merc25',gear:1.87,blades:[4],diameter:.28,speed:30,climb:.9,lift:.2,
    level:{exhaust:130,intake:120,mech:108,prop:113},
    exhaust:[[0,-.05,.4]],wet:false,intake:[[0,.5,-.35]],block:[[0,.5,.2]],
    screw:{surface:.85,thump:.4,splash:1.3,boil:.35,air:.05,modes:[[260,.007,.6],[520,.005,.8],[980,.003,.8],[1700,.002,.5]],whines:[{order:27,gain:.05,rough:1.2,rich:[1,.3]}]}},
  pwc:{drive:'jet',engine:'rotax1630',gear:1,blades:[4],diameter:.161,speed:42,climb:.12,lift:0,
    level:{exhaust:104,intake:105,mech:98,prop:105},
    exhaust:[[.22,.16,-.05]],wet:false,intake:[[0,.62,-2]],block:[[0,.25,-1.5]],
    screw:{pump:true,surface:0,thump:.3,splash:.25,boil:.9,air:.12,modes:[[320,.008,.6],[610,.005,.8],[1150,.003,.6]],whines:[{order:4,gain:.09,rich:[1,.5,.3],rough:1.4},{order:36,gain:.05,rough:1.5}]}},
  unlimited:{drive:'arneson',engine:'t55',gear:1.72,blades:[3],diameter:.406,speed:57,climb:.9,lift:.45,
    level:{exhaust:131,intake:124,mech:113,prop:119},
    exhaust:[[0,.95,-1.9]],wet:false,intake:[[0,1.64,-5.7]],block:[[0,.75,-3.6]],
    screw:{surface:1,thump:.55,splash:1.8,boil:.5,air:.08,modes:[[210,.008,.7],[430,.006,.9],[800,.004,.7],[1500,.002,.5]],whines:[{order:1,gain:.1,rough:.6}]}}
};
// Drives on other hulls. The engine stands ahead of the unit.
const inboard={level:{exhaust:122,intake:113,mech:104,prop:104},screw:{surface:.2,thump:.5,splash:.3,boil:.3},exhaust:[[0,.45,.1]],wet:false,intake:[[0,.7,-1.6]],block:[[0,.3,-1.4]]};
const general={
  stern:{...inboard,engine:'sbc57',gear:1.59,blades:[3,4],diameter:.38,climb:.85,lift:0},
  shaft:{...inboard,engine:'riva454',gear:1.5,blades:[4],diameter:.45,climb:.75,lift:0,exhaust:[[0,.4,.8]]},
  arneson:{...inboard,engine:'qc4v',gear:1.4,blades:[5],diameter:.4,climb:.9,lift:.3},
  mercury:{...boats.sport,gear:1.85,diameter:.36},
  jet:{...inboard,engine:'sbc57',gear:1,blades:[5],diameter:.24,climb:.12,lift:0},
  electric:{level:{exhaust:0,intake:0,mech:0,prop:88},screw:{surface:0,thump:.02,splash:.02,boil:.1,whines:[{order:10,gain:.05,rich:[1,.4]}]},engine:'thruster',gear:2,blades:[4],diameter:.2,climb:0,lift:0,
    exhaust:[[0,0,0]],wet:true,intake:[[0,0,0]],block:[[0,0,0]]}
};

// The installation behind one drive unit. A boat keeps its own engine while
// the drive type is the one it was built with. Everything else, imports and
// rebuilt boats too, gets an engine that fits the kind of drive and its power.
export function installation(type,boat,horsepower,choice){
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
  // The owner of a boat may pick another engine: by name, or an outboard by
  // its power (the V10 ends at 400 hp, the supercharged V8 gives 500).
  if(type==='mercury'&&fit.engine==='v10r'&&horsepower>440)fit={...fit,engine:'merc500r'};
  if(choice&&Object.hasOwn(engines,choice))fit={...fit,engine:choice};
  return {...fit,speed,spec:engines[fit.engine]};
}

// Factors that bring the model to `level`, measured by calibrate.mjs. They
// belong to the pair of engine and drive.
export const trimKey=fit=>fit.engine+' '+(fit.screw.pump?'pump':fit.screw.surface);
const trimOf=fit=>trims[trimKey(fit)]??{exhaust:1,intake:.1,mech:.1,prop:.1};

// What the audio thread needs to know about one engine of a boat.
export const voiceDef=(fit,index=0)=>({spec:index%2&&fit.spec.geometry?.partner?
    {...fit.spec,geometry:{...fit.spec.geometry,bank:fit.spec.geometry.partner}}:fit.spec,trim:trimOf(fit),seed:17+31*index,
  screw:fit.screw&&{...fit.screw,blades:fit.blades,gear:fit.gear,turns:fit.spec.rated/fit.gear}});
