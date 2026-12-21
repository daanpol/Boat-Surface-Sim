import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const {page,errors,click,capture,download}=await waterProbe(browser);
  await page.addInitScript(()=>{
    // Rasterise each scene once. The existing fixed-step clocks and full
    // physics keep running when skipping intermediate GPU draw calls.
    for(const k of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
      const gl=WebGL2RenderingContext.prototype,draw=gl[k];
      gl[k]=function(...args){if(!window.skipRaster)return draw.apply(this,args)};
    }
  });
  const tick=n=>page.evaluate(n=>{
    window.skipRaster=true;
    for(let i=0;i<n;i++)window.trialFrame(window.t+=100);
    window.skipRaster=false;
  },n);
  await page.goto(new URL('../Keel.html',import.meta.url).href);
  await tick(1);
  assert.equal(await page.locator('#destinations button').count(),5);
  assert.ok(await page.evaluate(()=>[...document.images].every(i=>i.naturalWidth>0)));
  for(const [id,name] of [['hydro','U-11 Miss FLAV-R-PAC'],['keys','Apache 41 Warpath'],
    ['f1','DAC F1 · Team Vietnam 1'],['jam','Sea-Doo RXP-X 325'],['como','Riva Aquarama Special']]){
    await click('[data-course="'+id+'"]');
    if(id==='jam')await click('#paceBoat');
    if(id==='keys'){
      assert.equal(await page.locator('#offshoreBoat option').count(),3);
      await page.selectOption('#offshoreBoat','warpath');
    }
    await click('#startEvent');
    await capture();
    assert.equal(await page.textContent('#name'),name);
    assert.equal(await page.isVisible('#race'),id!=='como');
    if(id==='jam')assert.equal(await page.textContent('#paceGap'),'');
    if(id==='como'){
      const regime=()=>page.textContent('#regime');
      assert.equal(await regime(),'DISPLACEMENT');
      await page.keyboard.down('w');
      const states=new Set();
      for(let i=0;i<12;i++){
        await tick(5);
        states.add(await regime());
      }
      assert.ok(states.has('PRE-PLANING')&&states.has('PLANING'),[...states].join(', '));
      await page.keyboard.down('d');
      await tick(22);
      await page.keyboard.up('d');
      await page.keyboard.up('w');
      await click('#play');
      await click('[data-id="data"]');
      await capture();
      const value=async key=>parseFloat(await page.textContent('#stat-'+key));
      assert.ok(await value('length_froude')>1);
      assert.ok(await value('planing_lift_N')>0);
      assert.ok(await value('entry_from_bow_m')>1);
      assert.ok(Number.isFinite(await value('drive_heel_Nm')));
      assert.ok(Number.isFinite(await value('grip_heel_Nm')));
      const csv=await download(()=>click('#csv'));
      const [fields,...rows]=csv.toString().trim().split(/\r?\n/);
      assert.match(fields,/planing_reference_kn,length_froude,planing_lift_N,hump_drag_N,entry_from_bow_m,on_plane/);
      const mean=key=>rows.slice(-10).reduce((a,r)=>a+Number(r.split(',')[fields.split(',').indexOf(key)]),0)/10;
      console.log('Lake Como turn',mean('yaw_rate_dps'),mean('roll_deg'),mean('drive_heel_Nm'));
      assert.ok(mean('yaw_rate_dps')>5&&mean('roll_deg')>3&&mean('drive_heel_Nm')>0);
      await click('[data-id="data"]');
      await click('#play');
    }
    if(id==='hydro'){
      assert.match(await page.textContent('#paceGap'),/Ghost/);
      await page.keyboard.down('w');await tick(60);await page.keyboard.up('w');
      assert.match(await page.textContent('#nextGate'),/Gate 2/);
      assert.match(await page.textContent('#paceGap'),/ahead|behind/);
      await click('#restart');await tick(1);
      assert.match(await page.textContent('#nextGate'),/Gate 1/);
    }
    console.log(id,name);
    await click('#adventures');
  }
  await click('[data-course="hydro"]');await click('#flightTest');await capture();
  const log=async()=>{
    await click('#project');
    const data=await download(()=>page.getByText('Export trial CSV',{exact:true}).click());
    const [header,...lines]=data.toString().trim().split(/\r?\n/).map(line=>line.split(','));
    const field=key=>lines.map(l=>Number(l[header.indexOf(key)]));
    for(const key of ['deck_lift_N','tail_lift_N','pitch_rate_dps'])assert.ok(field(key).every(Number.isFinite));
    return {height:Math.max(...field('cg_height_m')),roll:Math.max(...field('roll_deg').map(Math.abs)),
      finalRoll:field('roll_deg').at(-1),finalPitch:field('pitch_deg').at(-1)};
  };
  await click('#play');await tick(90);await click('#play');
  const raised=await log();
  await click('#restart');await click('#flapAngle');await tick(1);
  await click('#play');await tick(90);await click('#play');
  const neutral=await log();
  console.log({raised,neutral,errors});
  assert.ok(raised.height>6&&raised.roll>155&&Math.abs(raised.finalRoll)<35&&Math.abs(raised.finalPitch)<20);
  assert.ok(neutral.height<2&&neutral.roll<25);
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
