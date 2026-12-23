// Keys and pad speak the same few words to every menu:
// up down left right ok back x y prev next menu
import {hotkeys} from './prompts.js';

const arrows={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',Enter:'ok',NumpadEnter:'ok',Space:'ok',
  Escape:'back',Backspace:'back',PageUp:'prev',PageDown:'next'};
export function keyWord(e,prompts=[]){
  if(e.altKey||e.ctrlKey||e.metaKey)return null;
  return arrows[e.code]??prompts.find(p=>hotkeys(p).includes(e.code))?.act??null;
}

const buttons=['ok','back','x','y','prev','next',null,null,null,'menu',null,null,'up','down','left','right'];
const first=.38,again=.095;
// Turns the state of a gamepad into words, with repeats for directions. The
// left stick counts as a direction pad with a dead zone and a clear edge.
export class PadReader{
  constructor(){this.held=new Map();this.blocked=true}
  // A button that was down when the menu opened belongs to the race.
  block(){this.blocked=true}
  read(pad,now){
    const down=new Set();
    if(pad){
      buttons.forEach((word,i)=>{if(word&&pad.buttons[i]?.value>.5)down.add(word)});
      const [x=0,y=0]=pad.axes;
      const level=word=>this.held.has(word)?.4:.6;
      if(Math.abs(x)>=Math.abs(y)){if(x<-level('left'))down.add('left');if(x>level('right'))down.add('right')}
      else{if(y<-level('up'))down.add('up');if(y>level('down'))down.add('down')}
    }
    if(this.blocked){
      if(down.size)return [];
      this.blocked=false;
    }
    const out=[];
    for(const word of down){
      const next=this.held.get(word);
      if(next===undefined){out.push(word);this.held.set(word,now+first)}
      else if(now>=next&&/up|down|left|right/.test(word)){out.push(word);this.held.set(word,now+again)}
    }
    for(const word of [...this.held.keys()])if(!down.has(word))this.held.delete(word);
    return out;
  }
}
export function activePad(){
  try{return Array.from(navigator.getGamepads?.()??[]).find(p=>p?.connected&&p.mapping==='standard')??null}catch{return null}
}
// Anything pressed or pushed: tells which device the player uses now.
export const padBusy=pad=>!!pad&&(pad.buttons.some(b=>b.value>.5)||pad.axes.some(a=>Math.abs(a)>.5));

// The place after a step in a list. Lists wrap.
export const wrapped=(i,d,n)=>n?((i+d)%n+n)%n:0;
