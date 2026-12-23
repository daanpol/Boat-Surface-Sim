import {filmStocks,filmDefaults,filmKnobs} from './film.js';
import {finishes,finishDefaults,finishRanges} from './finish-settings.js';
import {minHz,maxHz} from './frame-limiter.js';
import {waveRates} from './wave-clock.js';
import {singleLayer,seaState} from './wave-settings.js';
import {wavePanels,bindLayers,showLayers,bindLibrary,surfaceControls,trailControls} from './wave-editor.js';
import {engineSampleControls} from './engine-samples.js';
import {filterSteps} from './water-filter.js';
import {aaOptions,shadowOptions,reflectionOptions,upscaleOptions,graphicsDefaults} from './graphics.js';
import {hours,download,exportWakeGrid} from './instruments.js';
import {cloudList,marineFormation} from './clouds.js';
import {Vector3} from 'three';
import {levelProperties} from './mass-ui.js';
import {lightFoam,originalFoam,defaults,audioDefaults,pilotDefaults,pilotRanges,waterColors,toneMaps,cloudDetails,sprayVolumes,waterResolutions,wakeResolutions,
  resolutionDefaults,triangleOptions,spectralResolutions,wakeSpacings} from './storage.js';
import {waterProfile,internalMaps,mapSizes} from './water-resolution.js';
import {tropicalPreset,windSeaPreset,seabeds,usesSandbanks} from './water-settings.js';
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
export function renderOptions(env,cine,sound,sea,changeResolution,body,boat,frameLimit){
  const headSliders=[
    ['headStrength','Head motion strength'],['headRoll','Roll levelling'],
    ['headPitch','Pitch levelling'],['lookAhead','Look into turns']
  ];
  const pilotSlider=(key,label)=>slider(key,label,...pilotRanges[key],.01,env[key]);
  $('editor').innerHTML=`
    <div id="frameControls">
      <div class="split">
        <h3><label for="frameLimit">Frame limit</label></h3>
        <output id="frameRate" for="frameLimit set-frameLimit"></output>
      </div>
      <div id="frameInputs">
        <div class="slider"><input id="set-frameLimit" type="range" min="${minHz}" max="${maxHz}" step="1" aria-label="Frame limit slider"></div>
        <input id="frameLimit" type="number" inputmode="decimal" min="${minHz}" max="${maxHz}" step="any" aria-describedby="frameHelp">
        <span>Hz</span>
      </div>
      <p id="frameHelp">Enter ${minHz}–${maxHz} Hz for the whole view. Wave FPS is separate. Your display and hardware determine the actual rate.</p>
    </div>
    <hr>
    <div class="split" id="graphicsHeader">
      <h3>Rendering</h3>
      <button class="soft" id="graphicsReset" aria-label="Reset rendering settings">Reset</button>
    </div>
    <div id="graphicsControls">
      ${option('antiAliasing','Anti-aliasing',aaOptions.filter(([id])=>cine.supported(id)||id===env.antiAliasing),env.antiAliasing)}
      ${option('anisotropy','Water mipmaps',filterSteps.map(n=>[n,n+'×']),env.anisotropy)}
      ${option('waterReflections','Water reflections',reflectionOptions,env.waterReflections)}
      <div id="reflectionControls">${slider('reflectionRoughness','Reflection roughness',0,1,.01,env.reflectionRoughness)}</div>
      ${option('rayShadows','Sun shadows',shadowOptions,env.rayShadows)}
      ${check('waterShadows','Shadows on water',env.waterShadows)}
      ${option('upscaler','AMD FidelityFX',upscaleOptions,env.upscaler)}
      <div id="fsrControls">${slider('fsrSharpness','FSR sharpness',0,1,.05,env.fsrSharpness)}</div>
      <output id="renderInfo" for="antiAliasing anisotropy waterReflections rayShadows waterShadows upscaler"></output>
      <p class="warn" id="graphicsWarning" role="status" hidden></p>
      <details id="graphicsHelp"><summary>Rendering details</summary>
        <p id="aaHelp"></p>
        <p>Water mipmaps use anisotropic filtering to keep ripples and foam sharp at shallow viewing angles. 1× retains the original filtering. Higher levels can increase GPU load.</p>
        <p>Water reflections use a planar mirror or trace rays from the wave surface to the hull. Medium traces one ray where the boat has a light tracing model and mirrors it otherwise. High always traces, with three rays. Adding roughness spreads 5 or 13 rays across the reflected hull. This costs more GPU time. Islands and other scenery keep their planar reflections.</p>
        <p>Ray-traced sun shadows test the hull against sunlight and add contact shadows for nearby scenery. High casts three rays per sample. X-ray and underwater views skip this pass.</p>
        <p>Enable Shadows on water for object and cloud shadows on the sea. Turning it off saves GPU time and keeps reflections and shadows on boats and islands active.</p>
        <p>FSR 1 renders at a lower resolution and sharpens the upscaled image. It works with the selected anti-aliasing mode. NVIDIA DLSS needs a native renderer and is unavailable in WebGL.</p>
      </details>
    </div>
    <hr><h3>Spray rendering</h3>
    ${option('sprayVolume','Volumetric spray',sprayVolumes,env.sprayVolume)}
    <p>Sets the quality of mist from breaking crests, bow impacts and drive spray. The Waves panel controls each source separately.</p>
    <hr><h3>Colour precision</h3>
    <output id="colourPrecision"></output>
    <p>The renderer uses the highest precision supported by this device. Display colour depth is separate.</p>
    <hr>
    <div class="split">
      <h3>Water &amp; wake</h3>
      <button class="soft" id="resolutionReset" aria-label="Reset water and wake settings">Reset defaults</button>
    </div>
    <div class="grid2" id="resolutionSettings">
      ${option('waterResolution','Water resolution',waterResolutions,env.waterResolution)}
      ${option('waterTriangles','Water triangles',triangleOptions,env.waterTriangles)}
      ${option('spectralResolution','Spectral resolution',spectralResolutions,env.spectralResolution)}
      <output id="waterMeshInfo" for="waterResolution waterTriangles spectralResolution"></output>
      <output id="waterBackend"></output>
      <p id="spectralStatus" role="status" hidden>Preparing the first wave spectrum…</p>
      ${option('wakeResolution','Hull wave grid',wakeResolutions,env.wakeResolution)}
      ${option('wakeSpacing','Grid spacing',wakeSpacings,env.wakeSpacing)}
      <output id="wakeGridInfo" for="wakeResolution wakeSpacing"></output>
      <p id="wakeLimit" class="warn" role="status" hidden></p>
      <p id="resolutionHelp">Auto follows the water preset for graphics and hull size for spacing. Larger grids use more CPU time and memory. Hull grid settings affect loads.</p>
      <p id="resolutionWarning" class="warn" role="status" hidden>High resolutions can slow the simulation below real time or exhaust device memory.</p>
    </div>
    <hr>
    <details id="internalMaps">
      <summary>Internal wave resolutions</summary>
      <p>Auto shows the current size. The three FFT maps follow Spectral resolution unless you override them. The spray map shares the wake width.</p>
      <div class="grid2">${Object.entries(internalMaps).map(([key,[label,sizes]])=>
        option(key,label,[[0,'Auto'],...sizes.map(n=>[n,mapLabel(key,n)])],env[key])).join('')}</div>
    </details>
    <hr><h3 id="cameraTitle">Camera effects</h3>
    ${slider('blur','Motion blur strength',0,2,.05,env.blur)}
    <div class="seg" id="blurPresets" role="group" aria-label="Motion blur presets">
      <button>Off</button><button>Default</button><button>Strong</button>
    </div>
    <p>Blur affects the view, keeping instruments sharp. Save the project to keep your settings.</p>
    <hr>
    <div class="split">
      <h3 id="pilotTitle">Pilot &amp; neck</h3>
      <button class="soft" id="pilotReset" aria-label="Reset pilot and neck settings">Reset</button>
    </div>
    <div role="group" aria-labelledby="pilotTitle" style="display:grid;gap:9px">
      <div class="grid2">
        ${check('headMotion','Head motion',env.headMotion)}
        ${check('headMeter','G-meter',env.headMeter)}
      </div>
      <p>Press 1 or choose Helm view in the camera menu. Levelling steadies the horizon as the boat rolls and pitches.</p>
      ${headSliders.map(([key,label])=>pilotSlider(key,label)).join('')}
      ${pilotSlider('neckStiffness','Neck stiffness')}
      <p>Stiffness changes the simulated head response and loads. The other sliders adjust the view. The G-meter and Data work with head motion off.</p>
    </div>
    <hr>
    <div class="split" id="soundHeader">
      <h3>Sound</h3><output id="soundStatus"></output>
      <button class="soft" id="soundToggle">Enable sound</button>
    </div>
    ${slider('volume','Master volume',0,1,.01,env.volume)}
    ${slider('engineVolume','Engines',0,1,.01,env.engineVolume)}
    ${slider('waterVolume','Water &amp; weather',0,1,.01,env.waterVolume)}
    ${slider('windVolume','Wind',0,1,.01,env.windVolume)}
    ${slider('heliVolume','Helicopter',0,1,.01,env.heliVolume)}
    <div id="engineSamples"></div>`;
  const number=$('frameLimit'),range=$('set-frameLimit'),meter=$('frameRate');
  function showRate(){
    const fps=frameLimit.measured;
    const label=fps==null?'Measuring…':fps.toFixed(1)+' FPS';
    if(meter.textContent!==label)meter.textContent=label;
  }
  function showLimit(editing=false){
    const hz=frameLimit.hz;
    if(!editing)number.value=hz;
    range.value=Math.round(hz);
    range.style.setProperty('--val',100*(hz-minHz)/(maxHz-minHz)+'%');
    range.setAttribute('aria-valuetext',hz+' Hz');
    showRate();
  }
  range.oninput=()=>{frameLimit.set(range.valueAsNumber);showLimit()};
  range.onchange=()=>frameLimit.save();
  number.oninput=()=>{
    if(!number.validity.valid||!number.value)return;
    frameLimit.set(number.valueAsNumber);
    showLimit(true);
  };
  number.onblur=number.onchange=()=>{
    frameLimit.set(number.valueAsNumber);
    frameLimit.save();
    showLimit();
  };
  number.onkeydown=e=>{if(e.key==='Enter')number.blur()};
  showLimit();
  const syncHeadControls=()=>{
    $('headMotion').checked=env.headMotion;
    $('headMeter').checked=env.headMeter;
    for(const [key] of headSliders)$('set-'+key).disabled=!env.headMotion;
  };
  const pilotRefresh=Object.keys(pilotRanges).map(key=>
    bind(key,env,()=>{},value=>Math.round(value*100)+'%'));
  $('headMotion').onchange=e=>{
    env.headMotion=e.target.checked;
    syncHeadControls();
    cine.reset();
  };
  $('headMeter').onchange=e=>{env.headMeter=e.target.checked};
  $('pilotReset').onclick=()=>{
    Object.assign(env,pilotDefaults);
    syncHeadControls();
    pilotRefresh.forEach(refresh=>refresh());
    cine.reset();
  };
  syncHeadControls();
  const aaHelp={
    off:'Edges are unfiltered.',
    edge:'A light filter smooths high-contrast edges on the vessel.',
    fxaa:'FXAA blends high-contrast edges in the current frame.',
    smaa:'SMAA follows edge patterns to smooth sloping lines.',
    taa:'TAA combines successive frames using camera, hull and water motion. Pausing switches to single-frame filtering for inspection.'
  };
  const showGraphics=()=>{
    $('fsrControls').hidden=env.upscaler==='native';
    $('aaHelp').textContent=(aaHelp[env.antiAliasing]??'MSAA samples triangle edges multiple times per pixel.')+
      ' Available MSAA levels depend on colour and depth buffer support.';
  };
  const filter=$('anisotropy');
  let displayedLimit;
  function showFilter(){
    const limit=sea.filterLimit??16;
    displayedLimit=limit;
    for(const option of filter.options)option.disabled=Number(option.value)>limit;
    filter.value=Math.min(env.anisotropy,limit);
    filter.disabled=limit===1;
  }
  const refreshRoughness=bind('reflectionRoughness',env,applyWaterGraphics,v=>v?Math.round(v*100)+'%':'Sharp');
  function showReflectionControls(){
    $('reflectionControls').hidden=env.waterReflections==='off';
  }
  showReflectionControls();
  function applyWaterGraphics(){
    showReflectionControls();
    sea.set({anisotropy:env.anisotropy,waterShadows:env.waterShadows,waterReflections:env.waterReflections,reflectionRoughness:env.reflectionRoughness});
    showFilter();
    cine.reset();
  }
  filter.onchange=()=>{
    env.anisotropy=Number(filter.value);
    applyWaterGraphics();
  };
  showFilter();
  $('waterReflections').onchange=e=>{
    env.waterReflections=e.target.value;
    applyWaterGraphics();
  };
  $('waterShadows').onchange=e=>{
    env.waterShadows=e.target.checked;
    applyWaterGraphics();
  };
  const refreshSharpness=bind('fsrSharpness',env,()=>{},v=>Math.round(v*100)+'%');
  for(const key of ['antiAliasing','rayShadows','upscaler']){
    $(key).onchange=e=>{env[key]=e.target.value;cine.reset();showGraphics()};
  }
  $('graphicsReset').onclick=()=>{
    Object.assign(env,graphicsDefaults);
    frameLimit.set(maxHz);frameLimit.save();showLimit();
    for(const key of ['antiAliasing','rayShadows','waterReflections','upscaler'])$(key).value=env[key];
    $('waterShadows').checked=env.waterShadows;
    refreshSharpness();refreshRoughness();showGraphics();applyWaterGraphics();
  };
  showGraphics();
  engineSampleControls($('engineSamples'),sound,boat);
  const toggle=$('soundToggle'),status=$('soundStatus');
  const buses=Object.keys(audioDefaults).filter(k=>k!=='volume');
  const silent=()=>buses.every(k=>!env[k]);
  let willMute=false;
  function updateSound(){
    const state=sound.state,muted=!env.volume||silent();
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
  const levels=['volume',...buses].map(key=>
    bind(key,env,updateSound,v=>Math.round(v*100)+'%'));
  toggle.onclick=()=>{
    if(willMute){
      unmutedLevels.set(env,env.volume);
      env.volume=0;
    }else{
      if(!env.volume)env.volume=unmutedLevels.get(env)??defaults.volume;
      if(silent()){
        for(const key of buses)env[key]=audioDefaults[key];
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
  $('sprayVolume').onchange=e=>{env.sprayVolume=e.target.value};
  const resolutionKeys=Object.keys(resolutionDefaults);
  const spectralStatus=$('spectralStatus');
  function updateSpectrum(){
    const s=sea.spectral;
    const backend=sea.device.name+' · '+(s.gpu?'GPU':'CPU')+(sea.waveworks?' detail maps · WaveWorks CPU (WASM)':' wave maps');
    if($('waterBackend').textContent!==backend)$('waterBackend').textContent=backend;
    const hide=!s.pending||s.ready;
    if(spectralStatus.hidden!==hide)spectralStatus.hidden=hide;
  }
  function mapLabel(key,n){
    return key.endsWith('Width')||key==='falloutResolution'?n+' px':n+' × '+n;
  }
  function syncResolution(){
    // The device may reject a requested size. Only show applied settings.
    for(const key of resolutionKeys)$(key).value=env[key];
    const profile=waterProfile(env.waterResolution,env.waterTriangles,env.spectralResolution);
    const {triangles}=profile;
    for(const key in internalMaps){
      const inherited=env[key]?mapSizes({...env,[key]:0},profile,sea.device.hardware)[key]:sea.sizes[key];
      $(key).options[0].textContent='Auto · '+inherited;
    }
    const bands=['swellResolution','windResolution','capillaryResolution'].map(key=>sea.sizes[key]);
    const sizes=(bands.every(n=>n===bands[0])?bands.slice(0,1):bands).map(n=>n+'²').join(' / ');
    $('waterMeshInfo').textContent=triangles.toLocaleString('en-GB')+' triangles · '+sizes+' spectra';
    const field=sea.interaction;
    const dx=field.cellSize(body);
    const side=Number((field.size*dx).toFixed(2));
    const step=dx.toFixed(Math.abs(dx*100-Math.round(dx*100))<1e-8?2:3);
    $('wakeGridInfo').textContent=env.interaction?
      step+' m cells · '+side+' × '+side+' m':
      'Hull interaction is off in Waves';
    const limit=$('wakeLimit');
    limit.hidden=!env.interaction||!env.wakeSpacing||dx<=env.wakeSpacing+1e-8;
    limit.textContent=limit.hidden?'':'Spacing increased to fit the hull. A larger grid allows smaller cells.';
    $('resolutionWarning').hidden=Math.max(...bands,sea.sizes.crestResolution,field.size)<1024;
    updateSpectrum();
  }
  for(const key of resolutionKeys){
    const select=$(key);
    select.setAttribute('aria-describedby',key.startsWith('wake')?
      'wakeGridInfo wakeLimit resolutionHelp':'waterMeshInfo resolutionHelp');
    select.onchange=()=>{
      env[key]=typeof resolutionDefaults[key]==='number'?Number(select.value):select.value;
      changeResolution(key);
      syncResolution();
    };
  }
  $('resolutionReset').onclick=()=>{
    Object.assign(env,resolutionDefaults);
    changeResolution('all');
    syncResolution();
  };
  syncResolution();
  const precision=$('colourPrecision');
  const update=()=>{
    showRate();
    updateSound();
    updateSpectrum();
    const info=$('renderInfo'),warning=$('graphicsWarning');
    if(cine.output.x){
      const size=v=>v.x+' × '+v.y;
      const line=(cine.scaled?size(cine.size)+' → ':'')+size(cine.output)+(cine.mode==='taa'&&!cine.temporal?' · TAA paused':'');
      if(info.textContent!==line)info.textContent=line;
    }
    const warnings=[];
    const limit=sea.filterLimit??16;
    if(displayedLimit!==limit)showFilter();
    if(limit===1)warnings.push('Anisotropic filtering is unavailable. Using 1× water mipmaps.');
    else if(env.anisotropy>limit)warnings.push('This device supports up to '+limit+'× water mipmaps. The project keeps its '+env.anisotropy+'× preference.');
    if(!cine.supported(env.antiAliasing))warnings.push('This device is using FXAA because the saved MSAA level is unavailable.');
    if(cine.rayShadows.depthOnly){
      if(env.rayShadows!=='off')warnings.push('Using depth rays for shadows on this assembly.');
      if(env.waterReflections!=='off')warnings.push('Using planar reflections for this assembly.');
    }
    if(env.upscaler!=='native'&&env.antiAliasing==='off')warnings.push('FSR can accentuate jagged edges without anti-aliasing.');
    const note=warnings.join(' ');
    if(warning.textContent!==note)warning.textContent=note;
    warning.hidden=!note;
    if(precision.textContent!==cine.formatLabel)precision.textContent=cine.formatLabel;
  };
  update();
  return update;
}
export function waves(env,sea,change,external,body,showBanks,groundingTrial){
  const ww=sea.waveworks;
  const presets=[['Flat',0,4,0,0],['Breeze',.3,4.7,4,.5],['Swell',1.5,8,7,.2],
    ['Wind sea',windSeaPreset.wave,windSeaPreset.period,windSeaPreset.wind,windSeaPreset.choppiness],['Storm',4.5,9,23,.9]];
  const tropical=tropicalPreset;
  const sliders=controls=>controls.map(([k,label,min,max,step])=>slider(k,label,min,max,step,env[k])).join('');
  $('editor').innerHTML=`
    <div class="split"><h3>Sea state</h3><span style="color:var(--a);font-size:12px">${external.enabled?'External grid':ww?'WaveWorks 2.2':'Gerstner waves'}</span></div>
    <div class="grid2">${option('waveFPS','Wave FPS',waveRates.map(n=>[n,n+' FPS']),env.waveFPS)}
      <output id="waveRate" style="align-self:end;padding-bottom:9px"></output></div>
    <div class="seg" id="seaStates">${presets.map(([n])=>'<button>'+n+'</button>').join('')}</div>
    <div class="grid2" id="seaTrials">
      <button class="soft" id="headSeas">Head seas · Spray test</button>
      <button class="soft" id="sandbanks" title="Clear lagoon · 0.16 m waves · 2 m/s wind">Tropical sandbanks</button>
    </div>
    ${wavePanels(env,slider,option,check,ww)}
    <p id="waveinfo"></p>
    ${slider('crestShape','Crest sharpness',0,2,.05,env.crestShape)}
    <p>${ww?'Sharpness adjusts lateral displacement on WaveWorks and the profile of the two Gerstner layers.':'Sharpness shapes the combined surface and hull loads. Zero keeps each layer’s Gerstner profile.'}</p>
    <hr><h3 id="windTitle">Wind &amp; direction</h3>
    ${check('windLinked',ww?'Wind follows WaveWorks':'Wind follows Gerstner 1',env.windLinked)}
    ${slider('windDirection','Wind travel bearing',0,359,1,env.windDirection)}
    <p>Both bearings point toward the direction of travel, clockwise from north. A wind bearing of 180° blows south.</p>
    ${check('windage','Air resistance & wind loads',env.windage)}
    ${check('groundEffect','Ground effect over water',env.groundEffect)}
    <p>With air loads enabled, pressure builds under the Unlimited, F1 and offshore catamaran as the tunnels approach the water. Data shows tunnel lift and moments. Ground effect also changes canard efficiency.</p>
    ${slider('airCdFront','Headwind drag coefficient',0,2,.05,env.airCdFront)}
    ${slider('airCdAft','Tailwind drag coefficient',0,2,.05,env.airCdAft)}
    ${slider('airCdSide','Side drag coefficient',0,2,.05,env.airCdSide)}
    <p>Air resistance depends on apparent wind and exposed area. The defaults are published speedboat estimates. A boat moving through still air feels drag.</p>
    ${external.available?check('provider','Use local height provider',external.enabled):''}
    <hr><div class="split" id="bedHeader"><h3>Water &amp; seabed</h3>
      <button class="soft" id="groundingTrial" title="Run Aster 12 into shallow water">Grounding trial</button>
    </div>
    <div id="waterOptics">
      <div class="grid2">
        ${option('waterColor','Water colour',waterColors,env.waterColor)}
        ${option('seabed','Seabed',seabeds,env.seabed)}
      </div>
      ${check('islands','Tropical islands',env.islands)}
      ${slider('bankDepth','Offshore bank depth',.1,12,.1,env.bankDepth)}
      <p id="bankInfo" hidden></p>
      <p>Automatic enables sandbanks with Tropical turquoise and Clear lagoon. Bank depth sets the minimum offshore depth in still water. Island beaches can be shallower.</p>
      <p>Depth follows the waves at the centre of gravity. Clearance is the smallest vertical gap from the hull or any enabled drive tip to the seabed.</p>
      ${slider('clarity','Water clarity',.25,2,.01,env.clarity)}
      ${slider('ior','Index of refraction (IOR)',1.30,1.40,.001,env.ior)}
    </div>
    <div class="split"><h3>Wave tops</h3><button class="soft" id="resetWaveTop">Match water</button></div>
    <label class="field waveTopPicker">Crest colour
      <input type="color" id="waveTopColor" aria-label="Crest colour">
      <output id="waveTopValue" for="waveTopColor"></output>
    </label>
    ${slider('waveTopThreshold','Colour threshold',0,1,.01,env.waveTopThreshold)}
    ${slider('waveTopGain','Crest brightness',0,3,.01,env.waveTopGain)}
    <p>Raise the threshold to keep the colour on the highest parts of a wave. Match water restores the palette colour. Use Foam to set the whitecap threshold.</p>
    <h3 id="normalTitle">Surface normal map</h3>
    ${sliders(surfaceControls)}
    <p>Adjusts the fine ripples in reflections without changing wave height or boat motion. On Flat, set this to 0% for a mirror finish.</p>
    ${slider('reach','Distant waves',0,2,.05,env.reach)}
    ${slider('microWaves','Animated wave detail',0,2,.05,env.microWaves)}
    ${slider('detail','Wind ripples',0,1.5,.01,env.detail)}
    ${slider('crossRipples','Cross ripples',0,2,.05,env.crossRipples)}
    ${slider('causticGain','Seabed caustics',0,2,.05,env.causticGain)}
    <p>Cross ripples break up reflections near the boat and on distant water. Caustics are sunlight patterns on the seabed. The Distant waves slider exaggerates swell beyond 42 m from the camera and hull. It leaves measured heights and hull loads unchanged.</p>
    <hr><h3 id="foamTitle">Foam</h3>
    <div class="grid2"><button class="soft" id="lightFoam">Light</button><button class="soft" id="oldFoam">Original</button></div>
    ${slider('foamBlur','Foam motion blur',0,2,.05,env.foamBlur)}
    <p>Scales the shutter effect on moving foam and spray. Motion blur in Settings controls the camera exposure.</p>
    ${slider('foamOpacity','Overall opacity',0,1,.05,env.foamOpacity)}
    ${slider('wakeFoam','Wake &amp; prop wash',0,2,.05,env.wakeFoam)}
    ${slider('hullFoam','Hull waterline',0,2,.05,env.hullFoam)}
    ${slider('foamLife','Wake lifetime',.5,9,.5,env.foamLife)}
    ${slider('foamHeight','Minimum crest height',0,12,.05,env.foamHeight)}
    <p>Only crests above this height over mean water can make whitecaps. Set to zero for all heights. Wake and shore foam stay independent.</p>
    ${slider('whitecaps','Whitecaps',0,2,.01,env.whitecaps)}
    ${slider('shoreFoam','Shore foam',0,2,.05,env.shoreFoam)}
    <h3 id="trailTitle">Crest foam trails</h3>
    ${sliders(trailControls)}
    <p>Lower compression to leave trails behind gentler crests above the minimum height. Decay time controls how long the film persists. Whitecaps sets the overall strength.</p>
    <hr><h3 id="sprayTitle">Spray &amp; hull</h3>
    ${slider('sprayGain','Bow spray',0,2,.05,env.sprayGain)}
    ${slider('driveSprayGain','Stern spray &amp; rooster tail',0,2,.05,env.driveSprayGain)}
    ${slider('crestSprayGain','Wind-blown crest spray',0,2,.05,env.crestSprayGain)}
    ${check('interaction','Hull interaction',env.interaction)}
    ${slider('grip','Lateral grip',0,2,.05,env.grip)}
    <p id="slipAlert" class="warn" hidden>Low grip can let the stern slide out in hard turns. Aster 12 uses 100% as its baseline.</p>
    <p>Grip scales the extra sideways water force. At 0% the hull still experiences panel pressure and friction. Head seas sends waves toward the bow at the current heading. Spray sliders affect visibility only. Strong winds strip spray from steep crests in Storm.</p>`;
  $('waveFPS').onchange=e=>{
    env.waveFPS=Number(e.target.value);
    $('waveRate').textContent=sea.waveClock.paused?'Paused':'Measuring…';
  };
  $('waveFPS').title='Visible wave updates per simulation second. Hull physics runs at 60 Hz. The live rate depends on rendering speed.';
  function localConditions(){
    if(ww)$('wwStatus').textContent=ww.active?
      'JONSWAP · '+Number(ww.profile.fetch.toPrecision(3))+' km fetch · '+ww.profile.swellPeriod.toFixed(1)+' s swell':
      env.waveEnabled?'Flat water':'WaveWorks disabled';
    const clock=sea.waveClock;
    $('waveRate').textContent=clock?.paused?'Paused':clock?.measured==null?'Measuring…':clock.measured+' updates/s';
    const finite=usesSandbanks(env)&&Number.isFinite(sea.waveDepth);
    const wavelength=sea.peakWavelength??9.80665*env.period**2/(2*Math.PI);
    $('waveinfo').textContent=external.enabled?'Local height provider active.':
      'Combined height '+(sea.state??seaState(env)).wave.toFixed(2)+' m · Peak wavelength '+wavelength.toFixed(1)+' m'+
      (finite?' · Local significant height '+sea.localHs.toFixed(2)+' m':'')+
      (sea.chop+1e-4<(sea.state?.steepness??env.steepness)?' · Steepness limited to '+sea.chop.toFixed(2)+' to prevent folding.':'');
    const s=body.stats,info=$('bankInfo');
    info.hidden=!usesSandbanks(env)||s.depth==null||s.clearance==null;
    if(!info.hidden){
      info.classList.toggle('grounded',!!s.grounded);
      info.textContent=(s.grounded?'Grounded':'Afloat')+' · Depth\u00a0'+s.depth.toFixed(2)+'\u00a0m · Clearance\u00a0'+s.clearance.toFixed(2)+'\u00a0m';
    }
  }
  function reflect(){
    showLayers(env);
    $('waveTopColor').value=sea.topSwatch;
    $('waveTopValue').textContent=env.waveTopColor==='auto'?'Auto':sea.topSwatch.toUpperCase();
    $('slipAlert').hidden=env.grip>=1;
    $('islands').checked=env.islands&&usesSandbanks(env);
    $('set-bankDepth').disabled=!usesSandbanks(env);
    $('sandbanks').setAttribute('aria-pressed',String(Object.keys(tropical).every(k=>env[k]===tropical[k])));
    $('seaStates').querySelectorAll('button').forEach((el,i)=>{
      const [,h,t,w,c]=presets[i];el.classList.toggle('on',env.waveEnabled&&!env.waveEnabled2&&!env.waveEnabled3&&env.wave===h&&env.period===t&&env.wind===w&&env.choppiness===c);
    });
    localConditions();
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
  const refreshSpray=bind('crestSprayGain',env,()=>{},percent);
  bind('grip',env,input,percent);
  const refreshShape=bind('crestShape',env,input,percent);
  bind('airCdFront',env,input,v=>v.toFixed(2));
  bind('airCdAft',env,input,v=>v.toFixed(2));
  bind('airCdSide',env,input,v=>v.toFixed(2));
  const refresh=bindLayers(env,bind,input,ww);
  $('seaStates').querySelectorAll('button').forEach((el,i)=>el.onclick=()=>{
    const [,wave,period,wind,choppiness]=presets[i];Object.assign(env,singleLayer,{wave,period,wind,choppiness});refresh.forEach(fn=>fn());input();
  });
  $('interaction').onchange=e=>{env.interaction=e.target.checked;change()};
  $('headSeas').onclick=()=>{
    const f=new Vector3(0,0,-1).applyQuaternion(body.q);
    const direction=Math.round(Math.atan2(f.x,-f.z)*180/Math.PI+540)%360;
    Object.assign(env,singleLayer,{direction,wave:1.25,period:4.7,wind:8,choppiness:.9});
    refresh.forEach(fn=>fn());input();
  };
  $('groundEffect').onchange=e=>{env.groundEffect=e.target.checked;change()};
  $('windage').onchange=e=>{env.windage=e.target.checked;change()};
  $('windLinked').onchange=e=>{env.windLinked=e.target.checked;input()};
  const appearance=key=>{sea.set({[key]:env[key]});reflect()};
  for(const key of ['waterColor','seabed'])$(key).onchange=e=>{env[key]=e.target.value;input()};
  $('islands').onchange=e=>{
    env.islands=e.target.checked;
    if(env.islands&&!usesSandbanks(env)){$('seabed').value=env.seabed='sand'}
    input();
  };
  $('groundingTrial').onclick=()=>groundingTrial?.();
  const optics=[
    bind('bankDepth',env,input,v=>v.toFixed(1)+' m'),
    bind('clarity',env,appearance,percent),
    bind('ior',env,appearance,v=>v.toFixed(3))
  ];
  $('sandbanks').onclick=()=>{
    Object.assign(env,singleLayer,tropical);
    $('waterColor').value=env.waterColor;
    $('seabed').value=env.seabed;
    [...refresh,...optics].forEach(fn=>fn());
    input();
    showBanks?.();
  };
  $('waveTopColor').oninput=e=>{env.waveTopColor=e.target.value;appearance('waveTopColor')};
  $('resetWaveTop').onclick=()=>{env.waveTopColor='auto';appearance('waveTopColor')};
  const surface=[...surfaceControls,...trailControls].map(([key,,,,,f])=>bind(key,env,appearance,f));
  for(const key of ['waveTopThreshold','waveTopGain','reach','microWaves','detail','crossRipples','causticGain'])surface.push(bind(key,env,appearance,percent));
  const foamControls=['foamHeight','foamBlur','foamOpacity','wakeFoam','hullFoam','foamLife','whitecaps','shoreFoam'].map(k=>
    bind(k,env,appearance,k==='foamHeight'?v=>v?v.toFixed(2)+' m':'Off':k==='foamLife'?v=>v.toFixed(1)+' s':percent));
  bindLibrary(env,settings=>{
    Object.assign(env,settings);
    $('windLinked').checked=env.windLinked;
    $('waveFPS').value=env.waveFPS;
    [...surface,...refresh,...foamControls,refreshShape,refreshSpray].forEach(fn=>fn());
    input();
  },defaults,ww);
  for(const [id,preset] of [['lightFoam',lightFoam],['oldFoam',originalFoam]]){
    $(id).onclick=()=>{
      const values={...preset,whitecaps:1,shoreFoam:1};
      Object.assign(env,values);sea.set(values);foamControls.forEach(refresh=>refresh());
    };
  }
  if($('provider'))$('provider').onchange=e=>external.set(e.target.checked);
  reflect();
  return localConditions;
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
      ${check('autoExposure','Automatic exposure',env.autoExposure)}
      ${slider('bloom','Lens glare and flare',0,2,.05,env.bloom)}
      <p>+1 EV doubles the light before tone mapping. Automatic exposure follows the scene within about two stops and lifts a dark cockpit a little. It holds still in pause.</p>
      <hr><h3>Film simulation</h3>
      ${option('film','Film stock',filmStocks,env.film)}
      <div id="filmKnobs">
        ${Object.entries(filmKnobs).map(([k,label])=>slider(k,label,0,1,.01,env[k])).join('')}
        <button class="soft" id="resetFilm">Reset film controls</button>
        <p>Halation adds a soft glow around highlights. Grain follows simulation time at 24 frames per second.</p>
      </div>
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
      <hr><h3>Clouds</h3>
      <div class="grid2">
        ${option('formation','Cloud formation',[['clear','Clear sky'],...cloudList],env.cloud)}
        ${option('cloudDetail','Cloud detail',cloudDetails,env.cloudDetail)}
      </div>
      ${slider('cloudCover','Cloud coverage',0,1.5,.05,env.cloudCover)}
      <div id="highClouds">${slider('cirrus','High cirrus',0,2,.05,env.cirrus)}</div>
      <div class="row"><label class="field" style="flex:1">Formation seed<input id="seed" type="number" value="${env.seed}" min="0" max="4294967295" step="1"></label><button class="soft" style="align-self:end" id="newSeed">Randomise</button></div>
      <p>Randomise changes the cloud layout. High cirrus adds thin, wind-swept streaks above the three marine formations. Ultra gives finer edges and takes longer to render.</p>
    </div>
    <hr><h3>Hull lighting</h3>
    ${slider('ao','Ambient occlusion',0,2,.05,env.ao)}
    ${slider('contactAO','Contact detail',0,2,.05,env.contactAO)}
    ${slider('gi','Global illumination',0,2,.05,env.gi)}
    <p>Occlusion shades recesses. Contact detail adjusts the finer shadows on built-in boats. Global illumination adds reflected colour from nearby surfaces and water.</p>
    <hr><h3>PBR materials</h3>
    ${option('finish','Finish',Object.entries(finishes).map(([id,f])=>[id,f.label]),'paint')}
    <div id="finishKnobs"></div>
    <button class="soft" id="resetFinish">Reset this finish</button>
    <p>Edits apply to matching finishes on the built-in boats and drives. Roughness offset preserves differences between individual parts.</p>`;
  const showFilm=()=>$('filmKnobs').hidden=env.film==='off';
  $('film').onchange=e=>{env.film=e.target.value;showFilm()};
  showFilm();
  const refreshFilm=Object.keys(filmKnobs).map(key=>bind(key,env,()=>{},v=>Math.round(v*100)+'%'));
  $('resetFilm').onclick=()=>{
    for(const key of Object.keys(filmKnobs))env[key]=filmDefaults[key];
    refreshFilm.forEach(fn=>fn());
  };
  function editFinish(){
    const id=$('finish').value;
    const values={...finishDefaults(id),...env.finishes[id]};
    $('finishKnobs').innerHTML=Object.entries(values).map(([key,v])=>{
      const [label,min,max]=finishRanges[key];
      return slider('pbr-'+key,label,min,max,key==='clearcoatRoughness'?.005:.01,v);
    }).join('');
    for(const [key,value] of Object.entries(values)){
      const control='pbr-'+key,setting={[control]:value};
      bind(control,setting,()=>{
        env.finishes={...env.finishes,[id]:{...env.finishes[id],[key]:setting[control]}};
      },v=>(key==='roughness'&&v>0?'+':'')+v.toFixed(key==='clearcoatRoughness'?3:2));
    }
  }
  $('finish').onchange=editFinish;
  $('resetFinish').onclick=()=>{
    const profiles={...env.finishes};
    delete profiles[$('finish').value];env.finishes=profiles;editFinish();
  };
  editFinish();
  for(const key of ['ao','contactAO','gi'])bind(key,env,()=>{},v=>Math.round(v*100)+'%');
  const manually=()=>{env.cycle=0;$('cycle').value=0;refresh();change()};
  const time=bind('hour',env,manually,hours);
  const buttons=$('lightPresets').querySelectorAll('button');
  buttons.forEach((b,i)=>b.onclick=()=>{env.hour=presets[i][1];manually()});
  $('cycle').onchange=e=>env.cycle=Number(e.target.value);
  $('toneMap').onchange=e=>env.toneMap=e.target.value;
  const exposure=bind('exposure',env,()=>{},v=>(v>0?'+':'')+v.toFixed(1)+' EV');
  $('resetExposure').onclick=()=>{env.exposure=defaults.exposure;exposure()};
  $('autoExposure').onchange=e=>env.autoExposure=e.target.checked;
  bind('bloom',env,()=>{},v=>Math.round(v*100)+'%');
  $('formation').onchange=e=>{env.cloud=e.target.value;refresh();change()};
  $('cloudDetail').onchange=e=>{env.cloudDetail=Number(e.target.value);change()};
  const percent=v=>Math.round(v*100)+'%';
  const cover=bind('cloudCover',env,change,percent);
  bind('cirrus',env,change,percent);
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
    $('highClouds').hidden=!marineFormation(env.cloud);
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
export function dataEditor({boat,body,rec,env,sea,xray,escape,clockNow,notify,wakeMap,isMap,showDialog,closeDialog}){
  const properties=levelProperties(boat.triangles,body.designDraft);
  const pilot=[
    ['pilot_forward_g','Pilot · forward','g',1,true],['pilot_right_g','Pilot · starboard','g',1,true],
    ['pilot_up_g','Pilot · up','g',1,true],['head_g','Head · resultant','g',1],
    ['head_peak_g','Head · peak over 1 s','g',1],['neck_force_N','Neck support force','N',1],
    ['neck_pitch_Nm','Neck pitch moment','N·m',1,true],['neck_roll_Nm','Neck roll moment','N·m',1,true]
  ];
  const bottom=[
    ['water_depth_m','Water depth at CG','m',1],['under_keel_m','Min. under-keel clearance','m',1],
    ['ground_load_N','Ground load','kN',.001],['shallow_drag_N','Shallow-water drag','kN',.001],
    ['squat_N','Squat force','kN',.001]
  ];
  const impacts=[
    ['bow_slam_N','Bow slam','kN',.001],['bow_peak_N','Peak over 1 s','kN',.001],
    ['bow_impulse_Ns','Bow impulse per step','N·s',1],['bow_power_W','Impact power','kW',.001],
    ['leeway_deg','Leeway','°',1,true],['sway_mps','Sideways speed','m/s',1,true],
    ['grip_N','Lateral grip','kN',.001,true],['grip_yaw_Nm','Grip yaw moment','kN·m',.001,true],
    ['yaw_rate_dps','Yaw rate','°/s',1,true],['turn_rate_radius_m','Est. turn radius','m',1],
    ['leg_side_N','Drive leg side force','kN',.001,true],['drive_yaw_Nm','Drive yaw moment','kN·m',.001,true],
    ['drive_heel_Nm','Drive heel moment','kN·m',.001,true],['grip_heel_Nm','Grip heel moment','kN·m',.001,true],
    ['lateral_area_m2','Immersed side area','m²',1]
  ];
  const winds=[
    ['apparent_wind_mps','Apparent wind','m/s',1],['air_forward_N','Forward air force','N',1,true],
    ['air_side_N','Side air force','N',1,true],['air_yaw_Nm','Yaw moment','N·m',1,true],
    ['air_heel_Nm','Heel moment','N·m',1,true],['air_front_m2','Exposed front','m²',1],
    ['air_side_m2','Exposed side','m²',1]
  ];
  const running=body.referenceSpeed?[
    ['reference_lwl_m','Rest waterline','m',1],['planing_reference_kn','Planing reference','kn',1],
    ['length_froude','Length Froude number','',1],['entry_from_bow_m','Wet entry aft of bow','m',1],
    ['planing_lift_N','Planing lift','kN',.001],['hump_drag_N','Hump resistance','kN',.001]
  ]:[];
  const rows=[
    ['draft_m','Max. immersion','m',1],['waterline_length_m','Waterline length','m',1],['waterline_beam_m','Waterline beam','m',1],
    ['bow_wave_m','Bow wave','m',1,true],
    ['wake_crest_m','Generated crest','m',1,true],['wake_trough_m','Generated trough','m',1,true],
    ['displacement_m3','Displacement','m³',1],['wetted_m2','Wetted area','m²',1],['buoyancy_N','Buoyancy','kN',.001],
    ['weight_N','Weight','kN',.001],['friction_N','Skin friction','kN',.001],
    ['pressure_N','Pressure drag','kN',.001],['slamming_N','Slamming','kN',.001]
  ];
  const flight=boat.tunnel?[
    ['tunnel_clearance_m','Mean roof clearance','m',1],['tunnel_lift_N','Tunnel lift','N',1,true],
    ['tunnel_drag_N','Tunnel drag','N',1],['tunnel_pitch_Nm','Tunnel pitch','N·m',1,true],
    ['tunnel_roll_Nm','Tunnel roll','N·m',1,true]
  ]:[];
  const foil=body.foils?[
    ['deck_incidence_deg','Deck incidence','°',1,true],['deck_lift_N','Deck lift','N',1,true],
    ['deck_pitch_Nm','Deck pitch','N·m',1,true],['tail_lift_N','Rear wing lift','N',1,true],
    ['tail_pitch_Nm','Rear wing pitch','N·m',1,true],['pitch_rate_dps','Pitch rate','°/s',1,true],
    ['flap_deg','Front flap','°',1,true],['flap_incidence_deg','Air incidence','°',1,true],
    ['flap_lift_N','Canard lift','N',1,true],['flap_drag_N','Canard drag','N',1],
    ['flap_pitch_Nm','Canard pitch','N·m',1,true],
    ['fin_area_m2','Wet fin area','m²',1],['fin_side_N','Fin side force','kN',.001,true],
    ['fin_vertical_N','Fin vertical force','kN',.001,true],['fin_drag_N','Fin drag','N',1],
    ['fin_yaw_Nm','Fin yaw','kN·m',.001,true]
  ]:[];
  const lineItems=values=>values.map(([key,label])=>`<div><dt>${label}</dt><dd id="stat-${key}"></dd></div>`).join('');
  const propulsion=[['rated_hp','Enabled rating','hp',1],['shaft_hp','Shaft power','hp',1],['shaft_kW','Shaft power','kW',1],
    ['static_thrust_N','Static thrust','N',1],['thrust_N','Live thrust','N',1]];
  $('editor').innerHTML=`
  <div class="split"><h3>Waterline</h3><button class="soft ${env.xray?'active':''}" id="toggleWire">X-ray</button></div>
  ${env.xray?`<p><span style="color:var(--a)">Mint line</span> · Surface intersection<br><span class="warn">Amber point</span> · Centre of gravity
    ${env.interaction?'<br><span style="color:#ff936f">Coral</span> · Raised water &nbsp; <span style="color:#839eff">Blue</span> · Depression<br>Wake map contours every 0.10 m':''}</p>`:''}
  ${env.interaction?'<div class="grid2"><button class="soft" id="wakeMap">Wake map</button><button class="soft" id="wakeCSV">Wake grid CSV</button></div>':''}
  <div class="split"><h3>Pilot loads</h3><button class="soft" id="pilotCSV" title="Export up to one hour of pilot samples">60 Hz CSV</button></div>
  <dl>${lineItems(pilot)}</dl>
  <p>The pilot mount at the base of the neck follows the boat axes. Upright at rest it reads +1 g up. The head reading includes neck motion. Estimates use a 5 kg head, a 0.18 m upright lever arm and 60 samples per second.</p>
  <p>Pitch moment acts about the starboard axis (+X) and roll moment about the aft axis (+Z). Adjust stiffness under Options → Pilot &amp; neck.</p>
  ${flight.length?`<h3>Ground effect</h3><dl>${lineItems(flight)}</dl>
  <p>Positive lift acts upward. Positive pitch raises the bow. Positive roll raises starboard. Toggle ground effect in Waves.</p>`:''}
  ${foil.length?`<h3>Flight surfaces &amp; port fin</h3><dl>${lineItems(foil)}</dl>
  <p>Positive flap lowers the trailing edge. Fin side force is positive to starboard. These loads use estimated coefficients.</p>`:''}
  <h3>Propulsion</h3>
  <dl>${propulsion.map(([key,label])=>`<div><dt>${label}</dt><dd id="stat-${key}"></dd></div>`).join('')}</dl>
  <p>Static thrust assumes full power in still water. Live thrust sums the signed loads along each drive axis. Steering, advance speed and immersion affect the result.</p>
  <p id="directNote" class="warn" hidden>Direct-force drives use equivalent horsepower estimated from the selected thrust.</p>
  ${running.length?`<h3>Planing</h3>
  <dl>${running.map(([key,label])=>`<div><dt>${label}</dt><dd id="stat-${key}"></dd></div>`).join('')}</dl>
  <p>The reference speed uses the level waterline at the current load. The gauge shows planing when forward speed through water reaches that reference and lift carries more of the load than buoyancy.</p>`:''}
  <h3 id="loadsTitle">Hull loads</h3>
  <dl>${rows.map(([key,label])=>`<div><dt>${label}</dt><dd id="stat-${key}"></dd></div>`).join('')}</dl>
  <p>${env.interaction?'Bow wave measures the local rise around the first wet section and its leading crest. Generated crest and trough show the largest rise and drop caused by the hull across the local water surface, relative to the incoming waves.':'Hull interaction is off. Bow wave, crest and trough are zero.'}</p>
  <h3>Shallow water</h3>
  <dl><div><dt>Hull status</dt><dd id="stat-grounded"></dd></div>
    ${bottom.map(([key,label])=>`<div><dt>${label}</dt><dd id="stat-${key}"></dd></div>`).join('')}</dl>
  <p>Ground load measures support from the bed. The extra drag slows the hull. Squat pulls it down as water flows underneath.</p>
  <h3>Bow impact &amp; drift</h3>
  <dl>${impacts.map(([key,label])=>`<div><dt>${label}</dt><dd id="stat-${key}"></dd></div>`).join('')}</dl>
  <p>Bow slam sums forward panel impact loads. Leeway uses water-relative speed. Positive sideways values point to starboard. Positive heel lowers the starboard side. Drive moments include all installed units. Grip moments show the hull’s added lateral resistance. Speed divided by yaw rate estimates radius in a steady turn.</p>
  <h3>Air loads</h3>
  <dl>${winds.map(([key,label])=>`<div><dt>${label}</dt><dd id="stat-${key}"></dd></div>`).join('')}</dl>
  <p>Positive moments turn the bow to starboard or heel the hull to starboard. Exposed areas are estimated from the model.</p>
  <div class="split"><h3 id="historyTitle">Last 30 seconds</h3><small><span style="color:var(--a)">Pitch</span> · <span class="warn">Roll</span></small></div>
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
  $('pilotCSV').onclick=()=>rec.pilotCSV();
  const map=$('wakeMap');
  if(map){
    map.onclick=wakeMap;
    $('wakeCSV').onclick=()=>exportWakeGrid(sea,clockNow(),{notify,showDialog,closeDialog});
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
  const parameters=[...running,...rows,...bottom,...impacts,...winds,...propulsion,...flight,...foil,...pilot];
  return r=>{
    $('directNote').hidden=!r.direct_force_drives;
    if(map)map.textContent=isMap()?'Side view':'Wake map';
    $('stat-grounded').textContent=r.water_depth_m==null?'Deep water':r.grounded?'Grounded':'Afloat';
    $('stat-grounded').classList.toggle('grounded',!!r.grounded);
    for(const [key,,unit,scale,signed] of parameters){
      if(r[key]==null||(key==='turn_rate_radius_m'&&r[key]===0)){$('stat-'+key).textContent='—';continue}
      const value=r[key]*scale;
      const label=signed ? (Math.abs(value)<.0005?'0.000':(value>0?'+':'')+value.toFixed(3)) : value.toFixed(2);
      const formatted=propulsion.some(([k])=>k===key)?value.toLocaleString('en-GB',{maximumFractionDigits:unit==='N'?0:1}):label;
      $('stat-'+key).textContent=formatted+' '+unit;
    }
    rec.render($('trace'));
  };
}
