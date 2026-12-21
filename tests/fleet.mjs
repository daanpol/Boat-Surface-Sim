// Exercise the complete offline workflow against a built standalone HTML.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {strFromU8,strToU8,unzipSync,zipSync} from 'three/addons/libs/fflate.module.js';
import {waterProbe} from './water-probe.js';
import {designs} from '../src/fleet.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const {page,errors,capture,download,click}=await waterProbe(browser);
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  await capture();
  const menu=name=>page.evaluate(name=>{
    [...document.querySelectorAll('#pop button')].find(el=>el.textContent===name).click();
  },name);
  const save=async()=>{
    await click('#project');
    return download(()=>menu('Save project'));
  };
  const upload=data=>page.setInputFiles('#load',{name:'vessel.keel',mimeType:'application/octet-stream',buffer:Buffer.from(data)});
  const load=async cfg=>{
    await upload(zipSync({'keel.json':strToU8(JSON.stringify(cfg))}));
    await page.waitForFunction(name=>document.getElementById('name').textContent===name,cfg.name,{polling:100});
  };
  const previews=new Set();
  for(const [id] of designs){
    await click('#project');await menu('Choose boat');
    if(id!=='warpath')await click('[data-boat='+id+']');
    const info=await page.evaluate(()=>{
      const canvas=document.getElementById('boatPreview');
      const img=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      let solid=0,hash=0;
      for(let i=0;i<img.length;i+=4){
        if(img[i+3]===255)solid++;
        hash=(hash*31+img[i]+img[i+1]*7+img[i+2]*19)|0;
      }
      return {solid,hash,title:document.getElementById('fleetName').textContent};
    });
    assert.ok(info.solid>5000);previews.add(info.hash);
    await click('#launchBoat');
    await click('#play');
    await capture();
    assert.equal(await page.textContent('#name'),info.title);
    const bytes=await save();
    const cfg=JSON.parse(strFromU8(unzipSync(bytes)['keel.json']));
    assert.equal(cfg.fleetId,id);
    assert.ok(cfg.items.every(d=>d.hp>0));
    const hp=cfg.items.reduce((s,d)=>s+d.hp,0);
    await click('[data-id="data"]');
    assert.equal(await page.textContent('#stat-rated_hp'),hp.toLocaleString('en-GB')+' hp');
    assert.match(await page.textContent('#stat-static_thrust_N'),/^[1-9][0-9,]+ N$/);
    assert.equal(await page.textContent('#stat-thrust_N'),'0 N');
    const draft=await page.textContent('#draft');
    cfg.name='Reloaded '+id;
    await load(cfg);await capture();
    assert.equal(await page.textContent('#draft'),draft);
    const again=JSON.parse(strFromU8(unzipSync(await save())['keel.json']));
    assert.deepEqual(again.items,cfg.items);
    assert.equal(again.fleetId,id);
    assert.deepEqual(again.cg,cfg.cg);
    assert.deepEqual(errors,[]);
    console.log(id,info.solid,hp,draft);
  }
  assert.equal(previews.size,designs.length);
  console.log('All selectable previews, launches, propulsion readouts, saves and reloads passed.');
} finally {await browser.close()}
