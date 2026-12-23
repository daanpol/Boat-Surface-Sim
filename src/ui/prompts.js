// The row of caps at the foot of a screen: a cap for the device in use and a
// word. Each is a button too, for the mouse and for touch.
import {keyName,padName} from './keymap.js';

const square={ok:['Enter'],back:['Escape'],prev:['PageUp'],next:['PageDown']};
const pad={ok:0,back:1,x:2,y:3,prev:4,next:5,menu:9};
// A prompt is {act,label,key}: key is the letter that also triggers it.
export const hotkeys=p=>p.key?[p.key]:square[p.act]??[];
const cap=(p,padId)=>`<b class="sq">${hotkeys(p).map(keyName)[0]??''}</b><b class="round">${padName(pad[p.act],padId)}</b>`;
export function promptRow(prompts,padId=''){
  return prompts.map(p=>p.pair?
    `<span class="pair"><button data-act="prev" tabindex="-1" aria-label="${p.label} before">${cap({act:'prev'},padId)}</button><button data-act="next" tabindex="-1" aria-label="${p.label} after">${cap({act:'next'},padId)}</button>${p.label}</span>`:
    `<button data-act="${p.act}">${cap(p,padId)}<span>${p.label}</span></button>`).join('');
}
