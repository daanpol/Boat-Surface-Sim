// One table for everything a key or pad button can do. The driving code asks
// what a key means, the settings screen shows and changes it, the prompts print it.
//
// hold    acts while the key is down. All others are commands, fired once.
// when    two actions may share a key if they never listen at the same time
// pad     button index of a standard gamepad, or the text of a stick or trigger
const action=(id,label,group,keys,pad,extra)=>({id,label,group,keys,pad,...extra});
const hold=true;
export const actions=[
  action('throttleUp','Throttle','Drive',['KeyW','ArrowUp'],'RT',{hold}),
  action('throttleDown','Reverse','Drive',['KeyS','ArrowDown'],'LT',{hold}),
  action('steerLeft','Steer to port','Drive',['KeyA','ArrowLeft'],'Left stick',{hold}),
  action('steerRight','Steer to starboard','Drive',['KeyD','ArrowRight'],'Left stick',{hold}),
  action('trimDown','Trim, bow down','Drive',['KeyZ'],13,{hold}),
  action('trimUp','Trim, bow up','Drive',['KeyX'],12,{hold}),
  action('flapDown','Front flap, nose down','Drive',['KeyY'],'Left stick',{hold}),
  action('flapUp','Front flap, nose up','Drive',['KeyU'],'Left stick',{hold}),
  action('flapCentre','Centre the front flap','Drive',['KeyP'],'Release stick',{hold}),
  action('hold','Hold the throttle','Drive',['KeyT'],0),
  action('neutral','Neutral','Drive',['KeyN'],10),
  action('bucket','Reverse bucket','Drive',['KeyB'],1),
  action('thrusterLeft','Thruster to port','Drive',['KeyQ'],4,{hold}),
  action('thrusterRight','Thruster to starboard','Drive',['KeyE'],5,{hold}),

  action('camera','Next view','View',['KeyC'],3),
  action('helm','Helm','View',['Digit1']),
  action('eyePass','Eye-level flyby','View',['Digit2']),
  action('helicopter','Helicopter','View',['Digit3']),
  action('television','Television','View',['Digit4']),
  action('onboard','Onboard','View',['Digit5']),
  action('trackside','Trackside','View',['Digit6']),
  action('flyby','Flyby on or off','View',['KeyG']),
  action('lookBack','Look back','View',['ShiftLeft'],null,{hold}),
  action('lookLeft','Look left','View',['KeyJ'],'Right stick',{hold,when:'helm'}),
  action('lookRight','Look right','View',['KeyL'],'Right stick',{hold,when:'helm'}),
  action('lookGauges','Look at the gauges','View',['KeyK'],'Right stick',{hold,when:'helm'}),
  action('camUp','Camera up','View',['PageUp'],'Right stick',{hold}),
  action('camDown','Camera down','View',['PageDown'],'Right stick',{hold}),
  action('zoomIn','Closer','View',['Equal'],15,{hold}),
  action('zoomOut','Farther','View',['Minus'],14,{hold}),
  action('panFore','Under water, forward','View',['KeyI'],null,{hold,when:'dive'}),
  action('panAft','Under water, aft','View',['KeyK'],null,{hold,when:'dive'}),
  action('panLeft','Under water, port','View',['KeyJ'],null,{hold,when:'dive'}),
  action('panRight','Under water, starboard','View',['KeyL'],null,{hold,when:'dive'}),

  action('pause','Freeze','Trial',['Space']),
  action('reset','Restart','Trial',['KeyR'],8),
  action('step','Step 1/60 s','Trial',['Period']),
  action('hud','Plates on or off','Trial',['KeyH']),
  action('xray','X-ray','Trial',['KeyV'],2),
  action('full','Full screen','Trial',['KeyF']),
  action('help','List of controls','Trial',['Slash']),
  action('escape','Menu','Trial',['Escape'],9,{fixed:true})
];
const byId=new Map(actions.map(a=>[a.id,a]));
const store='keel.keys.v1';
// F1 marks up the picture. Tab, Enter and Escape walk through the menus.
const reserved=/^(Escape|Enter|Tab|F\d+|Meta|OS|Control|Alt|ContextMenu|CapsLock)/;

let keys,commands;
function use(changes){
  keys=new Map(actions.map(a=>[a.id,changes[a.id]??a.keys]));
  commands=new Map();
  for(const a of actions)if(!a.hold)for(const code of keys.get(a.id))commands.set(code,a.id);
}
function saved(){
  try{
    const raw=JSON.parse(localStorage.getItem(store)??'{}');
    return Object.fromEntries(Object.entries(raw).filter(([id,list])=>byId.has(id)&&!byId.get(id).fixed&&
      Array.isArray(list)&&list.every(k=>typeof k==='string'&&!reserved.test(k))));
  }catch{return {}} // Local files may have no storage access.
}
let changes=saved();
use(changes);
function keep(next){
  changes=next;use(changes);
  try{localStorage.setItem(store,JSON.stringify(changes))}catch{}
}

export const command=code=>commands.get(code);
export const held=(down,id)=>keys.get(id).some(code=>down.has(code))?1:0;
// Codes of the held actions, so the page does not scroll while one is down.
export const isControl=code=>actions.some(a=>a.hold&&keys.get(a.id).includes(code));
export const keysOf=id=>keys.get(id);
export const actionOf=id=>byId.get(id);

const clash=(a,b)=>a.id!==b.id&&!(a.when&&b.when&&a.when!==b.when);
// Give a key to an action. The action that had it before loses it, and its id
// comes back so the screen can say so. Null when the key cannot be used.
export function bind(id,code,slot=0){
  const a=byId.get(id);
  if(!a||a.fixed||reserved.test(code))return null;
  const next={...changes},lost=[];
  for(const b of actions){
    if(!clash(a,b)||!keys.get(b.id).includes(code))continue;
    if(b.fixed)return null;
    next[b.id]=keys.get(b.id).filter(k=>k!==code);lost.push(b.id);
  }
  const own=keys.get(id).filter(k=>k!==code);
  own.splice(slot,slot<own.length?1:0,code);
  next[id]=own;
  keep(next);
  return {lost};
}
export const resetKeys=()=>keep({});

const names={Space:'Space',ShiftLeft:'Shift',ShiftRight:'Right Shift',PageUp:'Page up',PageDown:'Page down',ArrowUp:'↑',ArrowDown:'↓',
  ArrowLeft:'←',ArrowRight:'→',Escape:'Esc',Enter:'Enter',Tab:'Tab',Backspace:'Backspace',Delete:'Delete',Insert:'Insert',Home:'Home',End:'End',
  Equal:'+',Minus:'−',Period:'.',Comma:',',Slash:'/',Backslash:'\\',Semicolon:';',Quote:"'",BracketLeft:'[',BracketRight:']',Backquote:'`'};
// A code names a place on the keyboard. What is printed there depends on the
// layout, and the first press of the key tells.
const printed=new Map();
export function learn({code,key}){
  if(/^Key|^Digit|^Quote|^Semi|^Brack|^Back[qs]/.test(code)&&key?.length===1&&key!==' ')printed.set(code,key.toUpperCase());
}
export const keyName=code=>names[code]??printed.get(code)??code.replace(/^Key|^Digit/,'').replace(/^Numpad/,'Num ');

const xbox=['A','B','X','Y','LB','RB','LT','RT','View','Menu','L3','R3','D-pad ↑','D-pad ↓','D-pad ←','D-pad →'];
const sony=['✕','○','□','△','L1','R1','L2','R2','Create','Options','L3','R3',...xbox.slice(12)];
export const padName=(button,id='')=>typeof button!=='number'?button==='RT'&&/dual|054c|playstation/i.test(id)?'R2':
  button==='LT'&&/dual|054c|playstation/i.test(id)?'L2':button??'':(/dual|054c|playstation/i.test(id)?sony:xbox)[button];
