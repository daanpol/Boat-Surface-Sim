// Run with CHROME=/path/to/chromium after rebuilding Keel.html.
// Measure the view sent to the ocean shader as well as the UI selection.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try{
  const page=await browser.newPage({viewport:{width:1250,height:800},deviceScaleFactor:.25});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,600))});
  page.setDefaultTimeout(90000);
  await page.addInitScript(()=>{
    const request=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
    window.t=1000;
    window.pad={connected:true,mapping:'standard',axes:[0,0,0,0],
      buttons:Array.from({length:17},()=>({value:0}))};
    Object.defineProperty(navigator,'getGamepads',{value:()=>[window.pad]});
    const proto=WebGL2RenderingContext.prototype;
    const programs=new WeakSet(),columns=new WeakSet(),air=new WeakSet();
    const lookup=proto.getUniformLocation,bind=proto.useProgram;
    proto.getUniformLocation=function(p,name){
      const location=lookup.call(this,p,name);
      if(name==='responseMap'&&location)programs.add(p);
      // Air and water both reconstruct a world ray. Distinguish their
      // depth buffers and require exactly the pass for the active medium.
      if(name==='invProject'&&location&&lookup.call(this,p,'depthMap'))columns.add(p);
      if(name==='opaqueDepth'&&location)air.add(p);
      return location;
    };
    const active=new WeakMap();
    proto.useProgram=function(p){active.set(this,p);return bind.call(this,p)};
    for(const name of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
      const fn=proto[name];
      proto[name]=function(...args){
        if(this.canvas.id==='scene'&&programs.has(active.get(this))){
          window.oceanProgram=active.get(this);
          if(!window.skipRaster)window.oceanDraws++;
        }
        if(this.canvas.id==='scene'&&columns.has(active.get(this)))window.waterColumn=true;
        if(this.canvas.id==='scene'&&air.has(active.get(this)))window.airPass=true;
        if(!window.skipRaster)return fn.apply(this,args);
      };
    }
  });
  const click=sel=>page.evaluate(s=>document.querySelector(s).click(),sel);
  const select=label=>page.getByRole('button',{name:label,exact:true}).click();
  async function pick(name){await click('#camera');await page.locator('#pop').getByRole('button',{name,exact:true}).click()}
  const frame=async (steps=1,render=false)=>{
    const state=await page.evaluate(([n,visible])=>{
      window.oceanDraws=0;
      for(let i=0;i<n;i++){
        window.skipRaster=!visible||i<n-1;
        window.oceanProgram=null;
        window.waterColumn=window.airPass=false;
        window.trialFrame(window.t+=100);
      }
      window.skipRaster=false;
      const gl=document.querySelector('#scene').getContext('webgl2');
      const p=window.oceanProgram;
      if(!p)throw new Error('No ocean draw');
      const uniform=name=>Array.from(gl.getUniform(p,gl.getUniformLocation(p,name)));
      const pos=uniform('cameraPosition'),m=uniform('viewMatrix');
      const fov=360/Math.PI*Math.atan(1/uniform('projectionMatrix')[5]);
      const depth=gl.getUniform(p,gl.getUniformLocation(p,'eyeDepth'));
      let range=0;
      if(visible){
        const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
        const pixels=new Uint8Array(w*h*4);
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        let hi=0,lo=765;
        for(let i=0;i<pixels.length;i+=4){
          const c=pixels[i]+pixels[i+1]+pixels[i+2];
          hi=Math.max(hi,c);lo=Math.min(lo,c);
        }
        range=hi-lo;
      }
      const text=id=>document.getElementById(id).textContent;
      return {pos,depth,fov,column:window.waterColumn,air:window.airPass,inspect:gl.getUniform(p,gl.getUniformLocation(p,'inspectMode')),look:[-m[2],-m[6],-m[10]],clock:text('clock'),speed:Number(text('knots')),
        mode:text('cameraName'),draws:window.oceanDraws,range,error:gl.getError()};
    },[steps,render]);
    assert.deepEqual(errors,[]);
    assert.equal(state.error,0);
    assert.equal(state.column,state.depth>0,'Submerged views require the depth-resolved lighting pass');
    assert.equal(state.air,state.depth===0&&!state.inspect,'Air volume only above water and outside X-ray');
    assert.ok([...state.pos,...state.look].every(Number.isFinite));
    assert.ok(Math.abs(Math.hypot(...state.look)-1)<1e-5);
    if(render)assert.ok(state.draws>0&&state.range>12,'Expected a rendered, nonuniform '+state.mode+' frame');
    return state;
  };
  const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  const key=k=>page.keyboard.press(k);
  await page.goto(new URL('../Keel.html#classic',import.meta.url).href);
  await frame(1,true);
  await click('[data-id="waves"]');await select('Flat');await click('#close');
  await click('#restart');await click('#play');
  await pick('Underwater');
  const initial=await frame(1,true);
  assert.equal(initial.mode,'Underwater');
  assert.ok(initial.pos[1]<-.1,'Camera must be below calm water');
  assert.ok(Math.abs(initial.depth+initial.pos[1])<1e-4);
  await page.mouse.move(640,420);await page.mouse.down();
  await page.mouse.move(762,350,{steps:5});await page.mouse.up();
  const dragged=await frame(3);
  assert.equal(dragged.clock,initial.clock);
  assert.ok(dragged.pos[1]<0&&Math.abs(dragged.pos[1]-initial.pos[1])>.05);
  assert.ok(distance(initial.look,dragged.look)>.1,'Drag must change camera direction');
  await page.evaluate(()=>{
    document.querySelector('#scene').addEventListener('wheel',()=>{window.wheelSeen=true},{once:true});
  });
  await page.mouse.wheel(0,-260);
  await page.waitForFunction(()=>window.wheelSeen===true,null,{timeout:5000});
  const zoomed=await frame(3,true);
  assert.ok(zoomed.pos[1]<0&&distance(zoomed.pos,dragged.pos)>.1,'Underwater zoom must move the camera');
  await page.evaluate(()=>{window.pad.axes[3]=1});
  const raised=await frame(8);
  await page.evaluate(()=>{window.pad.axes[3]=0});
  assert.ok(raised.depth>0&&raised.depth<zoomed.depth,'Right stick raises the eye while Underwater stays submerged');
  await page.keyboard.down('k');
  const aft=await frame(4);
  await page.keyboard.up('k');
  assert.ok(aft.pos[2]>raised.pos[2]+.3&&aft.depth>0,'K slides the camera toward the stern');
  assert.equal(raised.clock,aft.clock);
  await page.mouse.move(620,410);
  await page.mouse.down({button:'right'});
  await page.mouse.move(530,410,{steps:5});
  await page.mouse.up({button:'right'});
  const panned=await frame(2,true);
  assert.ok(distance(aft.pos,panned.pos)>.2&&distance(aft.look,panned.look)<.001);
  const meter=parseFloat(await page.textContent('#cameraDepth'));
  assert.ok(Math.abs(meter-panned.depth)<.006);
  await key('v');const survey=await frame(1,true);
  assert.equal(survey.mode,'Underwater');
  assert.equal(survey.inspect,true);
  assert.deepEqual(survey.look,panned.look);
  assert.deepEqual(survey.pos,panned.pos);
  assert.equal(await page.isVisible('#panel'),false,'X-ray must preserve the viewport');
  await click('#flyby');const tripod=await frame();
  assert.equal(tripod.mode,'Flyby');assert.equal(tripod.inspect,true);
  await key('g');const back=await frame();
  assert.equal(back.mode,'Underwater');assert.equal(back.inspect,true);
  for(const field of ['pos','look','fov'])assert.deepEqual(back[field],survey[field]);
  await key('v');const restored=await frame(1,true);
  assert.equal(restored.mode,'Underwater');assert.ok(restored.pos[1]<0);
  assert.ok(distance(restored.pos,panned.pos)<.001,'X-ray restores the inspection position');
  assert.equal(restored.clock,initial.clock);
  await key('c');const bow=await frame(1,true);
  assert.equal(bow.mode,'Bow view');
  assert.ok(bow.pos[0]>0&&bow.pos[1]>0&&bow.pos[2]<-6&&bow.look[2]>0);
  await page.mouse.move(640,420);await page.mouse.down();
  await page.mouse.move(580,450,{steps:4});await page.mouse.up();
  const angled=await frame(2);
  assert.ok(distance(angled.look,bow.look)>.1,'Bow view can orbit the contact point');
  await key('c');
  const stern=await frame(1,true);
  assert.equal(stern.mode,'Stern view');
  assert.ok(stern.pos[1]>0&&Math.abs(stern.fov-40)<.001);
  await key('c');assert.equal((await frame()).mode,'Eye-level flyby');
  await key('c');assert.equal((await frame()).mode,'Helicopter');
  await key('c');assert.equal((await frame()).mode,'Orbit camera');
  await page.keyboard.down('PageDown');
  const below=await frame(7,true);
  await page.keyboard.up('PageDown');
  assert.ok(below.depth>.1,'Orbit must cross the surface');
  await page.keyboard.down('PageUp');
  const above=await frame(7,true);
  await page.keyboard.up('PageUp');
  assert.equal(above.depth,0);assert.ok(above.pos[1]>0);
  await pick('Overhead');
  // X-ray cannot silently turn a custom overhead shot into the Wake map.
  await page.keyboard.down('Minus');await frame(7);await page.keyboard.up('Minus');
  const overhead=await frame();
  await click('#xray');const sameOverhead=await frame();
  assert.equal(sameOverhead.mode,'Overhead');assert.equal(sameOverhead.inspect,true);
  for(const field of ['pos','look','fov'])assert.deepEqual(sameOverhead[field],overhead[field]);
  await key('v');
  await key('c');assert.equal((await frame()).mode,'Flyby');
  await key('c');assert.equal((await frame()).mode,'Underwater');
  await page.evaluate(()=>{window.pad.buttons[3].value=1});
  assert.equal((await frame()).mode,'Bow view');
  await page.evaluate(()=>{window.pad.buttons[3].value=0});await frame();
  await key('c');
  assert.equal((await frame()).mode,'Stern view');
  await key('c');assert.equal((await frame()).mode,'Eye-level flyby');
  await key('c');assert.equal((await frame()).mode,'Helicopter');
  await key('c');assert.equal((await frame()).mode,'Orbit camera');
  await pick('Flyby');
  const paused=await frame(1,true);
  assert.equal(paused.mode,'Flyby');assert.ok(paused.pos[1]>0);
  assert.ok(paused.fov>36&&paused.fov<41,'A wide establishing view before the pass');
  const frozen=await frame(16);
  assert.equal(paused.clock,frozen.clock);
  assert.equal(paused.fov,frozen.fov);
  assert.ok(distance(paused.pos,frozen.pos)<1e-4);
  assert.ok(distance(paused.look,frozen.look)<1e-4);
  await key('v');const inspectedFlyby=await frame(1,true);
  assert.equal(inspectedFlyby.mode,'Flyby');
  assert.equal(inspectedFlyby.inspect,true);
  for(const field of ['pos','look','fov'])assert.deepEqual(inspectedFlyby[field],frozen[field]);
  await key('g');
  const fromFlyby=await frame();
  assert.equal(fromFlyby.mode,'Orbit camera');
  assert.equal(fromFlyby.inspect,true);
  await click('#flyby');
  assert.equal((await frame()).mode,'Flyby');
  assert.equal(await page.getAttribute('#xray','aria-pressed'),'true');
  await click('#play');await page.keyboard.down('w');
  const moving=await frame(35,true);
  assert.equal(moving.mode,'Flyby');
  assert.equal(moving.inspect,true);
  assert.notEqual(moving.clock,paused.clock);
  assert.ok(moving.speed>1&&moving.pos[1]>0);
  assert.ok(moving.fov>paused.fov&&moving.fov<56,'The lens widens as the boat approaches');
  assert.ok(Math.abs(moving.pos[0]-paused.pos[0])<.2,'The camera should stay on its original side');
  assert.ok(distance(paused.look,moving.look)>.01,'Flyby must track the moving vessel');
  // Stop the clock mid-pass. Disabling inspection with the gamepad
  // must not restart the shot, even if the boat has moved by now.
  await click('#play');const during=await frame();
  await page.evaluate(()=>{window.pad.buttons[2].value=1});
  const resumed=await frame(1,true);
  assert.equal(resumed.inspect,false);assert.equal(resumed.mode,'Flyby');
  for(const field of ['pos','look','fov'])assert.deepEqual(resumed[field],during[field]);
  await page.evaluate(()=>{window.pad.buttons[2].value=0});
  await click('#play');
  await key('c');const submerged=await frame(12,true);
  assert.equal(submerged.mode,'Underwater');assert.ok(submerged.pos[1]<0);
  assert.notEqual(moving.clock,submerged.clock);
  await pick('Bow view');
  const approach=await frame(5,true);
  assert.equal(approach.mode,'Bow view');
  assert.ok(approach.pos[1]>0&&approach.depth===0&&approach.look[2]>0);
  await page.keyboard.up('w');
  assert.deepEqual(errors,[]);
  console.log('Underwater depth, orbit, zoom, flyby, bow view, paused and running frames, X-ray, keyboard and gamepad passed.');
} finally {
  await browser.close();
}
