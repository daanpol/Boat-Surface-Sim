// Each function runs in the extension's isolated world for the selected
// tab. Do not reference the worker's scope or request access to every page.
export function pairChat(){
  if(location.origin!=='https://chatgpt.com')return false;
  globalThis.keelDraftURL=location.href;
  return true;
}

export function linkEditor(){
  const editor=document.querySelector('dialog#markup');
  const button=editor?.querySelector('#mkPaste'),status=editor?.querySelector('#mkStatus');
  if(!button||!status||!editor.querySelector('#mkInk'))return false;
  button.hidden=false;
  button.onclick=async event=>{
    if(!event.isTrusted||!editor.open||button.disabled)return;
    button.disabled=true;
    try{
      editor.dispatchEvent(new Event('keel-export'));
      const sheet=editor.querySelector('#mkShare');
      if(!sheet)return;
      const image=sheet.toDataURL('image/png');
      if(!image.startsWith('data:image/png;base64,')||image.length>45000000){
        status.textContent='Save this large PNG and attach it in ChatGPT.';
        return;
      }
      status.textContent='Preparing the draft…';
      const reply=await chrome.runtime.sendMessage({type:'draft',image});
      status.textContent=reply.message;
    }catch{
      status.textContent='Reconnect the extension or use Copy for ChatGPT.';
    }finally{button.disabled=false}
  };
  return true;
}

export function pasteImage(image){
  // If the user navigated, the original conversation must be paired again.
  if(location.origin!=='https://chatgpt.com'||location.href!==globalThis.keelDraftURL)return 'unpaired';
  const editor=document.querySelector('#prompt-textarea');
  if(!editor||!editor.getClientRects().length||(!editor.isContentEditable&&editor.tagName!=='TEXTAREA'))return 'missing';
  const bytes=Uint8Array.from(atob(image.slice(image.indexOf(',')+1)),c=>c.charCodeAt(0));
  const file=new File([bytes],'KEEL-annotated.png',{type:'image/png'});
  const data=new DataTransfer();
  data.items.add(file);
  editor.focus();
  // Never synthesize Enter or click a submit control. Let the composer
  // handle its ordinary image upload and preserve any existing draft.
  const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true,composed:true});
  editor.dispatchEvent(event);
  return event.defaultPrevented?'handled':'check';
}
