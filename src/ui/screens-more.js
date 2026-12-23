// Results, settings and "find anything".
import {el,List,option,escape,setText} from './dom.js';
import {chartModel,sheet,paintChart,fitCanvas} from './chart-art.js';
import {Rows} from './screens.js';
import {DrivePlate} from './hud.js';
import {settingGroups} from './settings-rows.js';
import {promptRow} from './prompts.js';
import {bind,learn,keyName,actionOf} from './keymap.js';
import {gains,runFacts} from './run-watch.js';
import {boats} from './boats.js';
import {search} from './search.js';
import {events} from './events.js';
import {clockTime,gapTime,ordinal,speedIn,speedUnit} from './units.js';

const screen=(id,label,html)=>el(`<section class="screen" id="s-${id}" aria-label="${label}">${html}</section>`);

export function resultsScreen(ui){
  const root=screen('results','Results',`<div class="window"><canvas></canvas><div class="legend"></div><p class="credit water" hidden></p></div>
    <div class="side"><h2 class="h2"></h2><div class="place"></div><div class="sum"><span class="num"></span><span class="num ghost"></span></div><div class="splits"><table></table></div></div>
    <div class="under"><dl class="facts"></dl><div class="keys">${promptRow([{act:'back',label:'Leave'},{act:'x',key:'KeyV',label:'Watch the replay'},{act:'y',key:'KeyS',label:'Save the trial'}])}<button class="pick go" data-act="ok"><span>Race again</span></button></div></div>`);
  const $=q=>root.querySelector(q);
  let run;
  function paint(){
    const canvas=$('canvas'),box=canvas.parentElement.getBoundingClientRect(),fit=run&&fitCanvas(canvas,box.width,box.height);
    if(!fit)return;
    const {trial,watch,course}=run,u=ui.rem*fit.w/box.width,model=chartModel(course),track=watch.track;
    const flags=trial.pace?gains(track,trial.pace):track.slice(1).map(()=>true);
    const cuts=[0,...trial.splits],laps=[];
    for(let i=0;i<cuts.length;i++){
      const from=cuts[i],to=cuts[i+1]??Infinity,a=Math.max(0,track.findIndex(p=>p[0]>=from)),b=to===Infinity?track.length:track.findIndex(p=>p[0]>to);
      const end=b<0?track.length:b;
      if(end-a>2)laps.push({points:track.slice(Math.max(0,a-1),end).map(p=>[p[1],p[2]]),flags:flags.slice(Math.max(0,a-1),end-1),time:to-from});
    }
    // The best lap is drawn in full, the others lie thin below it.
    const best=laps.reduce((m,l)=>l.time<m.time?l:m,laps[0]??{time:Infinity});
    const slow=getComputedStyle(document.documentElement).getPropertyValue('--slow').trim()||'#A93AA6';
    paintChart(fit.ctx,model,sheet(model,fit.w,fit.h,{margin:.1,pad:[2*u,2*u,2*u,5*u]}),{u,route:false,trace:[...laps.filter(l=>l!==best).map(l=>({...l,faint:true})),...(laps.length?[best]:[])],pick:{slow}});
    $('.credit').hidden=!course.chart;$('.credit').textContent=model.credit||'NOAA CUDEM. © OpenStreetMap contributors';
  }
  function table(trial){
    const {gates,laps}=trial.course,pace=!!trial.pace,rows=[];
    const at=(lap,gate)=>trial.passes.find(p=>p.lap===lap&&p.gate===gate);
    const columns=Array.from({length:Math.min(3,laps)},(_,i)=>i+Math.max(0,trial.splits.length-3));
    // Long courses: every mark. Ovals with many gates: a dozen of them.
    const every=Math.max(1,Math.ceil((gates.length-1)/12));
    for(let g=1;g<=gates.length;g++){
      const gate=g%gates.length;
      if(gate&&g%every)continue;
      rows.push(`<tr><td>${gate?'Mark '+gate:'Line'}</td>${columns.map(l=>{const p=at(l,gate);return p?`<td class="${p.missed?'caution':''}">${p.missed?'Missed':pace?gapTime(p.delta):clockTime(p.time-(trial.splits[l-1]??0))}</td>`:'<td></td>'}).join('')}</tr>`);
    }
    rows.push(`<tr class="total"><td>Lap</td>${columns.map(l=>`<td>${trial.splits[l]===undefined?'':clockTime(trial.splits[l]-(trial.splits[l-1]??0))}</td>`).join('')}</tr>`);
    return `<thead><tr><th>${pace?'To ghost':'Time'}</th>${columns.map(l=>`<th>Lap ${l+1}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody>`;
  }
  return {id:'results',root,
    enter(){
      run=ui.race;
      const {trial,watch,event}=run,done=trial.result==='Finished',pace=!!trial.pace,unit=ui.unit();
      const gap=done&&pace?trial.total-trial.pace.finish:null;
      $('.h2').textContent=event?.name??'';
      const place=$('.place');
      place.textContent=!done?trial.result:pace?ordinal(gap<=0?1:2):run.record?'Record':'Finish';
      place.classList.toggle('words',!(done&&pace));
      const [time,delta]=$('.sum').children;
      time.textContent=clockTime(done?trial.total:trial.time);delta.textContent=gap===null?'':gapTime(gap);
      $('table').innerHTML=table(trial);
      $('.facts').innerHTML=runFacts(trial,watch,v=>speedIn(v,unit).toFixed(1)+' '+speedUnit(unit))
        .map(([k,v])=>`<div><dt>${k}</dt><dd>${v}${k==='Best lap'&&run.lapRecord?', a record':''}</dd></div>`).join('');
      $('.legend').innerHTML=pace?'<span><i></i>Faster than the ghost</span><span class="slow"><i></i>Slower</span>':'<span><i></i>Best lap</span>';
      root.querySelector('[data-act=x]').hidden=!ui.app.replay?.available;
      paint();$('.go').focus({preventScroll:true});
    },
    resize:paint,
    input(w){
      if(w==='ok'){ui.cue('select');ui.restart()}
      else if(w==='x'&&ui.app.replay?.available){ui.cue('select');ui.flow.open('replay')}
      else if(w==='y'){ui.cue('select');ui.app.saveCSV()}
      else if(w==='back'){ui.cue('back');ui.leave()}
      else return ['up','down','left','right'].includes(w);
      return true;
    }};
}

export function settingsScreen(ui){
  const root=screen('settings','Settings',`<div class="page"><div class="rows"></div></div><div class="hud sample"><svg></svg></div>
    <div class="side"><h2 class="h2">Settings</h2><div class="list" role="tablist"></div></div>
    <div class="under"><p class="why"></p><div class="keys">${promptRow([{act:'back',label:'Back'},{act:'x',key:'Delete',label:'Standard'},{pair:true,label:'Group'}])}</div></div>`);
  const $=q=>root.querySelector(q);
  let groups=[],at=0,waiting=null;
  const sample=new DrivePlate($('.sample svg'));sample.setup(6000,2);
  const rows=new Rows($('.rows'),ui,{label:'Settings',onWhy:r=>{$('.why').textContent=r?.why??''}});
  const tabs=$('.list');
  tabs.addEventListener('click',e=>{const i=[...tabs.children].indexOf(e.target.closest('button'));if(i>=0){ui.cue('move');group(i)}});
  function group(i,index=0){
    at=(i+groups.length)%groups.length;waiting=null;
    [...tabs.children].forEach((n,j)=>n.setAttribute('aria-current',String(j===at)));
    rows.fill(groups[at].rows,index);ui.focus(rows.list);
  }
  const self={id:'settings',root,rows,frame:()=>({left:130*ui.rem,top:0,right:0,bottom:24.8*ui.rem}),
    groups:()=>settingGroups(ui),
    enter({group:name}={}){
      groups=settingGroups(ui);
      tabs.innerHTML=groups.map(g=>`<button class="line" tabindex="-1" role="tab">${g.name}</button>`).join('');
      group(Math.max(0,groups.findIndex(g=>g.name===name)));
      this.show();
    },
    leave(){waiting=null},
    show(){sample.show({speed:64.2,unit:ui.unit(),rpm:[5600,5450],throttle:1})},
    refresh(){rows.refresh();this.show()},
    // The next key pressed belongs to this action.
    listen(id){
      waiting=id;
      const row=rows.list.options[rows.list.index];
      row.querySelector('.val>span').textContent='Press a key';row.querySelector('.val>span').shown=null;
      $('.why').textContent='Esc keeps the old key.';
    },
    // Returns true while it takes the raw keys.
    key(e){
      if(!waiting){
        const a=rows.row?.action;
        if(e.code==='Delete'&&a){ui.cue('change');const own=rows.row;own.reset?.();return false}
        return false;
      }
      const id=waiting;waiting=null;
      if(e.code!=='Escape'){
        learn(e);
        const done=bind(id,e.code);
        $('.why').textContent=!done?keyName(e.code)+' is used by the menus. Choose another key.':
          done.lost.length?keyName(e.code)+' no longer does: '+done.lost.map(i=>actionOf(i).label.toLowerCase()).join(', ')+'.':'';
        ui.cue(done?'select':'denied');
      }
      rows.refresh();
      return true;
    },
    input(w){
      if(w==='prev'||w==='next'){ui.cue('move');group(at+(w==='next'?1:-1));return true}
      return rows.input(w);
    }};
  return self;
}

export class Finder{
  constructor(ui,root,workshop){
    Object.assign(this,{ui,root,workshop});
    root.innerHTML=`<input placeholder="Find a setting, boat, event or view" autocomplete="off" spellcheck="false" aria-label="Find anything"><div id="found"></div>
      <div class="keys">${promptRow([{act:'ok',label:'Go there'},{act:'back',label:'Close'}])}<span>‹ ›&nbsp; change it here</span></div>`;
    this.input=root.querySelector('input');
    this.list=new List(root.querySelector('#found'),{label:'Found',hover:true,onPick:()=>this.pick()});
    this.input.addEventListener('input',()=>this.search());
    root.addEventListener('keydown',e=>{
      e.stopPropagation();
      if(e.key==='Escape'){e.preventDefault();this.close()}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=this.found.length;if(n)this.list.select((this.list.index+(e.key==='ArrowDown'?1:-1)+n)%n)}
      if(e.key==='Enter'){e.preventDefault();this.pick()}
      const row=this.found[this.list.index];
      if((e.key==='ArrowLeft'||e.key==='ArrowRight')&&row?.step&&(this.input.selectionStart===this.input.value.length||e.key==='ArrowRight')){
        e.preventDefault();row.step(e.key==='ArrowRight'?1:-1);setText(this.list.options[this.list.index].querySelector('.val'),row.value());this.ui.cue('change');
      }
    });
    root.querySelector('.keys').addEventListener('click',e=>{const act=e.target.closest('[data-act]')?.dataset.act;if(act==='ok')this.pick();if(act==='back')this.close()});
    root.addEventListener('focusout',e=>{if(this.open&&e.relatedTarget&&!root.contains(e.relatedTarget))this.close()});
  }
  get open(){return !this.root.hidden}
  show(text=''){
    this.back=document.activeElement;
    this.index=this.entries();this.root.hidden=false;this.input.value=text;this.search();this.input.focus();this.ui.cue('shutter');
  }
  close(){this.root.hidden=true;this.back?.focus?.({preventScroll:true})}
  entries(){
    const {ui}=this,go=fn=>()=>{this.close();fn()};
    return [
      ...ui.settings.groups().flatMap(g=>g.rows.filter(r=>!g.keys||r.id==='keys-reset').map(r=>({name:r.label,where:'Settings, '+g.name,terms:r.why,value:r.run?()=>'':r.value,step:r.step,run:go(()=>r.run?r.run():ui.flow.open('settings',{group:g.name}))}))),
      ...this.workshop().map(([id,page,name,target,terms])=>({name,where:'Workshop, '+page,terms,run:go(()=>ui.workshop(id,target))})),
      ...boats.map(b=>({name:b.name,where:'Boats',terms:b.cls,run:go(()=>{ui.prefs.set('boat',b.id);ui.flow.has('race')?ui.changeBoat():ui.flow.open('boats')})})),
      ...events.map(e=>({name:e.name,where:'Events',terms:e.place,run:go(()=>{ui.prefs.set('event',e.id);ui.toEvents()})})),
      ...ui.app.views().map((v,i)=>({name:v,where:'Views',terms:'camera view',run:go(()=>ui.app.view(i))})),
      ...ui.app.commands().map(([name,terms,run])=>({name,where:'Do',terms,run:go(run)}))
    ];
  }
  search(){
    this.found=search(this.index,this.input.value).slice(0,40);
    if(!this.found.length){this.list.root.innerHTML='<p>Nothing by that name. Try a panel, a boat or a unit.</p>';this.list.items=[];return}
    this.list.fill(this.found.map(e=>option('',`<span>${escape(e.name)}</span><span class="label">${escape(e.where)}</span><span class="val">${escape(e.value?.()??'')}</span>`)));
  }
  pick(){const e=this.found[this.list.index];if(e){this.ui.cue('select');e.run()}}
}
