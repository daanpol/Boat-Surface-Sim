// Every row of the settings screen in one table. A row knows its value as text,
// how to step it and why one would. Find anything (Ctrl K) reads the same table.
import {defaults,sprayVolumes,audioDefaults} from '../storage.js';
import {graphicsDefaults,aaOptions,shadowOptions,reflectionOptions,upscaleOptions} from '../graphics.js';
import {filmStocks} from '../film.js';
import {stepped,prefDefaults} from './prefs.js';
import {actions,keysOf,keyName,resetKeys} from './keymap.js';
import {keepEnv} from './keep.js';

const percent=v=>Math.round(v*100)+' %';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// Four honest steps. "Own" means that single rows were changed.
export const qualities=[
  ['Low',{antiAliasing:'fxaa',rayShadows:'off',waterReflections:'off',upscaler:'balanced',sprayVolume:'performance',cloudDetail:0,waterResolution:'standard',anisotropy:4}],
  ['Medium',{antiAliasing:'taa',rayShadows:'off',waterReflections:'medium',upscaler:'quality',sprayVolume:'performance',cloudDetail:1,waterResolution:'standard',anisotropy:8}],
  ['High',{...Object.fromEntries(['antiAliasing','rayShadows','waterReflections','upscaler','anisotropy'].map(k=>[k,graphicsDefaults[k]])),
    sprayVolume:defaults.sprayVolume,cloudDetail:defaults.cloudDetail,waterResolution:defaults.waterResolution}],
  ['Ultra',{antiAliasing:'taa',rayShadows:'high',waterReflections:'high',upscaler:'native',sprayVolume:'ultra',cloudDetail:2,waterResolution:'high',anisotropy:16}]
];
export const qualityOf=env=>qualities.findIndex(([,set])=>Object.entries(set).every(([k,v])=>env[k]===v));

export function settingGroups(ui){
  const {prefs,app}=ui;
  const pref=(key,label,why,names)=>({id:'pref-'+key,label,why,value:()=>typeof names==='function'?names(prefs.get(key)):names[prefs.get(key)],
    step:d=>prefs.set(key,stepped(key,prefs.get(key),d)),reset:()=>prefs.set(key,prefDefaults[key])});
  const change=(values,kind)=>{app.change(values,kind);keepEnv(app.env)};
  // options: [value, name] pairs
  const list=(key,label,why,options,kind='picture')=>({id:'env-'+key,label,why,value:()=>options.find(([v])=>v===app.env[key])?.[1]??'Own',
    step:d=>{const n=options.length,i=options.findIndex(([v])=>v===app.env[key]);change({[key]:options[(i+d+n)%n][0]},kind)},reset:()=>change({[key]:defaults[key]},kind)});
  const level=(key,label,why,{min=0,max=1,step=.05,format=percent}={},kind='sound')=>({id:'env-'+key,label,why,value:()=>format(app.env[key]),
    fraction:()=>(app.env[key]-min)/(max-min),
    step:d=>change({[key]:clamp(Math.round((app.env[key]+d*step)/step)*step,min,max)},kind),reset:()=>change({[key]:defaults[key]},kind)});
  const toggle=(key,label,why,kind)=>list(key,label,why,[[true,'On'],[false,'Off']],kind);
  const short=options=>options.map(([v,name])=>[v,name.replace('Ray traced · ','Ray traced, ').replace(' · ',', ')]);
  return [
    {name:'Screen and units',rows:[
      pref('text','Text size','Scales every word and plate from 80 to 200 %. The plate on the right shows the result.',percent),
      pref('speed','Speed','Knots, mph or km/h. As on the boat uses the unit of the real speedometer.',{kn:'Knots',mph:'mph',kmh:'km/h',boat:'As on the boat'}),
      pref('chase','Outside views show','Race plates, only the next mark, or nothing at all. H on the keyboard hides everything.',{race:'Race plates',mark:'Next mark',none:'Nothing'}),
      pref('helm','Helm view shows','Speed and trim appear only when the real dash does not have them.',{lacks:'What the dash lacks',race:'Race plates',none:'Nothing'}),
      pref('guide','Mark guides','The orange gate stands on the real buoys. Off leaves only the buoys and the chart.',{next:'Next mark',off:'Off'}),
      pref('ghost','Ghost','Your best run on this course with this boat, the pace boat, or no ghost.',{best:'Best run',pace:'Pace boat',none:'None'}),
      pref('chart','Chart','North up keeps the whole course in view. Course up turns with the bow.',{north:'North up',course:'Course up'}),
      pref('solid','Plates','From 70 to 100 % solid. At 90 % every text keeps a contrast of 4.5 to 1 over white spray.',v=>percent(v)+' solid'),
      {id:'full',label:'Full screen',why:'F does the same at any time.',value:()=>document.fullscreenElement?'On':'Off',step:()=>app.action('full')}
    ]},
    {name:'Picture',rows:[
      {id:'quality',label:'Quality',why:'Sets the rows below together. High is made for a current graphics card at 2560 x 1440.',value:()=>qualities[qualityOf(app.env)]?.[0]??'Own',
        step:d=>{const i=qualityOf(app.env),n=qualities.length;change(qualities[i<0?2:clamp(i+d,0,n-1)][1],'picture')},reset:()=>change(qualities[2][1],'picture')},
      {id:'limit',label:'Frame limit',why:'The highest frame rate. The figure at the right is measured now.',value:()=>app.frameLimit.hz+' Hz'+(app.frameLimit.measured?', now '+Math.round(app.frameLimit.measured):''),
        step:d=>{const steps=[30,60,72,90,120,144,165,240],i=steps.findIndex(v=>v>=app.frameLimit.hz-.5);app.frameLimit.set(steps[clamp(i+d,0,steps.length-1)]);app.frameLimit.save()},
        reset:()=>{app.frameLimit.set(240);app.frameLimit.save()}},
      list('upscaler','Upscaling','Renders fewer pixels and sharpens them with AMD FSR 1. The quickest way to a higher frame rate.',upscaleOptions.map(([v,n])=>[v,n.replace('FSR 1 · ','')])),
      list('antiAliasing','Edges','TAA is the calmest on water. MSAA costs memory. FXAA is the cheapest.',aaOptions.filter(([id])=>app.cine.supported?.(id)??true)),
      list('waterReflections','Reflections','Traced rays show the hull in every wave. Planar is a flat mirror.',short(reflectionOptions)),
      list('rayShadows','Sun shadows','Traced shadows are sharp at the hull and soft far from it.',short(shadowOptions)),
      list('sprayVolume','Spray','How finely the mist of the spray is calculated.',sprayVolumes),
      list('cloudDetail','Clouds','Detail of the volume clouds.',[[0,'Performance'],[1,'High'],[2,'Ultra']]),
      list('waterResolution','Water','Triangles, wave maps and the largest picture size.',[['standard','Standard'],['high','High'],['ultra','Ultra']],'water'),
      level('blur','Motion blur','Blur of the shutter. The plates stay sharp.',{max:2,step:.25},'picture'),
      list('film','Film','A film stock over the picture, with grain and halation.',filmStocks),
      {id:'more-picture',label:'Everything else',why:'All rendering controls with their explanations are in the workshop, panel Picture.',value:()=>'Workshop',run:()=>ui.workshop('options')}
    ]},
    {name:'Sound',rows:[
      level('volume','Master','The whole mix.'),level('engineVolume','Engines','Exhaust, gears and turbine.'),
      level('waterVolume','Water and weather','Hull slap, spray, rain, thunder.'),level('windVolume','Wind','Wind at the helmet and at the camera.'),
      level('heliVolume','Helicopter','Only in the helicopter view.'),
      ...('uiVolume' in audioDefaults?[level('uiVolume','Interface','Switches, the start horn and warnings.')]:[])
    ]},
    {name:'Controls',keys:true,rows:[
      ...actions.filter(a=>!a.fixed).map(a=>({id:'key-'+a.id,label:a.label,group:a.group,action:a,why:'Enter, then press the new key. Delete removes the second key.',
        value:()=>keysOf(a.id).map(keyName).join('  or  ')||'None',run:()=>ui.settings.listen(a.id)})),
      {id:'keys-reset',label:'All keys back to standard',why:'Restores the keys of this list.',value:()=>'Reset',run:()=>{resetKeys();ui.settings.refresh()}}
    ]},
    {name:'Driving help',rows:[
      pref('noseGuard','Nose guard','Lowers the front flap of the hydroplane when the nose rises too far. Off is how the real boats run.',{on:'On',off:'Off'}),
      pref('autoTrim','Automatic trim','Moves the drives for the present speed. Your own trim keys win at any time.',{on:'On',off:'Off'}),
      pref('hints','Hints','Shows the keys at the start of a run and a word about trim.',{on:'On',off:'Off'}),
      toggle('headMotion','Head motion','The view at the helm moves with the neck of the driver.','head'),
      level('headStrength','Strength of the head motion','100 % is the calculated motion.',{max:2,step:.1},'head'),
      level('headRoll','Level horizon at the helm','How much of the roll your eyes take out.',{step:.05},'head'),
      level('lookAhead','Look into turns','Turns the view towards the inside of the turn.',{step:.05},'head'),
      toggle('headMeter','G-meter at the helm','Load on the driver, forward and sideways.','head')
    ]},
    {name:'Accessibility',rows:[
      pref('text','Text size','Scales every word and plate from 80 to 200 %.',percent),
      pref('contrast','Contrast','High puts white on black with solid plates, 7 to 1 or more everywhere.',{normal:'Normal',high:'High'}),
      pref('motion','Motion','Reduced stops drifting cameras, sliding plates and motion blur. System follows your computer.',{system:'System',full:'Full',reduced:'Reduced'}),
      pref('colour','Colours','Safe colours keep the ghost and the trace apart from orange for every kind of colour vision.',{normal:'Normal',safe:'Colour-blind safe'}),
      pref('solid','Plates','From 70 to 100 % solid.',v=>percent(v)+' solid'),
      toggle('headMotion','Head motion','Off keeps the view at the helm still.','head'),
      {id:'lightning',label:'Lightning',why:'Flashes of a thunderstorm. Off by default.',value:()=>app.env.lightning?'On':'Off',step:()=>app.change({lightning:app.env.lightning?0:.8},'sky')}
    ]}
  ];
}
