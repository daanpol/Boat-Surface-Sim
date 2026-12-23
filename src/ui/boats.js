// What the boat screen says about the fleet. Length, mass and power repeat the
// designs (tests/interface.mjs compares them), so no hull is built to list them.
// Top speed is measured: flat water, no wind, full
// throttle, trim 0. Sources of the facts: design/boats/<id>.md.
//
// no     race number painted on the real boat, never the registration of an owner
// dash   what the real dash shows. The helm view adds only what is missing
// unit   unit of the real speedometer
const all={speed:true,rpm:true,trim:true};
export const boats=[
  {id:'warpath',name:'Apache 41 Warpath',short:'Apache 41 Warpath',cls:'Offshore deep V, 1984',no:'69',length:12.5,mass:5216,hp:2000,top:67.9,unit:'mph',dash:all,
    fact:'World champion at Key West in 1984. Two supercharged 9.4 litre V8s and a crew of three who race standing up.'},
  {id:'offshore',name:'Cigarette 42X',short:'Cigarette 42X',cls:'Offshore deep V, 2018',length:12.65,mass:4680,hp:1720,top:67.5,unit:'mph',dash:all,
    fact:'Two 9 litre Mercury Racing V8s on surface drives. Almost 13 metres long and only 2.4 wide.'},
  {id:'cat',name:'MTI 340X',short:'MTI 340X',cls:'Outboard catamaran',length:10.3632,mass:3550,hp:800,top:41.1,unit:'mph',dash:all,
    fact:'Eight seats above an open tunnel, pushed by two Mercury Racing 400R outboards.'},
  {id:'unlimited',name:'U-11 Miss FLAV-R-PAC',short:'U-11 FLAV-R-PAC',cls:'H1 Unlimited hydroplane',no:'U-11',length:9.2,mass:3050,hp:2700,top:123,unit:'mph',dash:{speed:true,rpm:true},
    fact:'A helicopter turbine, three points on the water and a front flap that keeps the nose down.'},
  {id:'f1',name:'DAC F1 Team Vietnam',short:'DAC F1 Vietnam 1',cls:'F1H2O tunnel hull',no:'1',length:5.2,mass:550,hp:360,top:62.7,unit:'kmh',dash:{rpm:true},
    fact:'Half a tonne, one driver lying down, and a two-stroke V6 that peaks near 10,000 rpm.'},
  {id:'b24',name:'Mannerfelt B24',short:'Mannerfelt B24',cls:'V24 stepped deep V',no:'V-13',length:7.3,mass:1475,hp:350,top:48.8,unit:'mph',dash:all,
    fact:'Swept wings, a closed cabin for two and a single 5.7 litre V8.'},
  {id:'aquarama',name:'Riva Aquarama Special',short:'Riva Aquarama',cls:'Mahogany runabout',length:8.78,mass:2600,hp:440,top:49.1,unit:'kn',dash:{rpm:true},
    fact:'Varnished mahogany and two V8s on straight shafts, made for an evening on Lake Como.'},
  {id:'aster',name:'Aster 12',short:'Aster 12',cls:'Day cruiser',length:12,mass:8500,hp:520,top:23.5,unit:'kn',dash:all,
    fact:'Twelve metres, two diesel sterndrives and a cabin forward. The reference boat for every trial.'},
  {id:'sport',name:'Sea Ray SPX 190 OB',short:'Sea Ray SPX 190',cls:'Open bow runabout',length:5.944,mass:1180,hp:115,top:28.5,unit:'mph',dash:all,
    fact:'Six metres, an open bow and one 115 hp Mercury outboard.'},
  {id:'pwc',name:'Sea-Doo RXP-X 325',short:'Sea-Doo RXP-X',cls:'Personal watercraft',length:3.318,mass:475,hp:325,top:83.6,unit:'kmh',dash:all,
    fact:'One rider, a supercharged three-cylinder and a jet pump.'}
];
export const boatOf=id=>boats.find(b=>b.id===id);
export const scales=[
  ['Top speed',b=>b.top,'speed',130],['Power',b=>b.hp,'hp',2800],['Per tonne',b=>b.hp/b.mass*1000,'hp',920],
  ['Mass',b=>b.mass,'kg',9000],['Length',b=>b.length,'m',13]
];
// 1 = the highest value of the fleet. Equal values share a rank.
export const rankOf=(fleet,value,me)=>1+fleet.filter(b=>value(b)>value(me)+1e-9).length;
