import {raceCamera} from './race-cameras.js';
import {canard} from './foils.js';
import {actions,command,held,isControl} from './ui/keymap.js';
import {wrap,ease,randoms} from './camera/motion.js';
import {Track} from './camera/track.js';
import {Surroundings} from './camera/surroundings.js';
import {chase} from './camera/chase.js';
import {helm} from './camera/helm.js';
import {onboard} from './camera/onboard.js';
import {trackside,choosePlace} from './camera/trackside.js';
import {drone} from './camera/drone.js';
import {stage} from './camera/stage.js';
import {Director} from './camera/director.js';
import {forecast} from './camera/route.js';
import {helmsman} from './camera/helmsman.js';
import {rigOf} from './camera/rigs.js';
import {steer,dead} from './camera/steering.js';
import {Vector3, Quaternion, MathUtils} from 'three';
const {clamp,lerp,degToRad}=MathUtils;

export const views=['Orbit camera','Chase camera','Fixed follow','Helm view','Starboard view','Overhead','Flyby','Underwater','Bow view','Stern view','Eye-level flyby','Helicopter',
  'Far chase','Onboard','Trackside','Drone','Television'];
const television=16;
const padCommands=actions.filter(a=>!a.hold&&typeof a.pad==='number');
// The views one drives with, in the order of the camera key.
const driving=[1,12,3,13,11,television];
export class Pilot{
  constructor(canvas,action,modal){
    this.action=action; this.modal=modal; this.keys=new Set(); this.padButtons=[];this.mode=0;
    this.input={throttle:0,steer:0,lateral:0,bucket:0,trim:0};
    this.clear();this.view(0);
    window.addEventListener('keydown',e=>{
      if(modal.open||e.altKey||e.ctrlKey||e.metaKey)return;
      if(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)){
        if(e.code==='Escape')e.target.blur();
        if(!['range','checkbox','select-one'].includes(e.target.type)||e.code.startsWith('Arrow')||e.code==='Space')return;
      }
      const name=command(e.code);
      if(name||isControl(e.code)){
        e.preventDefault();this.keys.add(e.code);
        if(!e.repeat&&name)action(name);
      }
    });
    window.addEventListener('keyup',e=>this.keys.delete(e.code));
    window.addEventListener('blur',()=>this.idle());
    const points=new Map();let pinch=0;
    canvas.oncontextmenu=e=>{if(this.mode===7)e.preventDefault()};
    const dist=()=>{const [a,b]=points.values();return a&&b?Math.hypot(a.x-b.x,a.y-b.y):0};
    canvas.onpointerdown=e=>{
      canvas.setPointerCapture(e.pointerId);
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});
      pinch=dist();document.activeElement?.blur();
    };
    canvas.onpointermove=e=>{
      const p=points.get(e.pointerId);if(!p)return;
      const dx=e.clientX-p.x,dy=e.clientY-p.y;
      p.x=e.clientX;p.y=e.clientY;
      if(points.size>1){
        const next=dist();if(pinch&&next)this.zoom(pinch/next);pinch=next;
        if(this.mode===7)this.pan(dx*.5,dy*.5,canvas.clientHeight);
      }
      else if(this.mode===7&&(e.buttons&2))this.pan(dx,dy,canvas.clientHeight);
      else this.orbit(-dx*.006,dy*.005);
    };
    canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>points.delete(e.pointerId);
    canvas.addEventListener('wheel',e=>{e.preventDefault();this.zoom(Math.exp(clamp(e.deltaY*.0011,-.38,.38)))},{passive:false});
    canvas.ondblclick=()=>this.view(this.mode);
    for(const button of document.querySelectorAll('[data-hold]')){
      const key=button.dataset.hold;
      button.onpointerdown=e=>{e.preventDefault();button.setPointerCapture(e.pointerId);this.keys.add(key);button.classList.add('active')};
      button.onpointerup=button.onlostpointercapture=button.onpointercancel=()=>{this.keys.delete(key);button.classList.remove('active')};
    }
    this.focus=new Vector3();this.forward=new Vector3();this.here=new Vector3();
  }
  idle(){this.launch=false;this.keys.clear();this.held=null;Object.assign(this.input,{throttle:0,lateral:0,steer:0})}
  setFlap(angle){
    this.flapTrim=this.input.flap=clamp(angle,-canard.limit,canard.limit);
  }
  clear(){this.idle();this.setFlap(0);this.input.trim=this.input.bucket=0;this.snap=true;this.shot=null}
  // The choice of a person. Television hands the choice to the director, who
  // then sets the mode to the camera on air. A replay stays a replay.
  view(mode){
    this.mount=mode===13&&this.mode===13&&!this.auto?(this.mount??0)+1:0;
    this.auto=mode===television;
    if(this.program!=='replay')this.program=this.auto?'television':'';
    this.director?.reset();
    this.enter(this.auto?15:mode);
  }
  enter(mode){
    this.mode=mode; this.yaw=mode===0?1.06:mode===4?Math.PI/2:mode===7?.98:mode===8?Math.PI-.52:mode===9?1.36:0;
    this.pitch=[.134,0,.273,0,.033,Math.PI/2-.0001,0,-.416,.24,.009][mode]??0;
    this.distance=1; this.returnAt=0; this.snap=true;this.offset=0;this.shot=null;
    this.panX=this.panY=this.panZ=0;
  }
  // What the camera button of the screen says.
  get title(){
    const name=views[this.mode];
    return this.program==='replay'?'Replay · '+name:this.program?views[television]+' · '+name:name;
  }
  // Next view of the short list. From anywhere else it starts at the front.
  get next(){return driving[(driving.indexOf(this.auto?television:this.mode)+1)%driving.length]}
  get chasing(){return this.mode===1||this.mode===12}
  // One of the held actions of the key table.
  down(id){return held(this.keys,id)}
  orbit(dx,dy){
    if(this.mode===3){this.yaw=clamp(this.yaw+dx,-2.6,2.6);this.pitch=clamp(this.pitch-dy,-.7,.8);return}
    if(this.mode===11){this.yaw=wrap(this.yaw+dx);this.pitch=clamp(this.pitch+dy,-.26,.89);return}
    if(this.mode===13||this.mode===14){this.yaw=clamp(this.yaw+dx*.5,-1.3,1.3);this.pitch=clamp(this.pitch+dy*.5,-.7,.7);return}
    if(this.mode===15){this.yaw=wrap(this.yaw+dx);this.pitch=clamp(this.pitch+dy,-.4,1.1);return}
    if(this.mode===8||this.mode===9){this.yaw=wrap(this.yaw+dx);this.pitch=clamp(this.pitch+dy,-.12,1.49);return}
    if(this.mode!==0&&!this.chasing&&this.mode!==7)return;
    this.yaw=wrap(this.yaw+dx);
    this.pitch=clamp(this.pitch+dy,this.chasing?-.3:-1.56,this.mode===7?.0:this.chasing?1.2:1.56);
    this.returnAt=performance.now()+1650;
  }
  zoom(k){this.distance=clamp(this.distance*k,.21,5)}
  pan(dx,dy,height){
    // Slide camera and target together in the visible plane, expressed
    // in hull lengths so a close inspection tracks the same part in a turn.
    const k=(this.frameSpan||this.distance)/Math.max(1,height);
    const c=Math.cos(this.yaw),s=Math.sin(this.yaw),u=dy*Math.sin(this.pitch);
    this.panX=clamp(this.panX-k*(dx*c+u*s),-.8,.8);
    this.panY=clamp(this.panY+k*dy*Math.cos(this.pitch),-1,.25);
    this.panZ=clamp(this.panZ+k*(dx*s-u*c),-.85,.85);
  }
  poll(dt){
    const a=this.input,value=id=>this.down(id);
    let pad=null;
    try{pad=Array.from(navigator.getGamepads?.()??[]).find(p=>p?.connected&&p.mapping==='standard')}catch{}
    this.connected=!!pad;
    const btn=i=>pad?.buttons[i]?.value||0;
    // Remember a button that is down while a menu reads the pad itself.
    const busy=this.menu||this.modal.open;
    for(const {id,pad:i} of padCommands){
      if(btn(i)>.5&&!this.padButtons[i]&&!busy)this.action(id);
      this.padButtons[i]=btn(i)>.5;
    }
    if(busy){this.stick=null;return}
    const axis=i=>dead(pad?.axes[i]||0);
    // The right stick turns the head and lets it come back. Around the boat it orbits.
    this.stick=this.mode===3?{x:-axis(2),y:-axis(3)}:null;
    if(!this.stick&&(axis(2)||axis(3)))this.orbit(-axis(2)*dt*2,axis(3)*dt*1.6);
    if(value('camUp')||value('camDown'))this.orbit(0,(value('camUp')-value('camDown'))*dt*.85);
    if(this.mode===7){
      const step=.37*this.distance*dt;
      this.panX=clamp(this.panX+step*(value('panRight')-value('panLeft')),-.8,.8);
      this.panZ=clamp(this.panZ+step*(value('panAft')-value('panFore')),-.85,.85);
    }
    this.zoom(Math.exp((btn(14)-btn(15)+value('zoomOut')-value('zoomIn'))*dt));
    if(this.program==='replay'||this.attract)return;
    const throttle=clamp(btn(7)-btn(6)+value('throttleUp')-value('throttleDown'),-1,1);
    if(this.launch&&(Math.abs(throttle)>.02||this.held===null)){this.launch=false;this.held=null}
    if(this.held!==null&&(throttle*this.held<0||(Math.abs(this.held)<.02&&throttle)))this.held=null;
    a.throttle=lerp(a.throttle,this.held??throttle,1-Math.exp(-dt*5.2));
    if(Math.abs(a.throttle)<.002)a.throttle=0;
    a.lateral=clamp(value('thrusterRight')-value('thrusterLeft')+btn(5)-btn(4),-1,1);
    if(this.hasFlap){
      // Keyboard, touch and the slider set a held neutral position.
      // Pulling the stick back adds nose-up authority, pushing lowers it.
      this.setFlap(value('flapCentre')?0:this.flapTrim+dt*21*(value('flapUp')-value('flapDown')));
      const y=-axis(1);
      a.flap=clamp(this.flapTrim-y*(canard.limit+Math.sign(y)*this.flapTrim),-canard.limit,canard.limit);
    }
    a.trim=clamp(a.trim+dt*9*(value('trimUp')-value('trimDown')+btn(12)-btn(13)),-15,25);
    a.steer=steer(a.steer,value('steerRight')-value('steerLeft'),axis(0),this.pace??0,dt);
  }
  // The boat drives itself while the game waits for a player.
  drive(dt,body,boat,trial){
    if(!this.attract)return;
    const a=this.input,want=helmsman(body,boat,trial);
    a.throttle+=(want.throttle-a.throttle)*ease(3,dt);
    a.steer+=clamp(want.steer-a.steer,-2.2*dt,2.2*dt);
  }
  // Television and replays: ask the director once per frame, look for good
  // places twice a second.
  direct(boat,sea){
    const {track,around,tape}=this,recorded=this.program==='replay'&&tape?(t,out)=>tape.where(t,out):null;
    this.path=forecast(track,around.course,recorded);
    if(track.cut)this.director.reset();
    if(track.cut||!(track.time-this.scouted<.5)||track.time<this.scouted){
      this.scouted=track.time;
      this.scout=choosePlace(track,around,boat,sea,{path:this.path,last:this.shot?.place,side:this.side??1,random:this.random});
    }
    const jump=recorded&&tape.next('jump',track.time);
    const shot=this.director.step({time:track.time,speed:track.speed,air:track.air,landed:track.landed,
      jumpIn:jump?jump-track.time:undefined,place:this.scout.score,heli:this.sources?.[11]?.quality,over:!!this.shot?.done});
    if(!shot)return;
    this.enter(shot.view);
    this.mount=shot.mount??0;this.side=shot.side;this.nextPlace=shot.kind==='trackside'?this.scout.place:null;
    this.sources?.[11]?.request?.(shot.wish??null);
  }
  // Quiet shots for the title, the boat list and the pause screen. They run on
  // the clock of the player. Returns true when the picture has jumped.
  aimStage(camera,dt,group,body,boat,sea,env){return stage(this,camera,dt,group,body,boat,sea,env)}
  flyby(camera,body,boat,aspect,sea,dt){
    const {focus,forward}=this,L=boat.length;
    const speed=Math.hypot(body.v.x,body.v.z);
    let shot=this.shot;
    const now=sea?.time??((shot?.last??0)+dt);
    if(this.snap||shot?.body!==body||now<shot.last)shot=null;
    const elapsed=shot?now-shot.last:0;
    if(shot&&elapsed>0){
      const p=shot.position,age=now-shot.start;
      shot.last=now;
      // A low-speed establishing dolly settles onto its mark when the boat
      // gets underway. A planted camera never translates, even in a turn.
      if(shot.plant&&speed>.03*L)shot.tripod=true;
      if(!shot.tripod){
        const along=body.v.dot(shot.course);
        const glide=.26*L*(1-MathUtils.smoothstep(speed,.03*L,.29*L));
        const track=shot.plant?0:Math.max(.26*Math.max(0,along),along-L);
        p.addScaledVector(shot.course,elapsed*(track-glide));
      }
      const dx=p.x-focus.x,dz=p.z-focus.z;
      const range=Math.hypot(dx,dz),ahead=dx*shot.course.x+dz*shot.course.z;
      const receding=ahead < -1.25*shot.lead||range>shot.reach;
      // A direct course into a tripod must cut to a new station before it
      // would clip the hull. Only travelling cameras can slide out of the way.
      if(range<(shot.tripod?1.03:.63)*L||(age>=12&&receding)||age>=28)shot.cut=true;
      else if(!shot.tripod){
        if(speed>.03*L){
          const vx=body.v.x/speed,vz=body.v.z/speed;
          const front=dx*vx+dz*vz,cross=dz*vx-dx*vz;
          if(front>0&&Math.abs(cross)<.89*shot.side){
            const near=1-MathUtils.smoothstep(front/shot.side,.35,1.8);
            const sign=Math.abs(cross)>.02*L?Math.sign(cross):shot.sign;
            const slide=(sign*.89*shot.side-cross)*(1-Math.exp(-elapsed*3.2*near));
            p.x-=vz*slide;p.z+=vx*slide;
          }
        }
        if(range>shot.reach){
          const k=(range-shot.reach)*(1-Math.exp(-elapsed*1.4))/range;
          p.x-=dx*k;p.z-=dz*k;
        }
      }
    }
    const newShot=!shot||shot.cut;
    if(newShot){
      // Low tripod, moving follow, elevated tripod on the opposite bank,
      // then a low tracking pass. Stationing follows actual travel in reverse.
      const index=shot?shot.index+1:0,slot=index%4;
      const plant=slot%2===0,tripod=plant&&speed>.03*L;
      const course=new Vector3();
      if(speed>.025*L)course.set(body.v.x,0,body.v.z).normalize();
      else if(Math.hypot(forward.x,forward.z)>1e-5)course.set(forward.x,0,forward.z).normalize();
      else course.set(0,0,-1);
      const sign=[1,-1,-1,1][slot];
      const width=Math.max([1.30,1.49,1.56,1.4][slot]*L,1.56*L/Math.max(.32,aspect),1.2*boat.beam,2.4*boat.height);
      // Make room for a high-speed pan by setting the tripod farther back,
      // then compensate with the lens. Time the crossing in seconds.
      const side=tripod?Math.max(width,1.17*speed):width;
      const lead=Math.max(1.34*side,2.95*L,5.75*(tripod?speed:Math.min(L,.74*speed)));
      const height=Math.max(.35,[.245,.36,.78,.14][slot]*L,
        plant?Math.max(1.2*(sea?.state?.wave??sea?.conditions?.wave??0),side*(slot===2?.46:.18)):0);
      const position=new Vector3(focus.x-sign*side*course.z,height,focus.z+sign*side*course.x);
      position.addScaledVector(course,lead);
      const reach=Math.hypot(1.26*lead,side)+.35*L;
      shot=this.shot={index,body,plant,tripod,position,course,side,sign,lead,height,width,reach,start:now,last:now,look:focus.clone(),water:{}};
    }
    const p=shot.position;
    if(!shot.tripod||newShot){
      const surface=sea?.sample(p.x,p.z,shot.water).h??0;
      const floor=Math.max(surface+clamp(.05*L,.15,1),(sea?.bedHeight?.(p.x,p.z)??-Infinity)+.55);
      p.y=Math.max(floor,shot.height+(p.y-shot.height)*Math.exp(-elapsed*2.6));
    }
    // Predict translation before damping out pitch, roll and heave. At
    // steady speed this pans through the pass with no lag or horizon roll.
    if(elapsed>0&&now>shot.start){
      const retain=Math.exp(-elapsed*7);
      shot.look.x=lerp(focus.x,shot.look.x+body.v.x*elapsed,retain);
      shot.look.z=lerp(focus.z,shot.look.z+body.v.z*elapsed,retain);
      shot.look.y=lerp(shot.look.y,focus.y,1-Math.exp(-elapsed*4.8));
    }
    camera.position.copy(p);camera.up.set(0,1,0);camera.lookAt(shot.look);
    // Widen at the beam. A closer pass after a turn also pulls out the
    // long lens without changing the tripod or the manual zoom setting.
    const range=Math.max(.001,p.distanceTo(shot.look));
    const ratio=shot.side/range;
    const half=clamp(Math.tan(degToRad(27))*ratio**.39,Math.tan(degToRad(15)),Math.tan(degToRad(29)));
    const lens=shot.width/Math.min(shot.side,range);
    return clamp(MathUtils.radToDeg(2*Math.atan(half*lens*this.distance)),2,98);
  }
  bow(camera,group,body,boat,theta,aspect,sea,dt){
    const {length:L,beam:B,height:H}=boat,{focus,here}=this;
    const bow=this.bowFrame??={center:new Vector3(),axis:new Vector3(),inv:new Quaternion(),sample:{}};
    // At speed the first wetted station can move several metres aft of
    // the stem. Track that station, damping jumps when spray leaves a wave.
    const z=body.stats?.forwardContactZ;
    const contact=Number.isFinite(z)?clamp(z,-.5*L,body.stats.contactLimit??0):-.41*L;
    const elapsed=Number.isFinite(sea?.time)?sea.time-bow.time:dt;
    bow.time=sea?.time;
    bow.z=this.snap||!Number.isFinite(elapsed)||elapsed<0?contact:lerp(bow.z,contact,1-Math.exp(-elapsed*6));
    const yaw=this.yaw+(this.down('lookBack')?Math.PI:0);
    focus.set(.13*B*Math.sin(yaw),boat.designDraft??H*.3,bow.z).applyQuaternion(body.q).add(group.position);
    const level=sea?.sample(focus.x,focus.z,bow.sample).h??0;
    focus.y=(Number.isFinite(z)?level:Math.max(level,focus.y))+.035*L;

    // Keep the eye outside at least one plane of the hull bounds. Project
    // the box onto upright axes so a raised water floor remains safe even
    // on a heeled vessel, at extreme zoom or while circling the bow.
    const {center,axis,inv}=bow;
    center.set(0,.5*H,0).applyQuaternion(body.q).add(group.position);
    inv.copy(body.q).invert();
    const clearance=Math.max(.08,.038*L);
    const exit=(x,y,z,rate)=>{
      if(Math.abs(rate)<1e-6)return Infinity;
      axis.set(x,y,z);
      const start=axis.dot(focus)-axis.dot(center);
      axis.applyQuaternion(inv);
      const extent=.5*(B*Math.abs(axis.x)+H*Math.abs(axis.y)+L*Math.abs(axis.z));
      return (extent+clearance-Math.sign(rate)*start)/Math.abs(rate);
    };
    const c=Math.cos(theta),s=Math.sin(theta),flat=Math.cos(this.pitch),up=Math.sin(this.pitch);
    const minimum=Math.min(exit(c,0,-s,Math.sin(yaw)*flat),exit(s,0,c,Math.cos(yaw)*flat),
      up>0?exit(0,1,0,up):Infinity);
    const range=Math.max(minimum,this.distance*Math.max(.56*L,1.92*B,2.25*H,2.5*B/Math.max(.35,aspect)));
    here.set(Math.sin(theta+yaw)*flat,up,Math.cos(theta+yaw)*flat).multiplyScalar(range).add(focus);
    here.y=Math.max(here.y,(sea?.sample(here.x,here.z,bow.sample).h??0)+clamp(.035*L,.10,.9));
    camera.position.copy(here);camera.up.set(0,1,0);camera.lookAt(focus);
  }
  // The shared record of the boat and of what stands around it.
  follow(dt,group,body,boat,sea){
    this.wall=(this.wall??0)+dt;
    this.track??=new Track();
    if(this.snap)this.track.body=null;
    this.track.update(this.clock??sea?.time??this.wall,group,body,boat);
    this.pace=this.track.speed/rigOf(boat).pace;
    const course=this.trial?.course;
    if(!this.around||this.around.course!==course||this.around.ground!==this.ground)this.around=new Surroundings(course,this.ground);
  }
  aim(camera,dt,group,body,boat,panelWidth,wakeMap,sea,env={}){
    this.random??=randoms(0x42a1);
    this.follow(dt,group,body,boat,sea);
    this.director??=new Director(()=>this.random());
    if(this.auto)this.direct(boat,sea);
    const {mode,forward,focus,here}=this,L=boat.length,source=this.sources?.[mode];
    forward.set(0,0,-1).applyQuaternion(body.q);
    const theta=Math.atan2(-forward.x,-forward.z);
    if(this.chasing&&performance.now()>this.returnAt){
      this.yaw*=Math.exp(-dt*2.7);this.pitch*=Math.exp(-dt*2.2);
    }
    // Keep the side camera on the same side of a pitching hydroplane.
    // The projected bow heading reverses twice during a blowover.
    const tracking=mode===4&&body.foils&&Math.hypot(body.v.x,body.v.z)>5;
    const bearing=this.yaw+(tracking?Math.atan2(-body.v.x,-body.v.z):theta);
    let fov=mode===4||mode===5?25:mode===7?44:38;
    this.offset=panelWidth*.50+(camera.viewportWidth<630&&!panelWidth?20:0);
    const available=Math.max(.4,1-(mode===11?2*this.offset:panelWidth)/camera.viewportWidth);
    const aspect=camera.aspect*available;
    // At the original running trim the first trough sat below the bottom
    // of the Chase and Fixed follow frames. Pull back and aim aft as the
    // vessel gains headway. Leave the lens and manual orbit angles intact.
    const fn=mode<3?(body.v.x*forward.x+body.v.z*forward.z)/Math.sqrt(9.80665*L):0;
    const frame=MathUtils.smoothstep(fn,.065,.41)
      *MathUtils.smoothstep(this.pitch,-.03,.16)*(1-MathUtils.smoothstep(this.pitch,.54,1.15))
      *MathUtils.smoothstep(this.distance,.35,.92);
    const horizontal=mode===4?1.8:mode===0?lerp(1.25,1.32,frame):mode===5?1.51:mode===7?1.16:lerp(.92,.85,frame);
    const scale=mode===4?1.58:mode===5?3.05:mode===0?lerp(1.15,1.48,frame):lerp(1.1,1.65,frame);
    const range=L*this.distance*Math.max(scale,horizontal/Math.max(.24,aspect*.61));
    const focusY=mode===0?lerp(.13,.73,MathUtils.smoothstep(this.pitch,-.32,.19)):mode===4?.46:mode===7?.14:.76;
    const focusZ=mode===0?.103:mode===7?.23*Math.cos(this.yaw)*MathUtils.smoothstep(this.distance,.35,1.):mode===4||mode===5?0:-.05;
    const aft=mode===0?lerp(.158,.238,MathUtils.smoothstep(aspect,.6,1.18)):.275;
    // When orbiting the three-point hull from ahead, centre the canard
    // and sponsons. The running wake is behind them from this viewpoint.
    const bowView=mode===0&&boat.hydroplane?MathUtils.smoothstep(-Math.cos(this.yaw),-.15,.6):0;
    const targetZ=lerp(lerp(focusZ,aft,frame),-.058,bowView);
    focus.set(0,boat.height*lerp(lerp(focusY,mode===0?.47:.4,frame),.26,bowView),L*targetZ);
    if(mode===7){
      this.frameSpan=2*range/L*Math.tan(degToRad(fov*.5));
      focus.x+=L*this.panX;focus.y+=L*this.panY;focus.z+=L*this.panZ;
    }
    focus.applyQuaternion(body.q).add(group.position);
    // At a wide X-ray scale, leave room for the radiated wake astern.
    if(mode===5&&wakeMap)focus.addScaledVector(forward,-.76*L*clamp((this.distance-1)/1.6,0,1));
    for(const s of Object.values(this.sources??{}))s?.update(this.track.dt,{group,body,boat,track:this.track,around:this.around,
      trial:this.trial,course:this.trial?.course,sea,env,aspect,pilot:this,onAir:s===source,cut:this.track.cut});
    if(source){
      // A camera that flies by itself. See src/helicopter.
      camera.position.copy(source.position);camera.quaternion.copy(source.quaternion);
      fov=source.fov;this.shot=source.shot;
    }else if(mode===6){
      fov=this.flyby(camera,body,boat,aspect,sea,dt);
    }else if(mode===10||mode===11){
      fov=raceCamera(this,camera,group,body,boat,aspect,sea,dt);
    }else if(mode===9){
      // Frame the transom and the first hull length of the jet trajectory.
      // Keep the eye low enough to silhouette the jet against the sky,
      // independently of running trim.
      fov=40;
      focus.set(0,0,.81*L).applyQuaternion(body.q).add(group.position);
      const surface=sea?.sample(focus.x,focus.z,this.sternSample??={}).h??0;
      focus.y=surface+.084*L;
      const arm=L*this.distance*Math.max(1.98,3.04/aspect);
      const flat=Math.cos(this.pitch)*arm;
      here.set(Math.sin(bearing)*flat,Math.sin(this.pitch)*arm,Math.cos(bearing)*flat).add(focus);
      const water=sea?.sample(here.x,here.z,this.sternSample??={}).h??0;
      here.y=Math.max(here.y,water+clamp(.035*L,.10,.9));
      camera.position.copy(here);camera.up.set(0,1,0);camera.lookAt(focus);
    }else if(mode===8){
      fov=40;
      this.bow(camera,group,body,boat,theta,aspect,sea,dt);
    }else if(mode===3){
      fov=helm(this,camera,group,body,boat,env,dt);
    }else if(this.chasing){
      fov=chase(this,camera,group,body,boat,aspect,sea,env,mode===12);
    }else if(mode===13){
      fov=onboard(this,camera,group,body,boat,env);
    }else if(mode===14){
      fov=trackside(this,camera,group,body,boat,aspect,sea,env);
    }else if(mode===15){
      fov=drone(this,camera,group,body,boat,aspect,sea,env);
    }else{
      const look=this.down('lookBack')?bearing+Math.PI:bearing;
      const el=this.pitch+frame*(mode===0?.09:.027);
      here.set(Math.sin(look)*Math.cos(el),Math.sin(el),Math.cos(look)*Math.cos(el)).multiplyScalar(range).add(focus);
      if(mode===7){
        const water=sea?.sample(here.x,here.z,this.diveSample??={}).h??0;
        here.y=Math.min(water-Math.max(.09,L*.016),here.y);
      }else if(mode!==0)here.y=Math.max(Math.min(.20,L*.025),here.y);
      // A low orbit can put the eye over the beach, even at positive Y.
      if(sea?.bedHeight){
        const bed=sea.bedHeight(here.x,here.z);
        const floor=bed+(bed>-.2?.48:clamp(-bed*.33,.22,1.3));
        if(here.y<floor)here.y=floor;
      }
      camera.position.copy(here);camera.up.set(0,1,0);camera.lookAt(focus);
    }
    // Views without a shot of their own still have to tell where a cut was.
    this.shot??={view:mode};
    camera.fov=fov;camera.near=source?.near??Math.max(.006,Math.min(.10,L*.003));
    const w=camera.viewportWidth,h=camera.viewportHeight;
    camera.setViewOffset(w,h,-this.offset,-(mode===0?.024:0)*h,w,h);
    camera.updateProjectionMatrix();camera.updateMatrixWorld();this.snap=false;
  }
}
