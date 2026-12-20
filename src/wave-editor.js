import {layerKey,resolutions,readWavePreset,wavePreset} from './wave-settings.js';
import {download} from './instruments.js';

const $=id=>document.getElementById(id);
const percent=v=>Math.round(100*v)+'%';
const metres=v=>v.toFixed(2)+' m';
const seconds=v=>v.toFixed(1)+' s';
const factor=v=>Number(v.toFixed(2))+'×';
const bearing=v=>Math.round(v)+'° '+['N','NE','E','SE','S','SW','W','NW'][Math.round(v/45)%8];
const main=[
  ['wave','Significant height',0,8,.01,metres],
  ['period','Peak period',1,20,.1,seconds],
  ['direction','Wave travel bearing',0,359,1,bearing],
  ['choppiness','Choppiness',0,1,.01,percent],
  ['steepness','Steepness',0,1,.01,percent],
  ['wind','Wind speed',0,40,.1,v=>v.toFixed(1)+' m/s'],
  ['spread','Directional spread',0,2,.05,percent],
  ['swell','Long swell',0,2,.05,percent]
];
const advanced=[
  ['waveScale','Wavelength scale',.25,4,.05,factor],
  ['shortest','Short wave filter',0,10,.05,v=>v?metres(v):'Off'],
  ['opposition','Opposing waves',0,1,.01,percent],
  ['waveDepth','Water depth',0,500,.5,v=>v?metres(v):'Follow bed'],
  ['waveSpeed','Time scale',0,3,.05,factor],
  ['waveOffset','Time offset',-60,60,.1,seconds],
  ['waveLoop','Loop duration',0,240,1,v=>v?v+' s':'Off'],
  ['waveSeed','Random seed',0,9999,1,String]
];
export const surfaceControls=[
  ['normalIntensity','Normal map intensity',0,2,.05,percent],
  ['normalSpeed','Animation speed',0,3,.05,factor],
  ['normalScale','Ripple size',.2,5,.05,factor],
  ['normalDirection','Rotation',0,360,1,v=>v+'°'],
  ['normalCross','Cross layer strength',0,2,.05,percent]
];
export const trailControls=[
  ['crestAmount','Trail density',0,4,.05,percent],
  ['crestLife','Decay time',.1,15,.05,v=>v.toFixed(2)+' s'],
  ['crestThreshold','Compression threshold',0,2,.025,percent],
  ['crestDrift','Wind drift',0,4,.05,factor],
  ['crestBreakup','Foam breakup',0,2,.05,percent]
];

const windMain=main.map(field=>{
  if(field[0]==='steepness')return ['steepness','Lateral displacement',0,1,.01,percent];
  if(field[0]==='choppiness')return ['choppiness','Peak enhancement',0,1,.01,v=>(3.3+3.7*v).toFixed(2)];
  return field;
});
const windAdvanced=advanced.filter(([k])=>k!=='waveDepth'&&k!=='waveLoop').map(field=>{
  if(field[0]==='opposition')return ['opposition','Swell crossing angle',0,1,.01,v=>Math.round(180*v)+'°'];
  if(field[0]==='waveSeed')return ['waveSeed','Pattern offset',0,9999,1,String];
  return field;
});
export function wavePanels(env,slider,option,check,ww){
  const buttons=[0,1,2].map(i=>'<button id="layerTab'+i+'">'+(ww&&!i?'WaveWorks':'Gerstner '+(i+1))+'<small></small></button>');
  const panels=[0,1,2].map(i=>{
    const key=k=>layerKey(k,i);
    const controls=list=>list.map(([k,label,min,max,step])=>
      slider(key(k),i&&k==='wind'?'Spectrum wind':label,min,max,step,env[key(k)])).join('');
    if(ww&&!i)return `<div id="layerPanel0" class="wavePanel" hidden>
      <div class="split">${check('waveEnabled','Enabled',env.waveEnabled)}
        <small style="color:var(--a)">4 × 128² cascades</small></div>
      <output id="wwStatus"></output>
      ${controls(windMain)}
      <details><summary>Scale, swell &amp; animation</summary>
        ${controls(windAdvanced)}
        <p>Peak period and wind speed set the fetch. Long swell adds a second spectrum. The crossing angle turns it clockwise from the travel bearing.</p>
        <p>WaveWorks runs at 60 Hz. Higher Wave FPS settings interpolate between its maps. Layers 2 and 3 add Gerstner waves.</p>
      </details>
    </div>`;
    return `<div id="layerPanel${i}" class="wavePanel" hidden>
      <div class="grid2">${check(key('waveEnabled'),'Enabled',env[key('waveEnabled')])}
      ${option(key('waveResolution'),'Resolution',resolutions.map(n=>[n,n+' waves']),env[key('waveResolution')])}</div>
      ${controls(main)}
      <details><summary>Scale, depth &amp; animation</summary>
        ${controls(advanced)}
        <p>Scale stretches wavelengths. Depth limits the depth used for this layer’s motion. A loop repeats the wave phases at a fixed depth. Use different seeds to avoid identical patterns.</p>
      </details>
      <p>${i?'Spectrum wind affects this layer only.':'Wind speed also drives spray, ripples and air loads.'} Long swell adds four more waves to this layer.</p>
    </div>`;
  });
  return `<div id="waveLibrary">
    <div class="grid2"><input id="waveName" placeholder="Preset name" maxlength="64" aria-label="Preset name">
      <select id="waveLibraryList" aria-label="Saved wave presets"></select></div>
    <div class="grid2"><button class="soft" id="waveSave">Save preset</button>
      <button class="soft" id="waveLoad">Load preset</button>
      <button class="soft" id="waveExport">Export file</button>
      <button class="soft" id="waveImport">Import file</button></div>
    <input id="waveFile" type="file" accept=".json,.keelwaves" hidden>
    <output id="waveNotice" role="status"></output>
  </div>
  <div id="layerTabs" class="seg">${buttons.join('')}</div>
  ${panels.join('')}`;
}
export function bindLayers(env,bind,input,ww){
  const refresh=[];
  function choose(n){
    for(let i=0;i<3;i++){
      $('layerPanel'+i).hidden=i!==n;
      $('layerTab'+i).classList.toggle('on',i===n);
      $('layerTab'+i).setAttribute('aria-pressed',String(i===n));
    }
  }
  for(let i=0;i<3;i++){
    const enabled=layerKey('waveEnabled',i),resolution=layerKey('waveResolution',i);
    $('layerTab'+i).onclick=()=>choose(i);
    $(enabled).onchange=e=>{env[enabled]=e.target.checked;input()};
    if($(resolution))$(resolution).onchange=e=>{env[resolution]=Number(e.target.value);input()};
    refresh.push(()=>{$(enabled).checked=env[enabled];if($(resolution))$(resolution).value=env[resolution]});
    const fields=ww&&!i?[...windMain,...windAdvanced]:[...main,...advanced];
    for(const [k,,,,,format] of fields)refresh.push(bind(layerKey(k,i),env,input,format));
  }
  choose(0);
  return refresh;
}
export function showLayers(env){
  for(let i=0;i<3;i++){
    const enabled=env[layerKey('waveEnabled',i)];
    $('layerTab'+i).querySelector('small').textContent=enabled?metres(env[layerKey('wave',i)]):'Off';
  }
}

export function bindLibrary(env,apply,defaults,ww){
  const shelf=ww?'keel.waveworks.presets.v1':'keel.wavePresets.v1';
  const name=$('waveName'),list=$('waveLibraryList'),notice=$('waveNotice');
  const current=()=>wavePreset(env,name.value);
  const report=msg=>{notice.textContent=msg};
  // Keep the example available even in browsers that block file storage.
  const example=wavePreset({...defaults,wave:.46,period:4.7,wind:7,direction:32,swell:.3,
    waveEnabled2:true,wave2:.85,period2:8.1,direction2:118,
    waveEnabled3:true,wave3:.14,period3:2.7,direction3:235,
    crestLife:3,crestThreshold:.75,crestAmount:1.55},'Crossing swell');
  let saved=[];
  try{saved=JSON.parse(localStorage.getItem(shelf)||'[]').map(readWavePreset)}catch{report('Use files if browser storage is unavailable.')}
  function refresh(){
    list.replaceChildren(...saved.map((p,i)=>new Option(p.name,i)));
    list.add(new Option('Example · '+example.name,'example'));
  }
  refresh();
  const selection=()=>saved[list.selectedIndex]??example;
  list.onchange=()=>{name.value=selection().name};
  $('waveSave').onclick=()=>{
    try{
      const data=current();
      const next=[data,...saved.filter(p=>p.name!==data.name)];
      localStorage.setItem(shelf,JSON.stringify(next));
      saved=next;name.value=data.name;refresh();report('Saved in this browser.');
    }catch{report('Could not save locally. Try Export file.')}
  };
  function load(preset){
    name.value=preset.name;
    apply(preset.settings);
    report('Loaded '+preset.name+'.');
  }
  $('waveLoad').onclick=()=>load(selection());
  $('waveExport').onclick=()=>{
    try{
      const preset=current();
      download(JSON.stringify(preset,null,2),preset.name.replace(/[^\w -]/g,'_')+'.keelwaves.json','application/json');
      report('Exported '+preset.name+'.');
    }catch(error){report(error.message)}
  };
  $('waveImport').onclick=()=>$('waveFile').click();
  $('waveFile').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';
    if(!file)return;
    try{
      if(file.size>65536)throw Error('Choose a KEEL wave preset.');
      const preset=readWavePreset(JSON.parse(await file.text()));
      if(name.isConnected)load(preset);
    }catch(error){report(error instanceof SyntaxError?'Invalid JSON file.':error.message)}
  };
}
