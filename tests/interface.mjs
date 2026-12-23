// The interface in the built page: menus, race, pause, results, settings,
// workshop, by keyboard and by gamepad. node tests/interface.mjs [Keel-dev.html] [picture folder]
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {chromium} from 'playwright-core';
import {openPage} from '../tools/ui/walk.mjs';
import {gpuSlot} from '../tools/gpu-slots.mjs';

const html=process.argv[2]??'Keel.html',out=process.argv[3];
if(out)fs.mkdirSync(out,{recursive:true});
const release=await gpuSlot();
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio','--allow-file-access-from-files']});
const screen=page=>page.evaluate(()=>KEEL.ui.screen);
const until=(page,test)=>page.evaluate(t=>pump(1e6,t),test);
const key=async(page,code,times=1)=>{for(let i=0;i<times;i++){await page.keyboard.press(code);await page.evaluate(()=>pump(2))}};
const press=(page,button)=>page.evaluate(async b=>{setPad({});await pump(2);setPad({buttons:{[b]:1}});await pump(2);setPad({});await pump(2)},button);
const picture=async(page,name)=>{if(out){await page.waitForTimeout(300);await page.screenshot({path:path.join(out,name+'.jpg'),type:'jpeg',quality:88})}};
// Every visible text of the menus and plates that is smaller than two rem.
const small=page=>page.evaluate(()=>{
  const rem=parseFloat(getComputedStyle(document.documentElement).fontSize),bad=[],w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  while(w.nextNode()){
    const e=w.currentNode.parentElement;
    if(!w.currentNode.nodeValue.trim()||/SCRIPT|STYLE|TEMPLATE|OPTION/.test(e.tagName)||e.closest('svg'))continue;
    if(!e.checkVisibility({visibilityProperty:true,opacityProperty:true}))continue;
    const size=parseFloat(getComputedStyle(e).fontSize);
    if(size<1.89*rem)bad.push([w.currentNode.nodeValue.trim().slice(0,30),+(size/rem).toFixed(2)]);
  }
  return bad;
});
const focused=page=>page.evaluate(()=>document.activeElement?.textContent?.trim().slice(0,40));
try{
  {
    const {page,errors}=await openPage(browser,{html});
    await until(page,"KEEL.ui.screen==='title'");
    assert.equal(await page.locator('#s-title [role=option]').count(),5);
    assert.deepEqual(await small(page),[]);
    await key(page,'ArrowRight',2);
    assert.match(await focused(page),/^Boats/,'the arrow keys move a visible focus');
    await key(page,'ArrowLeft',3);
    assert.match(await focused(page),/^Settings/,'the menu wraps');

    // Text size, live, and remembered.
    await key(page,'Enter');assert.equal(await screen(page),'settings');
    const rem=()=>page.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).fontSize));
    const before=await rem();
    await key(page,'ArrowRight',2);
    assert.ok(Math.abs(await rem()/before-1.2)<.01);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('keel.ui.v1')).text),1.2);
    await key(page,'Delete');assert.ok(Math.abs(await rem()-before)<.01,'Delete brings the standard back');
    await key(page,'PageDown',3);
    assert.equal(await page.textContent('#s-settings [aria-current=true]'),'Controls');
    await key(page,'Enter');await key(page,'KeyO');
    assert.match(await page.textContent('#s-settings [aria-selected=true] .val'),/O/,'a new key for the throttle');
    await page.evaluate(()=>localStorage.removeItem('keel.keys.v1'));
    assert.deepEqual(await small(page),[]);
    await key(page,'Escape');assert.equal(await screen(page),'title');

    // Boats: words of all ten, and the numbers agree with the designs.
    const facts=await page.evaluate(async()=>{
      const out=[];
      for(const b of KEEL.ui.fleet){
        await KEEL.boatOnly(b.id);
        const hp=KEEL.drives.items.reduce((s,d)=>s+(d.enabled?d.hp??0:0),0);
        out.push([b.id,b.length-KEEL.boat.length,b.mass-KEEL.boat.mass,b.hp-hp]);
      }
      return out;
    });
    for(const [id,l,m,p] of facts)assert.ok(Math.abs(l)<.02&&Math.abs(m)<1&&Math.abs(p)<1,id+' differs from its design by '+[l,m,p]);

    // Find: by keyboard, change in place, and into a panel of the workshop.
    await page.keyboard.press('Control+k');await page.keyboard.type('text size');
    await page.keyboard.press('ArrowRight');
    assert.ok(Math.abs(await rem()/before-1.1)<.01);
    await page.keyboard.press('ArrowLeft');
    await page.locator('#find input').fill('stern spray');await page.keyboard.press('Enter');
    await until(page,"KEEL.ui.screen==='workshop'");await page.evaluate(()=>pump(4));
    assert.ok(await page.locator('#set-driveSprayGain').isVisible());
    assert.deepEqual(errors,[]);
    await page.close();
  }
  {
    // A race by keyboard.
    const {page,errors}=await openPage(browser,{html});
    await until(page,"KEEL.ui.screen==='title'");
    await key(page,'Enter');assert.equal(await screen(page),'events');
    assert.equal(await page.locator('#s-events [role=option]').count(),5);
    const name=await page.textContent('#s-events [aria-selected=true] b');
    await key(page,'ArrowDown');assert.notEqual(await page.textContent('#s-events [aria-selected=true] b'),name);
    await key(page,'ArrowUp');
    await key(page,'KeyC');assert.ok(await page.locator('.sheet.open').isVisible());
    await key(page,'ArrowRight');assert.match(await page.textContent('.sheet [aria-selected=true] .val'),/Morning/);
    await key(page,'Delete');await key(page,'Escape');assert.equal(await page.locator('.sheet.open').count(),0);
    assert.deepEqual(await small(page),[]);
    await key(page,'Enter');assert.equal(await screen(page),'loading');
    await until(page,"KEEL.ui.screen==='race'");
    assert.match(await page.textContent('#wait'),/Hold your lane/);
    assert.equal(await page.evaluate(()=>KEEL.trial.started),false);
    await page.keyboard.down('KeyW');
    await until(page,'KEEL.trial.started');
    await page.evaluate(()=>pump(90));
    assert.match(await page.textContent('#h-race .clock'),/^00:0[12]\./);
    assert.ok(await page.locator('#mark').isVisible(),'the next mark is always shown');
    assert.match(await page.textContent('#mark .tag'),/^\s*1\s*\d/);
    assert.deepEqual(await small(page),[]);
    await picture(page,'race');
    await key(page,'Escape');assert.equal(await screen(page),'pause');
    const time=await page.evaluate(()=>KEEL.time);
    await page.evaluate(()=>pump(20));
    assert.equal(await page.evaluate(()=>KEEL.time),time,'the race stands still');
    await key(page,'Enter');assert.equal(await screen(page),'race');
    await page.evaluate(()=>pump(20));assert.ok(await page.evaluate(()=>KEEL.time)>time);
    // A mark on the wrong side, then the finish.
    const restart=await page.evaluate(async()=>{
      const t=KEEL.trial;t.penalty=30;t.missed=1;
      t.passes=Array.from({length:t.course.gates.length*t.course.laps},(_,i)=>({lap:Math.floor(i/t.course.gates.length),gate:(i+1)%t.course.gates.length,time:20*(i+1),delta:-.1*i,missed:i===2}));
      t.splits=Array.from({length:t.course.laps},(_,i)=>20*t.course.gates.length*(i+1));t.time=t.splits.at(-1);t.result='Finished';
      await pump(1e5,"KEEL.ui.screen==='results'");
      return document.querySelector('#s-results').innerText;
    });
    assert.match(restart,/Missed/);assert.match(restart,/\+30 s/);assert.match(restart,/Race again/);
    assert.deepEqual(await small(page),[]);
    await picture(page,'results');
    const ms=await page.evaluate(async()=>{const a=performance.now();KEEL.ui.input('ok');await pump(1);return performance.now()-a});
    assert.equal(await screen(page),'race');assert.ok(ms<1000,'race again took '+ms.toFixed(0)+' ms');
    assert.equal(await page.evaluate(()=>KEEL.trial.penalty+KEEL.trial.passes.length),0);
    console.log('race again after',ms.toFixed(0),'ms');
    assert.deepEqual(errors,[]);
    await page.close();
  }
  {
    // The same with a gamepad only. The caps change to its buttons.
    const {page,errors}=await openPage(browser,{html});
    await until(page,"KEEL.ui.screen==='title'");
    await press(page,15);await press(page,14);
    assert.equal(await page.evaluate(()=>document.body.dataset.device),'pad');
    assert.equal(await page.locator('#s-title .keys .round').first().isVisible(),true);
    assert.equal(await page.locator('#s-title .keys .sq').first().isVisible(),false);
    await press(page,0);assert.equal(await screen(page),'events');
    await press(page,2);assert.ok(await page.locator('.sheet.open').isVisible());
    await press(page,1);await press(page,3);assert.equal(await screen(page),'boats');
    await press(page,1);assert.equal(await screen(page),'events');
    await press(page,0);
    await until(page,"KEEL.ui.screen==='race'");
    await page.evaluate(()=>{setPad({buttons:{7:1}})});
    await until(page,'KEEL.trial.started');
    assert.ok(await page.evaluate(()=>KEEL.pilot.input.throttle)>.5);
    await page.evaluate(()=>KEEL.action('escape'));await press(page,13);await press(page,13);
    assert.match(await page.textContent('#s-pause [aria-selected=true]'),/Change boat/);
    await press(page,1);assert.equal(await screen(page),'race');
    assert.deepEqual(errors,[]);
    await page.close();
  }
  {
    // Large text, high contrast: nothing may leave the window.
    const {page,errors}=await openPage(browser,{html,width:1280,height:720,prefs:{text:2,contrast:'high',motion:'reduced'}});
    await until(page,"KEEL.ui.screen==='title'");
    for(const [id,code] of [['title',null],['events','Enter'],['settings',null]]){
      if(code)await key(page,code);
      if(id==='settings')await page.evaluate(()=>KEEL.ui.flow.open('settings'));
      const lost=await page.evaluate(()=>[...document.querySelectorAll('.screen.on :is(.go,.keys [data-act],h2,[aria-selected=true])')].filter(n=>n.checkVisibility({visibilityProperty:true})).map(n=>[n.textContent.trim().slice(0,20),n.getBoundingClientRect()]).filter(([,r])=>r.left<-2||r.right>innerWidth+2||r.top<-2||r.bottom>innerHeight+2).map(([t,r])=>[t,Math.round(r.left),Math.round(r.right),Math.round(r.top),Math.round(r.bottom)]));
      assert.deepEqual(lost,[],id+' at 200 %');
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('interface: menus, settings, find, race, pause, results, pad and large text pass');
}finally{await browser.close();release()}
