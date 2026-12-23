// The race plates. Built once, then only words, attributes and transforms
// change, and only when their value does.
import {driveMix} from '../sound.js';
import {el,setText,setAttr,setMove,remPx} from './dom.js';
import {chartModel,sheet,paintChart,fitCanvas} from './chart-art.js';
import {MarkBracket} from './mark.js';
import {silhouettes} from './silhouettes.js';
import {boatOf} from './boats.js';
import {clockTime,gapTime,speedIn,speedUnit,signed,range,ordinal} from './units.js';
import {keysOf,keyName} from './keymap.js';

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
// One form for every lever: a slot, a rod and a mark at rest.
const slot=(x,y,h,rest,name)=>`<rect x="${x-6}" y="${y}" width="12" height="${h}" fill="var(--track)"/><path d="M${x-15} ${rest}h7M${x+8} ${rest}h7" stroke="var(--gel3)" stroke-width="2"/><rect data-is="${name}" x="${x-13}" y="-5" width="26" height="10" rx="1" fill="var(--gel)"/>`;
const pick=root=>Object.fromEntries([...root.querySelectorAll('[data-is]')].map(n=>[n.dataset.is,n]));

// Speed, revolutions and throttle. Also the sample plate of the settings.
export class DrivePlate{
  constructor(svg){
    this.svg=svg;
    svg.setAttribute('viewBox','0 0 300 160');
  }
  setup(max,engines){
    this.max=max;this.engines=engines;
    const X=v=>18+v/max*230,step=max>12000?5000:max>7000?2000:1000;
    let s='';
    for(let v=0;v<=max;v+=step/2)s+=`<path d="M${X(v).toFixed(1)} ${v%step?35:30}V41" stroke="var(--gel3)" stroke-width="2"/>`;
    for(let v=0;v<=max;v+=step)s+=`<text class="t" x="${X(v).toFixed(1)}" y="24" text-anchor="${v?'middle':'start'}">${v/1000}</text>`;
    const tall=engines>1?6:14;
    for(let i=0;i<engines;i++){
      const y=44+8*i;
      s+=`<rect x="18" y="${y}" width="230" height="${tall}" fill="var(--track)"/><rect x="${X(max*.95)}" y="${y}" width="${230*.05}" height="${tall}" fill="var(--caution)" opacity=".55"/>
        <g transform="translate(18 0)"><rect data-is="rev${i}" y="${y}" width="230" height="${tall}" fill="var(--gel)"/></g>`;
    }
    this.svg.innerHTML=s+`<text class="t" x="286" y="24" text-anchor="end">rpm</text><text class="speed" data-is="speed" x="232" y="146" text-anchor="end">0</text><text class="v" data-is="unit" x="242" y="146">kn</text>`+slot(32,76,72,124,'throttle');
    this.at=pick(this.svg);
  }
  show({speed,unit,rpm,throttle}){
    const {at,max}=this;
    setText(at.speed,String(Math.round(speedIn(Math.max(0,speed),unit))));setText(at.unit,speedUnit(unit));
    for(let i=0;i<this.engines;i++){
      const f=clamp((rpm[i]??rpm[0]??0)/max,0,1);
      setAttr(at['rev'+i],'transform',`scale(${f.toFixed(3)} 1)`);
      setAttr(at['rev'+i],'fill',f>.95?'var(--caution)':'var(--gel)');
    }
    setAttr(at.throttle,'transform',`translate(0 ${(76+48*(1-clamp(throttle,-.5,1))).toFixed(1)})`);
  }
}

// The hull in its real attitude on its real waterline, wetted length and trim.
class RidePlate{
  constructor(svg){this.svg=svg}
  setup(boat,id,flap){
    const shape=silhouettes[id]??{aft:-boat.length/2,bow:boat.length/2,path:`M${-boat.length/2} ${-boat.height*.6}H${boat.length/2}L${boat.length*.3} 0H${-boat.length/2}Z`};
    const k=this.k=186/(shape.bow-shape.aft);
    Object.assign(this,{L:boat.length,x:14-shape.aft*k,x0:14+(-boat.length/2-shape.aft)*k});
    const hull=name=>`<g data-is="${name}"><path fill-rule="evenodd" transform="scale(${k})" d="${shape.path}"/></g>`,W=94;
    this.svg.setAttribute('viewBox',`0 0 ${flap?388:300} 160`);
    this.svg.innerHTML=`<defs><clipPath id="air"><rect width="212" height="${W-1}"/></clipPath><clipPath id="wat"><rect y="${W+1}" width="212" height="66"/></clipPath></defs>
      <rect y="${W}" width="212" height="${160-W}" fill="#1B2D33"/><g fill="var(--gel)" clip-path="url(#air)">${hull('dry')}</g><g fill="var(--buoy)" clip-path="url(#wat)">${hull('wet')}</g><path d="M0 ${W}H212" stroke="var(--gel3)" stroke-width="2"/>
      <text class="t" x="14" y="31">Pitch</text><text class="v" data-is="pitch" x="198" y="32" text-anchor="end"></text>
      <path data-is="span" stroke="var(--buoy)" stroke-width="3" fill="none"/><text class="t" data-is="word" x="14" y="148">Wet</text><text class="v" data-is="length" x="198" y="149" text-anchor="end"></text>
      <path d="M212 0V160" stroke="var(--track)" stroke-width="2"/><text class="t" x="256" y="31" text-anchor="middle">Trim</text>${slot(256,44,76,82,'lever')}<text class="v" data-is="trim" x="259" y="149" text-anchor="middle"></text>
      ${flap?`<path d="M300 0V160" stroke="var(--track)" stroke-width="2"/><text class="t" x="344" y="31" text-anchor="middle">Flap</text><rect x="338" y="44" width="12" height="25" fill="var(--caution)" opacity=".6"/>${slot(344,44,76,82,'flap')}<text class="v" data-is="angle" x="347" y="149" text-anchor="middle"></text>`:''}`;
    this.at=pick(this.svg);
  }
  show(r){
    const {at,k,x,x0,L}=this,pitch=clamp(r.pitch_deg,-60,60);
    const move=`translate(${x.toFixed(1)} ${(94+clamp(r.draft_m,0,2)*k).toFixed(1)}) rotate(${(-pitch).toFixed(1)})`;
    setAttr(at.dry,'transform',move);setAttr(at.wet,'transform',move);
    setText(at.pitch,(Math.abs(pitch)<.05?'0.0':signed(pitch,1).replace('+',''))+'°');
    // A foil or a tunnel boat may touch with its last inches only.
    const wet=r.wetted_m2>.02?clamp(L-Math.max(0,r.entry_from_bow_m??0),0,L):0;
    setText(at.word,wet?'Wet':'In the air');setText(at.length,wet?wet.toFixed(1)+' m':'');
    setAttr(at.span,'d',wet?`M${x0.toFixed(1)} 114V124M${x0.toFixed(1)} 119H${(x0+wet*k).toFixed(1)}M${(x0+wet*k).toFixed(1)} 114V124`:'');
    const lever=v=>`translate(0 ${v.toFixed(1)})`,degrees=v=>signed(v)+'°';
    setAttr(at.lever,'transform',lever(82-clamp(r.trim_offset_deg,-15,25)*1.52));setText(at.trim,degrees(r.trim_offset_deg));
    if(at.flap){setAttr(at.flap,'transform',lever(82-r.flap_deg*2.53));setText(at.angle,degrees(r.flap_deg))}
  }
}

const hold=2.4;
export class Hud{
  constructor(root,prefs){
    this.root=root;this.prefs=prefs;
    root.innerHTML=`
      <div class="hud" id="h-race"><div class="top"><span data-is="lap"></span><span class="label" data-is="place"></span></div><div class="num clock" data-is="clock"></div>
        <div class="gap" data-is="gapRow"><span data-is="who">Ghost</span><span class="gapbar"><i data-is="bar"></i></span><span class="num" data-is="gap"></span></div><div class="fine" data-is="fine" hidden></div></div>
      <div class="hud" id="h-chart"><div class="map"><canvas></canvas><i data-is="next"><span class="dot next" style="display:block"></span></i><i data-is="ghost"><span class="dot" style="display:block"></span></i>
        <i class="own" data-is="own"><svg viewBox="0 0 26 32"><path d="M13 2L24 29L13 23L2 29Z" fill="#F4F2EB" stroke="#101312" stroke-width="3"/></svg></i></div><p><span data-is="mark"></span><span data-is="far"></span></p></div>
      <div class="hud" id="h-ride"><svg></svg></div><div class="hud" id="h-drive"><svg></svg></div>
      <div class="hud plain" id="h-line"><span data-is="lineLap"></span><span class="num" data-is="lineClock"></span><span class="num ghost" data-is="lineGap"></span></div>
      <div class="hud" id="h-read"><span data-is="readSpeed"><span class="num" data-is="knots2"></span><span data-is="unit2"></span></span><span data-is="readTrim">Trim <span class="num" data-is="trim2"></span></span></div>
      <div id="lamps" hidden></div><div id="wait" hidden><b></b><span></span></div>
      <div id="say" role="status"><span></span><em></em></div><div class="hud" id="keysHint" hidden></div>
      <div id="title-card" class="hud" role="status"><b></b><span></span></div>`;
    this.at=pick(root);
    const get=id=>root.querySelector('#'+id);
    this.plates={race:get('h-race'),chart:get('h-chart'),ride:get('h-ride'),drive:get('h-drive'),line:get('h-line'),read:get('h-read')};
    this.canvas=root.querySelector('canvas');this.map=root.querySelector('.map');
    this.ride=new RidePlate(this.plates.ride.firstChild);this.drive=new DrivePlate(this.plates.drive.firstChild);
    this.mark=new MarkBracket(root);
    this.lamps=get('lamps');this.wait=get('wait');this.said=get('say');this.hint=get('keysHint');this.card=get('title-card');
    this.queue=null;
    this.resize();
  }
  setup({boat,trial,course,drives,input,tour=null}){
    this.boat=boat;this.trial=trial;this.course=course;this.tour=tour;
    const id=boat.fleetId??'aster';
    this.facts=boatOf(id)??{dash:{},unit:'kn'};
    const motors=this.#motors(drives,input);
    this.drive.setup(Math.max(1000,Math.ceil((motors[0]?.max??6000)/500)*500),Math.min(2,Math.max(1,motors.length)));
    const flap=!!boat.hydroplane;
    this.root.classList.toggle('flapped',flap);
    this.ride.setup(boat,id,flap);
    this.model=course?chartModel(course):null;
    this.clear();this.resize();this.plan();
  }
  clear(){
    this.queue=null;this.cardUntil=0;this.said.classList.remove('on');this.card.classList.remove('on');this.lamps.hidden=this.wait.hidden=this.hint.hidden=true;this.mark.hide();
  }
  #motors(drives,input){
    return drives.items.filter(d=>d.enabled&&d.type!=='ducktail'&&d.type!=='electric').map((d,i)=>{
      const at=drives.items.indexOf(d),m=Object.values(driveMix({items:[d],telemetry:[drives.telemetry[at]]},input,this.boat))[0];
      return {rpm:m?.rpm??0,max:m?.profile.max??6000};
    });
  }
  // Which plates this view gets. Asked again when the view or a wish changes.
  plan(helm=this.helm){
    this.helm=helm;
    const want=this.prefs.get(helm?'helm':'chase'),race=want==='race',dash=this.facts?.dash??{},p=this.plates;
    const timed=!!this.trial?.course.laps;
    // A cruise wants the view: only speed and the chart.
    p.race.hidden=!race||!timed;p.chart.hidden=!race||!this.model;p.drive.hidden=!race;p.ride.hidden=!race||(!!this.course&&!this.course.laps);
    p.line.hidden=want!=='lacks'||!timed;
    this.at.readSpeed.hidden=!!dash.speed;this.at.readTrim.hidden=!!dash.trim||!this.boat||!this.canTrim();
    p.read.hidden=want!=='lacks'||(this.at.readSpeed.hidden&&this.at.readTrim.hidden);
    this.guided=want!=='none'&&this.prefs.get('guide')==='next';
    if(!this.guided)this.mark.hide();
  }
  canTrim(){return this.trims??true}
  resize(){
    this.u=remPx();
    if(this.model)this.#paint();
  }
  #paint(){
    const box=this.map.getBoundingClientRect();
    if(!box.width)return;
    const turning=this.prefs.get('chart')==='course';
    // Course up needs a sheet that is larger than its window.
    const w=turning?box.width*3.2:box.width,h=turning?box.width*3.2:box.height,fit=fitCanvas(this.canvas,w,h);
    if(!fit)return;
    this.canvas.style.width=w+'px';this.canvas.style.height=h+'px';
    const ratio=fit.w/w,view=sheet(this.model,fit.w,fit.h,{margin:turning?.12:.1});
    paintChart(fit.ctx,this.model,view,{look:'night',u:this.u*ratio,numbers:false,names:false,scale:false});
    this.view={turning,w:box.width,h:box.height,x:v=>view.x(v)/ratio,y:v=>view.y(v)/ratio};
  }
  // Every drawn frame.
  frame(camera,body,now){
    if(this.guided)this.mark.update(camera,this.trial,body,this.u,now);
  }
  // Ten to twenty times a second.
  tick(r,{drives,input,env}){
    const {at,trial,plates:p}=this,wish=this.prefs.get('speed'),unit=wish==='boat'?this.facts.unit:wish;
    if(!p.drive.hidden)this.drive.show({speed:r.speed_kn,unit,rpm:this.#motors(drives,input).map(m=>m.rpm),throttle:input.throttle});
    if(!p.ride.hidden)this.ride.show(r);
    if(!p.read.hidden){
      setText(at.knots2,String(Math.round(speedIn(r.speed_kn,unit))));setText(at.unit2,speedUnit(unit));
      setText(at.trim2,signed(r.trim_offset_deg)+'°');
    }
    if(!trial)return;
    if(!p.race.hidden)this.#race(trial);
    if(!p.line.hidden){
      setText(at.lineLap,this.lapWord(trial));setText(at.lineClock,clockTime(trial.time));
      setText(at.lineGap,trial.delta===null?'':gapTime(trial.delta));
    }
    if(!p.chart.hidden)this.#chart(trial,r);
  }
  lapWord(trial){return 'Lap '+Math.min(trial.course.laps,trial.splits.length+1)+'/'+trial.course.laps}
  #race(trial){
    const {at}=this,pace=!!trial.pace;
    setText(at.lap,this.lapWord(trial));setText(at.clock,clockTime(trial.time));
    setText(at.place,pace&&trial.delta!==null?ordinal(trial.delta<=0?1:2)+' of 2':'');
    if(at.gapRow.hidden!==!pace)at.gapRow.hidden=!pace;
    if(pace){
      setText(at.gap,trial.delta===null?'0.00':gapTime(trial.delta));
      setMove(at.bar,`scaleX(${clamp((trial.delta??0)/2,-1,1).toFixed(2)})`);
    }
    const fine=trial.penalty?'+'+trial.penalty+' s penalty':'';
    if(at.fine.hidden!==!fine)at.fine.hidden=!fine;
    if(fine)setText(at.fine,fine);
  }
  #chart(trial,r){
    const v=this.view,{at}=this;
    if(!v)return;
    const X=v.x(r.east_m),Y=v.y(-r.north_m),g=trial.target;
    let put=(x,z)=>`translate(${v.x(x).toFixed(1)}px,${v.y(z).toFixed(1)}px)`,own=`translate(${clamp(X,8,v.w-8).toFixed(1)}px,${clamp(Y,8,v.h-8).toFixed(1)}px) rotate(${r.heading_deg.toFixed(0)}deg)`;
    if(v.turning){
      // The boat stays put, the sheet turns under it.
      const cx=v.w/2,cy=v.h*.68,a=-r.heading_deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
      const turn=(x,y)=>[cx+c*(x-X)-s*(y-Y),cy+s*(x-X)+c*(y-Y)];
      const [ox,oy]=turn(0,0);
      setMove(this.canvas,`translate(${ox.toFixed(1)}px,${oy.toFixed(1)}px) rotate(${(-r.heading_deg).toFixed(1)}deg)`);
      put=(x,z)=>{const [px,py]=turn(v.x(x),v.y(z));return `translate(${clamp(px,9,v.w-9).toFixed(1)}px,${clamp(py,9,v.h-9).toFixed(1)}px)`};
      own=`translate(${cx}px,${cy}px)`;
    }else setMove(this.canvas,'none');
    setMove(at.own,own);
    const ghost=trial.pace&&trial.time<trial.pace.finish?trial.pace.position:null;
    if(at.ghost.hidden!==!ghost)at.ghost.hidden=!ghost;
    if(ghost)setMove(at.ghost,put(ghost.x,ghost.z));
    if(at.next.hidden!==!g)at.next.hidden=!g;
    if(g){
      setMove(at.next,put(g.x,g.z));
      setText(at.mark,trial.next?'Mark '+trial.next:'Line');setText(at.far,range(Math.hypot(g.x-r.east_m,g.z+r.north_m)));
    }else if(this.tour?.next){setText(at.mark,'Next: '+this.tour.next.name);setText(at.far,range(this.tour.far))
    }else{setText(at.mark,'Heading');setText(at.far,String(Math.round(r.heading_deg)%360).padStart(3,'0')+'°')}
  }
  // One call at a time. A more important one takes the place at once.
  say(call,time){
    if(!call.text)return;
    if(this.queue&&time<this.queue.until&&this.queue.rank>call.rank)return;
    this.queue={rank:call.rank,until:time+(call.rank>3?3.2:hold)};
    const [text,note]=this.said.children;
    text.textContent=call.text;note.textContent=call.note??'';
    this.said.dataset.kind=call.kind;this.said.classList.add('on');
  }
  // The name of a place, like a title in a film.
  caption(place,time){
    const [name,note]=this.card.children;
    name.textContent=place.name;note.textContent=place.note;
    this.card.classList.add('on');this.cardUntil=time+6;
  }
  hush(time){
    if(this.cardUntil&&time>=this.cardUntil){this.cardUntil=0;this.card.classList.remove('on')}
    if(!this.queue||time<this.queue.until)return;
    this.queue=null;this.said.classList.remove('on');
  }
  start(seq){
    const lit=seq&&!seq.done&&seq.kind==='lights';
    if(this.lamps.hidden!==!lit)this.lamps.hidden=!lit;
    if(lit){
      if(this.lamps.childElementCount!==seq.count)this.lamps.innerHTML='<i></i>'.repeat(seq.count);
      [...this.lamps.children].forEach((n,i)=>n.classList.toggle('lit',i<seq.lamps));
    }
    const words=seq&&!seq.done&&seq.text;
    if(this.wait.hidden!==!words)this.wait.hidden=!words;
    if(!words)return;
    const [big,small]=this.wait.children;
    setText(big,seq.kind==='clock'?Math.max(0,Math.ceil(-seq.trial.time))+'  '+seq.text:seq.text);setText(small,seq.note);
    this.wait.classList.toggle('go',seq.tone==='go');
  }
  keys(show,device,flap){
    this.hint.hidden=!show;
    if(!show)return;
    const cap=id=>`<span class="cap">${keyName(keysOf(id)[0]??'')}</span>`;
    const rows=device==='pad'?[['RT','Throttle'],['Left stick','Steer'],['D-pad ↑ ↓','Trim'],['Y','View']].map(([k,t])=>`<span><span class="cap">${k}</span>${t}</span>`):
      [[['throttleUp','throttleDown'],'Throttle'],[['steerLeft','steerRight'],'Steer'],[['trimDown','trimUp'],'Trim'],...(flap?[[['flapDown','flapUp'],'Flap']]:[]),[['camera'],'View'],[['escape'],'Menu']]
        .map(([ids,t])=>`<span>${ids.map(cap).join('')}${t}</span>`);
    this.hint.innerHTML=rows.join('');
  }
}
