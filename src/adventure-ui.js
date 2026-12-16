import {createElement,ArrowRight,MapPin,Flag,Compass,Route,Waves,Clock3,Ship,ArrowUpRight} from 'lucide';
import {adventures} from './courses.js';
import {Vector3} from 'three';
import {designs} from './fleet.js';
import hydro from './covers/hydro.jpg';
import keys from './covers/keys.jpg';
import f1 from './covers/f1.jpg';
import jam from './covers/jam.jpg';
import como from './covers/como.jpg';

const photos={hydro,keys,f1,jam,como};
const $=id=>document.getElementById(id);
const number=n=>String(n).padStart(2,'0');
const icon=source=>createElement(source,{width:18,height:18,'stroke-width':1.8,'aria-hidden':true}).outerHTML;
const boatName=id=>designs.find(([key])=>key===id)[1];
const format=t=>number(Math.floor(t/60))+':'+number(Math.floor(t%60))+'.'+number(Math.floor(t*100)%100);

export function adventureMenu({modal,first,current,closeDialog,startAdventure}){
  let selected=current??adventures[0];
  const content=$('content');
  modal.classList.add('selection');
  $('modalTitle').textContent='Adventures';
  modal.setAttribute('aria-labelledby','modalTitle');
  content.innerHTML=`
    <img id="panorama" alt="">
    <div class="adventureHead">
      <div class="wordmark">${$('brand').innerHTML.replace('id="buildNo"','')}</div>
      <span>Adventures</span>
      <button id="leaveMenu">${first?'Open simulator':'Resume trial'} ${icon(ArrowUpRight)}</button>
    </div>
    <div id="briefing"></div>
    <div id="destinations" role="group" aria-label="Choose an adventure">
      ${adventures.map((a,i)=>`<button data-course="${a.id}">
        <img alt="" src="${photos[a.id]}"><small>${number(i+1)}</small>
        <span>${a.title}</span><b>${a.location}</b></button>`).join('')}
    </div>`;
  $('leaveMenu').onclick=closeDialog;
  function show(a){
    selected=a;
    $('panorama').src=photos[a.id];
    const race=!!a.laps;
    const distance=a.id==='hydro'?'2 mi':(a.length/1000).toFixed(2)+' km';
    $('briefing').innerHTML=`
      <div class="region">${icon(MapPin)} ${a.location} &nbsp;·&nbsp; ${a.region}</div>
      <h1>${a.title.replace(/ (\S+)$/,' <br>$1')}</h1>
      <p>${a.description}</p>
      <div class="eventSpecs">
        ${race?`<span>${icon(Flag)}${a.laps} laps</span><span>${icon(Route)}${distance} / lap</span>`:
          `<span>${icon(Compass)}Free cruise</span><span>${icon(Clock3)}Golden hour</span>`}
        <span>${icon(Waves)}${Number(a.env.wave.toFixed(2))} m</span>
      </div>
      <div id="eventBoat">${icon(Ship)}${a.fleet.length===1?boatName(a.fleet[0]):
        `<select aria-label="Offshore boat" id="offshoreBoat">${a.fleet.map(id=>`<option value="${id}">${boatName(id)}</option>`).join('')}</select>`}
      </div>
      ${race?'<label id="paceChoice"><input type="checkbox" id="paceBoat" checked>Race a ghost boat</label>':''}
      <div class="launchRow"><button class="primary" id="startEvent"><span>${race?'Start race':'Start cruise'}</span> ${icon(ArrowRight)}</button>
        ${a.id==='hydro'?'<button class="soft" id="flightTest">Blowover trial '+icon(ArrowUpRight)+'</button>':''}
      </div>
      ${first?'':'<small class="eventNotice">Starting a new run replaces your vessel and unsaved edits.</small>'}`;
    if(a.id==='hydro')$('flightTest').onclick=()=>{closeDialog();startAdventure(null,'unlimited')};
    if(race)$('paceBoat').onchange=e=>{
      $('startEvent').firstElementChild.textContent=e.target.checked?'Start race':'Start time trial';
    };
    $('startEvent').onclick=()=>{
      const id=$('offshoreBoat')?.value??selected.fleet[0];
      const pace=$('paceBoat')?.checked;
      closeDialog();startAdventure(selected,id,pace);
    };
    for(const button of $('destinations').children)button.setAttribute('aria-pressed',String(a.id===button.dataset.course));
  }
  for(const [i,button] of [...$('destinations').children].entries()){
    button.onclick=()=>show(adventures[i]);
    button.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();
      const n=adventures.length,d=(i+n+(e.key==='ArrowRight'?1:-1))%n;
      $('destinations').children[d].focus();show(adventures[d]);
    };
  }
  show(selected);
  modal.showModal();modal.scrollTop=0;
  $('startEvent').focus({preventScroll:true});
}

function drawCourse(canvas,trial,r){
  const ctx=canvas.getContext('2d'),{gates,trees}=trial.course;
  const xs=gates.map(g=>g.x),zs=gates.map(g=>g.z);
  const x0=Math.min(...xs),z0=Math.min(...zs),w=Math.max(...xs)-x0,h=Math.max(...zs)-z0;
  const k=146/Math.max(w,h);
  const x=a=>88+(a-x0-w/2)*k,y=a=>88+(a-z0-h/2)*k;
  ctx.clearRect(0,0,176,176);ctx.beginPath();
  for(const g of gates)ctx.lineTo(x(g.x),y(g.z));
  ctx.closePath();ctx.strokeStyle='#c2dfeb99';ctx.lineWidth=4;ctx.lineJoin='round';ctx.stroke();
  function dot(u,v,r,color){
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(x(u),y(v),r,0,2*Math.PI);ctx.fill();
  }
  for(const [u,v] of trees)dot(u,v,2.4,'#ffb074');
  if(trial.pace&&trial.time<trial.pace.finish){
    const p=trial.pace.position;dot(p.x,p.z,6,'#cf9bff');
  }
  dot(trial.target.x,trial.target.z,8,'#62f9d1');
  ctx.save();
  ctx.translate(Math.max(8,Math.min(168,x(r.east_m))),Math.max(8,Math.min(168,y(-r.north_m))));
  ctx.rotate(r.heading_deg*Math.PI/180);
  ctx.beginPath();ctx.moveTo(0,-12);ctx.lineTo(9,10);ctx.lineTo(0,6);ctx.lineTo(-9,10);
  ctx.closePath();ctx.strokeStyle='#06232d';ctx.lineWidth=3;ctx.stroke();ctx.fillStyle='white';ctx.fill();ctx.restore();
}

const marker=new Vector3();
export function markGate(trial,camera,hide){
  const el=$('gateMarker'),g=trial.target;
  el.hidden=true;
  if(hide||!g||trial.result)return;
  marker.set(g.x,trial.course.id==='keys'?4.5:1.75,g.z).project(camera);
  if(marker.z>1||marker.z<0||Math.abs(marker.x)>.95||Math.abs(marker.y)>.96)return;
  const y=(1-marker.y)*camera.viewportHeight*.5;
  if(y<95)return;
  el.style.left=(marker.x+1)*50+'%';
  el.style.top='calc(var(--top) + '+y+'px)';
  el.firstElementChild.textContent=trial.next||'Line';
  el.hidden=false;
}

export function raceDisplay(trial,r){
  const el=$('race'),{course,result,target:g}=trial;
  el.hidden=!g&&!result;
  if(el.hidden)return;
  if(result){
    if(el.dataset.state!==result){
      const best=Math.min(...trial.splits.map((t,i)=>t-(trial.splits[i-1]??0)));
      const title=result==='Finished'&&trial.pace?(trial.delta<=0?'You won':'Ghost won'):result;
      el.innerHTML=`<div><strong>${title}</strong>
        ${result==='Finished'?`<b>${format(trial.time)}</b>Best lap ${format(best)}`:''}
        </div><button class="primary" id="retry">Restart</button><button class="soft" id="newRace">Adventures</button>`;
      $('retry').onclick=()=>$('restart').click();
      $('newRace').onclick=()=>$('adventures').click();
      el.dataset.state=result;
    }
    return;
  }
  if(el.dataset.state!=='running'){
    el.dataset.state='running';
    el.innerHTML='<canvas id="courseMap" width="176" height="176" aria-label="Course map"></canvas><div><strong id="lap"></strong><b id="raceTime"></b><span id="nextGate"></span><span id="paceGap"></span></div><i id="courseArrow">↑</i>';
  }
  const dx=g.x-r.east_m,dz=g.z+r.north_m;
  const missed=dx*g.dx+dz*g.dz<0;
  const angle=Math.atan2(dx,-dz)*180/Math.PI-r.heading_deg;
  $('lap').textContent='Lap '+(trial.splits.length+1)+' / '+course.laps;
  $('raceTime').textContent=format(trial.time);
  $('paceGap').textContent=!trial.pace?'':trial.delta===null?'Ghost '+format(trial.pace.finish):
    Math.abs(trial.delta).toFixed(2)+' s '+(trial.delta<=0?'ahead':'behind');
  $('courseArrow').style.transform='rotate('+angle+'deg)';
  $('nextGate').textContent=(missed?'Re-enter ':'')+(trial.next?'Gate '+trial.next:'Line')+' · '+Math.round(Math.hypot(dx,dz))+' m';
  drawCourse($('courseMap'),trial,r);
}
