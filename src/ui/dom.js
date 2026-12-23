// Small tools for pages that are built once and then only change their words.
export const el=(html,parent)=>{
  const t=document.createElement('template');
  t.innerHTML=html.trim();
  const node=t.content.firstElementChild;
  parent?.append(node);
  return node;
};
export const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
// Writing the same text again would still cost a layout.
export function setText(node,text){
  if(node.shown===text)return;
  node.shown=text;node.textContent=text;
}
export function setAttr(node,name,value){
  const k='$'+name;
  if(node[k]===value)return;
  node[k]=value;node.setAttribute(name,value);
}
export function setMove(node,value){
  if(node.moved===value)return;
  node.moved=value;node.style.transform=value;
}
export const remPx=()=>parseFloat(getComputedStyle(document.documentElement).fontSize);

// A list with one selected option. hover: the mouse moves the selection, for
// menus where a selection costs nothing.
export class List{
  constructor(root,{label,hover=false,onMove=()=>{},onPick=()=>{}}={}){
    Object.assign(this,{root,hover,onMove,onPick});
    this.index=0;
    root.setAttribute('role','listbox');
    if(label)root.setAttribute('aria-label',label);
    root.addEventListener('click',e=>{
      const i=this.#of(e.target);
      if(i<0)return;
      // On a list that shows something for the selection, the first click
      // selects and a click on the selected row goes on.
      const again=i===this.index;
      this.select(i);
      if(this.hover||again)this.onPick(i,e);
    });
    root.addEventListener('pointermove',e=>{
      if(!this.hover||e.pointerType==='touch')return;
      const i=this.#of(e.target);
      if(i>=0&&i!==this.index)this.select(i);
    });
    root.addEventListener('focusin',e=>{const i=this.#of(e.target);if(i>=0&&i!==this.index)this.select(i)});
  }
  #of(node){return this.options.indexOf(node.closest?.('[role=option]'))}
  get options(){return this.items??=[...this.root.querySelectorAll('[role=option]')]}
  fill(options,index=0){
    this.root.innerHTML=options.join('');this.items=null;this.index=-1;
    this.select(Math.min(index,options.length-1),{quiet:true});
  }
  select(i,{quiet=false,focus=false}={}){
    const changed=i!==this.index;
    this.index=i;
    this.options.forEach((o,j)=>{o.setAttribute('aria-selected',String(i===j));o.tabIndex=i===j?0:-1});
    const o=this.options[i];
    o?.scrollIntoView?.({block:'nearest'});
    if(focus||this.root.contains(document.activeElement))o?.focus({preventScroll:true});
    if(changed&&!quiet)this.onMove(i);
  }
  focus(){this.options[this.index]?.focus({preventScroll:true})}
  step(d){
    const n=this.options.length;
    if(n)this.select((this.index+d+n)%n,{focus:true});
  }
}
export const option=(cls,html,extra='')=>`<button class="pick ${cls}" role="option" tabindex="-1" ${extra}>${html}</button>`;
