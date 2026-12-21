import {pairChat,linkEditor,pasteImage} from './draft.js';

const run=async(tabId,func,args=[])=>{
  const [frame]=await chrome.scripting.executeScript({target:{tabId},func,args});
  return frame.result;
};
async function badge(tabId,text,title){
  await chrome.action.setBadgeText({tabId,text});
  await chrome.action.setTitle({tabId,title});
}
chrome.action.onClicked.addListener(async tab=>{
  const id=tab.id;
  try{
    if(new URL(tab.url).origin==='https://chatgpt.com'){
      if(!await run(id,pairChat))return;
      const {target}=await chrome.storage.session.get('target');
      if(target&&target!==id)await badge(target,'','Pair this ChatGPT tab').catch(()=>{});
      await chrome.storage.session.set({target:id});
      await badge(id,'Chat','Paired for KEEL drafts');
    }else if(await run(id,linkEditor)){
      await chrome.storage.session.set({source:id});
      await badge(id,'F1','Press F1 and choose Paste to ChatGPT');
    }else await badge(id,'?','Select a ChatGPT conversation or KEEL tab');
  }catch{await badge(id,'!','Check access to file URLs in extension details, then reconnect').catch(()=>{})}
});

async function transfer(sender,image){
  const {source,target}=await chrome.storage.session.get(['source','target']);
  if(!target||!source||source!==sender.tab?.id||sender.frameId!==0)return 'Click the extension in ChatGPT, then in this tab.';
  const result=await run(target,pasteImage,[image]);
  if(result==='unpaired')return 'Conversation changed. Click the extension in the intended chat to pair it.';
  if(result==='missing')return 'ChatGPT editor unavailable. Copy the frame and paste it manually.';
  const tab=await chrome.tabs.update(target,{active:true});
  await chrome.windows.update(tab.windowId,{focused:true});
  return result==='handled'?'Check the attachment and send when ready.':'Check the draft. If the image is missing, use Copy for ChatGPT.';
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id||message.type!=='draft'||!message.image?.startsWith('data:image/png;base64,'))return;
  transfer(sender,message.image).then(text=>reply({message:text}),
    ()=>reply({message:'Pair the ChatGPT tab again or use Copy for ChatGPT.'}));
  return true;
});
