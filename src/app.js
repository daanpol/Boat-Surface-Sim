import {settingsDock,settingsIndex} from './settings-dock.js';
import {EagleSky} from './eagle-sky.js';
import {makeDesign} from './fleet.js';
import {adventures,TimeTrial} from './courses.js';
import {makeCourseScene} from './world/index.js';
import {Interface} from './ui/index.js';
import {aimStage,stageSea} from './ui/stage.js';
import {approach} from './ui/start.js';
import {RecordedRun} from './ui/ghost.js';
import {keptEnv} from './ui/keep.js';
import {boats as fleetFacts} from './ui/boats.js';
import {actions,keysOf,keyName,padName} from './ui/keymap.js';
import * as T from 'three';
import {createElement,Upload} from 'lucide';
import {makeVessel} from './vessel.js';
import {configureYard} from './shipyard.js';
import {loadFleetMesh,prepareBoat} from './fleet-models.js';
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
// The import dialog is the only place that still asks for a drawn symbol.
const icon=k=>k==='Upload'?createElement(Upload).outerHTML:'';
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
let timer;
function notify(msg){$('notice').textContent=msg;$('notice').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('notice').hidden=true,3300)}
function dismissNotice(){clearTimeout(timer);$('notice').hidden=true}
const modal=$('modal'),pop=$('pop');
// Show progress while a boat or a coast is unpacked. One request at a time.
async function whileLoading(label,work){
  if(loading)return false;
  loading=true;
  notify(label);
  try{
    // Let the label reach the screen before the main thread gets busy.
    await new Promise(r=>setTimeout(r,30));
    await work();
    return true;
  }catch(error){
    console.error(error);
    notify('Loading failed. '+error.message);
    return false;
  }finally{loading=false;if($('notice').textContent===label)dismissNotice()}
}
function showDialog(title,html){
  pop.hidden=true;pilot.idle();$('modalTitle').textContent=title;$('content').innerHTML=html;
  $('content').querySelectorAll('[data-i]').forEach(i=>i.innerHTML=icon(i.dataset.i));
  if(!modal.open)modal.showModal();modal.scrollTop=0;updatePlay();
}
// A yes or no before work is lost. Closing the dialog means no.
function ask(title,text,yes){
  return new Promise(done=>{
    showDialog(title,`<p>${text}</p><div class="grid2"><button class="primary" id="askYes">${yes}</button><button class="soft" id="askNo">Keep working</button></div>`);
    let answer=false;
    $('askYes').onclick=()=>{answer=true;closeDialog()};$('askNo').onclick=closeDialog;$('askYes').focus();
    modal.addEventListener('close',()=>done(answer),{once:true});
  });
}
function closeDialog(){modal.close();updatePlay()}
$('dismiss').onclick=closeDialog;modal.onclose=()=>{updatePlay();document.activeElement?.blur()};
modal.onclick=e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDialog()}};
function menu(anchor,options){
  if(!pop.hidden&&pop.dataset.anchor===anchor.id){pop.hidden=true;return}
  pop.dataset.anchor=anchor.id;pop.replaceChildren();
  for(const entry of options){
    if(!entry){pop.append(document.createElement('hr'));continue}
    const [label,key,click,active]=entry,b=document.createElement('button');
    b.setAttribute('role','menuitem');
    b.innerHTML='<span>'+escape(label)+'</span>'+(key?'<kbd>'+escape(key)+'</kbd>':'');b.classList.toggle('active',!!active);
    b.onclick=()=>{pop.hidden=true;click()};pop.append(b);
  }
  pop.hidden=false;
  const r=anchor.getBoundingClientRect();
  pop.style.top=Math.max(7,Math.min(r.bottom+8,innerHeight-pop.offsetHeight-9))+'px';
  pop.style.left=Math.max(8,Math.min(innerWidth-pop.offsetWidth-9,r.left))+'px';
}
pop.addEventListener('keydown',e=>{
  const d={ArrowDown:1,ArrowUp:-1}[e.key];
  if(d){e.preventDefault();e.stopPropagation();const all=[...pop.querySelectorAll('button')];all[(all.indexOf(document.activeElement)+d+all.length)%all.length].focus()}
  if(e.key==='Escape'){e.stopPropagation();pop.hidden=true;$(pop.dataset.anchor)?.focus()}
});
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
// Menus take the keys and the pad away from the boat.
const gate={get open(){return modal.open||!!ui?.menu}};
const pilot=new Pilot($('scene'),action,gate),rec=new Recorder(),survey=new Survey(scene,group);
const drives=new Drives(group);
let ui,env={...defaults,...keptEnv()},boat,body,aero,items,paused=false,rate=1,elapsed=0,acc=0,queued=0,active='',tickUI;
let trial,courseScene,blowover=false,loading=false;
const dt=1/60;
const frameLimit=new FrameLimiter(savedFrameLimit());
let contours=false,flybyReturn=null,wakeMap=false;
let troughReturn=null,bowReturn=0,lastFrame=null,lastTick=null,undrawn=0,lastPanel=0,initialHour=env.hour;
const panels=[
  ['vessel','Vessel','Mass and centre of gravity'],
  ['drives','Drives','Propulsion and trim'],
  ['waves','Waves','Waves, wind and water'],
  ['light','Lighting','Light, air and materials'],
  ['data','Data','Trial data'],
  ['options','Picture','Picture, camera and sound']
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
document.addEventListener('fullscreenchange',resize);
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
  if(boat)releaseModel(boat.group);
  boat=next;body=sim;aero=air;boat.designDraft=body.designDraft;
  setContours(false);flybyReturn=null;
  group.add(boat.group);survey.setup(boat);
  pilot.hasFlap=!!body.foils;
  createDials(body.foils?150:boat.tunnel?120:60);
  $('flapControl').hidden=!pilot.hasFlap;
  $('name').textContent=boat.name;$('project').title=boat.name+', project menu';
  items=config??[];
  drives.rebuild(items,boat);
  if(settings)env=settings;
  else env.xray=false;
  initialHour=env.hour;
  view(0);
  external.enabled=false;reset();
  if(boat.source&&!config){paused=true;panel('vessel');notify('Model imported. Verify mass and CG, then add drives.')}
  else if(ui?.screen==='workshop')panel(env.xray?'data':active);
  if(boat.approximate)notify('This vessel uses an approximate pressure hull.');
  stock=signature();
  updatePlay();
}
// What somebody could have changed on a boat since it was installed.
let stock='';
const signature=()=>JSON.stringify([boat.fleetId??boat.name,boat.mass,boat.cg,boat.inertia,boat.loads,boat.rho,boat.helmOverride,items]);
const dirty=()=>!!boat&&signature()!==stock;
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
function reset(){
  cine.reset();
  pilot.clear();body.reset();
  const pose=trial?.course.start;
  if(pose){
    // A real course starts on the heading of its first straight.
    body.pos.x+=pose.x;body.pos.z+=pose.z;
    body.q.setFromAxisAngle(new T.Vector3(0,1,0),-pose.heading);
  }
  body.neck=new PilotNeck(boat);body.neck.reset(body);
  acc=elapsed=queued=undrawn=0;sea.time=0;sea.waveClock.reset();env.hour=initialHour;
  trial?.reset();
  sea.interaction.reset();sea.cutout.reset();wake.reset();spray.reset();sea.crests.reset();sea.trails?.reset();sea.weather.reset();sound.reset();rec.reset();external.reset();environment();
  if(blowover){
    body.pos.y=body.cg.y-.096;
    body.v.z=-62;
    pilot.launch=true;pilot.held=pilot.input.throttle=1;
    pilot.setFlap(15);body.foils.angle=15;
    drives.update(0,body,sea,pilot.input);
    body.prime(sea);aero.apply(null,body,env,sea);
    body.neck.reset(body);
  }
  firstSample();syncHull();
}
function leaveCourse(){
  courseScene?.dispose();courseScene=trial=null;
  blowover=false;
}
// Light and sea of the title and the boat screen: a calm evening.
const personal=()=>({...resolutionValues(env),...keptEnv(Object.fromEntries(Object.keys({...graphicsDefaults,...audioDefaults,...pilotDefaults,blur:0,sprayVolume:0,cloudDetail:0,film:0,filmMix:0,grain:0,halation:0,vignette:0}).map(k=>[k,env[k]])))});
function setEnv(values){env=Object.assign(env,values);initialHour=env.hour;environment()}
function stage(){
  leaveCourse();
  setEnv({...defaults,...personal(),...stageSea});
  rate=1;paused=false;reset();setContours(false);
  view(0);pilot.yaw=2.16;pilot.pitch=0;pilot.distance=1;
}
// The place of a rolling start: behind the line, on its heading, under way.
function placeStart({start,run=0,speed=0}){
  if(!(start==='line'||start==='clock'))return {run:0,speed};
  const from=approach(trial.course,run,trial.course.chart?.depth);
  body.pos.x=from.x;body.pos.z=from.z;
  body.q.setFromAxisAngle(new T.Vector3(0,1,0),-from.heading);
  body.pos.y=body.cg.y-(body.foils?.096:.17);
  body.v.set(0,0,-speed).applyQuaternion(body.q);
  pilot.input.throttle=.5;
  drives.update(0,body,sea,pilot.input);
  body.prime(sea);aero.apply(null,body,env,sea);
  body.neck.reset(body);trial.launch(from);
  rec.reset();firstSample();syncHull();pilot.snap=true;
  return {run:from.back,speed};
}
// One run on a course or on open water. event: null for a run without a clock.
async function begin({course,event,boat:id,settings,env:base,ghost='pace',best=null,progress=()=>{}}){
  if(loading)return null;
  if(dirty()&&!await ask('Replace the boat?','The changes to '+escape(boat.name)+' are not saved. A new run replaces it.','Replace it'))return null;
  loading=true;
  try{
    progress(.02,'Unpacking the boat');
    await new Promise(r=>setTimeout(r,60));
    await prepareBoat(id);
    progress(.2,course?'Loading '+course.location:'Preparing the water');
    if(course)await prepareCourse(course,renderer,f=>progress(.2+.6*f));
    progress(.82,'Launching');
    await new Promise(r=>setTimeout(r,30));
    const {boat:next,items:hardware}=id==='aster'?reference():makeDesign(id);
    install(next,hardware,{...defaults,...personal(),islands:false,seabed:'deep',...base,...settings});
    if(course){
      trial=new TimeTrial(course,next.beam,!!event&&ghost!=='none',event?{start:event.start,missPenalty:event.missPenalty}:{});
      if(trial.pace&&ghost==='best'&&best?.start===event.start)trial.pace=new RecordedRun(best);
      courseScene=makeCourseScene(course,trial.pace?next:null,{renderer,sea,camera});scene.add(courseScene.root);
      if(course.start)reset();
    }
    if(course&&!course.laps){view(0);pilot.yaw=.98;pilot.pitch=.05;pilot.distance=1.22}
    else{view(1);pilot.distance=1.36}
    rate=1;showRate();paused=false;updatePlay();
    progress(.9,'First light');
    return {trial:trial??new TimeTrial({gates:[],trees:[],laps:0,shore:[0,0,1e9,1e9]},next.beam)};
  }catch(error){
    console.error(error);notify('Loading failed. '+error.message);
    return null;
  }finally{loading=false}
}
function reference(){
  const vessel=makeVessel();vessel.name='Aster 12';
  const base=makeDrive('stern',vessel);
  base.hp=260;base.thrust=Math.round(bollardThrust(base,vessel));
  return {boat:vessel,items:[-.61,.61].map(x=>({...base,x}))};
}
// Direct links and automated captures start a course without the menus.
async function startAdventure(course,id,pace=true){
  if(course){
    await ui.begin({place:{id:course.id,name:course.title,place:course.location,course,env:course.env},boat:id,direct:true});
    if(!pace&&trial)trial.pace=null;
    return;
  }
  if(!await whileLoading('Preparing the trial',()=>prepareBoat(id)))return;
  const {boat:next,items:hardware}=makeDesign(id);
  install(next,hardware,{...defaults,...personal(),islands:false,seabed:'deep',wave:.065,wind:5,direction:180,steepness:.6,wakeResolution:256,wakeSpacing:0});
  blowover=true;reset();view(4);pilot.distance=1.42;pilot.pitch=.16;
  notify('Running start. Space launches, P centres the flap to compare');
  rate=.5;showRate();paused=true;updatePlay();
}
const showRate=()=>{$('speed').firstElementChild.textContent=rate+'×'};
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
  boat.group.helmRig?.update(body,pilot.input,drives,boat,env,elapsed,pilot.mode===3);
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
  $('xray').setAttribute('aria-pressed',String(env.xray));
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
const dock=settingsDock(panel);
// Width of the picture that a panel covers. Asked per frame, so it is measured
// only when it can change.
let covered=0;
function measureCover(){
  covered=ui?.screen==='workshop'&&active&&innerWidth>770?$('panel').offsetWidth:ui?.screen==='boats'?ui.frame.left:0;
}
function panel(key){
  active=key;tickUI=null;drives.select(-1);
  document.body.classList.toggle('editing',!!key);
  $('panel').hidden=!key;
  for(const btn of $('rail').children){btn.classList.toggle('active',btn.dataset.id===key);btn.setAttribute('aria-pressed',btn.dataset.id===key?'true':'false')}
  $('editor').onscroll=null;$('editor').replaceChildren();
  measureCover();
  if(!key){dock.update('');return}
  lastOpen=key;
  $('panelTitle').textContent=panels.find(x=>x[0]===key)[2];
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
let lastOpen='vessel';
$('dockOpen').onclick=()=>panel(lastOpen);
$('seek').onclick=()=>ui.finder.show();
for(const [id,title,full] of panels){
  const btn=document.createElement('button');btn.className='pick';btn.dataset.id=id;btn.title=full;btn.innerHTML='<span>'+title+'</span>';
  if(id==='options')btn.id='options';
  btn.onclick=()=>panel(active===id?'':id);$('rail').append(btn);
}
function cameraBookmark(){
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
  if(mode===3&&boat.group.helmRig&&!boat.helmOverride){
    pilot.distance=boat.fleetId==='warpath'?1.169:1.09;
    pilot.pitch=boat.fleetId==='warpath'?-.48:boat.fleetId==='sport'||boat.fleetId==='aquarama'?-.442:boat.fleetId==='pwc'?-.46:-.342;
  }
  $('helmQuick').setAttribute('aria-pressed',String(mode===3));
  $('cameraName').textContent=pilot.title??views[mode];
  $('flyby').setAttribute('aria-pressed',String(mode===6));
  $('quickBow').setAttribute('aria-pressed',String(mode===8));
  $('camera').title=views[mode]+' (C)';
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
  ['View nearest island','',lookAtIsland],
  ['Start in island channel','',()=>{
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
  ['Open ocean','',openOcean,!sea.uniforms.islandsOn.value]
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
    notify('Switch on Hull interaction in Waves to make a wake.');
    panel('waves');return;
  }
  setContours(!contours);
  if(contours&&pilot.mode===7&&!env.xray)view(0);
  if(contours&&!sea.interaction.active)notify('Still water · Apply throttle to generate a wake');
}
function updatePlay(){
  lastPanel=-1000;
  const stop=paused||modal.open;
  $('play').firstElementChild.textContent=stop?'Run':'Freeze';$('play').title=stop?'Run (Space)':'Freeze (Space)';
  $('play').setAttribute('aria-label',stop?'Resume':'Pause');$('lamp').classList.toggle('off',stop);
}
function help(){
  const groups=[...new Set(actions.map(a=>a.group))],id=pilot.padId??'';
  const rows=actions.filter(a=>!/^flap/.test(a.id)||body.foils);
  showDialog('Controls',`<p>${pilot.connected?'A gamepad is connected.':'Connect a gamepad and press a button to use it.'} Keys can be changed in Settings, Controls.</p>
  ${groups.map(g=>`<h3>${g}</h3><div class="helpgrid">${rows.filter(a=>a.group===g).map(a=>'<span>'+a.label+'</span><div>'+(keysOf(a.id).map(keyName).join(' or ')||'None')+'</div><div>'+(a.pad===undefined||a.pad===null?'':padName(a.pad,id))+'</div>').join('')}</div>`).join('')}
  <h3>Mouse and touch</h3><p>Drag to look around, scroll or pinch to come closer. Double-click restarts a camera shot. In Underwater, drag up and down to change depth and right-drag or slide two fingers to pan.</p>
  <h3>Driving</h3><p>Throttle and reverse work while held. Hold the throttle keeps the present setting. Reverse lowers the bucket of a waterjet by itself. The thrusters need a transverse electric drive.${body.foils?' Pull the stick back to raise the nose. Let it go and the flap returns to its held setting. Air loads must be on.':''}</p>
  <h3>Workshop</h3><p>Wake shows the water the hull moves: blue where it is pushed down, orange where it stands higher, with a contour every 0.10 m. The graph follows the centreline. Depression is the deepest point, bow wave the rise just outside the forward waterline. Select either to look at it.</p>
  <p>For a spray test, choose Waves, Head seas while under way, then the bow view. Data has pilot loads, impact loads, wind forces and sideslip, X-ray and an overhead wake map. The spray sliders change what you see, not the forces.</p>
  <p>Head motion, horizon levelling and the G-meter are in Picture, Camera. On the G-meter the dot shows forward and sideways load at the helm, each ring is 1 g.</p>`);
}
function about(){
  showDialog('About KEEL',`<p>KEEL 42 is a real-time boat simulator for racing and for early boat design. It uses SI units and reports speed over ground in knots.</p>
  <h3>Water and motion</h3><p>The six-axis hull model uses clipped triangles for buoyancy, skin friction, pressure drag and slamming, following Jacques Kerner’s two articles. ${waveworks?'This test uses NVIDIA WaveWorks 2.2 wind waves compiled to WebAssembly, with two optional Gerstner layers. KEEL computes the hull wake, foam and spray.':'A local wave solver adds the moving hull’s effect to up to 84 Gerstner components in three independent layers.'} The resulting water height and velocity feed back into hull loads.</p>
  <p>Waves → Hull interaction controls this effect. Data → Wake map shows how the hull raises or depresses the surface. Sandbanks change wave propagation and add estimates for squat and resistance. Hull and drive contacts use a rigid bed with friction. Depth is measured at the centre of gravity. Clearance includes drive tips.</p>
  <p>Drive loads, windage, drag, slamming and the default inertia are estimates. This program does not predict flooding, ventilation in detail or certified stability. Validate assumptions against measured data.</p>
  <h3>Graphics</h3><p>WebGL 2 is active. Set the frame limit in Settings and the wave update rate in Waves. Hull physics runs at 60 Hz.</p><p>Three.js, cdmx-eagle by nim442 and Cloud Lab by Lovis Odin. Cloud volumes respond to wind and sunlight. Lighting controls atmospheric scattering, fog, cloud shadows, rain, lightning, exposure and tone mapping. Under Film, choose a stock and adjust grain, halation and vignette. Hull controls ambient occlusion and light bounce. Materials adjusts PBR finishes for matching parts across the fleet. Lightning is off by default. Thunder follows the flash after a distance delay. CAD import uses Open CASCADE through occt-import-js.</p>
  <button id="licence" class="soft">Third-party notices</button>`);
  $('licence').onclick=()=>{showDialog('Third-party notices','<pre id="credits"></pre>');$('credits').textContent=$('licences').content.textContent};
}
function action(name){
  switch(name){
    case 'pause':paused=!paused;if(paused)acc=0;updatePlay();break;
    case 'reset':if(ui.screen==='race'){ui.restart();break}reset();updatePlay();notify('Trial reset');break;
    case 'step':if(ui.screen==='race')break;paused=true;queued++;lastPanel=-1000;updatePlay();break;
    case 'flyby':toggleFlyby();break;
    case 'helm':view(3);break;
    case 'eyePass':view(10);break;
    case 'helicopter':view(11);break;
    case 'camera':view((pilot.mode+1)%views.length);break;
    case 'xray':toggleXray();break;
    case 'neutral':pilot.idle();notify('Neutral');break;
    case 'hold':pilot.held=pilot.held===null&&Math.abs(pilot.input.throttle)>.02?pilot.input.throttle:null;notify(pilot.held===null?'Throttle released':'Holding '+Math.round(pilot.held*100)+'% throttle');break;
    case 'bucket':pilot.input.bucket=1-pilot.input.bucket;notify(pilot.input.bucket?'Reverse bucket deployed':'Reverse bucket released');break;
    case 'help':help();break;
    case 'full':(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.())?.catch(()=>notify('Fullscreen unavailable in this viewer.'));break;
    case 'hud':document.body.classList.toggle('hidehud');resize();break;
    case 'escape':if(document.body.classList.contains('hidehud'))action('hud');else if(!pop.hidden)pop.hidden=true;else if(ui.screen==='race'||ui.screen==='workshop'){ui.cue('select');ui.flow.open('pause')}break;
  }
}
$('flapRange').oninput=e=>pilot.setFlap(e.target.valueAsNumber);
$('flapAngle').onclick=()=>pilot.setFlap(0);
$('play').onclick=()=>action('pause');$('restart').onclick=()=>action('reset');
$('step').onclick=()=>action('step');
$('helmQuick').onclick=()=>view(pilot.mode===3?0:3);
$('soundPrompt').onclick=()=>sound.unlock();
$('speed').onclick=()=>menu($('speed'),[.25,.5,1,2].map(n=>[n+'× speed','',()=>{rate=n;showRate()},rate===n]));
$('conditions').onclick=()=>panel(active==='waves'?'':'waves');
$('xray').onclick=toggleXray;$('close').onclick=()=>panel('');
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
const viewKeys={3:'helm',10:'eyePass',11:'helicopter',6:'flyby',13:'onboard',14:'trackside',16:'television'};
$('camera').onclick=()=>menu($('camera'),views.map((v,i)=>[v,viewKeys[i]?keysOf(viewKeys[i]).map(keyName)[0]:'',()=>view(i),i===pilot.mode]));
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
const saveProject=async()=>{try{await exportProject(boat,items,env);stock=signature()}catch(e){notify('Save failed. '+e.message)}};
// The boat screen, and back to the workshop with what was chosen there.
function chooseBoat(){
  const keep={...env},wasPaused=paused;
  ui.flow.open('boats',{boat:boat.fleetId??'aster',bench:true});
  returning=()=>{setEnv(keep);reset();paused=wasPaused;updatePlay();view(0)};
}
let returning=null;
const demos=[
  ['Blowover trial','',()=>{
    showDialog('Hydroplane blowover trial','<p>Start paused at 62 m/s with a 5 m/s headwind, full power and +15° flap. Press Space to run at half speed. Reset with R and centre the flap with P to compare. This replaces your vessel and unsaved changes.</p><button class="primary" id="startFlight">Set up trial</button>');
    $('startFlight').onclick=()=>{closeDialog();startAdventure(null,'unlimited')};
  }],
  ['Offshore spray demo','',()=>{
    showDialog('Offshore spray demo',`
      <p>Start at full throttle on open water. Watch the side fans from above or the rooster tail from the waterline. Drag to orbit and press H to hide the instruments.</p>
      <label class="field">Boat<select id="sprayBoat">
        <option value="cat">MTI 340X, twin outboards</option>
        <option value="offshore">Cigarette 42X, twin sterndrives</option>
      </select></label>
      <p>This replaces the current vessel and discards unsaved changes.</p>
      <div class="grid2"><button class="primary" id="sprayOver">Start overhead</button>
        <button class="primary" id="sprayLow">Start low</button></div>`);
    const start=async angle=>{
      const id=$('sprayBoat').value;
      closeDialog();
      if(!await whileLoading('Preparing the trial',()=>prepareBoat(id)))return;
      paused=false;
      prepareSprint(id);
      launchTrial(false,false,false,angle);
      panel('');updatePlay();
    };
    $('sprayOver').onclick=()=>start('overhead');
    $('sprayLow').onclick=()=>start('low');
  }],
  ['Waterjet demo','',()=>{
    showDialog('Run the twin waterjets?','<p>See both rooster tails at 90% throttle. Press B to redirect the jets with the reverse buckets. This replaces the current vessel and discards unsaved changes.</p><label class="check"><input type="checkbox" id="rolledJets">Roll jets outward 15° on each side</label><button class="primary" id="startJets">Start waterjet demo</button>');
    $('startJets').onclick=()=>{
      const banks=sea.uniforms.islandsOn.value;
      const roll=$('rolledJets').checked?15:0;
      closeDialog();paused=false;demo(true,roll);launchTrial(true,banks);panel('');
    };
  }],
  ['Restore Windy 39 Camira','',()=>{showDialog('Restore the demo vessel?','<p>This replaces the current vessel and resets the trial. Unsaved changes will be lost.</p><button class="primary" id="restore">Restore Windy 39 Camira</button>');$('restore').onclick=()=>{closeDialog();paused=false;demo();launchTrial(false,true);updatePlay()}}]
];
$('project').onclick=()=>menu($('project'),[
  ['Choose boat','',chooseBoat],null,
  ['Save project','',saveProject],
  ['Open project','',()=>$('load').click()],
  ['Import model','',()=>openImport()],
  ['Export trial CSV','',()=>rec.csv()],null,
  ...demos
]);
$('more').onclick=()=>menu($('more'),[
  ['Main menu','Esc',()=>ui.flow.open('pause')],
  ['Controls',keyName('Slash'),help],
  ['Full screen',keysOf('full').map(keyName)[0],()=>action('full')],
  ['Hide everything',keysOf('hud').map(keyName)[0],()=>action('hud')],
  null,['About KEEL','',about]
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
  ui.before(dt,body,pilot.input);
  body.neck.begin(body);
  body.step(dt,sea,driveAndWindLoads);
  if(!Number.isFinite(body.pos.lengthSq()+body.v.lengthSq()+body.omega.lengthSq())||body.v.length()>250||body.omega.length()>100){
    paused=true;reset();updatePlay();notify('Trial stopped. Check hull scale, mass, inertia and drive loads.');return;
  }
  body.neck.step(dt,body,env);
  if(trial){
    trial.step(dt,body,pilot.input.throttle);
    // The boat runs out while the results come up.
    if(trial.result&&ui.screen==='workshop')trial.result='';
    else if(trial.result)pilot.idle();
  }
  ui.after(dt,body);
  rec.pilot.add(body.neck,env);
  sound.capture(body);
  spray.step(dt,body,sea,boat,drives,env);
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

let hushed=false,started=false,seated=false,benchEnv=null;
const stopped=()=>paused||modal.open||!ui.runs;
function frame(now){
  if(loading){frameLimit.reset();lastFrame=lastTick=null;requestAnimationFrame(frame);return}
  if(markup.active){requestAnimationFrame(frame);return}
  ui.poll(now);
  if(!ui.draws){
    // A chart or a table covers the picture. Leave the graphics card alone.
    frameLimit.reset();lastFrame=lastTick=null;
    if(!hushed){hushed=true;sound.reset()}
    requestAnimationFrame(frame);return;
  }
  hushed=false;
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
  if(!stopped())acc+=tick*rate;
  // Large grids can take longer than real time. Never accumulate a backlog
  // or skip a physical step. Let the viewport continue while the FFT runs.
  if(large)acc=Math.min(acc,dt);
  let count=0;
  while(((!stopped()&&acc+1e-9>=dt)||queued>0)&&count<(large?1:12)&&!modal.open){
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
  const cover=document.body.classList.contains('hidehud')?0:covered;
  if(pilot.snap)cine.reset();
  const staged=ui.stage&&!seated;
  pilot.stage=staged?ui.stage:null;
  if(staged&&pilot.aimStage){pilot.frame=ui.frame;pilot.aimStage(camera,real,group,body,boat,sea,env)}
  else if(staged)aimStage(camera,pilot,real,group,boat,ui.frame,ui.calm);
  else pilot.aim(camera,real,group,body,boat,cover,wakeMap,sea,env);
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
  ui.drawn(camera,body,now,pilot.mode===3);
  const displayState={time:elapsed,delta:real,mode:pilot.mode,shot:pilot.shot,
    cover,paused:stopped(),inspect:env.xray,blur:env.blur,exposure:env.exposure,toneMap:env.toneMap,filmSettings:env,
    antiAliasing:env.antiAliasing,upscaler:env.upscaler,fsrSharpness:env.fsrSharpness,
    rayShadows:env.rayShadows,hullRoot:boat.group};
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
  sound.update({body,boat,drives,sea,env,camera,pilot,dt:real,paused:stopped(),driveSpray});
  const card=$('wakeReadout');
  card.hidden=!contours||!env.interaction||depth>0||ui.screen!=='workshop';
  if(!card.hidden&&now-lastPanel>63){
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
    if(ui.screen==='workshop')instruments(r,pilot,env);
    ui.tick(r);
    updateGMeter(r,pilot.mode===3&&env.headMeter&&!env.xray&&!ui.menu);
    if(body.foils){
      $('flapAngle').textContent=(r.flap_deg>0?'+':'')+r.flap_deg.toFixed(1)+'°';
      $('flapRange').value=r.flap_deg;
      $('flapLoad').textContent=env.windage?Math.round(r.flap_lift_N).toLocaleString('en-GB')+' N':'Air off';
    }
    $('soundPrompt').hidden=!['locked','suspended','interrupted'].includes(sound.state);
    tickUI?.(r);
    const warning=ui.menu?'':body.stats.overloaded?'Mass exceeds full hull displacement':boat.approximate?'Approximate hull envelope':Math.abs(r.roll_deg)>85?'Extreme heel · R to reset':'';
    $('warning').textContent=warning;$('warning').hidden=!warning;
    lastPanel=now;
  }
  if(!started){started=true;$('startup').hidden=true;ui.ready()}
  requestAnimationFrame(frame);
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
  const direct=adventures.find(c=>location.hash==='#'+c.id);
  document.addEventListener('visibilitychange',()=>{cine.reset();if(document.hidden)pilot.idle();frameLimit.reset();lastFrame=lastTick=null});
  if(!location.hash&&!document.body.dataset.scene||location.hash==='#title'){
    // The chosen boat at rest in the evening, behind the wordmark.
    const id=fleetFacts.some(b=>b.id===ui.prefs.get('boat'))?ui.prefs.get('boat'):'warpath';
    window.bootProgress?.(.7,'Launching the '+fleetFacts.find(b=>b.id===id).short);
    await new Promise(r=>setTimeout(r,30));
    await prepareBoat(id).catch(error=>console.error(error));
    const {boat:next,items:hardware}=id==='aster'?reference():makeDesign(id);
    install(next,hardware,{...defaults,...personal(),...stageSea});
    stage();
    window.bootProgress?.(.92,'First light');
    ui.opening=()=>ui.flow.start('title');
    await new Promise(r=>setTimeout(r,30));
    requestAnimationFrame(frame);
    return;
  }
  const initial=direct?.fleet[0]??(sprayDemo||(hydroDemo?'unlimited':'aster'));
  await prepareBoat(initial).catch(error=>console.error(error));
  if(direct){
    const {boat:next,items:hardware}=makeDesign(initial);
    install(next,hardware,{...defaults,...personal()});
    await startAdventure(direct,initial);
    requestAnimationFrame(frame);
    return;
  }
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
  ui.flow.start('workshop');
  if(location.hash==='#blowover')await startAdventure(null,'unlimited');
  requestAnimationFrame(frame);
}
// What the interface may ask of the simulator. See src/ui/index.js.
// The scene of a place keeps its ghost boat. This one is always finished.
const parked=()=>({finish:-1,speed:0,position:new T.Vector3(),direction:new T.Vector3(0,0,-1),sample(){return this.position}});
const inShop=fn=>async()=>{await ui.workshop();fn()};
ui=new Interface({
  dialog:modal,frameLimit,cine,sound,pilot,drives,action,view,
  get boat(){return boat},get env(){return env},get body(){return body},
  // The recorder of the cameras, when the build has one.
  get replay(){return typeof replay==='undefined'?null:replay},
  views:()=>views,
  commands:()=>[
    ['Save project','keep file boat',inShop(saveProject)],['Open project','load file keel',inShop(()=>$('load').click())],
    ['Import model','cad step stl hull',inShop(()=>openImport())],['Export trial CSV','data record table',()=>rec.csv()],
    ['Export pilot CSV','neck head 60 hz record',()=>rec.pilotCSV()],['Mark up this picture','annotate screenshot comment f1',()=>markup.open()],
    ['X-ray','waterline inspect',inShop(toggleXray)],['Wake contours','height map water',inShop(toggleContours)],
    ['Nearest island','lagoon palms',inShop(lookAtIsland)],['Open ocean','deep water',inShop(openOcean)],['Grounding trial','beach shallow',inShop(groundingTrial)],
    ...demos.map(([name,,run])=>[name,'demo trial',inShop(run)]),
    ['Full screen','window',()=>action('full')],['Controls','keys pad help',help],['About KEEL','licence notices version',about]
  ],
  change(values,kind){
    Object.assign(env,values);
    if(kind==='water')changeResolution('waterResolution');
    else if(kind==='picture'){sea.set({anisotropy:env.anisotropy,waterShadows:env.waterShadows,waterReflections:env.waterReflections,reflectionRoughness:env.reflectionRoughness});cine.reset()}
    else if(kind==='sky')sea.set({...env,clear:env.cloud==='clear'});
    else if(kind==='head')cine.reset();
    if('waterResolution' in values&&kind==='picture')changeResolution('waterResolution');
  },
  async showBoat(id){
    if(loading)return false;
    if(dirty()&&!await ask('Replace the boat?','The changes to '+escape(boat.name)+' are not saved. Another boat replaces it.','Replace it'))return false;
    loading=true;
    try{
      await new Promise(r=>setTimeout(r,ui.calm?0:190));
      await prepareBoat(id);
      const {boat:next,items:hardware}=id==='aster'?reference():makeDesign(id),{yaw,pitch}=pilot;
      install(next,hardware,{...env});
      view(0);Object.assign(pilot,{yaw,pitch});paused=false;
      return true;
    }catch(error){console.error(error);notify('Loading failed. '+error.message);return false}
    finally{loading=false}
  },
  sit(on){
    seated=on;measureCover();
    if(on)view(3);else{view(0);pilot.yaw=2.16;pilot.pitch=0}
    cine.reset();
  },
  stage,begin,place:placeStart,
  again(best){if(best&&trial.pace)trial.pace=new RecordedRun(best);rate=1;showRate();paused=false;reset();view(trial.course.laps?1:pilot.mode);if(trial.course.laps)pilot.distance=1.36;updatePlay()},
  leave(){if(ui.screen==='workshop'||ui.flow.has('workshop'))benchEnv={...env};seated=false;leaveCourse()},
  // Into the workshop. From a race the place and the sea stay as they are.
  async bench(fromRace){
    if(fromRace&&trial){trial=new TimeTrial({...trial.course,laps:0,gates:[]},boat.beam);trial.pace=parked()}
    else{setEnv({...defaults,...personal(),...benchEnv});reset();view(0);panel(lastOpen)}
    paused=false;updatePlay();
  },
  jump(key,target){if(target)dock.jump(key,target,true);else if(active!==key)panel(key)},
  saveCSV:()=>rec.csv(),
  covered:()=>measureCover(),
  switched(to,from){
    pop.hidden=true;pilot.menu=ui.menu;pilot.keys.clear();
    if(ui.menu&&to!=='pause'&&to!=='settings')pilot.idle();
    if(from==='boats'&&returning){if(to==='workshop')returning();returning=null}
    acc=0;frameLimit.reset();lastFrame=lastTick=null;
    measureCover();updatePlay();
  },
  notify
},settingsIndex);
// Automated captures and profiling drive the page through this handle. It
// exists only when the harness sets the flag before the program starts.
if(window.KEEL_DEV)window.KEEL={
  T,scene,renderer,camera,cine,sea,sound,pilot,drives,clouds,spray,driveSpray,wake,view,action,
  get body(){return body},get boat(){return boat},get env(){return env},get trial(){return trial},
  get course(){return courseScene},get time(){return elapsed},
  set(values){Object.assign(env,values);initialHour=env.hour;environment()},
  ui,start:(id,boatId,pace)=>startAdventure(adventures.find(c=>c.id===id)??null,boatId??adventures.find(c=>c.id===id)?.fleet[0]??'unlimited',pace),
  async boatOnly(id){await prepareBoat(id);const next=id==='aster'?null:makeDesign(id);if(next)install(next.boat,next.items,{...env});else demo();paused=false},
  plantsLab:(region,offset)=>import('./world/plants-lab.js').then(m=>m.testShore(window.KEEL,region,offset)),
  pause(on){paused=on;updatePlay()}
};
boot();
