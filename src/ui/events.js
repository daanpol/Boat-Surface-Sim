// The programme: what each course is called, how it starts and what a mistake
// costs. Geometry, sea and light belong to src/courses.js and the places.
import {adventures} from '../courses.js';
import {kilometres} from './units.js';

const lines={
  keys:{name:'7 Mile Grand Prix',place:'Marathon, Florida Keys',start:'line',run:400,speed:18,
    how:'Rolling start behind the pace boat'},
  hydro:{name:'Seafair hydroplanes',place:'Lake Washington, Seattle',start:'clock',run:420,speed:42,
    how:'Rolling start, ten second clock'},
  f1:{name:'Tunnel boat sprint',place:'Florida',start:'lights',how:'Standing start, five red lamps'},
  jam:{name:'Watercraft slalom',place:'Cypress swamp, Florida',start:'lights',lamps:3,missPenalty:10,how:'Standing start, three lamps'},
  como:{name:'Evening cruise',place:'Lake Como, Italy',start:'throttle',how:'When you like'}
};
export const events=adventures.map(course=>({id:course.id,course,missPenalty:30,...lines[course.id]}));
// Order of the season: the big races first.
events.sort((a,b)=>Object.keys(lines).indexOf(a.id)-Object.keys(lines).indexOf(b.id));
export const eventOf=id=>events.find(e=>e.id===id);

// Which way round, from the area the marks enclose. z points south.
export function turning(gates){
  let a=0;
  gates.forEach((g,i)=>{const h=gates[(i+1)%gates.length];a+=g.x*h.z-h.x*g.z});
  return a>0?'clockwise':'counter-clockwise';
}
export function seaWords({wave,period,wind}){
  const kind=wave<.03?'flat water':wave<.2?'ripples':wave<.7?'chop':period>8?'swell':wave<2?'waves':'heavy sea';
  return (wave<.03?'':(wave<1?wave.toFixed(2).replace(/0$/,''):wave.toFixed(1))+' m ')+kind+', wind '+Math.round(wind)+' m/s';
}
export function eventFacts(event,best){
  const {course}=event;
  return [
    ['Course',course.laps?course.laps+' laps of '+kilometres(course.length)+', '+turning(course.gates):'No marks, no clock'],
    ['Start',event.how],
    ['Water',seaWords(course.env),'water'],
    ['Missed mark',course.laps?event.missPenalty+' seconds each':'None'],
    ['Best run',best??(course.laps?'None yet':'Not timed')]
  ];
}
// Places without a race: the same waters, no marks, and two seas of the workshop.
export const waters=[
  ...events.map(e=>({id:e.id,name:e.course.location??e.name,place:e.place,course:e.course,env:e.course.env})),
  {id:'open',name:'Open Atlantic',place:'Deep water, no land',env:{wave:1.1,period:6.4,wind:8,direction:146,hour:15.5,waterColor:'atlantic',seabed:'deep',islands:false}},
  {id:'lagoon',name:'Island lagoon',place:'Sandbanks and palms',env:{islands:true,seabed:'sand',waterColor:'lagoon',wave:.16,period:4.1,wind:2,hour:15.5}}
];
