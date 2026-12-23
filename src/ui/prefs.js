// What the player wants from the interface. It belongs to the person, not to a
// boat or a trial, so it lives in the browser and not in a project file.
import {speedUnits} from './units.js';

const choice=(...values)=>({values,ok:v=>values.includes(v)});
const between=(min,max,step)=>({min,max,step,ok:v=>Number.isFinite(v)&&v>=min&&v<=max});
export const shape={
  text:[1,between(.8,2,.1)],
  speed:['kn',choice(...speedUnits,'boat')],
  chase:['race',choice('race','mark','none')],
  helm:['lacks',choice('lacks','race','none')],
  guide:['next',choice('next','off')],
  ghost:['best',choice('best','pace','none')],
  chart:['north',choice('north','course')],
  solid:[.9,between(.7,1,.05)],
  contrast:['normal',choice('normal','high')],
  motion:['system',choice('system','full','reduced')],
  colour:['normal',choice('normal','safe')],
  autoTrim:['off',choice('off','on')],
  noseGuard:['on',choice('off','on')],
  hints:['on',choice('off','on')],
  boat:['warpath',{ok:v=>typeof v==='string'&&/^[a-z0-9]{2,12}$/.test(v)}],
  event:['keys',{ok:v=>typeof v==='string'&&/^[a-z0-9]{2,12}$/.test(v)}]
};
export const prefDefaults=Object.fromEntries(Object.entries(shape).map(([k,[v]])=>[k,v]));
// Anything unknown or damaged falls back to its default.
export const readPrefs=raw=>Object.fromEntries(Object.entries(shape).map(([k,[v,rule]])=>[k,rule.ok(raw?.[k])?raw[k]:v]));

const store='keel.ui.v1';
export function loadPrefs(){
  try{return readPrefs(JSON.parse(localStorage.getItem(store)))}catch{return readPrefs()}
}
export class Prefs{
  constructor(values=loadPrefs()){this.values=values;this.listeners=[]}
  get(key){return this.values[key]}
  set(key,value){
    if(!shape[key]?.[1].ok(value)||this.values[key]===value)return;
    this.values={...this.values,[key]:value};
    try{localStorage.setItem(store,JSON.stringify(this.values))}catch{}
    for(const fn of this.listeners)fn(key,value);
  }
  onChange(fn){this.listeners.push(fn)}
}
// The step before or after the present value. Lists wrap, numbers stop.
export function stepped(key,value,d){
  const rule=shape[key][1];
  if(rule.values){
    const n=rule.values.length;
    return rule.values[(rule.values.indexOf(value)+d+n)%n];
  }
  return Math.min(rule.max,Math.max(rule.min,Math.round((value+d*rule.step)/rule.step)*rule.step));
}
export const calm=(prefs,system)=>prefs.get('motion')==='reduced'||(prefs.get('motion')==='system'&&system);
// Style hooks for the page. The size setting multiplies the root font size.
export function dress(root,prefs,system){
  root.style.setProperty('--ui',prefs.get('text'));
  root.style.setProperty('--solid',prefs.get('contrast')==='high'?1:prefs.get('solid'));
  root.dataset.contrast=prefs.get('contrast');
  root.dataset.colour=prefs.get('colour');
  root.dataset.motion=calm(prefs,system)?'reduced':'full';
}
