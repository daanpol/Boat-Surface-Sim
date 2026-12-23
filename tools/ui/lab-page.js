// The page of tools/ui/lab.mjs: the interface with a stand-in for the simulator.
import {Interface} from './src/ui/index.js';
import {settingsIndex} from './src/settings-dock.js';
import {defaults} from './src/storage.js';
import {TimeTrial,adventures} from './src/courses.js';
import {views} from './src/pilot.js';
import {PerspectiveCamera,Vector3,Quaternion} from 'three';
import {boatOf} from './src/ui/boats.js';

const env={...defaults},input={throttle:1,steer:0,trim:-2,flap:4,lateral:0,bucket:0},camera=new PerspectiveCamera(38,1,.1,1e4);
const boat={fleetId:'warpath',length:12.5,height:2,beam:2.5,designDraft:.5};
const drives={items:[{type:'stern',enabled:true,hp:1000,x:-.5},{type:'stern',enabled:true,hp:1000,x:.5}],telemetry:[{immersion:1,shaftWatts:740000,thrust:15600},{immersion:1,shaftWatts:738000,thrust:15600}]};
const body={pos:new Vector3(),v:new Vector3(-33,0,0),q:new Quaternion(),stats:{},foils:null};
const nothing=()=>{};
const use=id=>{const b=boatOf(id);Object.assign(boat,{fleetId:id,length:b.length,hydroplane:id==='unlimited'?{}:undefined});body.foils=id==='unlimited'?{angle:4}:null;drives.items=drives.items.slice(0,2)};
let trial;
const app={dialog:document.getElementById('modal'),frameLimit:{hz:240,measured:141.2,set:nothing,save:nothing},cine:{},sound:{},pilot:{input,aimStage:true},drives,boat,env,body,replay:null,
  views:()=>views,commands:()=>[['Save project','',nothing],['Open project','',nothing]],action:nothing,view:nothing,notify:nothing,change:v=>Object.assign(env,v),showBoat:async id=>{use(id);return true},
  sit:nothing,stage:nothing,place:e=>({run:e.run??0,speed:e.speed??0}),again:nothing,leave:nothing,bench:async()=>{},jump:nothing,saveCSV:nothing,switched:nothing,
  async begin({course,event,boat:id}){use(id);trial=new TimeTrial(course,2.5,!!event,{start:event?.start,missPenalty:event?.missPenalty});return {trial}}};
const ui=new Interface(app,settingsIndex);
const r=()=>({speed_kn:64.2,pitch_deg:3.5,draft_m:.46,entry_from_bow_m:5.1,wetted_m2:9,trim_offset_deg:input.trim,flap_deg:4,heading_deg:214,east_m:body.pos.x,north_m:-body.pos.z,time_s:9.5});
const aim=(x,z,heading,eye=5)=>{
  camera.viewportWidth=innerWidth;camera.viewportHeight=innerHeight;camera.aspect=innerWidth/innerHeight;
  body.pos.set(x,0,z);camera.position.set(x-Math.sin(heading)*22,eye,z+Math.cos(heading)*22);camera.lookAt(x+Math.sin(heading)*40,1.2,z-Math.cos(heading)*40);
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
};
const wait=ms=>new Promise(done=>setTimeout(done,ms));
async function race(id='keys',boatId='warpath',free=false){
  ui.warm=0;const course=adventures.find(c=>c.id===id);
  const go=ui.begin({place:{id,name:course.location,place:course.region,course,env:course.env},free,boat:boatId});
  await wait(20);ui.warmed?.();await go;
  return course;
}
function running(t=156.18,gate=3){
  trial.started=true;trial.time=t;trial.next=gate;trial.delta=-.42;ui.race.start=null;ui.hud.clear();trial.pace?.sample(t);
  const g=trial.course.gates[gate],h=Math.atan2(g.dx,-g.dz);
  aim(g.x-g.dx*305-g.dz*10,g.z-g.dz*305+g.dx*10,h);
}
const tick=(helm=false)=>{ui.drawn(camera,body,performance.now(),helm);ui.tick(r())};
const run=()=>{
  const {trial:t,watch}=ui.race,{gates,laps}=t.course,pace=t.pace;
  for(let l=0;l<laps;l++)for(let i=1;i<=gates.length;i++){const g=i%gates.length,time=pace.timeAt(g?l:l+1,g)*.995+Math.sin(i*1.7)*.4;t.passes.push({lap:l,gate:g,time,delta:time-pace.timeAt(g?l:l+1,g),missed:l===0&&i===4});if(!g)t.splits.push(time)}
  for(let s=0;s<pace.finish;s+=.2){const p=pace.sample(s);watch.track.push([s*.995+Math.sin(s/19)*.8,p.x+9*Math.sin(s/11),p.z+9*Math.cos(s/13),0])}
  Object.assign(watch.facts,{top:66.9,jump:11.4,jumpTime:.6,landing:7.5,fastest:t.splits[1]-t.splits[0]});
  t.penalty=0;t.missed=0;t.time=t.splits.at(-1);t.result='Finished';ui.race.lapRecord=true;
};
const scenes={
  title:()=>ui.flow.start('title'),
  events:()=>ui.flow.start('title','events'),
  hydro:()=>{ui.prefs.set('event','hydro');ui.flow.start('title','events');ui.prefs.set('event','keys')},
  como:()=>{ui.prefs.set('event','como');ui.flow.start('title','events');ui.prefs.set('event','keys')},
  conditions:()=>{ui.flow.start('title','events');ui.input('x')},
  free:()=>ui.flow.start('title',{id:'events',params:{free:true}}),
  boats:()=>ui.flow.start('title','boats'),
  boatsMTI:()=>{ui.flow.start('title',{id:'boats',params:{boat:'cat'}})},
  loading:()=>{ui.flow.start({id:'loading',params:{title:'7 Mile Grand Prix',place:'Marathon, Florida Keys',course:adventures.find(c=>c.id==='keys')}});ui.screens.loading.progress(.46,'Loading Seven Mile Bridge')},
  start:async()=>{await race();aim(0,0,4.68);ui.before(1/60,body,input);tick()},
  lamps:async()=>{await race('f1','f1');aim(0,0,0);for(let i=0;i<150;i++)ui.before(1/60,body,input);tick()},
  race:async()=>{await race();running();tick()},
  far:async()=>{await race();running(20,2);const g=trial.target;aim(g.x-g.dx*1500,g.z-g.dz*1500,Math.atan2(g.dx,-g.dz));tick()},
  off:async()=>{await race();running();const g=trial.target;aim(g.x-g.dx*200,g.z-g.dz*200,Math.atan2(g.dx,-g.dz)+1.5);tick()},
  message:async()=>{await race();running();trial.penalty=30;ui.hud.say({kind:'missed',rank:4,text:'Missed mark 2',note:'+30 s'},ui.time);tick()},
  hydroRace:async()=>{await race('hydro','unlimited');running(41.3,9);tick()},
  helm:async()=>{await race('como','aquarama',true);tick(true)},
  helmF1:async()=>{await race('f1','f1');running(41.3,5);tick(true)},
  cruise:async()=>{await race('como','aquarama');tick();ui.hud.caption({name:'Villa del Balbianello',note:'Villa, 1787'},ui.time)},
  pause:async()=>{await race();running();tick();ui.flow.open('pause')},
  results:async()=>{await race();run();ui.flow.open('results')},
  crash:async()=>{await race();running();trial.result='Aground';ui.flow.open('results')},
  settings:()=>ui.flow.start('title','settings'),
  picture:()=>ui.flow.start('title',{id:'settings',params:{group:'Picture'}}),
  controls:()=>ui.flow.start('title',{id:'settings',params:{group:'Controls'}}),
  find:()=>{ui.flow.start('title');ui.finder.show('spray')}
};
window.LAB={ui,scenes,async show(name,back,device){
  if(ui.finder.open)ui.finder.close();
  document.getElementById('stage').style.backgroundImage=back?'url("'+back+'")':'';
  document.body.dataset.device=ui.device=device;
  await scenes[name]();
}};
