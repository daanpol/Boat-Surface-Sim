import {settingsDock} from './settings-dock.js';
import {EagleSky} from './eagle-sky.js';
import {makeDesign} from './fleet.js';
import {adventures,TimeTrial} from './courses.js';
import {makeCourseScene} from './world/index.js';
import {adventureMenu,raceDisplay,markGate} from './adventure-ui.js';
import {fleetDialog} from './fleet-ui.js';
import * as T from 'three';
import {createElement,ShipWheel,Search,ChevronDown,Pause,Play,StepForward,RotateCcw,Keyboard,Settings,Volume2,Upload,Wind,Sun,Waves,Video,ScanLine,Maximize,Minimize,X,Ship,Fan,Sunset,ChartNoAxesCombined,Check,Save,FolderOpen,Info,Download,RefreshCw,Moon,Gamepad2,TreePalm,Camera} from 'lucide';
import {makeVessel} from './vessel.js';
import {configureYard} from './shipyard.js';
import {loadFleetMesh,prepareBoat as prepareMesh} from './fleet-models.js';
import {Crew,prepareCrew} from './crew/index.js';
import {prepareCourse} from './world/index.js';
import {WindLoad} from './aero.js';
import {Hydro} from './hydro.js';
import {HullLighting} from './illumination.js';
import {Cinema} from './cinema.js';
import {matchDepth} from './scene-depth.js';
import {Archipelago} from './islands.js';
import {Ocean} from './ocean.js';
import {tropicalPreset,windSeaPreset} from './water-settings.js';
import {islands} from './atoll.js';
import {graphicsDefaults,legacyGraphics} from './graphics.js';
import {Drives,makeDrive,bollardThrust} from './drives.js';
import {powertrain} from './powertrain.js';
import {Wake} from './wake.js';
import {FrameLimiter,savedFrameLimit} from './frame-limiter.js';
import {prepareWakeStep} from './wake-worker.js';
import {wakeDisplay} from './wake-display.js';
import {MarineSound} from './sound.js';
import {Rain} from './rain.js';
import {SprayField} from './spray/index.js';
import {CloudLayer} from './clouds.js';
import {installAnnotations} from './annotations.js';
import {Pilot,views} from './pilot.js';
import {Tape,Replay} from './camera/replay.js';
import {PilotNeck} from './neck.js';
import {updateGMeter} from './g-meter.js';
import {setupImport} from './import-ui.js';
import {drivesEditor} from './drives-ui.js';
import {massEditor} from './mass-ui.js';
import {waves,lights,dataEditor,renderOptions} from './editors.js';
import {waterProfile,mapSizes} from './water-resolution.js';
import {mirrorScale} from './ray-reflections.js';
import {originalFoam,defaults,pilotDefaults,audioDefaults,exportProject,importProject,resolutionDefaults} from './storage.js';
import {Survey,createDials,instruments,readings,Recorder} from './instruments.js';

const $=id=>document.getElementById(id);
const icons={ShipWheel,Search,ChevronDown,Pause,Play,StepForward,RotateCcw,Keyboard,Settings,Volume2,Upload,Wind,Sun,Waves,Video,ScanLine,Maximize,Minimize,X,Ship,Fan,Sunset,ChartNoAxesCombined,Check,Save,FolderOpen,Info,Download,RefreshCw,Moon,Gamepad2,TreePalm,Camera};
function icon(k){
  if(!k)return '';
  const svg=createElement(icons[k]);svg.setAttribute('class','i'+(k==='ChevronDown'?' chev':''));
  svg.setAttribute('stroke-width','1.75');svg.setAttribute('aria-hidden','true');return svg.outerHTML;
}
document.querySelectorAll('[data-i]').forEach(i=>i.innerHTML=icon(i.dataset.i));
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
let timer;
function notify(msg){$('notice').textContent=msg;$('notice').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('notice').hidden=true,3300)}
const modal=$('modal'),pop=$('pop');
// Show progress while a boat or a coast is unpacked. One request at a time.
async function whileLoading(label,work){
  if(loading)return false;
  loading=true;
  const el=$('startup');
  el.textContent=label;el.hidden=false;
  try{
    // Let the label reach the screen before the main thread gets busy.
    await new Promise(r=>setTimeout(r,30));
    await work();
    return true;
  }catch(error){
    console.error(error);
    notify('Loading failed. '+error.message);
    return false;
  }finally{loading=false;el.hidden=true}
}
function showDialog(title,html){
  modal.classList.remove('selection');
  pop.hidden=true;pilot.idle();$('modalTitle').textContent=title;$('content').innerHTML=html;
  $('content').querySelectorAll('[data-i]').forEach(i=>i.innerHTML=icon(i.dataset.i));
  if(!modal.open)modal.showModal();modal.scrollTop=0;updatePlay();
}
function closeDialog(){modal.close();updatePlay()}
$('dismiss').onclick=closeDialog;modal.onclose=()=>{updatePlay();document.activeElement?.blur()};
modal.onclick=e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDialog()}};
function menu(anchor,options){
  if(!pop.hidden&&pop.dataset.anchor===anchor.id){pop.hidden=true;return}
  pop.dataset.anchor=anchor.id;pop.replaceChildren();
  for(const entry of options){
    if(!entry){pop.append(document.createElement('hr'));continue}
    const [label,ico,click,active]=entry,b=document.createElement('button');
    b.innerHTML=icon(ico)+escape(label);b.classList.toggle('active',!!active);
    b.onclick=()=>{pop.hidden=true;click()};pop.append(b);
  }
  pop.hidden=false;
  const r=anchor.getBoundingClientRect();
  pop.style.top=Math.max(7,Math.min(r.bottom+8,innerHeight-pop.offsetHeight-9))+'px';
  pop.style.left=Math.max(8,Math.min(innerWidth-pop.offsetWidth-9,r.left))+'px';
}
document.addEventListener('pointerdown',e=>{if(!pop.hidden&&!pop.contains(e.target)&&!$(pop.dataset.anchor)?.contains(e.target))pop.hidden=true});

const scene=new T.Scene(),group=new T.Group();scene.add(group);
configureYard(loadFleetMesh);
// Reversed float depth holds a gauge needle and a summit at 90 km.
const camera=new T.PerspectiveCamera(38,1,.05,200000);
const renderer=new T.WebGLRenderer({canvas:$('scene'),antialias:false,precision:'highp',powerPreference:'high-performance',alpha:false,reversedDepthBuffer:true});
if(!renderer.capabilities.reversedDepthBuffer)camera.far=15000;
matchDepth(renderer,camera);
$('scene').dataset.renderer='webgl';
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
const cine=new Cinema(renderer);
const land=new Archipelago(scene);
const waveworks=typeof __KEEL_WAVEWORKS__==='function'?__KEEL_WAVEWORKS__(renderer):null;
const sea=new Ocean(scene,cine.format,renderer,waveworks),clouds=new CloudLayer(sea,renderer.getContext(),notify,()=>new EagleSky(renderer,sea.uniforms)),wake=new Wake();
const spray=cine.spray=new SprayField(scene,renderer,sea,cine),driveSpray=spray.drive,hullLight=new HullLighting(sea);
const rain=new Rain(scene,sea.interior.uniforms);
const sound=new MarineSound();
function unlockSound(event){
  if(!event.isTrusted||navigator.userActivation?.isActive===false)return;
  if(sound.state!=='running')sound.unlock();
}
for(const type of ['pointerdown','keydown','touchend']){
  window.addEventListener(type,unlockSound,{passive:true,capture:true});
}
const pilot=new Pilot($('scene'),action,modal),rec=new Recorder(),survey=new Survey(scene,group);
const drives=new Drives(group);
const tape=pilot.tape=new Tape();
let env={...defaults},boat,body,aero,items,paused=false,rate=1,elapsed=0,acc=0,queued=0,active='',tickUI,night=false;
let trial,courseScene,crew,blowover=false,loading=false;
const prepareBoat=id=>Promise.all([prepareMesh(id),prepareCrew(id)]);
const dt=1/60;
const frameLimit=new FrameLimiter(savedFrameLimit());
let contours=false,flybyReturn=null,wakeMap=false;
let troughReturn=null,bowReturn=0,lastFrame=null,lastTick=null,undrawn=0,lastPanel=0,initialHour=env.hour;
const panels=[
  ['vessel','Vessel','Ship','Mass & centre of gravity'],
  ['drives','Drives','Fan','Propulsion & trim'],
  ['waves','Waves','Waves','Waves & wind'],
  ['light','Lighting','Sun','Lighting & sky'],
  ['data','Data','ChartNoAxesCombined','Trial data']
];
function resize(){
  cine.reset();
  const w=$('stage').clientWidth,h=$('stage').clientHeight;
  camera.viewportWidth=w;camera.viewportHeight=h;camera.aspect=w/h;
  const profile=sea.profile;
  const ratio=Math.min(devicePixelRatio,clouds.software?1:profile.pixelRatio,
    Math.sqrt(profile.pixels[clouds.software?1:0]/(w*h)));
  renderer.setPixelRatio(ratio);renderer.setSize(w,h,false);
}
window.addEventListener('resize',resize);
document.addEventListener('fullscreenchange',()=>{$('full').innerHTML=icon(document.fullscreenElement?'Minimize':'Maximize');resize()});
resize();
function releaseModel(model){
  const used=new Set();
  model.traverse(o=>{if(o.geometry)used.add(o.geometry);for(const mat of [o.material].flat())if(mat){used.add(mat);for(const v of Object.values(mat))if(v?.isTexture)used.add(v)}});
  used.forEach(obj=>obj.dispose());model.removeFromParent();
}
function makeBody(spec){
  const sim=new Hydro(spec.triangles,spec);
  if(!Number.isFinite(sim.capacity)||sim.capacity<=0)throw Error('Invalid displacement shell.');
  return sim;
}
function checkGridSize(settings){
  const limit=renderer.capabilities.maxTextureSize;
  const profile=waterProfile(settings.waterResolution,settings.waterTriangles,settings.spectralResolution);
  const sizes=mapSizes(settings,profile,sea.device.hardware);
  const atlasHeight=sizes.trailResolution+sizes.falloutResolution;
  const mirrorWidth=Math.ceil(sizes.reflectionWidth*mirrorScale);
  if(Math.max(settings.wakeResolution,atlasHeight,mirrorWidth,...Object.values(sizes))>limit)
    throw Error('This device supports grids up to '+limit+' × '+limit+'.');
}
const resolutionValues=source=>Object.fromEntries(Object.keys(resolutionDefaults).map(k=>[k,source[k]??resolutionDefaults[k]]));
function install(next,config,settings){
  if(settings)checkGridSize(settings);
  next.rho??=1025;
  if(next.group.helmRig)next.helm=next.group.helmRig.eye;
  const sim=makeBody(next),air=new WindLoad(next);
  leaveCourse();
  hullLight.install(next.group,drives.materials);
  crew?.dispose();
  if(boat)releaseModel(boat.group);
  boat=next;body=sim;aero=air;boat.designDraft=body.designDraft;
  setContours(false);flybyReturn=null;
  group.add(boat.group);survey.setup(boat);crew=new Crew(boat);
  pilot.hasFlap=!!body.foils;
  createDials(body.foils?150:boat.tunnel?120:60);
  $('flapControl').hidden=$('flapHint').hidden=!pilot.hasFlap;
  $('thrusterHint').hidden=pilot.hasFlap;
  $('name').textContent=boat.name;$('project').title=boat.name+' · Project menu';
  items=config??[];
  drives.rebuild(items,boat);
  if(settings)env=settings;
  else env.xray=false;
  initialHour=env.hour;
  view(0);
  external.enabled=false;reset();
  if(boat.source&&!config){paused=true;panel('vessel');notify('Model imported. Verify mass and CG, then add drives.')}
  else panel(env.xray?'data':'');
  if(boat.approximate)notify('This vessel uses an approximate pressure hull.');
  updatePlay();
}
function demo(jets=false,roll=0){
  const vessel=makeVessel();vessel.name=jets?'Aster 12 · Jets':'Aster 12';
  const base=makeDrive(jets?'jet':'stern',vessel);
  // New demonstrations use shaft power. Keep the historical reference
  // curve for the comparison URL and direct-force saved projects.
  if(location.hash!=='#classic'){
    base.hp=jets?320:260;
    base.thrust=Math.round(bollardThrust(base,vessel));
  }
  const pair=[-.61,.61].map(x=>({...base,x}));
  if(jets){pair[0].roll=roll;pair[1].roll=-roll}
  install(vessel,pair,{...defaults,...resolutionValues(env),...Object.fromEntries(Object.keys({...graphicsDefaults,...audioDefaults,...pilotDefaults}).map(k=>[k,env[k]]))});
}
function applyMass(values){
  try{
    const replacement=makeBody({...boat,...values});
    Object.assign(boat,values,{designDraft:replacement.designDraft});body=replacement;
    reset();panel('vessel');notify('Mass properties applied. Trial reset.');
  }catch(e){notify(e.message)}
}
// Everything that remembers the last seconds of the sea around the hull.
function clearHistory(){
  sea.waveClock.reset();sea.interaction.reset();sea.cutout.reset();wake.reset();spray.reset();
  sea.crests.reset();sea.trails?.reset();sea.weather.reset();sound.reset();
}
function reset(){
  if(replay.active)replay.stop();
  tape.clear();
  cine.reset();
  pilot.clear();body.reset();
  const pose=trial?.course.start;
  if(pose){
    // A real course starts on the heading of its first straight.
    body.pos.x+=pose.x;body.pos.z+=pose.z;
    body.q.setFromAxisAngle(new T.Vector3(0,1,0),-pose.heading);
  }
  body.neck=new PilotNeck(boat);body.neck.reset(body);
  crew?.reset(body);
  acc=elapsed=queued=undrawn=0;sea.time=0;env.hour=initialHour;
  trial?.reset();
  clearHistory();powertrain(drives).reset();rec.reset();external.reset();environment();
  if(blowover){
    body.pos.y=body.cg.y-.096;
    body.v.z=-62;
    pilot.launch=true;pilot.held=pilot.input.throttle=1;
    pilot.setFlap(15);body.foils.angle=15;
    drives.update(0,body,sea,pilot.input);
    body.prime(sea);aero.apply(null,body,env,sea);
    powertrain(drives).settle(pilot.input,body);
    body.neck.reset(body);
  }
  firstSample();syncHull();
}
// The replay runs the simulator with the recorded controls. The live trial
// waits as it was and comes back at the end.
const replay=new Replay(tape,{
  get paused(){return paused},
  pause(on){paused=on;if(on)acc=0;updatePlay()},
  freeze:()=>({pose:[body.pos,body.q,body.v,body.omega].map(v=>v.clone()),input:{...pilot.input},elapsed,paused,rate,camera:cameraBookmark(),program:pilot.program}),
  thaw(state){
    [body.pos,body.q,body.v,body.omega].forEach((v,i)=>v.copy(state.pose[i]));
    Object.assign(pilot.input,state.input);
    pilot.program='';elapsed=sea.time=state.elapsed;rate=state.rate;
    settleHull();restoreCamera(state.camera);
    paused=state.paused;updatePlay();
  },
  settle(time,steps){
    pilot.program='replay';
    elapsed=sea.time=time;
    tape.controls(time,pilot.input);tape.pose(time,body);
    settleHull();
    if(replay.camera==='auto')view(16);else view(replay.camera);
    for(let i=1;i<=steps;i++){simulate();if(i%6===0)wake.update(6*dt,body,sea,boat,driveSpray,spray,env)}
    pilot.snap=true;
  }
});
function settleHull(){
  acc=queued=undrawn=0;clearHistory();cine.reset();
  body.neck.reset(body);
  drives.update(0,body,sea,pilot.input);body.prime(sea);aero.apply(null,body,env,sea);
  syncHull();
}
function leaveCourse(){
  courseScene?.dispose();courseScene=trial=null;
  blowover=false;
  $('race').hidden=$('gateMarker').hidden=true;
}
async function startAdventure(course,id,pace=true){
  if(!await whileLoading(course?'Loading '+course.location+'…':'Preparing the trial…',
    ()=>Promise.all([prepareBoat(id),course&&prepareCourse(course,renderer)])))return;
  const {boat:next,items:hardware}=makeDesign(id);
  const settings={...defaults,...resolutionValues(env),...Object.fromEntries(
    Object.keys({...graphicsDefaults,...audioDefaults,...pilotDefaults,waveFPS:defaults.waveFPS}).map(k=>[k,env[k]])),
    islands:false,seabed:'deep',...course?.env};
  if(!course)Object.assign(settings,{wave:.065,wind:5,direction:180,steepness:.6,wakeResolution:256,wakeSpacing:0});
  install(next,hardware,settings);
  if(course){
    trial=new TimeTrial(course,next.beam,pace);
    courseScene=makeCourseScene(course,trial.pace?next:null,{renderer,sea,camera});scene.add(courseScene.root);
    if(course.start)reset();
    if(course.laps)view(1);
    else {view(0);pilot.yaw=.98;pilot.pitch=.05;pilot.distance=1.22}
    notify(course.laps?'Apply throttle to start · Pass through the green gates':'Free cruise · C to change camera');
  }else{
    blowover=true;reset();view(4);pilot.distance=1.42;pilot.pitch=.16;
    notify('Running start · Space to launch · P to compare at neutral flap');
  }
  rate=course?1:.5;$('speed').innerHTML=rate+'×'+icon('ChevronDown');
  paused=!course;updatePlay();
}
function selectAdventure(first=false){
  pop.hidden=true;sound.reset();pilot.keys.clear();
  adventureMenu({modal,first,current:trial?.course,closeDialog,startAdventure});
  updatePlay();
}
function firstSample(){
  rec.add(readings(body,pilot.input,0,drives,env));
  rec.pilot.add(body.neck,env);
}
function syncHull(){
  group.quaternion.copy(body.q);
  group.position.copy(body.cg).applyQuaternion(body.q).negate().add(body.pos);
  sea.interior.update(boat,group.position,group.quaternion);
  survey.sync(boat,body,env.xray,active==='vessel');
  boat.updateInstruments?.(body);
  boat.group.helmRig?.update(body,pilot.input,drives,boat,env,elapsed,pilot.mode===3,{sea,trial});
  if(body.foils)boat.hydroplane.setAngle(body.foils.angle);
  // Ask the sun, not the clock: in June it sets after nine.
  boat.lightsAtDusk?.(1-T.MathUtils.smoothstep(sea.uniforms.sun.value.y,-.162,.246));
  drives.group.visible=!env.xray||active==='drives';
}
let externalVersion=0;
const external={
  enabled:false,available:false,busy:false,last:-1,
  set(on){this.reset();this.enabled=on;panel('waves')},
  reset(){externalVersion++;this.last=-1;sea.setGrid(null)},
  async poll(){
    if(!this.enabled||this.busy||elapsed===this.last)return;
    const generation=externalVersion;
    this.busy=true;this.last=elapsed;
    const {wave,wind,direction,period}=env;
    const req={x:body.pos.x,z:body.pos.z,size:128,span:Math.max(32,boat.length*4),time:elapsed,wave,wind,direction,period};
    try{
      const data=await fetch('/grid',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(req),signal:AbortSignal.timeout(9000)});
      if(!data.ok)throw Error('No external heights.');
      const heights=new Float32Array(await data.arrayBuffer());
      if(generation===externalVersion){sea.setGrid({...req,data:heights});if(paused)body.inspect(sea)}
    }catch{
      if(generation===externalVersion){this.enabled=false;this.reset();notify('Local feed unavailable. Gerstner waves restored.');if(active==='waves')panel('waves')}
    }finally{this.busy=false}
  }
};
if(location.hostname==='127.0.0.1')fetch('/status').then(r=>r.json()).then(v=>{external.available=v.available===true;if(active==='waves')panel('waves')}).catch(()=>{});
function environment(){
  if(env.windLinked)env.windDirection=env.direction;
  if((trial||blowover)&&env.islands&&env.seabed==='sand'){
    leaveCourse();notify('Switched to the island trial');
  }
  body.grip=env.grip;
  const previous=sea.profile;
  sea.set({...env,clear:env.cloud==='clear'});
  if(previous!==sea.profile)resize();
  if(!env.interaction)setContours(false);
  syncWaterButtons();
  drives.update(0,body,sea,pilot.input);
  body.inspect(sea);
  aero.apply(null,body,env,sea);
  if(external.enabled)external.last=-1;
}
function changeResolution(key){
  // A graphics change must leave every sample of the live trial intact,
  // including when paused over a shallow shelf.
  const old=resolutionValues(sea.conditions);
  try{
    checkGridSize(env);
    sea.setResolution(env);
  }catch(error){
    Object.assign(env,old);
    notify('Water settings unchanged. '+error.message);
    return;
  }
  if(key==='waterResolution'||key==='all')resize();
  else cine.reset();
  if(key==='wakeResolution'||key==='wakeSpacing'||key==='all'){
    const f=sea.interaction;
    body.stats.wakeCrest=f.stats.crest;body.stats.wakeTrough=f.stats.trough;
    body.stats.bowWave=f.active?f.bowRise(body):0;
    acc=0;
  }
}
function syncWaterButtons(){
  $('scenery').classList.toggle('islandActive',!!sea.uniforms.islandsOn.value&&!env.xray);
  $('xray').classList.toggle('active',env.xray);$('xray').setAttribute('aria-pressed',String(env.xray));
}
function toggleXray(){
  // Inspection changes materials only. Switching camera, opening a panel
  // or re-inspecting the hull here would move a paused comparison frame.
  env.xray=!env.xray;
  sea.set({xray:env.xray});
  syncWaterButtons();
  cine.reset();
  if(active==='data'){
    const top=$('editor').scrollTop;
    panel('data');$('editor').scrollTop=top;
  }
}
const dock=settingsDock(panel,modal);
function panel(key){
  active=key;tickUI=null;drives.select(-1);
  document.body.classList.toggle('editing',!!key);
  $('panel').hidden=!key;
  $('options').classList.toggle('active',key==='options');
  $('options').setAttribute('aria-expanded',String(key==='options'));
  for(const btn of $('rail').children){btn.classList.toggle('active',btn.dataset.id===key);btn.setAttribute('aria-pressed',btn.dataset.id===key?'true':'false')}
  $('editor').onscroll=null;$('editor').replaceChildren();
  if(!key){dock.update('');return}
  $('panelTitle').textContent=key==='options'?'Settings':panels.find(x=>x[0]===key)[3];
  const callbacks={boat,body,showDialog,closeDialog,notify,escape};
  if(key==='drives')tickUI=drivesEditor({...callbacks,drives,items,pilot});
  if(key==='vessel')massEditor({...callbacks,apply:applyMass,chooseBoat});
  if(key==='waves')tickUI=waves(env,sea,environment,external,body,()=>setContours(false),groundingTrial);
  if(key==='light')tickUI=lights(env,()=>{
    initialHour=env.hour;
    // A lighting edit must not resample the hull and snap the smoothed
    // shallow-water dispersion to the local depth of a paused boat.
    sea.set({...env,clear:env.cloud==='clear'});
  });
  if(key==='options')tickUI=renderOptions(env,cine,sound,sea,changeResolution,body,boat,frameLimit);
  if(key==='data')tickUI=dataEditor({...callbacks,rec,env,sea,xray:toggleXray,clockNow:()=>elapsed,
    isMap:()=>env.xray&&wakeMap,
    wakeMap:()=>{
      if(env.xray&&wakeMap)view(4);
      else {
        if(!env.xray)toggleXray();
        view(5);wakeMap=true;pilot.zoom(2.6);
      }
    }});
  if(key==='data')tickUI(readings(body,pilot.input,elapsed,drives,env));
  $('editor').scrollTop=0;dock.update(key);lastPanel=-1000;
}
for(const [id,title,ico,full] of panels){
  const btn=document.createElement('button');btn.dataset.id=id;btn.title=full;btn.innerHTML=icon(ico)+title;
  btn.onclick=()=>panel(active===id?'':id);$('rail').append(btn);
}
function cameraBookmark(){
  if(pilot.auto)return {mode:16,angles:{}};
  const {mode,pitch,yaw,distance,panX,panY,panZ}=pilot;
  return {mode,angles:{pitch,yaw,distance,panX,panY,panZ},map:wakeMap};
}
function restoreCamera(saved){
  view(saved.mode);wakeMap=saved.map;
  Object.assign(pilot,saved.angles);
}
function view(mode){
  if(mode===6&&pilot.mode!==6)flybyReturn=cameraBookmark();
  troughReturn=null;wakeMap=false;
  $('quickTrough').setAttribute('aria-pressed','false');
  if(mode===8&&pilot.mode!==8)bowReturn=pilot.mode;
  lastPanel=-1000;
  pilot.view(mode);
  $('helmQuick').setAttribute('aria-pressed',String(mode===3));
  document.body.classList.toggle('atHelm',mode===3);
  $('cameraName').textContent=views[mode];
  $('flyby').setAttribute('aria-pressed',String(mode===6));
  $('quickBow').setAttribute('aria-pressed',String(mode===8));
  $('camera').title=views[mode];
}
// The sandbank height field and island geometry repeat at the same 512 m period.
function lookAtIsland(){
  leaveCourse();
  if(env.xray)toggleXray();
  panel('');
  if(!sea.uniforms.islandsOn.value){
    Object.assign(env,{seabed:'sand',islands:true,waterColor:'lagoon'});
    environment();
  }
  const wrap=d=>d-512*Math.round(d/512);
  const nearest=islands.map(i=>{
    const dx=wrap(i.x-body.pos.x),dz=wrap(i.z-body.pos.z);
    return {dx,dz,range:Math.hypot(dx,dz)};
  }).sort((a,b)=>a.range-b.range)[0];
  const front=new T.Vector3(0,0,-1).applyQuaternion(body.q);
  view(0);
  pilot.yaw=Math.atan2(-nearest.dx,-nearest.dz)-Math.atan2(-front.x,-front.z);
  pilot.distance=1.13;
  pilot.pitch=nearest.range<16?.36:.083;
  setContours(false);
  cine.reset();
  notify('Island centre · '+Math.round(nearest.range)+' m away');
}
function openOcean(){
  leaveCourse();
  if(env.xray)toggleXray();
  panel('');
  Object.assign(env,{seabed:'deep',islands:false,waterColor:'atlantic'});
  environment();cine.reset();
  notify('Open ocean · Deep water');
}
$('scenery').onclick=()=>menu($('scenery'),[
  ['View nearest island','TreePalm',lookAtIsland],
  ['Start in island channel','Ship',()=>{
    showDialog('Start in the island channel?',`<p>Move the current vessel back to clear lagoon water and face the islands. This resets the trial and its data. Vessel edits stay in place.</p><button class="primary" id="startIslands">Start island trial</button>`);
    $('startIslands').onclick=()=>{
      leaveCourse();
      closeDialog();panel('');external.reset();external.enabled=false;
      Object.assign(env,tropicalPreset,{xray:false});
      reset();body.q.setFromAxisAngle(new T.Vector3(0,1,0),-Math.PI/6);
      drives.update(0,body,sea,pilot.input);
      body.prime(sea);aero.apply(null,body,env,sea);
      rec.reset();firstSample();
      syncHull();view(0);pilot.yaw=1.23;pilot.pitch=.085;pilot.distance=1.09;
      setContours(false);updatePlay();
    };
  }],
  ['Open ocean','Waves',openOcean,!sea.uniforms.islandsOn.value]
]);
function toggleFlyby(){
  pop.hidden=true;
  if(active&&!env.xray)panel('');
  if(pilot.mode===6&&flybyReturn)restoreCamera(flybyReturn);
  else view(6);
  if(pilot.mode===6&&paused)notify('Flyby selected · Press Play to run the pass');
}
function setContours(on){
  contours=on;
  $('wakeView').setAttribute('aria-pressed',String(on));
}
function toggleContours(){
  if(!env.interaction){
    notify('Enable Hull interaction in Waves to generate a wake.');
    panel('waves');return;
  }
  if(active)panel('');
  setContours(!contours);
  if(contours&&pilot.mode===7&&!env.xray)view(0);
  if(contours&&!sea.interaction.active)notify('Still water · Apply throttle to generate a wake');
}
function updatePlay(){
  lastPanel=-1000;
  const stop=paused||modal.open;
  $('play').innerHTML=icon(stop?'Play':'Pause');$('play').title=stop?'Resume (Space)':'Pause (Space)';
  $('play').setAttribute('aria-label',stop?'Resume':'Pause');$('lamp').classList.toggle('off',stop);
}
function help(){
  const rows=[
    ['Throttle / reverse','W / S','RT / LT'],['Steer','A / D','Left stick'],
    ['Lateral thrust','Q / E','LB / RB'],['Trim down / up','Z / X','D-pad ↓ / ↑'],
    ...(body.foils?[
      ['Flap · nose down / up','Y / U','Left stick ↑ / ↓'],
      ['Centre front flap','P','Release stick¹']]:[]),
    ['Jet bucket','B','B'],['Hold throttle','T','A'],['Neutral','N','Left stick click'],
    ['Helm view','1','Camera cycle'],['Eye-level flyby','2','Camera cycle'],['Helicopter','3','Camera cycle'],['Cycle camera','C','Y'],['Flyby on / off','G','Camera cycle'],['Look around','Drag','Right stick'],['Raise / lower camera','PgUp / PgDn','Right stick ↕'],['Zoom out / in','Wheel or − / +','D-pad ← / →'],
    ['Look back','Hold Shift','—'],['Waterline X-ray','V','X'],['Pause / resume','Space','Menu'],
    ['Step 1/60 s','.','—'],['Reset trial','R','View'],['Hide instruments','H','—'],['Annotate screenshot','F1','—'],['Full screen','F','—']
  ];
  showDialog('Controls',`<div class="row">${icon('Gamepad2')}<p>${pilot.connected?'Standard controller connected':'Connect an Xbox controller and press a button to activate it.'}</p></div>
  <div class="helpgrid"><h3>Action</h3><h3>Keyboard</h3><h3>Xbox</h3>${rows.map(([a,b,c])=>'<span>'+a+'</span><div>'+b+'</div><div>'+c+'</div>').join('')}</div>
  <p>Press 1 for the helm. Settings → Camera → Pilot &amp; neck controls motion, horizon levelling, turn anticipation and the G-meter. The dot shows forward and right acceleration at the helm. Each ring is 1 g. Data includes the moving head and estimated neck loads in every view.</p>
  <p>W and S work while held. T holds the current throttle. B deploys the reverse bucket on waterjets. Reverse also deploys it automatically. Lateral thrust needs a transverse electric thruster.</p>
  <p>Choose boat in the project menu opens nine designs. Drag the preview to see the running gear. In Drives, enter shaft horsepower or a static thrust. Data shows estimated running thrust in newtons.</p>
  <p>Aster starts underway. Reset starts a stationary trial. Wake shows hull-generated changes with blue depressions, orange crests and contours every 0.10 m. Its graph follows the centreline. Depression is the deepest drop in the grid. Select it for a close view astern. Toggle Wake off to see the same surface without contours. Bow wave measures the rise just outside the forward waterline. Select that reading to inspect the bow or return to your last camera.</p>
  <p>For a spray test, select Waves → Head seas while underway, then Bow view. Choose Stern view to inspect a drive or open the Waterjet demo in the vessel menu. Storm strips spray from wave crests. The three spray sliders affect visibility only. Data shows impact loads, wind forces and sideslip.</p>
  ${body.foils?'<p>¹ Pull back to raise the nose. Release the stick to return to the setting on the slider. Press P or tap the angle to set zero. Air loads must be enabled.</p>':''}
  <p>Tap Enable sound or press a control key. Options has separate volume controls for engines, water and weather, wind and helicopter audio. Pause silences the simulator.</p>
  <p>Orbit can cross the waterline. Underwater stays submerged. Drag vertically to change depth and horizontally to circle the boat. Right-drag or slide two fingers to pan. I and K move toward bow and stern. J and L move toward port and starboard.</p>
  <p>Flyby alternates low and high tripod pans with moving shots. Eye-level flyby tracks the driver’s height as you pass. Helicopter banks through passes, zooms in on the boat and pulls back to reveal the wake. Expect a tilted horizon and some camera shake. Drag to change the angle and scroll to adjust the distance. Double-click to restart a shot. Adjust Wake lifetime under Waves → Foam to change how long spray lingers on the water. V or Xbox X toggles X-ray in any camera. Open Data for waterline measurements or Wake map for an overhead view.</p>
  <p>Chase recentres automatically. Fixed follow keeps a constant offset astern. Press Escape to close an editor.</p>`);
}
function about(){
  showDialog('About Keel',`<p>Keel is a real-time simulator for early boat design. It uses SI units and reports speed over ground in knots.</p>
  <h3>Water and motion</h3><p>The six-axis hull model uses clipped triangles for buoyancy, skin friction, pressure drag and slamming, following Jacques Kerner’s two articles. ${waveworks?'This test uses NVIDIA WaveWorks 2.2 wind waves compiled to WebAssembly, with two optional Gerstner layers. KEEL computes the hull wake, foam and spray.':'A local wave solver adds the moving hull’s effect to up to 84 Gerstner components in three independent layers.'} The resulting water height and velocity feed back into hull loads.</p>
  <p>Waves → Hull interaction controls this effect. Data → Wake map shows how the hull raises or depresses the surface. Sandbanks change wave propagation and add estimates for squat and resistance. Hull and drive contacts use a rigid bed with friction. Depth is measured at the centre of gravity. Clearance includes drive tips.</p>
  <p>Drive loads, windage, drag, slamming and the default inertia are estimates. This program does not predict flooding, ventilation in detail or certified stability. Validate assumptions against measured data.</p>
  <h3>Graphics</h3><p>WebGL 2 is active. Set the frame limit in Settings and the wave update rate in Waves. Hull physics runs at 60 Hz.</p><p>Three.js, cdmx-eagle by nim442 and Cloud Lab by Lovis Odin. Cloud volumes respond to wind and sunlight. Lighting controls atmospheric scattering, fog, cloud shadows, rain, lightning, exposure and tone mapping. Under Film, choose a stock and adjust grain, halation and vignette. Hull controls ambient occlusion and light bounce. Materials adjusts PBR finishes for matching parts across the fleet. Lightning is off by default. Thunder follows the flash after a distance delay. CAD import uses Open CASCADE through occt-import-js.</p>
  <button id="licence" class="soft">Third-party notices</button>`);
  $('licence').onclick=()=>{showDialog('Third-party notices','<pre id="credits"></pre>');$('credits').textContent=$('licences').content.textContent};
}
function action(name){
  if(trial?.result&&!replay.active&&(name==='pause'||name==='step')){action('reset');return}
  switch(name){
    case 'pause':paused=!paused;if(paused)acc=0;updatePlay();break;
    case 'reset':if(trial?.result)paused=false;reset();updatePlay();notify('Trial reset');break;
    case 'step':paused=true;queued++;lastPanel=-1000;updatePlay();break;
    case 'flyby':toggleFlyby();break;
    case 'helm':view(3);break;
    case 'eyePass':view(10);break;
    case 'helicopter':view(11);break;
    case 'camera':view(pilot.next);break;
    case 'television':view(16);break;
    case 'onboard':view(13);break;
    case 'trackside':view(14);break;
    case 'xray':toggleXray();break;
    case 'neutral':pilot.idle();notify('Neutral');break;
    case 'hold':pilot.held=pilot.held===null&&Math.abs(pilot.input.throttle)>.02?pilot.input.throttle:null;notify(pilot.held===null?'Throttle released':'Holding '+Math.round(pilot.held*100)+'% throttle');break;
    case 'bucket':pilot.input.bucket=1-pilot.input.bucket;notify(pilot.input.bucket?'Reverse bucket deployed':'Reverse bucket released');break;
    case 'help':help();break;
    case 'full':(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.())?.catch(()=>notify('Fullscreen unavailable in this viewer.'));break;
    case 'hud':document.body.classList.toggle('hidehud');resize();break;
    case 'escape':if(document.body.classList.contains('hidehud'))action('hud');else if(!pop.hidden)pop.hidden=true;else panel('');break;
  }
}
$('flapRange').oninput=e=>pilot.setFlap(e.target.valueAsNumber);
$('flapAngle').onclick=()=>pilot.setFlap(0);
$('play').onclick=()=>action('pause');$('restart').onclick=()=>action('reset');
$('adventures').onclick=()=>selectAdventure();
$('step').onclick=()=>action('step');$('help').onclick=help;
$('helmQuick').onclick=()=>view(pilot.mode===3?0:3);
$('options').onclick=()=>panel(active==='options'?'':'options');
$('soundPrompt').onclick=()=>sound.unlock();
$('speed').onclick=()=>menu($('speed'),[.25,.5,1,2].map(n=>[n+'× speed',rate===n?'Check':'',()=>{rate=n;$('speed').innerHTML=n+'×'+icon('ChevronDown')},rate===n]));
$('conditions').onclick=()=>panel(active==='waves'?'':'waves');
$('xray').onclick=toggleXray;$('full').onclick=()=>action('full');$('close').onclick=()=>panel('');
$('flyby').onclick=toggleFlyby;
$('quickBow').onclick=()=>{pop.hidden=true;view(pilot.mode===8?bowReturn:8)};
$('quickTrough').onclick=()=>{
  pop.hidden=true;
  if(troughReturn){
    const {camera,bow,flyby}=troughReturn;
    restoreCamera(camera);
    bowReturn=bow;flybyReturn=flyby;
    return;
  }
  // Inspect the actual surface behind the transom. Keep the camera when
  // toggling contours off, so the two views can be compared while paused.
  const camera=cameraBookmark();
  view(9);
  troughReturn={camera,bow:bowReturn,flyby:flybyReturn};
  pilot.pitch=.50;pilot.yaw=.74;pilot.distance=.49;
  $('quickTrough').setAttribute('aria-pressed','true');
};
$('wakeView').onclick=toggleContours;
new MutationObserver(()=>$('camera').setAttribute('aria-expanded',String(!pop.hidden&&pop.dataset.anchor==='camera')))
  .observe(pop,{attributes:true,attributeFilter:['hidden','data-anchor']});
$('camera').onclick=()=>menu($('camera'),views.map((v,i)=>[v,i===pilot.mode?'Check':'Video',()=>view(i),i===pilot.mode]));
const openImport=setupImport({install,showDialog,closeDialog,notify,escape});
async function openSaved(file){
  showDialog('Open project','<p>Loading vessel and trial settings…</p>');
  try{
    const project=await importProject(file,prepareBoat);
    if(!modal.open)return;
    closeDialog();paused=true;install(project.boat,project.items,project.env);notify('Project loaded and paused');
  }catch(e){closeDialog();notify('Cannot load project. '+e.message)}
}
$('load').onchange=e=>{const f=e.target.files[0];if(f)openSaved(f);e.target.value=''};
document.addEventListener('drop',e=>{if(e.dataTransfer.files.length===1&&/\.keel$/i.test(e.dataTransfer.files[0].name))openSaved(e.dataTransfer.files[0])});
function chooseBoat(){
  fleetDialog({renderer,env,modal,showDialog,closeDialog,releaseModel,notify,active:boat.fleetId,
    launch({boat:next,items:hardware}){
      install(next,hardware,{...env});
      paused=false;pilot.yaw=1.1;pilot.pitch=.19;pilot.distance=1.12;pilot.snap=true;
      if(body.foils){pilot.yaw=-2.21;pilot.pitch=.33}
      notify(next.name+' · Apply throttle to start');
    }
  });
}
$('project').onclick=()=>menu($('project'),[
  ['Adventures','Waves',()=>selectAdventure()],
  ['Blowover trial','Wind',()=>{
    showDialog('Hydroplane blowover trial','<p>Start paused at 62 m/s with a 5 m/s headwind, full power and +15° flap. Press Space to run at half speed. Reset with R and centre the flap with P to compare. This replaces your vessel and unsaved changes.</p><button class="primary" id="startFlight">Set up trial</button>');
    $('startFlight').onclick=()=>{closeDialog();startAdventure(null,'unlimited')};
  }],
  ['Choose boat','Ship',chooseBoat],null,
  ['Save project','Save',async()=>{try{await exportProject(boat,items,env)}catch(e){notify('Save failed. '+e.message)}}],
  ['Open project','FolderOpen',()=>$('load').click()],
  ['Export trial CSV','Download',()=>rec.csv()],null,
  ['Import model','Upload',()=>openImport()],
  ['Offshore spray demo','Waves',()=>{
    showDialog('Offshore spray demo',`
      <p>Start at full throttle on open water. Watch the side fans from above or the rooster tail from the waterline. Drag to orbit and press H to hide the instruments.</p>
      <label class="field">Boat<select id="sprayBoat">
        <option value="cat">MTI 340X · Twin outboards</option>
        <option value="offshore">Cigarette 42X · Twin sterndrives</option>
      </select></label>
      <p>This replaces the current vessel and discards unsaved changes.</p>
      <div class="grid2"><button class="primary" id="sprayOver">Start overhead</button>
        <button class="primary" id="sprayLow">Start low</button></div>`);
    const start=async angle=>{
      const id=$('sprayBoat').value;
      closeDialog();
      if(!await whileLoading('Preparing the trial…',()=>prepareBoat(id)))return;
      paused=false;
      prepareSprint(id);
      launchTrial(false,false,false,angle);
      updatePlay();
    };
    $('sprayOver').onclick=()=>start('overhead');
    $('sprayLow').onclick=()=>start('low');
  }],
  ['Waterjet demo','Waves',()=>{
    showDialog('Run the twin waterjets?','<p>See both rooster tails at 90% throttle. Press B to redirect the jets with the reverse buckets. This replaces the current vessel and discards unsaved changes.</p><label class="check"><input type="checkbox" id="rolledJets">Roll jets outward 15° on each side</label><button class="primary" id="startJets">Start waterjet demo</button>');
    $('startJets').onclick=()=>{
      const banks=sea.uniforms.islandsOn.value;
      const roll=$('rolledJets').checked?15:0;
      closeDialog();paused=false;demo(true,roll);launchTrial(true,banks);
    };
  }],
  ['Restore Windy 39 Camira','RefreshCw',()=>{showDialog('Restore the demo vessel?','<p>This replaces the current vessel and resets the trial. Unsaved changes will be lost.</p><button class="primary" id="restore">Restore Windy 39 Camira</button>');$('restore').onclick=()=>{closeDialog();paused=false;demo();launchTrial(false,true);updatePlay()}}],
  null,['About Keel','Info',about]
]);
function groundingTrial(){
  showDialog('Run the grounding trial?',`<p>Aster 12 will approach a sandy beach in calm water. Watch the clearance fall and the bottom load rise on contact. Press R to return to open water.</p>
    <p>This replaces the current vessel and discards unsaved changes.</p>
    <button class="primary" id="startGround">Start grounding trial</button>`);
  $('startGround').onclick=()=>{
    closeDialog();demo();
    Object.assign(env,tropicalPreset,{wave:0,wind:0,choppiness:0,islands:true});
    reset();
    body.pos.z=-63;body.v.z=-6;
    pilot.launch=true;pilot.held=pilot.input.throttle=.25;
    drives.update(0,body,sea,pilot.input);
    body.prime(sea);aero.apply(null,body,env,sea);
    rec.reset();firstSample();
    syncHull();view(0);pilot.pitch=.21;pilot.distance=1.12;paused=false;updatePlay();
  };
}
function driveAndWindLoads(){
  const out=drives.update(dt,body,sea,pilot.input);
  aero.apply(out,body,env,sea);
  return out;
}
function simulate(){
  elapsed+=dt;sea.time=elapsed;
  if(env.cycle){env.hour=(env.hour+env.cycle*dt/3600)%24;sea.set({hour:env.hour})}
  body.neck.begin(body);
  if(replay.active)replay.before(pilot.input);
  else pilot.drive(dt,body,boat,trial);
  body.step(dt,sea,driveAndWindLoads);
  if(replay.active)replay.after(body);
  if(!Number.isFinite(body.pos.lengthSq()+body.v.lengthSq()+body.omega.lengthSq())||body.v.length()>250||body.omega.length()>100){
    paused=true;reset();updatePlay();notify('Trial stopped. Check hull scale, mass, inertia and drive loads.');return;
  }
  body.neck.step(dt,body,env);
  powertrain(drives).step(dt,pilot.input,body);
  crew?.step(dt,body,pilot.input,sea);
  if(trial&&!replay.active){
    trial.step(dt,body,pilot.input.throttle);
    if(trial.result){paused=true;pilot.idle();acc=queued=0;updatePlay()}
  }
  if(!replay.active){tape.add(elapsed,body,pilot.input,trial);rec.pilot.add(body.neck,env)}
  sound.capture(body);
  spray.step(dt,body,sea,boat,drives,env);
  if(replay.active)return;
  if(elapsed+1e-6>=rec.next||body.stats.grounded!==!!rec.samples.at(-1)?.grounded)rec.add(readings(body,pilot.input,elapsed,drives,env));
}
const markup=installAnnotations({
  capture:canvas=>cine.capture(renderer,canvas),
  caption:()=>[boat.name,views[pilot.mode],elapsed.toFixed(2)+'\u00a0s'].filter(Boolean).join(' · '),
  onFreeze(){pilot.keys.clear();sound.reset();pop.hidden=true},
  onResume(){frameLimit.reset();lastFrame=lastTick=null},
  notify
});
$('annotate').onclick=markup.open;

function frame(now){
  if(loading){frameLimit.reset();lastFrame=lastTick=null;requestAnimationFrame(frame);return}
  if(markup.active){requestAnimationFrame(frame);return}
  if(modal.open&&modal.classList.contains('selection')){
    frameLimit.reset();lastFrame=lastTick=null;
    $('startup').hidden=true;requestAnimationFrame(frame);return;
  }
  const draw=frameLimit.due(now);
  const field=sea.interaction;
  const large=field.enabled&&field.size>=1024;
  // Large grids can require one callback to submit the solver and another
  // to collect it. Service those jobs between frames to avoid slowing time.
  if(!draw&&!large){requestAnimationFrame(frame);return}
  const tick=lastTick===null?dt:Math.min(.1,(now-lastTick)/1000);
  lastTick=now;
  pilot.poll(tick);
  const flapChanged=body.foils&&body.foils.angle!==pilot.input.flap;
  if(flapChanged)body.foils.angle=pilot.input.flap;
  if(!paused&&!modal.open)acc+=tick*(replay.active?replay.rate:rate);
  // Large grids can take longer than real time. Never accumulate a backlog
  // or skip a physical step. Let the viewport continue while the FFT runs.
  if(large)acc=Math.min(acc,dt);
  let count=0;
  while(((!paused&&acc+1e-9>=dt)||queued>0)&&count<(large?1:12)&&!modal.open){
    try{
      if(!prepareWakeStep(field,body,sea,dt))break;
    }catch(error){
      field.cancelWork?.();paused=true;queued=0;acc=0;
      updatePlay();notify('Paused. '+error.message);break;
    }
    if(queued)queued--;else acc-=dt;
    simulate();count++;
  }
  undrawn+=count;
  if(!draw){requestAnimationFrame(frame);return}
  const real=lastFrame===null?dt:Math.min(.1,(now-lastFrame)/1000);
  lastFrame=now;
  const waiting=!!field.work?.running&&!field.work?.result;
  $('lamp').classList.toggle('computing',waiting);
  $('lamp').title=waiting?'Computing the next hull wave step':'';
  $('lamp').dataset.busy=String(waiting);
  if(!count){
    if(flapChanged)aero.apply(null,body,env,sea);
    drives.update(0,body,sea,pilot.input);
    if(active==='drives'&&body.hasBed)body.bottom.scan(body,sea,body.appendages,false);
  }
  external.poll();
  syncHull();
  wake.visible=!env.xray;wake.update(undrawn*dt,body,sea,boat,driveSpray,spray,env);
  undrawn=0;
  const cover=active&&innerWidth>770&&!document.body.classList.contains('hidehud')?$('panel').getBoundingClientRect().right:0;
  if(pilot.snap)cine.reset();
  pilot.trial=trial;pilot.ground=courseScene?.world;
  if(pilot.stage)pilot.aimStage(camera,real,group,body,boat,sea,env);
  else pilot.aim(camera,real,group,body,boat,cover,wakeMap,sea,env);
  $('cameraName').textContent=pilot.title;
  const inspect=window.KEEL?.free;
  if(inspect){
    // Developer captures from a point fixed to the hull, or to the world.
    const fixed=new T.Matrix4();
    if(!inspect.world)fixed.copy(group.matrixWorld);
    camera.position.fromArray(inspect.pos).applyMatrix4(fixed);
    camera.up.set(0,1,0).transformDirection(fixed);
    camera.lookAt(new T.Vector3().fromArray(inspect.look).applyMatrix4(fixed));
    camera.up.set(0,1,0);
    camera.fov=inspect.fov??50;camera.near=inspect.world?.1:.02;camera.updateProjectionMatrix();camera.updateMatrixWorld();
  }
  boat.group.helmRig?.view?.(camera);
  crew?.pose(1,{helm:pilot.mode===3&&!inspect,camera,env,throttle:pilot.input.throttle,visible:!env.xray});
  if(trial)markGate(trial,camera,env.xray||pilot.mode===7);
  const displayState={time:elapsed,delta:real,mode:pilot.mode,shot:pilot.shot,
    cover,paused:paused||modal.open,inspect:env.xray,blur:env.blur,exposure:env.exposure,toneMap:env.toneMap,filmSettings:env,
    antiAliasing:env.antiAliasing,upscaler:env.upscaler,fsrSharpness:env.fsrSharpness,
    rayShadows:env.rayShadows,hullRoot:boat.group,crew};
  let depth;
  cine.begin(renderer,camera,displayState,sea);
  try{
    land.update(camera.position,sea.uniforms.islandsOn.value&&!env.xray,sea.uniforms);
    courseScene?.update(trial,sea,!env.xray);
    land.temporal=false;
    clouds.update(env,elapsed,now,camera.position,displayState.paused);
    spray.update(camera,env);
    if(!env.xray)sea.cutout.update(body,boat);
    sea.uniforms.contourWake.value=contours&&env.interaction&&!env.xray;
    hullLight.update(env);
    rain.mesh.visible=false;
    const waveTime=sea.waveClock.sample(elapsed,acc,env.waveFPS,displayState.paused,now);
    sea.draw(camera,body.pos,renderer,boat,waveTime);
    depth=sea.uniforms.eyeDepth.value;
    rain.update(sea,camera,env,cine.size.y);
    spray.prepare(env.sprayVolume);
    land.temporal=cine.temporal;
    cine.render(renderer,sea,camera,group,displayState);
  }finally{cine.end(camera)}
  sound.update({body,boat,drives,sea,env,camera,pilot,dt:real,paused:paused||modal.open,rate,course:trial?.course,place:courseScene?.sound});
  const card=$('wakeReadout');
  card.hidden=!contours||!env.interaction||depth>0;
  if(!card.hidden&&!active&&now-lastPanel>63){
    const hint=$('demoHint');
    hint.hidden=!pilot.launch&&sea.interaction.active;
    hint.textContent=pilot.launch?'Demo · Reset to start at rest':'Apply throttle to generate a wake';
    wakeDisplay(sea.interaction,group,boat,body);
  }
  const indicator=$('cameraDepth');
  indicator.hidden=!(depth>0);
  if(depth>0)indicator.textContent=depth.toFixed(2)+' m';
  if(now-lastPanel>63||queued>0){
    const r=readings(body,pilot.input,elapsed,drives,env);
    instruments(r,pilot,env);
    if(trial)raceDisplay(trial,r);
    updateGMeter(r,pilot.mode===3&&env.headMeter&&!env.xray&&!active);
    if(body.foils){
      $('flapAngle').textContent=(r.flap_deg>0?'+':'')+r.flap_deg.toFixed(1)+'°';
      $('flapRange').value=r.flap_deg;
      $('flapLoad').textContent=env.windage?Math.round(r.flap_lift_N).toLocaleString('en-GB')+' N':'Air off';
    }
    $('soundPrompt').hidden=!['locked','suspended','interrupted'].includes(sound.state);
    tickUI?.(r);
    const isNight=sea.uniforms.sun.value.y<-.075;
    if(isNight!==night){night=isNight;$('dayIcon').innerHTML=icon(night?'Moon':'Sun')}
    const warning=body.stats.overloaded?'Mass exceeds full hull displacement':boat.approximate?'Approximate hull envelope':Math.abs(r.roll_deg)>85?'Extreme heel · R to reset':'';
    $('warning').textContent=warning;$('warning').hidden=!warning;
    lastPanel=now;
  }
  $('startup').hidden=true;requestAnimationFrame(frame);
}
// Only the demonstrations start under way. Real panel forces create
// the initial wake. Reset, imports and opened projects start at rest.
const pilotDemo=location.hash==='#pilot'||(!location.hash&&document.body.dataset.scene==='pilot');
const hydroDemo=pilotDemo||location.hash==='#hydroplane'||(!location.hash&&document.body.dataset.scene==='hydroplane');
const sprayDemo=location.hash==='#spray'?'cat':location.hash==='#vortex'?'offshore':null;
function prepareSprint(id){
  const next=makeDesign(id);
  install(next.boat,next.items,{...env,seabed:'deep',islands:false,wave:.14,wind:4,period:3.4,direction:156,
    waveEnabled:true,waveEnabled2:false,waveEnabled3:false,waveSpeed:1,waveScale:1,xray:false,
    sprayGain:1,driveSprayGain:1});
}
function launchTrial(jets=false,banks=false,windSea=false,sprint=''){
  if(sprint){
    const high=sprint==='overhead';
    pilot.yaw=high?-1.28:2.72;pilot.pitch=high?1.31:.02;pilot.distance=high?1.23:.98;
  }else if(hydroDemo&&!jets&&!banks){
    pilot.yaw=-2.365;pilot.pitch=.23;pilot.distance=1.11;
  }else if(banks){
    Object.assign(env,tropicalPreset);
    // Follow the channel on launch. The grounding trial aims at the beach.
    body.q.setFromAxisAngle(new T.Vector3(0,1,0),-T.MathUtils.degToRad(30));
    pilot.yaw=1.23;pilot.pitch=.085;pilot.distance=1.09;
  }else if(windSea){
    Object.assign(env,windSeaPreset,{direction:146,seabed:'deep'});
    pilot.yaw=.94;pilot.pitch=.105;pilot.distance=1.28;
  }else{
    env.wave=.1;env.wind=2.8;
  }
  environment();
  pilot.launch=true;
  const race=!!body.foils;
  pilot.held=pilot.input.throttle=sprint?1:jets?.90:race?.54:.53;
  // Establish a running datum before the pre-roll to avoid starting
  // a fast three-point hull at its static displacement draft.
  if(race)body.pos.y=body.cg.y-.096;
  if(sprint)body.pos.y=body.cg.y-.17;
  body.v.set(0,0,sprint?-28:jets?-10:race?-25:-8).applyQuaternion(body.q);
  body.prime(sea);
  aero.apply(null,body,env,sea);
  rec.reset();firstSample();
  setContours(!race&&!sprint&&!jets&&!banks&&!windSea);
  if(jets)view(9);
  // Only demo launches pre-roll two seconds. Avoid a multi-minute startup
  // on a large grid. Regrid the demonstration wake before showing frame 1.
  const warm=env.wakeResolution>=1024&&env.interaction;
  if(warm)sea.interaction.setSize(256,0);
  for(let i=0;i<120;i++){
    simulate();
    if(i%6===5)wake.update(6*dt,body,sea,boat,driveSpray,spray,env);
  }
  if(warm){
    sea.interaction.setSize(env.wakeResolution,env.wakeSpacing);
    notify('Demo initialized at 256². Running at '+env.wakeResolution+'².');
  }
  syncHull();
}
async function boot(){
  const initial=sprayDemo||(hydroDemo?'unlimited':'aster');
  await prepareBoat(initial).catch(error=>console.error(error));
  if(sprayDemo){
    prepareSprint(sprayDemo);
  }else if(hydroDemo){
    const next=makeDesign('unlimited');
    const raceSea=pilotDemo?{wave:.12,wind:4.5,period:3.85,direction:148}:{wave:.08,wind:2.5,period:4.7};
    install(next.boat,next.items,{...defaults,seabed:'deep',islands:false,...raceSea});
  }else demo();
  // The standard file opens in the island channel. The wind sea build
  // starts on open water, with the same boat and rendering settings.
  // Preserve the original Atlantic reference trial for existing comparisons.
  if(location.hash==='#classic')Object.assign(env,legacyGraphics,originalFoam,{swell:0,crestShape:0});
  const showWindSea=location.hash==='#windsea'||(!location.hash&&document.body.dataset.scene==='windsea');
  launchTrial(false,!hydroDemo&&!sprayDemo&&!showWindSea&&!['#atlantic','#classic'].includes(location.hash),showWindSea,
    sprayDemo==='cat'?'overhead':sprayDemo?'low':'');
  if(pilotDemo)view(3);
  const direct=adventures.find(c=>location.hash==='#'+c.id);
  if(direct)await startAdventure(direct,direct.fleet[0]);
  else if(location.hash==='#blowover')await startAdventure(null,'unlimited');
  else if(!location.hash&&!document.body.dataset.scene)selectAdventure(true);
  document.addEventListener('visibilitychange',()=>{cine.reset();if(document.hidden)pilot.idle();frameLimit.reset();lastFrame=lastTick=null});
  requestAnimationFrame(frame);
}
// Automated captures and profiling drive the page through this handle. It
// exists only when the harness sets the flag before the program starts.
if(window.KEEL_DEV)window.KEEL={
  T,scene,renderer,camera,cine,sea,sound,pilot,replay,drives,clouds,spray,driveSpray,wake,view,action,
  get body(){return body},get boat(){return boat},get env(){return env},get trial(){return trial},
  get course(){return courseScene},get crew(){return crew},get time(){return elapsed},
  set(values){Object.assign(env,values);initialHour=env.hour;environment()},
  start:(id,boatId,pace)=>startAdventure(adventures.find(c=>c.id===id)??null,boatId??adventures.find(c=>c.id===id)?.fleet[0]??'unlimited',pace),
  async boatOnly(id){await prepareBoat(id);const next=id==='aster'?null:makeDesign(id);if(next)install(next.boat,next.items,{...env});else demo();paused=false},
  plantsLab:(region,offset)=>import('./world/plants-lab.js').then(m=>m.testShore(window.KEEL,region,offset)),
  pause(on){paused=on;updatePlay()}
};
boot();
