import {hours,download} from './instruments.js';
import {cloudList} from './clouds.js';
import {Vector3} from 'three';
import {levelProperties} from './mass-ui.js';
import {defaults,waterColors,toneMaps,cloudDetails} from './storage.js';
const $=id=>document.getElementById(id);
const slider=(key,label,min,max,step,value)=>`<label class="slider"><span>${label}<output id="out-${key}"></output></span><input id="set-${key}" aria-label="${label}" type="range" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
const option=(id,label,pairs,current)=>`<label class="field">${label}<select id="${id}">${pairs.map(([value,name])=>`<option value="${value}" ${value===current?'selected':''}>${name}</option>`).join('')}</select></label>`;
const check=(id,label,state)=>`<label class="check">${label}<input type="checkbox" id="${id}" ${state?'checked':''}></label>`;
function bind(key,env,update,format){
  const el=$('set-'+key);
  const refresh=()=>{
    el.value=env[key];
    el.style.setProperty('--val',100*(env[key]-Number(el.min))/(Number(el.max)-Number(el.min))+'%');
    const display=format(env[key]);
    $('out-'+key).textContent=display;
    el.setAttribute('aria-valuetext',display);
  };
  el.oninput=()=>{env[key]=Number(el.value);refresh();update(key)};
  refresh();return refresh;
}
const unmutedLevels=new WeakMap();
export function renderOptions(env,cine,sound){
  $('editor').innerHTML=`
    <div class="split" id="soundHeader">
      <h3>Sound</h3><output id="soundStatus"></output>
      <button class="soft" id="soundToggle">Enable sound</button>
    </div>
    ${slider('volume','Master volume',0,1,.01,env.volume)}
    ${slider('engineVolume','Engines',0,1,.01,env.engineVolume)}
    ${slider('waterVolume','Water &amp; weather',0,1,.01,env.waterVolume)}
    <hr><h3>Camera effects</h3>
    ${slider('blur','Motion blur strength',0,2,.05,env.blur)}
    <div class="seg" id="blurPresets" role="group" aria-label="Motion blur presets">
      <button>Off</button><button>Default</button><button>Strong</button>
    </div>
    <p>Blur affects the view, keeping instruments sharp. Save the project to keep your settings.</p>
    <hr><h3>Colour precision</h3>
    <output id="colourPrecision"></output>
    <p>The renderer uses the highest precision supported by this device. Display colour depth is separate.</p>`;
  const toggle=$('soundToggle'),status=$('soundStatus');
  let willMute=false;
  function updateSound(){
    const state=sound.state,muted=!env.volume||(!env.engineVolume&&!env.waterVolume);
    const label=state==='unavailable'?'Unavailable':muted?'Muted':
      state==='running'?'On':state==='locked'?'Off':'Paused';
    if(status.textContent!==label)status.textContent=label;
    // Audio can unlock on pointerdown. Keep the original action until click.
    if(toggle.matches(':active'))return;
    willMute=state==='running'&&!muted;
    const action=muted?'Unmute':willMute?'Mute':'Enable sound';
    if(toggle.textContent!==action)toggle.textContent=action;
    toggle.hidden=state==='unavailable';
  }
  const levels=['volume','engineVolume','waterVolume'].map(key=>
    bind(key,env,updateSound,v=>Math.round(v*100)+'%'));
  toggle.onclick=()=>{
    if(willMute){
      unmutedLevels.set(env,env.volume);
      env.volume=0;
    }else{
      if(!env.volume)env.volume=unmutedLevels.get(env)??defaults.volume;
      if(!env.engineVolume&&!env.waterVolume){
        env.engineVolume=defaults.engineVolume;
        env.waterVolume=defaults.waterVolume;
      }
      sound.unlock();
    }
    levels.forEach(refresh=>refresh());
    updateSound();
  };
  const presets=[0,defaults.blur,1.5];
  const buttons=$('blurPresets').querySelectorAll('button');
  const select=()=>buttons.forEach((button,i)=>{
    const active=env.blur===presets[i];
    button.classList.toggle('on',active);
    button.setAttribute('aria-pressed',String(active));
  });
  const refresh=bind('blur',env,select,value=>Math.round(value*100)+'%');
  buttons.forEach((button,i)=>{
    button.title=Math.round(presets[i]*100)+'%';
    button.onclick=()=>{env.blur=presets[i];refresh();select()};
  });
  select();
  const precision=$('colourPrecision');
  const update=()=>{
    updateSound();
    if(precision.textContent!==cine.formatLabel)precision.textContent=cine.formatLabel;
  };
  update();
  return update;
}
export function waves(env,sea,change,external,body){
  const presets=[['Flat',0,4,0,0],['Breeze',.3,4.7,4,.5],['Swell',1.5,8,7,.2],['Storm',4.5,9,23,.9]];
  $('editor').innerHTML=`
    <div class="split"><h3>Sea state</h3><span style="color:var(--a);font-size:12px">${external.enabled?'External grid':'Gerstner waves'}</span></div>
    <div class="seg">${presets.map(([n])=>'<button>'+n+'</button>').join('')}</div>
    <button class="soft" id="headSeas">Head seas · Spray test</button>
    ${slider('sprayGain','Bow spray',0,2,.05,env.sprayGain)}
    ${slider('driveSprayGain','Stern spray &amp; rooster tail',0,2,.05,env.driveSprayGain)}
    ${slider('crestSprayGain','Wind-blown crest spray',0,2,.05,env.crestSprayGain)}
    ${slider('wave','Significant height',0,8,.05,env.wave)}
    ${slider('period','Peak period',1.5,18,.1,env.period)}
    ${slider('choppiness','Choppiness',0,1,.01,env.choppiness)}
    ${slider('steepness','Steepness',0,1,.01,env.steepness)}
    <p id="waveinfo"></p>
    ${check('interaction','Hull interaction',env.interaction)}
    ${slider('grip','Lateral grip',0,2,.05,env.grip)}
    <p id="slipAlert" class="warn" hidden>Low grip can let the stern slide out in hard turns. Aster 12 uses 100% as its baseline.</p>
    <p>Grip scales the extra sideways water force. At 0% the hull still experiences panel pressure and friction. Head seas sends waves toward the bow at the current heading. Spray sliders affect visibility only. Strong winds strip spray from steep crests in Storm.</p>
    <hr><h3>Wind &amp; direction</h3>
    ${slider('wind','Wind speed',0,40,.1,env.wind)}
    ${slider('direction','Wave travel bearing',0,359,1,env.direction)}
    ${check('windLinked','Wind follows wave direction',env.windLinked)}
    ${slider('windDirection','Wind travel bearing',0,359,1,env.windDirection)}
    <p>Both bearings point toward the direction of travel, clockwise from north. A wind bearing of 180° blows south.</p>
    ${check('windage','Air resistance & wind loads',env.windage)}
    ${slider('airCdFront','Headwind drag coefficient',0,2,.05,env.airCdFront)}
    ${slider('airCdAft','Tailwind drag coefficient',0,2,.05,env.airCdAft)}
    ${slider('airCdSide','Side drag coefficient',0,2,.05,env.airCdSide)}
    <p>Air resistance depends on apparent wind and exposed area. The defaults are published speedboat estimates. A boat moving through still air feels drag.</p>
    ${external.available?check('provider','Use local height provider',external.enabled):''}
    <hr><h3>Water appearance</h3>
    ${option('waterColor','Water colour',waterColors,env.waterColor)}
    ${slider('reach','Distant waves',0,2,.05,env.reach)}
    ${slider('microWaves','Animated wave detail',0,2,.05,env.microWaves)}
    ${slider('detail','Wind ripples',0,1.5,.01,env.detail)}
    ${slider('whitecaps','Whitecaps',0,2,.01,env.whitecaps)}
    <p>Raise Distant waves to keep swell and whitecaps visible farther out. Clear lagoon adds a shallow-water tint. Appearance controls leave water heights and loads unchanged.</p>`;
  function reflect(){
    $('slipAlert').hidden=env.grip>=1;
    $('editor').querySelectorAll('.seg button').forEach((el,i)=>{
      const [,h,t,w,c]=presets[i];el.classList.toggle('on',env.wave===h&&env.period===t&&env.wind===w&&env.choppiness===c);
    });
    $('waveinfo').textContent='Peak wavelength '+(9.80665*env.period**2/(2*Math.PI)).toFixed(1)+' m'+(sea.chop+1e-4<env.steepness?' · Steepness limited to '+sea.chop.toFixed(2)+' to prevent folding.':'');
  }
  const bearing=v=>Math.round(v)+'° '+['N','NE','E','SE','S','SW','W','NW'][Math.round(v/45)%8];
  const percent=v=>Math.round(v*100)+'%';
  const input=()=>{
    change();
    $('set-windDirection').disabled=env.windLinked;
    refreshWind();
    reflect();
  };
  const refreshWind=bind('windDirection',env,input,bearing);
  $('set-windDirection').disabled=env.windLinked;
  bind('sprayGain',env,()=>{},percent);
  bind('driveSprayGain',env,()=>{},percent);
  bind('crestSprayGain',env,()=>{},percent);
  bind('grip',env,input,percent);
  bind('airCdFront',env,input,v=>v.toFixed(2));
  bind('airCdAft',env,input,v=>v.toFixed(2));
  bind('airCdSide',env,input,v=>v.toFixed(2));
  const refresh=[
    ['wave',v=>v.toFixed(2)+' m'],['period',v=>v.toFixed(1)+' s'],
    ['choppiness',v=>Math.round(v*100)+'%'],['steepness',v=>v.toFixed(2)],
    ['wind',v=>v.toFixed(1)+' m/s'],
    ['direction',bearing]
  ].map(([key,f])=>bind(key,env,input,f));
  $('editor').querySelectorAll('.seg button').forEach((el,i)=>el.onclick=()=>{
    const [,wave,period,wind,choppiness]=presets[i];Object.assign(env,{wave,period,wind,choppiness});refresh.forEach(fn=>fn());input();
  });
  $('interaction').onchange=e=>{env.interaction=e.target.checked;change()};
  $('headSeas').onclick=()=>{
    const f=new Vector3(0,0,-1).applyQuaternion(body.q);
    const direction=Math.round(Math.atan2(f.x,-f.z)*180/Math.PI+540)%360;
    Object.assign(env,{direction,wave:1.25,period:4.7,wind:8,choppiness:.9});
    refresh.forEach(fn=>fn());input();
  };
  $('windage').onchange=e=>{env.windage=e.target.checked;change()};
  $('windLinked').onchange=e=>{env.windLinked=e.target.checked;input()};
  const appearance=key=>sea.set({[key]:env[key]});
  $('waterColor').onchange=e=>{env.waterColor=e.target.value;appearance('waterColor')};
  for(const key of ['reach','microWaves','detail','whitecaps'])bind(key,env,appearance,v=>Math.round(v*100)+'%');
  if($('provider'))$('provider').onchange=e=>external.set(e.target.checked);
  reflect();
}
export function lights(env,change){
  const presets=[['Day',15.5],['Sunset',17.8],['Night',23]];
  const airPresets=[
    ['Clear',{haze:.55,fog:0,fogHeight:55,rays:1}],
    ['Mist',{haze:1.3,fog:.34,fogHeight:65,rays:1}],
    ['Fog',{haze:1.1,fog:.78,fogHeight:45,rays:1}],
    ['Sun shafts',{haze:.95,fog:.2,fogHeight:110,rays:1.6,hour:17.5,cycle:0,cloud:'cumulus',seed:18,cloudCover:1.2}]
  ];
  const weatherPresets=[
    ['Dry',{rain:0,lightning:0}],['Drizzle',{rain:2,lightning:0}],
    ['Rain',{rain:18,lightning:0}],['Thunderstorm',{rain:48,lightning:.8}]
  ];
  $('editor').innerHTML=`
    <div id="lightControls">
      <h3>Light presets</h3>
      <div class="seg" id="lightPresets">${presets.map(([name])=>'<button>'+name+'</button>').join('')}</div>
      ${slider('hour','Local time',0,23.99,.01,env.hour)}
      <div class="grid2">
        ${option('cycle','24-hour cycle',[[0,'Manual time'],[1,'Real time'],[60,'24 minutes per day'],[240,'6 minutes per day'],[1440,'1 minute per day']],env.cycle)}
        ${option('toneMap','Tone mapping',toneMaps,env.toneMap)}
      </div>
      <div class="row" id="exposureRow">
        ${slider('exposure','Exposure',-3,3,.1,env.exposure)}
        <button class="soft" id="resetExposure" aria-label="Reset exposure" title="Reset exposure to 0 EV">Reset</button>
      </div>
      <p>+1 EV doubles the light before tone mapping.</p>
      <hr><h3>Atmosphere</h3>
      <div class="seg" id="airPresets" role="group" aria-label="Atmosphere presets">
        ${airPresets.map(([name])=>'<button>'+name+'</button>').join('')}
      </div>
      <div id="airControls">
        ${slider('haze','Aerosol haze',0,3,.05,env.haze)}
        ${slider('fog','Sea fog density',0,1,.01,env.fog)}
        ${slider('fogHeight','Fog scale height',5,250,5,env.fogHeight)}
        ${slider('rays','God rays',0,2,.05,env.rays)}
      </div>
      <p>Lower scale heights keep fog close to the sea. The Sun shafts preset sets manual time to 17:30 with cumulus clouds at 120% coverage.</p>
      <hr><h3>Weather</h3>
      <div class="seg" id="weatherPresets" role="group" aria-label="Weather presets">
        ${weatherPresets.map(([name])=>'<button>'+name+'</button>').join('')}
      </div>
      <div id="weatherControls">
        ${slider('rain','Rain rate',0,100,1,env.rain)}
        ${slider('lightning','Lightning',0,1,.05,env.lightning)}
      </div>
      <p id="weatherHelp">Thunderstorm darkens the sky and keeps your wave and wind settings. Lightning causes intermittent flashes. Set it to zero to disable flashes and thunder.</p>
      <hr><h3 title="Volume rendering by Lovis Odin">Cloud Lab</h3>
      <div class="grid2">
        ${option('formation','Cloud formation',[['clear','Clear sky'],...cloudList],env.cloud)}
        ${option('cloudDetail','Cloud detail',cloudDetails,env.cloudDetail)}
      </div>
      ${slider('cloudCover','Cloud coverage',0,1.5,.05,env.cloudCover)}
      <div class="row"><label class="field" style="flex:1">Formation seed<input id="seed" type="number" value="${env.seed}" min="0" max="4294967295" step="1"></label><button class="soft" style="align-self:end" id="newSeed">Randomise</button></div>
      <p>100% keeps the selected formation’s coverage. Ultra adds fine detail and takes longer to render.</p>
    </div>
    <hr><h3>Hull lighting</h3>
    ${slider('ao','Ambient occlusion',0,2,.05,env.ao)}
    ${slider('gi','Global illumination',0,2,.05,env.gi)}
    <p>Ambient occlusion shades recesses. Global illumination adds reflected colour from nearby surfaces and water. Set either to zero for comparison.</p>`;
  for(const key of ['ao','gi'])bind(key,env,()=>{},v=>Math.round(v*100)+'%');
  const manually=()=>{env.cycle=0;$('cycle').value=0;refresh();change()};
  const time=bind('hour',env,manually,hours);
  const buttons=$('lightPresets').querySelectorAll('button');
  buttons.forEach((b,i)=>b.onclick=()=>{env.hour=presets[i][1];manually()});
  $('cycle').onchange=e=>env.cycle=Number(e.target.value);
  $('toneMap').onchange=e=>env.toneMap=e.target.value;
  const exposure=bind('exposure',env,()=>{},v=>(v>0?'+':'')+v.toFixed(1)+' EV');
  $('resetExposure').onclick=()=>{env.exposure=defaults.exposure;exposure()};
  $('formation').onchange=e=>{env.cloud=e.target.value;change()};
  $('cloudDetail').onchange=e=>{env.cloudDetail=Number(e.target.value);change()};
  const percent=v=>Math.round(v*100)+'%';
  const cover=bind('cloudCover',env,change,percent);
  $('newSeed').onclick=()=>{$('seed').value=env.seed=Math.floor(Math.random()*50000);change()};
  $('seed').onchange=e=>{if(e.target.value&&e.target.checkValidity())env.seed=Number(e.target.value);else e.target.value=env.seed;change()};
  function presetGroup(id,choices,formats){
    const buttons=$(id).querySelectorAll('button');
    const sliders=Object.entries(formats).map(([key,format])=>bind(key,env,()=>{refresh();change()},format));
    buttons.forEach((button,i)=>{
      const [,settings]=choices[i];
      if(settings.cloud)button.title='Set manual time to 17:30, cumulus seed 18 and 120% cloud coverage';
      button.onclick=()=>{
        Object.assign(env,settings);
        sliders.forEach(update=>update());
        if(settings.cloud){
          $('cycle').value=env.cycle;
          $('formation').value=env.cloud;
          $('seed').value=env.seed;
          cover();
        }
        refresh();change();
      };
    });
    return ()=>buttons.forEach((button,i)=>{
      const settings=choices[i][1];
      const active=Object.keys(settings).every(key=>env[key]===settings[key]);
      button.classList.toggle('on',active);
      button.setAttribute('aria-pressed',String(active));
    });
  }
  const refreshAir=presetGroup('airPresets',airPresets,{
    haze:percent,fog:percent,fogHeight:v=>v+' m',rays:percent
  });
  const refreshWeather=presetGroup('weatherPresets',weatherPresets,{
    rain:v=>v+' mm/h',lightning:v=>v?percent(v):'Off'
  });
  $('set-lightning').setAttribute('aria-describedby','weatherHelp');
  $('weatherPresets').lastElementChild.setAttribute('aria-describedby','weatherHelp');
  function refresh(){
    time();
    buttons.forEach((b,i)=>{
      const active=Math.abs(env.hour-presets[i][1])<.01;
      b.classList.toggle('on',active);
      b.setAttribute('aria-pressed',String(active));
    });
    refreshAir();
    refreshWeather();
  }
  refresh();
  return refresh;
}
export function dataEditor({boat,body,rec,env,sea,xray,escape,clockNow,notify,wakeMap,isMap}){
  const properties=levelProperties(boat.triangles,body.designDraft);
  const impacts=[
    ['bow_slam_N','Bow slam','kN',.001],['bow_peak_N','Peak over 1 s','kN',.001],
    ['bow_impulse_Ns','Bow impulse per step','N·s',1],['bow_power_W','Impact power','kW',.001],
    ['leeway_deg','Leeway','°',1,true],['sway_mps','Sideways speed','m/s',1,true],
    ['grip_N','Lateral grip','kN',.001,true],['grip_yaw_Nm','Grip yaw moment','kN·m',.001,true],
    ['yaw_rate_dps','Yaw rate','°/s',1,true],['turn_rate_radius_m','Est. turn radius','m',1],
    ['leg_side_N','Drive leg side force','kN',.001,true],['drive_yaw_Nm','Drive yaw moment','kN·m',.001,true],
    ['lateral_area_m2','Immersed side area','m²',1]
  ];
  const winds=[
    ['apparent_wind_mps','Apparent wind','m/s',1],['air_forward_N','Forward air force','N',1,true],
    ['air_side_N','Side air force','N',1,true],['air_yaw_Nm','Yaw moment','N·m',1,true],
    ['air_heel_Nm','Heel moment','N·m',1,true],['air_front_m2','Exposed front','m²',1],
    ['air_side_m2','Exposed side','m²',1]
  ];
  const rows=[
    ['draft_m','Max. immersion','m',1],['waterline_length_m','Waterline length','m',1],['waterline_beam_m','Waterline beam','m',1],
    ['bow_wave_m','Bow wave','m',1,true],
    ['wake_crest_m','Generated crest','m',1,true],['wake_trough_m','Generated trough','m',1,true],
    ['displacement_m3','Displacement','m³',1],['wetted_m2','Wetted area','m²',1],['buoyancy_N','Buoyancy','kN',.001],
    ['weight_N','Weight','kN',.001],['thrust_N','Total drive thrust','kN',.001],['friction_N','Skin friction','kN',.001],
    ['pressure_N','Pressure drag','kN',.001],['slamming_N','Slamming','kN',.001]
  ];
  $('editor').innerHTML=`
  <div class="split"><h3>Waterline</h3><button class="soft ${env.xray?'active':''}" id="toggleWire">X-ray</button></div>
  ${env.xray?`<p><span style="color:var(--a)">Mint line</span> · Surface intersection<br><span class="warn">Amber point</span> · Centre of gravity
    ${env.interaction?'<br><span style="color:#ff936f">Coral</span> · Raised water &nbsp; <span style="color:#839eff">Blue</span> · Depression<br>Wake map contours every 0.10 m':''}</p>`:''}
  ${env.interaction?'<div class="grid2"><button class="soft" id="wakeMap">Wake map</button><button class="soft" id="wakeCSV">Wake grid CSV</button></div>':''}
  <dl>${rows.map(([key,label])=>`<div><dt>${label}</dt><dd id="stat-${key}"></dd></div>`).join('')}</dl>
  <p>${env.interaction?'Bow wave measures the rise just outside the leading 12% of hull length from first contact. Generated crest and trough show the largest rise and drop caused by the hull across the local water surface, relative to the incoming waves.':'Hull interaction is off. Bow wave, crest and trough are zero.'}</p>
  <h3>Bow impact &amp; drift</h3>
  <dl>${impacts.map(([key,label])=>`<div><dt>${label}</dt><dd id="stat-${key}"></dd></div>`).join('')}</dl>
  <p>Bow slam sums forward panel impact loads. Leeway uses water-relative speed. Positive sideways values point to starboard. Grip is the added hull force. Drive yaw includes all installed units. Speed divided by yaw rate estimates radius in a steady turn.</p>
  <h3>Air loads</h3>
  <dl>${winds.map(([key,label])=>`<div><dt>${label}</dt><dd id="stat-${key}"></dd></div>`).join('')}</dl>
  <p>Positive moments turn the bow to starboard or heel the hull to starboard. Exposed areas are estimated from the model.</p>
  <div class="split"><h3>Last 30 seconds</h3><small><span style="color:var(--a)">Pitch</span> · <span class="warn">Roll</span></small></div>
  <canvas id="trace" width="590" height="190"></canvas>
  <div class="grid2"><button class="primary" id="csv">Export trial CSV</button>
    <button class="soft" id="wlCSV">Waterline CSV</button></div>
  <hr><h3>Still-water reference</h3>
  <dl><div><dt>Level draft</dt><dd>${body.designDraft.toFixed(3)} m</dd></div>
  <div><dt>Waterplane</dt><dd>${properties?.area.toFixed(2)??'—'} m²</dd></div>
  <div><dt>Transverse GM</dt><dd>${properties&&!body.stats.overloaded?(properties.KM-boat.cg[1]).toFixed(3)+' m':'—'}</dd></div>
  <div><dt>Hull faces</dt><dd>${(boat.triangles.length/9).toLocaleString('en-GB')}</dd></div></dl>
  <p>${boat.approximate?'Approximate station envelope. ':''}GM assumes a level waterplane and rigid loads. Dynamic pressure, friction and impact values sum the magnitudes of panel forces.</p>
  ${(boat.warnings||[]).map(w=>'<p class="warn">'+escape(w)+'</p>').join('')}`;
  $('toggleWire').onclick=xray;$('csv').onclick=()=>rec.csv();
  const map=$('wakeMap');
  if(map){
    map.onclick=wakeMap;
    $('wakeCSV').onclick=()=>{
      const field=sea.interaction;
      if(!field.active){notify('No hull waves at this instant.');return}
      const {x,y,z:step,w:n}=field.rect;
      const data=['time_s,east_m,north_m,incident_m,hull_change_m,surface_m,hull_east_m_s,hull_north_m_s,hull_up_m_s'];
      const t=clockNow().toFixed(6),sample={};
      for(let i=0;i<n*n;i++){
        const east=x+step*(i%n-n/2),south=y+step*(Math.floor(i/n)-n/2);
        const surface=sea.sample(east,south,sample).h;
        const delta=field.height[i];
        data.push([t,...[east,-south,surface-delta,delta,surface,
          field.east[i],-field.south[i],field.vertical[i]].map(value=>value.toFixed(7))].join(','));
      }
      download(data.join('\r\n'),'Keel-wake.csv','text/csv');
    };
  }
  $('wlCSV').onclick=()=>{
    if(!body.waterline.length){notify('No hull intersection at the current water level.');return}
    const data=['time_s,segment,end,x_starboard_m,y_above_keel_m,z_aft_m,east_m,height_m,north_m'];
    const inv=body.q.clone().invert(),local=new Vector3(),t=clockNow().toFixed(6);
    for(let i=0;i<body.waterline.length;i+=3){
      const [x,y,z]=body.waterline.slice(i,i+3);
      local.set(x,y,z).sub(body.pos).applyQuaternion(inv).add(body.cg);
      data.push([t,Math.floor(i/6),i%6===0?'A':'B',...[...local.toArray(),x,y,-z].map(x=>x.toFixed(7))].join(','));
    }
    download(data.join('\r\n'),'Keel-waterline.csv','text/csv');
  };
  const parameters=[...rows,...impacts,...winds];
  return r=>{
    if(map)map.textContent=isMap()?'Side view':'Wake map';
    for(const [key,,unit,scale,signed] of parameters){
      if(key==='turn_rate_radius_m'&&r[key]===0){$('stat-'+key).textContent='—';continue}
      const value=r[key]*scale;
      const label=signed ? (Math.abs(value)<.0005?'0.000':(value>0?'+':'')+value.toFixed(3)) : value.toFixed(2);
      $('stat-'+key).textContent=label+' '+unit;
    }
    rec.render($('trace'));
  };
}
