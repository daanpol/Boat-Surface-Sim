import {search} from './ui/search.js';

// The same section names drive the dock, keyboard search and cross-panel links.
// Anchors use existing controls so rebuilt editors never retain stale elements.
const pages={
  options:['Picture',[
    ['Display','#frameControls','fps frame rate limit hz monitor'],
    ['Graphics','#graphicsHeader','render anti aliasing taa fxaa smaa shadows water mipmaps reflections ray tracing roughness fsr upscaling volumetric spray quality precision'],
    ['Grids','#resolutionReset','water wake resolution spectral fft grid spacing internal maps triangles atlas'],
    ['Camera','#cameraTitle','motion blur pilot neck head cockpit g meter levelling horizon turns strength stiffness'],
    ['Audio','#soundHeader','volume water weather engine samples sound mute wind helicopter rotor cockpit']]],
  waves:['Waves',[
    ['Sea','#seaStates','wave fps rate presets storm flat head seas sandbanks layers swell gerstner height period resolution spread choppiness direction animation'],
    ['Wind','#windTitle','direction bearing loads air drag windage resistance ground effect'],
    ['Water','#bedHeader','seabed islands optics shallow colour color palette depth clarity refraction wave tops threshold brightness normal map speed ripples caustics'],
    ['Foam','#foamTitle','foam motion blur opacity wake wash hull lifetime whitecaps crest height threshold compression decay trail shore'],
    ['Spray','#sprayTitle','bow stern rooster tail crest spray intensity boat grip hull interaction']]],
  light:['Lighting',[
    ['Sun','#lightPresets','time sunrise sunset midday night local hour 24 cycle exposure tone mapping aces agx neutral'],
    ['Film','#film','film simulation grain halation vignette stock negative slide cinema silver black white'],
    ['Air','#airPresets','atmosphere haze fog rays'],
    ['Weather','#weatherPresets','rain lightning storm thunder wind'],
    ['Clouds','#formation','cloud lab formation coverage seed detail sky trade cumulus towers storm shelf cirrus'],
    ['Hull','#set-ao','lighting occlusion global illumination contact bounce gi ao'],
    ['Materials','#finish','pbr finish material roughness metalness clearcoat coat detail sheen paint glass leather chrome carbon mahogany teak alloy']]],
  vessel:['Vessel',[
    ['Design','#chooseBoat','boat fleet hull choose boat'],
    ['Mass','#weigh','weight list density kg draft gravity inertia cg'],
    ['Helm','#resetEye','cockpit eye pilot position seat']]],
  drives:['Drives',[
    ['Hardware','[data-kind]','propulsion rudder outboard jet drive trim plate steering thrust placement motor shaft horsepower power hp flap']]],
  data:['Data',[
    ['Waterline','#toggleWire','x ray inspection depth'],
    ['Pilot','#pilotCSV','head neck g loads telemetry csv record'],
    ['Loads','#loadsTitle','hydrodynamics measurements hull forces slamming'],
    ['History','#historyTitle','pitch roll chart seconds']]]
};
const targets=[
  ['options','Reflection roughness','#waterReflections','blurry reflections raytraced traced ssr planar'],
  ['options','Volumetric spray','#sprayVolume','quality particles mist'],
  ['options','Frame limit','#frameLimit','frame rate limiter hz fps'],
  ['options','Internal wave resolutions','#internalMaps','maps spectral textures fft'],
  ['options','Motion blur','#set-blur','camera shutter'],
  ['options','Pilot movement','#pilotTitle','helm neck g meter cockpit horizon'],
  ['waves','Wave FPS','#waveFPS','update frame rate hz'],
  ['waves','Wave presets','#waveLibrary','load save export import preset'],
  ['waves','Gerstner layers','#layerTabs','layer amplitude choppiness animation seed wavelength scale swell spectrum'],
  ['waves','Wave tips','#waveTopColor','crest colour color threshold brightness blue'],
  ['waves','Surface normal map','#normalTitle','ripples speed detail strength'],
  ['waves','Minimum crest height','#set-foamHeight','foam threshold whitecaps'],
  ['waves','Crest foam trails','#trailTitle','decay retention residual'],
  ['waves','Foam motion blur','#set-foamBlur','spray shutter'],
  ['waves','Bow spray','#set-sprayGain','hull water splash particles'],
  ['waves','Stern spray','#set-driveSprayGain','jet thrust rooster tail particles'],
  ['waves','Crest spray','#set-crestSprayGain','storm wind particles mist spindrift'],
  ['light','Sun exposure','#set-exposure','tone mapping time lighting aces filmic'],
  ['light','Hull lighting','#set-gi','ambient occlusion global illumination bounce'],
  ['vessel','Pilot eye position','#resetEye','helm cockpit seat height']
];
for(const [id,[,groups]] of Object.entries(pages)){
  for(const [name,target,terms] of groups)targets.push([id,name,target,terms]);
}
// For "find anything": panel, its name, what is there, where, other words.
export const settingsIndex=()=>targets.map(([id,name,target,terms])=>[id,pages[id][0],name,target,terms]);

export const matches=query=>search(targets.map(target=>({name:target[1],where:pages[target[0]][0],terms:target[3],target})),query).map(e=>e.target);

export function settingsDock(open){
  const el=id=>document.getElementById(id),editor=el('editor'),links=el('settingsLinks');
  let active;
  function jump(id,selector,focus=false){
    if(active!==id)open(id);
    const target=editor.querySelector(selector);
    if(!target){editor.scrollTop=0;return}
    const fold=target.closest('details');
    if(fold)fold.open=true;
    const row=target.closest('.slider,.field,.split')??target;
    editor.scrollTop+=row.getBoundingClientRect().top-editor.getBoundingClientRect().top-20;
    if(!focus)return;
    (target.matches('select,input,button')?target:row.querySelector('button,input,select,summary'))?.focus({preventScroll:true});
    row.animate([{boxShadow:'inset .6rem 0 0 #FF5E1A'},{boxShadow:'inset .6rem 0 0 #FF5E1A00'}],{duration:1400});
  }
  function update(key){
    active=key;links.replaceChildren();
    if(!key)return;
    const [,groups]=pages[key];
    links.hidden=groups.length===1;
    const buttons=groups.map(([name,selector])=>{
      const b=document.createElement('button');
      b.textContent=name;b.onclick=()=>jump(key,selector);links.append(b);
      return b;
    });
    function track(){
      const y=editor.getBoundingClientRect().top+63;
      let index=0;
      for(let i=1;i<groups.length;i++){
        const control=editor.querySelector(groups[i][1]);
        const row=control?.closest('.slider,.field,.split')??control;
        if(row&&row.getBoundingClientRect().top<=y)index=i;
      }
      if(editor.scrollHeight>editor.clientHeight&&editor.scrollTop+editor.clientHeight>=editor.scrollHeight-2)index=groups.length-1;
      buttons.forEach((b,i)=>b.setAttribute('aria-current',i===index?'location':'false'));
    }
    editor.onscroll=track;
    track();
  }
  return {update,jump};
}
