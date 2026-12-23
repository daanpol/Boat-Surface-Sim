// Title, events, boats, loading, pause and replay. A screen is an object with
// enter, leave, input(word) and prompts. The shell in index.js calls them.
import {el,List,option,escape,setText,setMove} from './dom.js';
import {chartModel,sheet,paintChart,fitCanvas,outline} from './chart-art.js';
import {boats,boatOf,scales,rankOf} from './boats.js';
import {silhouettes} from './silhouettes.js';
import {events,eventOf,eventFacts,waters,seaWords} from './events.js';
import {bestRun} from './ghost.js';
import {clockTime,plain,speedIn,speedUnit,ordinal,hourTime} from './units.js';
import {promptRow} from './prompts.js';

export const hull=(id,scale=15,w=200,h=48)=>{
  const s=silhouettes[id];
  return s?`<svg class="hull" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMinYMax meet" aria-hidden="true"><path fill-rule="evenodd" transform="translate(${(-s.aft*scale).toFixed(1)} ${h-3}) scale(${scale})" d="${s.path}"/></svg>`:'';
};
const fact=([k,v,cls])=>`<div><dt>${k}</dt><dd class="${cls??''}">${v}</dd></div>`;
const screen=(id,label,html)=>el(`<section class="screen" id="s-${id}" aria-label="${label}">${html}</section>`);
const keysRow=(prompts,go)=>`<div class="keys">${promptRow(prompts)}${go?`<button class="pick go" data-act="ok"><span>${go}</span></button>`:''}</div>`;

export function titleScreen(ui){
  const items=()=>{
    const next=eventOf(ui.prefs.get('event')),boat=boatOf(ui.prefs.get('boat'));
    return [['Race','Five events on real water. Next: '+next.name+'.',()=>ui.flow.open('events')],
      ['Free run','Any boat, any water, no clock.',()=>ui.flow.open('events',{free:true})],
      ['Boats','Ten real boats, from a 3.3 m Sea-Doo to a 12.7 m Cigarette.',()=>ui.flow.open('boats')],
      ['Workshop','Set hull, drives, mass and sea. Record a trial.',()=>ui.workshop()],
      ['Settings','Picture, sound, controls, units and text size.',()=>ui.flow.open('settings')]].map(x=>[...x,boat]);
  };
  const root=screen('title','Title',`<svg class="word" viewBox="0 0 320 100" role="img" aria-label="KEEL"><use href="#keel" clip-path="url(#dry)" fill="#F4F2EB"/><use href="#keel" clip-path="url(#wet)" fill="#FF5E1A"/></svg>
    <div class="bar"></div><div class="foot">${keysRow([{act:'ok',label:'Select'},{act:'y',key:'KeyT',label:'Text size and accessibility'}])}<span class="label">KEEL 42</span></div>`);
  let list,rows;
  list=new List(root.querySelector('.bar'),{label:'Main menu',hover:true,onMove:()=>ui.cue('move'),onPick:i=>{ui.cue('select');rows[i][2]()}});
  return {id:'title',root,frame:()=>({left:0,top:0,right:0,bottom:0}),
    enter(){rows=items();list.fill(rows.map(([t,d])=>option('',`<b>${t}</b><p>${escape(d)}</p>`)),Math.max(0,list.index));ui.focus(list)},
    input(w){
      if(w==='left'||w==='up')list.step(-1);else if(w==='right'||w==='down')list.step(1);
      else if(w==='ok')list.onPick(list.index);
      else if(w==='y'){ui.cue('select');ui.flow.open('settings',{group:'Accessibility'})}
      else return false;
      return true;
    }};
}

// Rows with a value, stepped in place. Used by settings and by the sheets.
export class Rows{
  constructor(root,ui,{label,onWhy=()=>{}}={}){
    this.ui=ui;this.rows=[];this.onWhy=onWhy;
    this.list=new List(root,{label,hover:true,onMove:i=>{ui.cue('move');onWhy(this.rows[i])},onPick:(i,e)=>this.press(i,e)});
  }
  html(r){return option('set'+(r.run?' do':''),`<span>${r.label}</span><span class="val"><i>‹</i><span>${escape(r.value())}</span><i>›</i></span>`,`data-id="${r.id}"`)}
  fill(rows,index=0){this.rows=rows;this.list.fill(rows.map(r=>this.html(r)),index);this.onWhy(rows[this.list.index])}
  refresh(){this.list.options.forEach((o,i)=>setText(o.querySelector('.val>span'),this.rows[i].value()))}
  get row(){return this.rows[this.list.index]}
  // A click on the left half of the value steps back, elsewhere forward.
  press(i,e){
    const r=this.rows[i];
    if(r.run){this.ui.cue('select');r.run();return}
    const box=e?.clientX?this.list.options[i].querySelector('.val').getBoundingClientRect():null;
    this.change(box&&e.clientX>=box.left-8&&e.clientX<box.left+box.width*.5?-1:1);
  }
  change(d){
    const r=this.row;
    if(!r?.step)return;
    const before=r.value();
    r.step(d);this.refresh();
    this.ui.cue(r.value()===before?'denied':'change',r.fraction?.());
  }
  input(w){
    if(w==='up')this.list.step(-1);else if(w==='down')this.list.step(1);
    else if(w==='left')this.change(-1);else if(w==='right')this.change(1);
    else if(w==='ok')this.press(this.list.index);
    else if(w==='x'&&this.row?.reset){this.row.reset();this.refresh();this.ui.cue('change')}
    else return false;
    return true;
  }
}

const hours=[['As the event',null],['Morning, 07:30',7.5],['Noon, 12:30',12.5],['Afternoon, 15:30',15.5],['Evening, 17:50',17.83],['Night, 22:00',22]];
const winds=[['As the event',null],['Calm',{wave:.05,wind:1.5}],['Breeze',{wave:.3,wind:5}],['Fresh',{wave:.9,wind:9}],['Rough',{wave:1.9,wind:13}]];
const skies=[['As the event',null],['Clear',{rain:0,lightning:0,cloudCover:.35}],['Broken cloud',{rain:0,lightning:0,cloudCover:1.1}],['Rain',{rain:14,lightning:0,cloudCover:1.4}],['Fog',{fog:.6,rain:0}]];

export function eventsScreen(ui){
  const root=screen('events','Events',`<div class="window"><canvas></canvas><p class="credit water" hidden></p></div>
    <div class="sheet" aria-label="Conditions"><h3>Conditions</h3><div class="rows"></div></div>
    <div class="side"><h2 class="h2"></h2><div class="list"></div></div>
    <div class="under"><dl class="facts"></dl>${keysRow([{act:'back',label:'Back'},{act:'x',key:'KeyC',label:'Conditions'},{act:'y',key:'KeyB',label:'Change boat'}],'Go to the start')}</div>`);
  const $=q=>root.querySelector(q),canvas=$('canvas'),sheetEl=$('.sheet'),credit=$('.credit');
  let free=false,places=events;
  const chosen={hour:0,wind:0,sky:0,laps:0};
  const list=new List($('.list'),{label:'Events',onMove:()=>{ui.cue('move');show()},onPick:()=>go()});
  const rows=new Rows($('.rows'),ui,{label:'Conditions'});
  const place=()=>places[list.index],course=()=>place().course;
  const boatFor=()=>{
    const wish=ui.prefs.get('boat'),fleet=free?null:course()?.fleet;
    return !fleet||fleet.includes(wish)?wish:fleet[0];
  };
  const cycle=(key,label,table)=>({id:'c-'+key,label,value:()=>table[chosen[key]][0],step:d=>{chosen[key]=(chosen[key]+d+table.length)%table.length;facts()},reset:()=>{chosen[key]=0;facts()}});
  const conditionRows=()=>[
    cycle('hour','Time of day',hours),cycle('wind','Sea',winds),cycle('sky','Sky',skies),
    ...(!free&&course()?.laps?[{id:'c-laps',label:'Laps',value:()=>String(chosen.laps||course().laps),step:d=>{chosen.laps=Math.max(1,Math.min(10,(chosen.laps||course().laps)+d));facts()},reset:()=>{chosen.laps=0;facts()}},
      {id:'c-ghost',label:'Ghost',value:()=>({best:'Best run',pace:'Pace boat',none:'None'})[ui.prefs.get('ghost')],step:d=>{const v=['best','pace','none'];ui.prefs.set('ghost',v[(v.indexOf(ui.prefs.get('ghost'))+d+3)%3])}}]:[])
  ];
  const settings=()=>({...(hours[chosen.hour][1]===null?{}:{hour:hours[chosen.hour][1]}),...winds[chosen.wind][1],...skies[chosen.sky][1]});
  function facts(){
    const p=place(),boat=boatFor(),env={...p.env??p.course.env,...settings()},run=p.course&&bestRun(p.id,boat);
    const more=[['Boat',escape(boatOf(boat).short)]];
    const own=free?[['Place',p.place],['Water',seaWords(env),'water'],['Light',hourTime(env.hour)],['Clock','None']]:
      eventFacts({...p,course:{...p.course,env,laps:p.course.laps&&(chosen.laps||p.course.laps)}},run?clockTime(run.total):undefined).filter(([k])=>k!=='Missed mark'||p.course.laps);
    $('.facts').innerHTML=[...own.slice(0,own.length-1),...more,own.at(-1)].map(fact).join('');
  }
  function paint(){
    const box=canvas.parentElement.getBoundingClientRect(),fit=fitCanvas(canvas,box.width,box.height),c=course();
    if(!fit)return;
    const u=ui.rem*fit.w/box.width;
    if(!c){fit.ctx.fillStyle='#D4EAEE';fit.ctx.fillRect(0,0,fit.w,fit.h);
      paintChart(fit.ctx,{gates:[],line:[],names:[],lines:[],marks:[],bands:[],box:[-1500,-1000,1500,1000]},sheet({box:[-1500,-1000,1500,1000]},fit.w,fit.h),{u});credit.hidden=true;return}
    const model=chartModel(c),show={...model,...(free?{gates:[],line:[]}:{})};
    paintChart(fit.ctx,show,sheet(model,fit.w,fit.h,{margin:.1,pad:[2*u,2*u,2*u,5*u]}),{u});
    credit.hidden=!c.chart;credit.textContent='Depths in metres below mean water. '+(model.credit||'NOAA CUDEM. © OpenStreetMap contributors');
  }
  function show(){facts();paint();if(!free&&place().course)ui.prefs.set('event',place().id)}
  function open(on){
    sheetEl.classList.toggle('open',on);ui.cue('shutter');
    if(on){rows.fill(conditionRows());ui.focus(rows.list)}else ui.focus(list);
  }
  function go(){ui.cue('select');ui.begin({place:place(),free,boat:boatFor(),laps:chosen.laps,settings:settings()})}
  root.querySelector('.go').addEventListener('click',e=>{e.stopPropagation();go()});
  return {id:'events',root,
    enter({free:f}={}){
      if(f!==undefined||!root.dataset.free)free=!!f;
      root.dataset.free=free;places=free?waters:events;
      $('.h2').textContent=free?'Free run':'Events';sheetEl.classList.remove('open');
      list.fill(places.map(p=>option('line',`<span><b>${free&&p.course?escape(p.course.location??p.name):p.name}</b><span class="label">${escape(p.place)}</span></span>`+
        (p.course?`<svg viewBox="-3 -3 106 78" aria-hidden="true"><path d="${outline(p.course)}"/></svg>`:''))),Math.max(0,places.findIndex(p=>p.id===ui.prefs.get('event'))));
      show();ui.focus(list);
    },
    resize:paint,
    input(w){
      if(sheetEl.classList.contains('open')){
        if(w==='back'||w==='x'&&!rows.row?.reset){open(false);return true}
        return rows.input(w);
      }
      if(w==='up')list.step(-1);else if(w==='down')list.step(1);
      else if(w==='ok')go();else if(w==='x')open(true);
      else if(w==='y'){ui.cue('select');ui.flow.open('boats',{fleet:free?null:course()?.fleet,boat:boatFor()})}
      else return false;
      return true;
    }};
}

export function boatsScreen(ui){
  const prompts=[{act:'back',label:'Back'},{act:'x',key:'KeyH',label:'Sit at the helm'},{act:'y',key:'KeyW',label:'Open in the workshop'}];
  const root=screen('boats','Boats',`<div class="window"><div class="head"><div><h1 class="h1"></h1><p></p></div><div class="no"></div></div></div>
    <div class="side"><h2 class="h2">Boats</h2><div class="list"></div></div>
    <div class="under"><dl class="scales"></dl>${keysRow(prompts,'Take this boat')}</div>`);
  const $=q=>root.querySelector(q);
  let shown=boats,helm=false,timer;
  const fleet=boats;
  const list=new List($('.list'),{label:'Boats',onMove:i=>{ui.cue('move');words(i);clearTimeout(timer);
    // Holding a key runs down the list. Only the boat one stops at is built.
    timer=setTimeout(load,170)},onPick:()=>take()});
  const boat=()=>shown[list.index];
  function words(){
    const b=boat(),unit=ui.prefs.get('speed')==='boat'?b.unit:ui.prefs.get('speed');
    $('.h1').textContent=b.name;$('.head p').textContent=b.fact;
    const no=$('.no');no.hidden=!b.no;no.textContent=b.no??'';
    $('.scales').innerHTML=scales.map(([name,value,u,max])=>{
      const X=v=>(v/max*230).toFixed(1),me=value(b),speed=u==='speed';
      return `<div><dt>${name}<i>${ordinal(rankOf(fleet,value,b))} of ${fleet.length}</i></dt><dd><span class="num">${plain(speed?speedIn(me,unit):me,u==='m'?2:0)}</span><span class="label">${speed?speedUnit(unit):u}</span></dd>
        <svg viewBox="0 0 230 24" preserveAspectRatio="none" aria-hidden="true"><path class="base" d="M0 9H230"/>${fleet.map(o=>`<path class="tick" d="M${X(value(o))} 2V16"/>`).join('')}<path class="tick me" d="M${X(me)} -3V20"/></svg></div>`}).join('');
  }
  async function load(){
    const b=boat();
    if(ui.app.boat?.fleetId===b.id||(b.id==='aster'&&!ui.app.boat?.fleetId))return;
    ui.shut(true);
    const ok=await ui.app.showBoat(b.id);
    if(ok&&boat()?.id===b.id)look(false);
    ui.shut(false);
    if(boat()&&boat().id!==b.id)load();
  }
  function look(on){helm=on;ui.app.sit(on);root.querySelector('[data-act=x] span').textContent=on?'Step outside':'Sit at the helm'}
  function take(){
    ui.cue('select');clearTimeout(timer);ui.prefs.set('boat',boat().id);
    if(helm)look(false);
    if(!ui.flow.back())ui.flow.start('title');
  }
  root.querySelector('.go').addEventListener('click',e=>{e.stopPropagation();take()});
  return {id:'boats',root,frame:()=>({left:52*ui.rem,top:0,right:0,bottom:24.8*ui.rem}),
    enter({fleet:only,boat:first}={}){
      shown=only?boats.filter(b=>only.includes(b.id)):boats;
      list.fill(shown.map(b=>option('line',hull(b.id)+`<span><b>${b.short}</b><span class="label">${b.cls}</span></span>`,'data-boat="'+b.id+'"')),
        Math.max(0,shown.findIndex(b=>b.id===(first??ui.prefs.get('boat')))));
      words();load();ui.focus(list);
    },
    leave(){clearTimeout(timer);if(helm)look(false)},
    input(w){
      if(w==='up')list.step(-1);else if(w==='down')list.step(1);
      else if(w==='ok')take();else if(w==='x'){ui.cue('select');look(!helm)}
      else if(w==='y'){ui.cue('select');ui.prefs.set('boat',boat().id);ui.workshop('vessel')}
      else return false;
      return true;
    }};
}

export function loadingScreen(ui){
  const root=screen('loading','Loading',`<div class="window" style="bottom:0"><canvas></canvas><div class="big" hidden></div></div>
    <div class="side"><h2 class="h2"></h2><span class="label"></span><p class="step" role="status"></p><div class="rule"><i></i></div></div>`);
  const $=q=>root.querySelector(q);
  let course=null;
  function paint(){
    const canvas=$('canvas'),box=canvas.parentElement.getBoundingClientRect(),fit=course&&fitCanvas(canvas,box.width,box.height);
    if(!fit)return;
    const u=ui.rem*fit.w/box.width,model=chartModel(course);
    paintChart(fit.ctx,model,sheet(model,fit.w,fit.h,{margin:.1}),{u});
  }
  return {id:'loading',root,
    enter({title,place,course:c,boat}={}){
      course=c??null;$('.h2').textContent=title??'';$('.label').textContent=place??'';
      const big=$('.big');big.hidden=!!course;if(!course)big.innerHTML=hull(boat??'aster',45,620,140);
      this.progress(0,'Preparing');paint();
    },
    resize:paint,
    progress(f,text){setMove($('.rule i'),`scaleX(${Math.max(0,Math.min(1,f)).toFixed(3)})`);if(text)setText($('.step'),text)},
    input:()=>true};
}

export function pauseScreen(ui){
  const root=screen('pause','Paused',`<div class="side"><h2 class="h2">Paused</h2><div class="list"></div>${keysRow([{act:'ok',label:'Select'},{act:'back',label:'Back to the race'}])}</div>
    <div class="hud plain"><span></span><span></span></div>`);
  const plate=root.querySelector('.plain');
  let rows=[];
  const list=new List(root.querySelector('.list'),{label:'Pause menu',hover:true,onMove:()=>ui.cue('move'),onPick:i=>{ui.cue('select');rows[i][1]()}});
  return {id:'pause',root,frame:()=>({left:44*ui.rem,top:0,right:0,bottom:0}),
    enter(){
      const race=ui.race,timed=!!race?.trial?.course.laps;
      rows=[['Resume',()=>ui.resume()],['Restart',()=>ui.restart()],['Change boat',()=>ui.changeBoat()],['Settings',()=>ui.flow.open('settings')],
        ['Workshop',()=>ui.workshop()],[timed?'Leave the race':'Leave',()=>ui.leave()]];
      list.fill(rows.map(([t])=>option('line',`<span>${t}</span>`)),0);ui.focus(list);
      root.querySelector('[data-act=back] span').textContent=timed?'Back to the race':'Back to the boat';
      plate.hidden=!timed;
      if(timed){setText(plate.children[0],ui.hud.lapWord(race.trial));setText(plate.children[1],clockTime(race.trial.time))}
    },
    input(w){
      if(w==='up')list.step(-1);else if(w==='down')list.step(1);else if(w==='ok')list.onPick(list.index);
      else if(w==='back'||w==='menu'){ui.cue('back');ui.resume()}else return false;
      return true;
    }};
}

// The director of src/pilot.js plays the run, this is the scrub bar under it.
export function replayScreen(ui){
  const root=screen('replay','Replay',`<div class="hud scrubber"><div class="scrub takes"><i></i></div><div class="keys">${promptRow([{act:'back',label:'Back'},{act:'ok',label:'Pause'},{act:'x',key:'KeyC',label:'Camera'},{act:'prev',label:'Slower'},{act:'next',label:'Faster'}])}<span class="label" style="margin-left:auto"></span></div></div>`);
  const bar=root.querySelector('.scrub'),fill=bar.firstElementChild,time=root.querySelector('.label');
  const replay=()=>ui.app.replay;
  bar.addEventListener('pointerdown',e=>{
    const seek=ev=>{const b=bar.getBoundingClientRect();replay().seek(Math.max(0,Math.min(1,(ev.clientX-b.left)/b.width))*replay().duration)};
    bar.setPointerCapture(e.pointerId);seek(e);bar.onpointermove=seek;bar.onpointerup=()=>{bar.onpointermove=null};
  });
  return {id:'replay',root,
    enter(){
      const r=replay();
      r.onEnd=()=>{if(ui.flow.screen==='replay')ui.flow.back()};
      r.start();
      bar.querySelectorAll('u').forEach(n=>n.remove());
      for(const m of r.marks??[])if(m.kind!=='gate')el(`<u style="left:${(100*m.t/r.duration).toFixed(2)}%"></u>`,bar);
    },
    leave(){replay().stop()},
    tick(){
      const r=replay();
      setMove(fill,`scaleX(${(r.time/Math.max(.1,r.duration)).toFixed(4)})`);
      setText(time,clockTime(r.time)+(r.rate!==1?'   '+r.rate+'×':''));
    },
    input(w){
      const r=replay();
      if(w==='ok')r.paused=!r.paused;
      else if(w==='left'||w==='right')r.seek(Math.max(0,Math.min(r.duration,r.time+(w==='left'?-3:3))));
      else if(w==='prev'||w==='next')r.rate=Math.max(.1,Math.min(2,w==='prev'?r.rate/2:r.rate*2));
      else if(w==='x')r.camera=r.camera==='auto'?1:r.camera===1?3:'auto';
      else return false;
      ui.cue('select');return true;
    }};
}
