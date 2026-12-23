// Where people sit, what they hold and what they wear. The helm of a new boat
// brings its own station.json. The table below serves boats without one.
import {Vector3,Quaternion} from 'three';

const X=new Vector3(1,0,0);
const point=(v,name)=>{
  if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite))throw Error('Crew station: '+name+' is not a point.');
  return new Vector3().fromArray(v);
};

// Clothes per boat. The station only names the family.
const wardrobe={
  race:{unlimited:'race-h1',f1:'race-f1',other:'offshore'},
  offshore:{other:'offshore'},
  casual:{aquarama:'casual-riva',other:'casual-sport'},
  rider:{other:'rider'}
};
export const outfits=['race-h1','race-f1','offshore','casual-riva','casual-sport','rider'];
export function outfitFor(id,word='casual'){
  if(outfits.includes(word))return word;
  const family=wardrobe[word]??wardrobe.casual;
  return family[id]??family.other;
}

const seat=(role,posture,outfit,hip,feet,extra)=>({role,posture,outfit,hip,feet,...extra});
// Metres in hull axes. `hip` is the point midway between the hip joints,
// `feet` are the ankle joints, port first, `eye` is midway between the eyes.
// The torso follows from eye and hip. Only people without an eye point use
// `torsoLean`, degrees from upright, positive backwards. `turns` is the travel
// of the wheel to one side in radians.
export const fallbackStations={
  unlimited:{eye:[0,1.28,-1.92],sole:.42,roof:1.50,
    crew:[seat('driver','reclined','race',[0,.635,-1.99],[[-.12,.60,-2.70],[.12,.60,-2.70]])],
    wheel:{hub:[0,1.0,-2.27],tilt:-.35,radius:.15,tube:.015,turns:1.39,type:'yoke'},
    pedals:[{name:'throttle',foot:'R',travel:.30},{name:'canard',foot:'L',travel:.25}]},
  // Measured in calibrated photos of the real cockpit by the helm builder.
  f1:{eye:[0,1.005,-.615],sole:.20,roof:1.22,
    crew:[seat('driver','reclined','race',[0,.36,-.69],[[-.12,.32,-1.45],[.12,.32,-1.45]])],
    wheel:{hub:[0,.79,-.93],tilt:-.35,radius:.147,tube:.015,turns:1.39,type:'yoke'},
    pedals:[{name:'throttle',foot:'R',travel:.30}]},
  warpath:{eye:[0,2.24,2.88],sole:.61,
    crew:[
      seat('driver','bolster','offshore',[0,1.55,3.11],[[-.17,.71,2.98],[.17,.71,2.98]]),
      seat('throttleman','bolster','offshore',[-.66,1.535,3.11],[[-.83,.71,2.98],[-.49,.71,2.98]],{torsoLean:-9,hold:[{at:[-1.0,1.66,2.72],along:[0,0,-1],radius:.03},'lever']}),
      seat('navigator','bolster','offshore',[.66,1.535,3.11],[[.49,.71,2.98],[.83,.71,2.98]],{torsoLean:-9,hold:[null,{at:[1.0,1.66,2.72],along:[0,0,-1],radius:.03}]})],
    wheel:{hub:[0,1.68,2.50],tilt:-.45,radius:.175,tube:.016,turns:3.85,type:'round'},
    levers:[{name:'Throttle',pivot:[-.33,1.62,2.62],knob:[-.31,1.79,2.62],travel:.76,crew:1}]},
  offshore:{eye:[.62,2.05,2.36],sole:.50,
    crew:[
      seat('driver','bolster','offshore',[.62,1.355,2.59],[[.45,.60,2.42],[.79,.60,2.42]]),
      seat('passenger','bolster','offshore',[-.62,1.335,2.59],[[-.79,.60,2.42],[-.45,.60,2.42]],{torsoLean:-9,hold:[{at:[-.99,1.42,2.22],along:[0,0,-1],radius:.03},null]})],
    wheel:{hub:[.62,1.47,1.98],tilt:-.42,radius:.17,tube:.016,turns:3.85,type:'round'},
    levers:[{name:'Throttle',pivot:[.36,1.36,2.17],knob:[.36,1.52,2.16],travel:.76,hand:'L'}]},
  cat:{eye:[-.36,1.72,1.15],sole:.62,
    crew:[seat('driver','reclined','casual',[-.36,1.03,1.28],[[-.50,.72,.53],[-.24,.72,.53]])],
    wheel:{hub:[-.38,1.30,.74],tilt:-.21,radius:.17,tube:.016,turns:3.85,type:'round'},
    levers:[{name:'Throttle',pivot:[0,1.05,.86],knob:[0,1.24,.83],travel:.76,hand:'R'}]},
  b24:{eye:[.28,1.205,1.124],sole:.30,roof:1.44,
    crew:[
      seat('driver','reclined','race',[.28,.55,1.08],[[.16,.40,.35],[.40,.40,.35]]),
      seat('navigator','reclined','race',[-.28,.55,1.08],[[-.40,.40,.35],[-.16,.40,.35]],{torsoLean:19,hold:[null,'lever']})],
    wheel:{hub:[.28,.89,.76],tilt:-.35,radius:.16,tube:.016,turns:3.85,type:'round'},
    levers:[{name:'Throttle',pivot:[0,.66,.86],knob:[0,.82,.82],travel:.76,crew:1}]},
  // Measured on the real boat: the throttles sit on the port side wall and slide
  // 13 cm forwards, so the skipper steers with his right hand.
  aquarama:{eye:[-.62,1.79,-.86],sole:.62,
    crew:[seat('driver','seated','casual',[-.62,1.115,-.735],[[-.78,.72,-1.24],[-.48,.72,-1.26]])],
    wheel:{hub:[-.61,1.495,-1.17],tilt:-.314,radius:.2065,tube:.0135,turns:3.85,type:'round'},
    levers:[{name:'Throttle',pivot:[-.955,.97,-1.13],knob:[-.955,1.27,-1.13],travel:.43,hand:'L',radius:.0125}]},
  sport:{eye:[.58,1.70,.45],sole:.53,
    crew:[seat('driver','seated','casual',[.58,1.015,.58],[[.44,.63,-.06],[.72,.63,-.06]])],
    wheel:{hub:[.58,1.27,.00],tilt:-.35,radius:.17,tube:.016,turns:3.85,type:'round'},
    levers:[{name:'Throttle',pivot:[.93,1.05,.19],knob:[.91,1.21,.18],travel:.76,hand:'R'}]},
  aster:{eye:[.72,2.45,.68],sole:.87,
    crew:[seat('driver','standing','casual',[.72,1.735,.84],[[.56,.97,.72],[.88,.97,.72]])],
    wheel:{hub:[.72,1.95,.26],tilt:-.50,radius:.19,tube:.016,turns:3.85,type:'round'},
    levers:[{name:'Throttle',pivot:[1.08,1.78,.41],knob:[1.06,1.92,.40],travel:.76,hand:'R'}]},
  pwc:{eye:[0,1.41,-.045],sole:.36,
    crew:[seat('driver','astride','rider',[0,.905,.505],[[-.27,.45,.22],[.27,.45,.22]])],
    // The axis of a handlebar points up the steering column.
    wheel:{hub:[0,1.03,-.30],tilt:-1.25,radius:.30,tube:.017,turns:.52,type:'bar',
      grips:{L:{at:[-.31,-.02,.045],along:[1,.12,.05]},R:{at:[.31,-.02,.045],along:[-1,.12,.05]}}}}
};

// Check a station where it enters. Inside, the crew trusts it.
export function parseStation(data,id=''){
  if(!data?.eye||!data.crew?.length)throw Error('Crew station: eye and crew are required.');
  const eye=point(data.eye,'eye');
  const crew=data.crew.map((c,i)=>{
    if(c.feet?.length!==2)throw Error('Crew station: two feet are required.');
    return {role:c.role??(i?'passenger':'driver'),posture:c.posture??'seated',outfit:outfitFor(id,c.outfit),index:i,
      hip:point(c.hip,'hip'),yaw:(c.yaw??0)*Math.PI/180,feet:c.feet.map(p=>point(p,'foot')),
      eye:i?c.eye?point(c.eye,'eye'):null:eye,lean:-(c.torsoLean??0)*Math.PI/180,
      hold:c.hold?.map(readHold)??null};
  });
  const w=data.wheel,wheel=w&&{
    hub:point(w.hub,'wheel'),turn:new Quaternion().setFromAxisAngle(X,w.tilt??0),
    radius:w.radius??.17,tube:w.tube??.016,turns:w.turns??(w.type==='round'?3.85:1.39),type:w.type??'round',grips:readGrips(w.grips)};
  const levers=(data.levers??[]).map(l=>({name:l.name??'Throttle',pivot:point(l.pivot,'lever'),
    knob:point(l.knob,'knob'),travel:l.travel??.76,hand:l.hand??'R',radius:l.radius??.017,crew:l.crew??0}));
  return {id,eye,crew,wheel,levers,pedals:data.pedals??[],sole:data.sole??0,roof:data.roof??null};
}

// What a hand of the second crew holds: 'lever' for the throttles, a point on a
// rail that runs across the boat, {at,along,radius} for any other rail, or null
// for his own thigh.
function readHold(h){
  if(!h||h==='lever')return h;
  const {at,along=null,radius=.015}=Array.isArray(h)?{at:h}:h;
  return {at:point(at,'hold'),along:along&&point(along,'hold').normalize(),radius};
}

// Grips turn with the wheel: `at` on the axis of the tube from the hub, `along`
// from the little finger to the index.
function readGrips(grips){
  if(!grips)return null;
  return Object.fromEntries(Object.entries(grips).map(([side,{at,along}])=>
    [side,{at:point(at,'grip'),along:point(along,'grip').normalize()}]));
}

export function fallbackStation(id){
  const found=fallbackStations[id];
  return found?parseStation(found,id):null;
}

// The boat as a taller or shorter man of the second crew meets it: everything
// scaled around his hips, so that one body fits all.
export function shrinkStation(station,person,k){
  const at=v=>v.clone().sub(person.hip).multiplyScalar(k).add(person.hip);
  const mine={...person,feet:person.feet.map(at),eye:person.eye&&at(person.eye),
    // Beware: the word "lever" has an `at` method of its own.
    hold:person.hold?.map(h=>h instanceof Object?{...h,at:at(h.at),radius:h.radius*k}:h)??null};
  const levers=station.levers.map(l=>({...l,pivot:at(l.pivot),knob:at(l.knob),radius:l.radius*k}));
  return [{...station,wheel:null,levers,crew:[mine],sole:person.hip.y+(station.sole-person.hip.y)*k},mine];
}

// The stations of an old model: real wheel and lever positions, with the
// people of the table placed so that they can reach them.
export function stationOf(boat){
  const id=boat.isAster?'aster':boat.fleetId,own=boat.group?.crewStation;
  return own?parseStation(own,id):fallbackStation(id);
}
