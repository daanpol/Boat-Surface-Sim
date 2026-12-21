// The toolbar and draft live only in this page. Only the marked scene and
// the notes are exported. No simulation or GPU readback while drawing.
import {createElement,PenLine,MoveUpRight,ListOrdered,Undo2,Redo2,Trash2,
  Download,Copy,X,MessageSquare,Camera,ClipboardPaste} from 'lucide';

function icon(shape){
  const svg=createElement(shape);
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('width','18');
  svg.setAttribute('height','18');
  return svg.outerHTML;
}
const colors=[['Coral','#ff585f'],['Gold','#ffcf41'],['Mint','#3fffe0'],['White','#ffffff']];
const makeCanvas=(width,height)=>Object.assign(document.createElement('canvas'),{width,height});

function paint(ctx,mark,unit){
  const {kind,color,points}=mark;
  const [x,y]=points[0];
  ctx.save();
  ctx.lineJoin=ctx.lineCap='round';
  ctx.shadowColor='#001424aa';ctx.shadowBlur=3*unit;
  ctx.strokeStyle=ctx.fillStyle=color;
  ctx.lineWidth=3.3*unit;
  if(kind==='number'){
    ctx.beginPath();ctx.arc(x,y,15*unit,0,Math.PI*2);ctx.fill();
    ctx.shadowBlur=0;ctx.strokeStyle='#092033';ctx.lineWidth=1.8*unit;ctx.stroke();
    ctx.fillStyle='#06121d';ctx.font=`bold ${15*unit}px Inter,sans-serif`;
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(String(mark.number),x,y+.6*unit,26*unit);
  }else{
    ctx.beginPath();ctx.moveTo(x,y);
    if(kind==='arrow'&&points.length>1){
      const [a,b]=points[1],angle=Math.atan2(b-y,a-x);
      const length=Math.min(Math.hypot(a-x,b-y)*.57,19*unit);
      ctx.lineTo(a,b);
      for(const sign of [-1,1]){
        ctx.moveTo(a,b);
        ctx.lineTo(a-length*Math.cos(angle+sign*.47),b-length*Math.sin(angle+sign*.47));
      }
    }else{
      for(const [a,b] of points)ctx.lineTo(a,b);
      if(points.length===1)ctx.lineTo(x+.1,y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function wrap(ctx,message,limit){
  const lines=[];
  for(const para of message.split('\n')){
    let row='';
    for(const word of para.split(/\s+/)){
      const next=row?row+' '+word:word;
      if(ctx.measureText(next).width<=limit){row=next;continue}
      if(row)lines.push(row);
      row='';
      for(const char of word){
        if(ctx.measureText(row+char).width>limit){lines.push(row);row=''}
        row+=char;
      }
    }
    lines.push(row);
  }
  return lines;
}

// Keep descriptions inside the PNG. Clipboard destinations differ in how
// they handle a single paste containing both plain text and an image.
export function composeFrame(photo,ink,marks,prompt,caption){
  const width=photo.width,height=photo.height;
  const size=Math.max(11,Math.min(44,Math.round(width/74)));
  const rows=[],step=Math.ceil(size*1.48),pad=step;
  const measure=ink.getContext('2d');
  measure.font=`500 ${size}px Inter,sans-serif`;
  function add(text,mark){
    if(!text.trim())return;
    const lines=wrap(measure,text.trim(),Math.max(1,width-4*pad));
    rows.push({mark,lines});
  }
  add(prompt);
  for(const m of marks)if(m.kind==='number')add(m.note,m);
  const extra=rows.length?pad*2+rows.reduce((s,r)=>s+step*r.lines.length+size,0):0;
  if((height+extra)>30000||width*(height+extra)>105000000)throw Error('Shorten the notes or use a smaller viewport.');
  const result=makeCanvas(width,height+extra),ctx=result.getContext('2d');
  ctx.drawImage(photo,0,0);ctx.drawImage(ink,0,0);
  if(extra){
    ctx.fillStyle='#0b1824';ctx.fillRect(0,height,width,extra);
    ctx.textBaseline='middle';ctx.fillStyle='#64edd8';
    ctx.font=`600 ${Math.round(.8*size)}px Inter,sans-serif`;
    ctx.fillText('KEEL   /   '+caption,pad,height+pad,width-2*pad);
    ctx.font=measure.font;
    let y=height+pad*2;
    for(const row of rows){
      if(row.mark)paint(ctx,{...row.mark,points:[[pad+size,y]]},size/16);
      ctx.fillStyle='#f0f5f8';
      for(const line of row.lines){ctx.fillText(line,row.mark?3*pad:pad,y);y+=step}
      y+=size;
    }
  }
  return result;
}

export function installAnnotations({capture,caption,onFreeze,onResume,notify}){
  const dialog=document.createElement('dialog');
  dialog.id='markup';dialog.setAttribute('aria-label','Annotate screenshot');
  const tool=(id,name,shape,key)=>`<button type="button" data-tool="${id}" title="${name} (${key})" aria-label="${name}" aria-pressed="false">${icon(shape)}<span>${name}</span></button>`;
  const cmd=(id,name,shape)=>`<button type="button" id="${id}" title="${name}" aria-label="${name}">${icon(shape)}</button>`;
  dialog.innerHTML=`
    <div class="mkBar">
      <div class="mkTitle">${icon(Camera)}<strong>Annotate</strong><small id="mkSize"></small></div>
      <div class="mkTools" role="group" aria-label="Drawing tools">
        ${tool('pen','Draw',PenLine,'D') }${tool('arrow','Arrow',MoveUpRight,'A') }${tool('number','Number',ListOrdered,'N')}
      </div>
      <div class="mkColors" role="group" aria-label="Ink colour">
        ${colors.map(([name,color])=>`<button type="button" aria-label="${name}" title="${name}" style="--ink:${color}" data-ink="${color}"></button>`).join('')}
      </div>
      <div class="mkHistory">
        ${cmd('mkUndo','Undo',Undo2)}${cmd('mkRedo','Redo',Redo2)}${cmd('mkClear','Clear marks',Trash2)}
      </div>
      <button id="mkClose" title="Return to simulator (Esc)" aria-label="Return to simulator">${icon(X)}<span>Close</span></button>
    </div>
    <div class="mkBody">
      <div class="mkStage"><div class="mkFrame"><canvas id="mkPhoto"></canvas><canvas id="mkInk" aria-label="Draw on the screenshot"></canvas></div></div>
      <div class="mkPanel">
        <div class="mkIntro"><strong>${icon(MessageSquare)} ChatGPT draft</strong><small id="mkCaption"></small></div>
        <div class="mkScroll">
          <label for="mkPrompt">What should change?</label>
          <textarea id="mkPrompt" maxlength="1600" rows="4" placeholder="Describe the change you want…"></textarea>
          <div id="mkNotes"></div>
          <p id="mkHint">Use Number to pin a comment to a spot on the image.</p>
        </div>
        <div class="mkActions">
          <button type="button" id="mkPaste" hidden>${icon(ClipboardPaste)} Paste to ChatGPT</button>
          <div><button id="mkCopy">${icon(Copy)} Copy for ChatGPT</button>${cmd('mkSave','Save marked PNG',Download)}</div>
          <p id="mkStatus" role="status"></p>
        </div>
      </div>
    </div>`;
  document.body.append(dialog);
  const find=s=>dialog.querySelector(s),all=s=>dialog.querySelectorAll(s);
  const photo=find('#mkPhoto'),ink=find('#mkInk'),ctx=ink.getContext('2d');
  const prompt=find('#mkPrompt'),notes=find('#mkNotes'),frame=find('.mkFrame'),stage=find('.mkStage');
  const state=text=>{find('#mkStatus').textContent=text};
  const help='Your notes travel with the image. Paste it into your chat with Ctrl+V or ⌘V.';
  let toolId='pen',color=colors[0][1],marks=[],past=[],redo=[],draft=null,unit=1,scene='';
  function choose(id,inkColor=color){
    toolId=id;color=inkColor;
    for(const el of all('[data-tool]'))el.setAttribute('aria-pressed',el.dataset.tool===id);
    for(const el of all('[data-ink]'))el.setAttribute('aria-pressed',el.dataset.ink===color);
  }
  for(const el of all('[data-tool]'))el.onclick=()=>choose(el.dataset.tool);
  for(const el of all('[data-ink]'))el.onclick=()=>choose(toolId,el.dataset.ink);
  function fit(){
    if(!dialog.open)return;
    const scale=Math.min(stage.clientWidth/photo.width,stage.clientHeight/photo.height);
    frame.style.width=photo.width*scale+'px';frame.style.height=photo.height*scale+'px';
  }
  new ResizeObserver(fit).observe(stage);
  function render(){
    ctx.clearRect(0,0,ink.width,ink.height);
    for(const mark of marks)paint(ctx,mark,unit);
    if(draft)paint(ctx,draft,unit);
  }
  function sync(focus=false){
    render();
    find('#mkUndo').disabled=!past.length;
    find('#mkClear').disabled=!marks.length;
    find('#mkRedo').disabled=!redo.length;
    notes.replaceChildren();
    for(const mark of marks){
      if(mark.kind!=='number')continue;
      const label=document.createElement('label'),pin=document.createElement('span'),box=document.createElement('textarea');
      pin.style.background=mark.color;pin.textContent=mark.number;
      box.setAttribute('aria-label','Note '+mark.number);
      box.maxLength=480;box.rows=2;box.placeholder='Comment on '+mark.number+'…';box.value=mark.note;
      box.oninput=()=>{mark.note=box.value;state(help)};
      label.append(pin,box);notes.append(label);
      if(focus&&mark===marks.at(-1))box.focus();
    }
    find('#mkHint').hidden=!!notes.childElementCount;
    state(help);
  }
  function undo(){
    if(!past.length)return;
    redo.push(marks);marks=past.pop();sync();
  }
  function restore(){
    if(!redo.length)return;
    past.push(marks);marks=redo.pop();sync();
  }
  find('#mkUndo').onclick=undo;find('#mkRedo').onclick=restore;
  find('#mkClear').onclick=()=>{if(marks.length){past.push(marks);marks=[];redo=[];sync()}};
  prompt.oninput=()=>state(help);
  function point(e,margin=0){
    const r=ink.getBoundingClientRect();
    const clamp=(n,max)=>Math.min(max-margin,Math.max(margin,n));
    return [clamp((e.clientX-r.left)*ink.width/r.width,ink.width),
            clamp((e.clientY-r.top)*ink.height/r.height,ink.height)];
  }
  function finish(mark){
    past.push(marks);marks=[...marks,mark];redo=[];draft=null;sync(mark.kind==='number');
  }
  ink.onpointerdown=e=>{
    if(draft||e.button!==0||!e.isPrimary)return;
    e.preventDefault();
    if(toolId==='number'){
      const number=notes.childElementCount+1;
      if(number>99){state('Use a new screenshot for more than 99 pins.');return}
      finish({kind:toolId,color,number,note:'',points:[point(e,17*unit)]});return;
    }
    ink.setPointerCapture(e.pointerId);
    draft={kind:toolId,color,points:[point(e)],id:e.pointerId};
    render();
  };
  function extend(e){
    if(draft.kind==='arrow')draft.points[1]=point(e);
    else draft.points.push(point(e));
  }
  ink.onpointermove=e=>{
    if(draft?.id!==e.pointerId)return;
    extend(e);render();
  };
  ink.onpointerup=e=>{
    if(draft?.id!==e.pointerId)return;
    extend(e);finish(draft);
  };
  ink.onlostpointercapture=ink.onpointercancel=e=>{
    if(draft?.id===e.pointerId){draft=null;render()}
  };

  function compose(){return composeFrame(photo,ink,marks,prompt.value,scene)}
  function png(){
    return new Promise((resolve,reject)=>compose().toBlob(b=>b?resolve(b):reject(Error('PNG encoding failed.')),'image/png'));
  }
  async function copy(){
    try{
      await navigator.clipboard.write([new ClipboardItem({'image/png':png()})]);
      state('Copied with notes. Paste into ChatGPT with Ctrl+V or ⌘V.');
    }catch{state('Copy unavailable. Save the PNG with the download button and attach it to your chat.')}
  }
  find('#mkCopy').onclick=copy;
  find('#mkSave').onclick=async()=>{
    try{
      const url=URL.createObjectURL(await png());
      const a=document.createElement('a');
      a.href=url;a.download='KEEL-frame-'+Date.now()+'.png';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      state('PNG saved with marks and notes.');
    }catch(e){state(e.message)}
  };
  // An optional, user-activated browser extension reads the composited
  // image synchronously on request. The page never opens or posts to a chat.
  dialog.addEventListener('keel-export',()=>{
    if(!dialog.open)return;
    try{
      const out=compose();out.id='mkShare';out.hidden=true;
      dialog.append(out);setTimeout(()=>out.remove(),0);
    }catch(e){state(e.message)}
  });
  function close(){
    dialog.close();draft=null;marks=[];past=[];redo=[];notes.replaceChildren();prompt.value='';
    photo.width=ink.width=1;onResume();
  }
  function open(){
    if(dialog.open)return;
    try{capture(photo)}catch{notify('Wait for a rendered frame before capturing.');return}
    onFreeze();scene=caption();
    ink.width=photo.width;ink.height=photo.height;
    unit=Math.max(.65,photo.width/1150,photo.height/900);
    find('#mkCaption').textContent=scene;
    find('#mkSize').textContent=photo.width+' × '+photo.height;
    choose('pen');sync();dialog.showModal();fit();
    find('[data-tool="pen"]').focus({preventScroll:true});
  }
  find('#mkClose').onclick=close;
  dialog.oncancel=e=>{e.preventDefault();close()};
  window.addEventListener('keydown',e=>{
    if(e.key==='F1'){
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat&&!dialog.open)open();
      return;
    }
    if(!dialog.open)return;
    e.stopImmediatePropagation();
    if(e.key==='Escape'){e.preventDefault();close();return}
    const mod=e.ctrlKey||e.metaKey;
    if(mod&&e.key==='Enter'){e.preventDefault();copy();return}
    if(e.target.tagName==='TEXTAREA'||e.altKey||e.isComposing)return;
    if(mod&&e.code==='KeyZ'){e.preventDefault();e.shiftKey?restore():undo()}
    else if(mod&&e.code==='KeyY'){e.preventDefault();restore()}
    else if(!mod){
      const mode={KeyD:'pen',KeyA:'arrow',KeyN:'number'}[e.code];
      if(mode){e.preventDefault();choose(mode)}
    }
  },true);
  return {open,get active(){return dialog.open}};
}
