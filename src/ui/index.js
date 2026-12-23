// The conductor of the interface: screens, input, race plates. It asks the
// simulator only through the `app` object that src/app.js hands over:
//   boat body env drives views() commands()                          read
//   change(values,kind) showBoat(id) sit(on) stage() bench() begin(run) place()
//   again() leave() freeze(on) action(name) view(i) panel(key) jump(key,q)
//   saveCSV() frameLimit cine sound pilot replay
import {Prefs,dress,calm} from './prefs.js';
import {Flow} from './flow.js';
import {PadReader,activePad,padBusy,keyWord} from './nav.js';
import {promptRow} from './prompts.js';
import {learn} from './keymap.js';
import {remPx} from './dom.js';
import {Hud} from './hud.js';
import {titleScreen,eventsScreen,boatsScreen,loadingScreen,pauseScreen,replayScreen} from './screens.js';
import {resultsScreen,settingsScreen,Finder} from './screens-more.js';
import {eventOf} from './events.js';
import {boatOf,boats} from './boats.js';
import {RunWatch} from './run-watch.js';
import {StartSequence,governor} from './start.js';
import {saveRun,bestRun} from './ghost.js';
import {guardedFlap,AutoTrim} from './assist.js';
import {Tour,hasTour} from './tour.js';

const system=matchMedia('(prefers-reduced-motion: reduce)');
export class Interface{
  constructor(app,workshopIndex){
    this.app=app;
    this.prefs=new Prefs();this.fleet=boats;
    this.flow=new Flow((...change)=>this.#changed(...change));
    this.pad=new PadReader();
    this.device='keys';this.race=null;this.warm=0;this.cover=0;this.later=[];
    this.trimmer=new AutoTrim();
    const root=document.documentElement,redress=()=>{dress(root,this.prefs,system.matches);this.resize()};
    dress(root,this.prefs,system.matches);
    this.hud=new Hud(document.getElementById('hud'),this.prefs);
    this.settings=settingsScreen(this);
    this.screens=Object.fromEntries([titleScreen(this),eventsScreen(this),boatsScreen(this),loadingScreen(this),pauseScreen(this),resultsScreen(this),replayScreen(this),this.settings].map(s=>[s.id,s]));
    const host=document.getElementById('screens');
    for(const s of Object.values(this.screens)){
      host.append(s.root);
      s.root.addEventListener('click',e=>{
        const b=e.target.closest('[data-act]');
        if(b&&!b.classList.contains('go'))this.input(b.dataset.act);
        else if(b)s.input('ok');
      });
    }
    this.workshopRoot=document.getElementById('workshop');
    this.finder=new Finder(this,document.getElementById('find'),workshopIndex);
    this.prefs.onChange((key,value)=>{
      redress();
      if(['chase','helm','guide','chart'].includes(key)){this.hud.plan();this.hud.resize()}
      if(key==='motion')app.calm?.(this.calm);
      this.settings.show?.();
    });
    system.addEventListener?.('change',redress);
    addEventListener('resize',()=>this.resize());
    addEventListener('keydown',e=>this.#key(e),true);
    addEventListener('pointerdown',e=>this.#use(e.pointerType==='touch'?'touch':'mouse'),{capture:true,passive:true});
    this.resize();
  }
  get screen(){return this.flow.screen}
  get menu(){return !!this.flow.trait.menu||this.finder.open}
  get runs(){return !!this.flow.trait.run||(this.screen==='settings'&&!this.flow.has('race')&&this.flow.has('title'))}
  get draws(){return !!this.flow.trait.draw||this.warm>0||this.screen==='boot'}
  get stage(){return this.screen==='settings'?(this.flow.has('race')||this.flow.has('workshop')?null:'title'):this.screen==='pause'?(this.app.pilot.aimStage?'paused':null):this.flow.trait.stage??null}
  get calm(){return calm(this.prefs,system.matches)}
  get frame(){return this.screens[this.screen]?.frame?.()??{left:0,top:0,right:0,bottom:0}}
  unit(){const u=this.prefs.get('speed');return u==='boat'?boatOf(this.app.boat?.fleetId??'aster')?.unit??'kn':u}
  cue(name,value){this.app.sound.cue?.(name,{value})}
  focus(list){if(this.device!=='mouse'&&this.device!=='touch')list.focus()}
  resize(){this.rem=remPx();this.hud.resize();this.screens[this.screen]?.resize?.();this.app.covered?.()}

  /* ---- input ---- */
  #use(device){
    if(this.device===device)return;
    this.device=device;document.body.dataset.device=device;
  }
  #key(e){
    if(document.getElementById('markup')?.open)return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
      e.preventDefault();e.stopPropagation();
      if(!this.app.dialog.open&&this.screen!=='boot'&&this.screen!=='loading')this.finder.open?this.finder.close():this.finder.show();
      return;
    }
    if(this.finder.open||this.app.dialog.open)return;
    learn(e);
    if(!/^(Control|Shift|Alt|Meta)/.test(e.code))this.#use('keys');
    if(!this.menu)return;
    // The simulator does not hear a key that a menu has taken.
    if(this.screen==='settings'&&this.settings.key(e)){e.preventDefault();e.stopPropagation();return}
    const word=keyWord(e,this.#prompts());
    if(!word)return;
    if(e.repeat&&!/up|down|left|right/.test(word))return;
    e.preventDefault();e.stopPropagation();
    this.input(word);
  }
  #prompts(){return this.prompts??=[...new Set(this.screens[this.screen]?.root.querySelectorAll('[data-act]')??[])].map(n=>({act:n.dataset.act,key:this.#letter(n)}))}
  #letter(node){const c=node.querySelector('.sq')?.textContent;return c?.length===1?'Key'+c.toUpperCase():c==='Delete'?'Delete':undefined}
  input(word){
    const s=this.screens[this.screen];
    if(s?.input?.(word))return;
    if(word==='back'){this.cue('back');this.flow.back()}
  }
  // Called for every drawn frame, before the pilot reads the pad.
  poll(now){
    const pad=activePad();
    if(padBusy(pad)){
      if(this.device!=='pad'){this.#use('pad');this.#caps(pad.id)}
    }
    if(!this.menu){this.pad.block();return}
    if(this.app.dialog.open){this.pad.block();return}
    for(const word of this.pad.read(pad,now/1000))this.finder.open?this.#findWord(word):this.input(word);
  }
  #findWord(word){
    if(word==='back')this.finder.close();else if(word==='ok')this.finder.pick();
    else if(word==='up'||word==='down')this.finder.list.step(word==='up'?-1:1);
  }
  // Round caps carry the letters of the pad in use.
  #caps(id){
    if(this.padId===id)return;
    this.padId=id;
    for(const node of document.querySelectorAll('.keys [data-act]')){
      const cap=node.querySelector('.round');
      if(cap){const t=document.createElement('template');t.innerHTML=promptRow([{act:node.dataset.act,label:''}],id);cap.textContent=t.content.querySelector('.round').textContent}
    }
  }

  /* ---- screens ---- */
  #changed(to,from,params,way){
    if(from!==to){this.screens[from]?.leave?.();this.screens[from]?.root.classList.remove('on')}
    const keepRace=['race','pause','results','replay','settings','boats','loading'];
    if(!keepRace.includes(to))this.race=null;
    document.body.dataset.screen=to;this.prompts=null;
    this.workshopRoot.classList.toggle('on',to==='workshop');
    this.pad.block();
    const s=this.screens[to];
    if(s){s.root.classList.add('on');s.enter?.(way==='out'?{}:params)}
    else document.activeElement?.blur?.();
    this.app.switched(to,from);
  }
  ready(){if(this.screen==='boot')this.opening?.()}
  notify(text){this.app.notify(text)}
  shut(on){
    const n=document.getElementById('shutter');
    if(this.calm){n.className='';return}
    n.className=on?'shut':'open';
    if(!on)setTimeout(()=>{if(n.className==='open')n.className=''},260);
  }
  toEvents(){
    if(this.flow.has('race')||this.flow.has('workshop'))this.leave();
    this.flow.open('events',{free:false});
  }
  async workshop(panel,target){
    if(this.screen!=='workshop'){
      if(!this.flow.has('workshop'))await this.app.bench(this.flow.has('race'));
      this.flow.start('workshop');
    }
    if(panel)this.app.jump(panel,target);
  }

  /* ---- a run ---- */
  async begin({place,free=false,boat,laps=0,settings={},direct=false}){
    const course=place.course&&{...place.course,...(free?{laps:0,gates:[]}:laps?{laps}:{})};
    const event=free||!course?null:{...eventOf(course.id),...(direct?{start:'throttle'}:{})};
    const title=event?.name??(free?place.name:course?.title);
    this.flow.start({id:'loading',params:{title,place:place.place,course:place.course,boat}});
    const loading=this.screens.loading,best=event&&course.laps?bestRun(course.id,boat):null;
    const run=await this.app.begin({course,event,boat,settings,env:place.env,
      ghost:direct?'pace':this.prefs.get('ghost'),best,progress:(f,text)=>loading.progress(f,text)});
    if(!run){this.flow.start('title');this.app.stage();return}
    this.race={...run,event,place,free,boat,course:place.course,best,timed:!!run.trial?.course.laps,settings,laps};
    this.prefs.set('boat',boat);
    this.canTrim=this.app.drives.items.some(d=>/stern|mercury|arneson|jet/.test(d.type));
    this.hud.trims=this.canTrim;
    this.#line();
    this.hud.setup({boat:this.app.boat,trial:run.trial,course:place.course,drives:this.app.drives,input:this.app.pilot.input,tour:this.race.tour});
    // The first frames compile and upload. They are drawn behind the chart.
    this.warm=3;
    if(!direct)await new Promise(done=>{this.warmed=done});
    this.flow.start('race');
    if(this.prefs.get('hints')==='on'&&!direct){this.hud.keys(true,this.device,!!this.app.boat.hydroplane);this.hintUntil=9}
  }
  // Everything that begins again with a restart.
  #line(){
    const {race,app}=this,{trial,event}=race;
    race.watch=new RunWatch({draft:app.boat.designDraft,bestLap:race.best&&race.best.lap});
    race.done=0;race.record=race.lapRecord=false;
    race.start=event&&race.timed?new StartSequence({...event,...app.place(event)},trial):null;
    race.tour=!race.timed&&hasTour({...race.course,laps:0})?new Tour(race.course.chart):null;
    this.hud.tour=race.tour;this.trimmer.reset();
    this.hud.clear();this.time=0;this.hintUntil=0;
  }
  restart(){
    if(!this.race)return;
    const r=this.race;
    if(r.record)r.best=bestRun(r.course.id,r.boat);
    this.app.again(r.best&&this.prefs.get('ghost')==='best'?r.best:null);
    this.#line();
    this.hud.trial=r.trial;
    if(this.screen!=='race')this.flow.start('race');
  }
  resume(){this.flow.back()}
  changeBoat(){
    const r=this.race;
    if(!r){this.app.stage();this.flow.start('title');this.flow.open('boats');return}
    this.app.leave();this.app.stage();
    this.flow.start('title');
    if(r.free)this.flow.open('events',{free:true});else this.flow.open('events',{free:false});
    this.flow.open('boats',{fleet:r.free?null:r.course?.fleet,boat:r.boat});
  }
  leave(){this.app.leave();this.app.stage();this.flow.start('title')}

  // Before the hull moves: the start and the driving help work the levers.
  before(dt,body,input){
    const seq=this.race?.start,{prefs}=this,speed=Math.hypot(body.v.x,body.v.z);
    if(seq&&!seq.done){
      const g=this.race.trial.course.gates[0],ahead=-((body.pos.x-g.x)*g.dx+(body.pos.z-g.z)*g.dz);
      for(const c of seq.step(dt,ahead))this.cue(c);
      if(!seq.free)input.throttle=seq.kind==='line'?governor(speed,seq.speed):0;
      this.hud.start(seq);
      if(seq.done)this.hud.say({kind:'go',rank:3,text:seq.kind==='line'?'Clock runs':'Go'},this.time);
    }
    if(this.screen!=='race')return;
    if(body.foils&&prefs.get('noseGuard')==='on'){
      const f=body.q,pitch=Math.asin(Math.max(-1,Math.min(1,2*(f.w*f.x-f.y*f.z))))*57.2958;
      const rate=this.pitch===undefined?0:(pitch-this.pitch)/dt;
      this.pitch=pitch;
      body.foils.angle=guardedFlap(input.flap,pitch,rate);
    }
    if(prefs.get('autoTrim')==='on'&&this.canTrim)this.trimmer.step(input,speed*1.94384,boatOf(this.race?.boat)?.top??50,dt);
  }
  // After the hull moved: watch the run.
  after(dt,body){
    const r=this.race;
    this.time+=dt;
    if(!r||this.screen!=='race')return;
    const s=body.stats,f=body.q,{trial}=r;
    const heading=Math.atan2(-2*(f.x*f.z+f.w*f.y),1-2*(f.x*f.x+f.y*f.y))*57.2958;
    for(const call of r.watch.step(dt,{x:body.pos.x,z:body.pos.z,heading,speed:Math.hypot(body.v.x,body.v.z)*1.94384,
      wetted:s.wetted??0,up:body.neck?.loads?.pilot_up_g??1,clearance:s.clearance??null},r.timed?trial:null)){
      this.hud.say(call,this.time);
      if(call.kind!=='air')this.cue(call.kind);
      if(call.kind==='record')r.lapRecord=true;
    }
    const place=r.tour?.step(body.pos.x,body.pos.z);
    if(place)this.hud.caption(place,this.time);
    if(!trial.result)return;
    r.done+=dt;
    if(r.done===dt)this.#finish(r,trial);
    if(r.done>(trial.result==='Finished'?2.2:1.6)){
      if(r.timed)this.flow.open('results');
      else{this.restart();this.notify('Back at the start')}
    }
  }
  #finish(r,trial){
    if(trial.result!=='Finished'){this.hud.say({kind:'missed',rank:6,text:trial.result},this.time);this.cue('missed');return}
    if(r.watch.facts.fastest<(r.best?.lap??Infinity))r.lapRecord=true;
    if(!r.best||trial.total<r.best.total){
      r.record=true;
      // A run with another number of laps would be no fair ghost.
      if(!r.laps)saveRun(r.course.id,r.boat,trial,r.watch);
    }
  }
  // Every drawn frame, after the camera is set.
  drawn(camera,body,now,helm){
    if(this.warm&&!--this.warm)this.warmed?.();
    if(this.screen!=='race')return;
    if(this.hud.helm!==helm)this.hud.plan(helm);
    this.hud.frame(camera,body,now);
  }
  // Ten to twenty times a second.
  tick(r){
    if(this.screen==='race'){
      this.hud.tick(r,{drives:this.app.drives,input:this.app.pilot.input,env:this.app.env});
      this.hud.hush(this.time);
      if(this.hintUntil&&this.time>this.hintUntil){this.hintUntil=0;this.hud.keys(false)}
    }
    this.screens[this.screen]?.tick?.(r);
  }
}
