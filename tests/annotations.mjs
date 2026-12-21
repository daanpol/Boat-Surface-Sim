import {chromium} from 'playwright-core';
import {linkEditor,pairChat,pasteImage} from '../keel-to-chat/draft.js';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium'});
try{
  const page=await browser.newPage({viewport:{width:1376,height:820}});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,320))});
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(-400))});
  await page.addInitScript(()=>{
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
    window.t=1000;
    window.step=()=>window.trialFrame(window.t+=50);
    // Inspect the exact object destined for the clipboard without changing
    // the user's clipboard. Also exercise the actual PNG download below.
    Object.defineProperty(navigator,'clipboard',{value:{write:async items=>{
      const blob=await items[0].getType('image/png');
      window.imageBytes=Array.from(new Uint8Array(await blob.arrayBuffer()));
    }}});
  });
  await page.goto(new URL('../Keel.html#spray',import.meta.url).href);
  assert.deepEqual(errors,[]);
  const before=await page.evaluate(()=>{
    for(let i=0;i<6;i++)step();
    window.original=document.querySelector('#scene').toDataURL();
    return original.length;
  });
  assert.ok(before>100000);
  await page.keyboard.press('F1');
  const frozen=await page.evaluate(()=>{
    const photo=document.querySelector('#mkPhoto');
    for(let i=0;i<15;i++)step();
    return {match:photo.toDataURL()===original,width:photo.width,height:photo.height,
      open:document.querySelector('#markup').open,clock:document.querySelector('#clock').textContent};
  });
  console.log('F1 capture',frozen);
  assert.ok(frozen.open&&frozen.match);
  const el=page.locator('#mkInk'),box=await el.boundingBox();
  const point=([x,y])=>page.mouse.move(box.x+box.width*x,box.y+box.height*y,{steps:1});
  const draw=async points=>{
    await point(points[0]);await page.mouse.down();
    for(const p of points.slice(1))await point(p);
    await page.mouse.up();
  };
  await draw(Array.from({length:31},(_,i)=>[.686+.111*Math.cos(.21*i),.187+.078*Math.sin(.21*i)]));
  await page.click('[data-tool=arrow]');
  await draw([[.49,.10],[.58,.16]]);
  await page.click('#mkUndo');
  await page.click('#mkRedo');
  await page.fill('#mkPrompt','Refine the spray on this turn. Keep the current camera angle.');
  const pin=async(x,y,text)=>{
    await page.click('[data-tool=number]');
    await page.mouse.click(box.x+x*box.width,box.y+y*box.height);
    await page.keyboard.type(text);
  };
  await pin(.59,.22,'Break up the outside edge into finer droplets.');
  await page.click('[aria-label=Gold]');
  await pin(.86,.64,'Keep this dense core behind the drive.');
  await page.click('#mkClear');
  assert.equal(await page.locator('#mkNotes textarea').count(),0);
  await page.click('#mkUndo');
  assert.equal(await page.locator('#mkNotes textarea').count(),2);
  assert.equal(await page.inputValue('[aria-label="Note 2"]'),'Keep this dense core behind the drive.');
  if(process.env.KEEL_SHOTS)await page.screenshot({path:join(process.env.KEEL_SHOTS,'KEEL-35-annotations.png')});
  await page.click('#mkCopy');
  await page.waitForFunction(()=>window.imageBytes?.length>20000);
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#mkSave')]);
  const png=await readFile(await download.path());
  assert.equal(png.readUInt32BE(16),frozen.width);
  assert.ok(png.readUInt32BE(20)>frozen.height);
  if(process.env.KEEL_SHOTS)await download.saveAs(join(process.env.KEEL_SHOTS,'KEEL-35-marked.png'));
  assert.ok(await page.evaluate(async()=>{
    const exported=document.querySelector('#markup');
    exported.dispatchEvent(new Event('keel-export'));
    const canvas=exported.querySelector('#mkShare');
    if(!canvas)return false;
    const blob=await new Promise(resolve=>canvas.toBlob(resolve));
    const data=new Uint8Array(await blob.arrayBuffer());
    return data.length===imageBytes.length&&data.every((b,i)=>b===imageBytes[i]);
  }));
  // Simulate the extension transport with a local, intercepted receiver.
  // Never connect to a real chat, submit anything or read the clipboard.
  const target=await browser.newPage({serviceWorkers:'block'});
  await target.route('**/*',route=>route.fulfill({contentType:'text/html',
    body:'<div contenteditable="true" id="prompt-textarea">Existing draft</div>'}));
  await target.goto('https://chatgpt.com/c/keel-test');
  await target.evaluate(()=>{
    document.querySelector('#prompt-textarea').onpaste=e=>{
      e.preventDefault();
      window.attachment=e.clipboardData.files[0];
    };
  });
  assert.equal(await target.evaluate(pasteImage,''),'unpaired');
  assert.equal(await target.evaluate(pairChat),true);
  await page.bringToFront();
  await page.evaluate(()=>{
    window.chrome??={};
    chrome.runtime={sendMessage:async m=>{window.pendingDraft=m;return {message:'Testing draft'}}};
  });
  assert.equal(await page.evaluate(linkEditor),true);
  await page.click('#mkPaste');
  const message=await page.evaluate(()=>pendingDraft);
  assert.equal(message.type,'draft');
  assert.equal(await target.evaluate(pasteImage,message.image),'handled');
  assert.equal(await target.evaluate(()=>attachment.size),png.length);
  assert.equal(await target.evaluate(()=>attachment.type),'image/png');
  assert.equal(await target.textContent('#prompt-textarea'),'Existing draft');
  await target.evaluate(()=>history.pushState(null,'','/c/different'));
  assert.equal(await target.evaluate(pasteImage,message.image),'unpaired');
  await target.close();
  await page.setViewportSize({width:840,height:600});
  await page.evaluate(()=>step());
  assert.equal(await page.textContent('#clock'),frozen.clock);
  assert.equal(await page.evaluate(()=>document.querySelector('#mkPhoto').toDataURL()===original),true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#markup').isVisible(),false);
  await page.evaluate(()=>{step();step()});
  await page.click('#annotate');
  assert.equal(await page.inputValue('#mkPrompt'),'');
  assert.equal(await page.locator('#mkNotes textarea').count(),0);
  await page.click('#mkClose');
  assert.deepEqual(errors,[]);
  console.log('Frozen frame, drawing, arrows, numbering, undo, notes, clipboard payload, PNG download and resume passed.');
}finally{await browser.close()}
