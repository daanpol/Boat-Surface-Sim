// Run after npm run build. KEEL_SHOTS selects the optional capture directory.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {join} from 'node:path';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium'});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,800))});
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    const request=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('startup')&&fn.toString().includes('requestAnimationFrame(')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
    const gl=WebGL2RenderingContext.prototype,lookup=gl.getUniformLocation;
    gl.getUniformLocation=function(p,name){
      const u=lookup.call(this,p,name);
      if(name==='sprayRect'&&u)window.ocean=p;
      return u;
    };
    const draw=gl.drawElementsInstanced;
    gl.drawElementsInstanced=function(mode,count,type,offset,instances){
      if(window.trackSpray&&instances>0){
        const program=this.getParameter(this.CURRENT_PROGRAM);
        const exposure=lookup.call(this,program,'dropExposure');
        if(exposure)window.shutter=Math.max(window.shutter,this.getUniform(program,exposure)[0]);
        const loc=this.getAttribLocation(program,'aerosol');
        if(loc>=0){
          const saved=this.getParameter(this.ARRAY_BUFFER_BINDING);
          this.bindBuffer(this.ARRAY_BUFFER,this.getVertexAttrib(loc,this.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING));
          const stride=this.getVertexAttrib(loc,this.VERTEX_ATTRIB_ARRAY_STRIDE)/4;
          const values=new Float32Array(stride*instances);
          this.getBufferSubData(this.ARRAY_BUFFER,0,values);
          this.bindBuffer(this.ARRAY_BUFFER,saved);
          for(let k=0;k<values.length;k+=stride)if(values[k+4]>.008)
            window.mistAge=Math.max(window.mistAge,values[k+6]);
        }
      }
      return draw.call(this,mode,count,type,offset,instances);
    };
    window.t=1000;
  });
  const key=k=>page.keyboard.press(k);
  async function shot(n,mode,label){
    const state=await page.evaluate(n=>{
      window.shutter=window.mistAge=0;
      for(let i=0;i<n;i++){
        window.trackSpray=i===n-1;
        window.trialFrame(window.t+=100);
      }
      window.trackSpray=false;
      const gl=document.querySelector('#scene').getContext('webgl2');
      const read=name=>Array.from(gl.getUniform(window.ocean,gl.getUniformLocation(window.ocean,name)));
      const view=read('viewMatrix');
      return {tilt:Math.atan2(view[4],view[5])*180/Math.PI,view:document.querySelector('#cameraName').textContent,eye:read('cameraPosition'),
        shutter:window.shutter,mistAge:window.mistAge,stern:read('trailRect'),rect:read('sprayRect'),
        fov:360/Math.PI*Math.atan(1/read('projectionMatrix')[5]),error:gl.getError()};
    },n);
    assert.deepEqual(errors,[]);
    assert.equal(state.error,0);assert.equal(state.view,mode);
    assert.ok(state.rect[2]>0&&state.rect[3]>0);
    if(label&&process.env.KEEL_SHOTS)
      await page.screenshot({path:join(process.env.KEEL_SHOTS,'KEEL-35-'+label+'.png')});
    return state;
  }
  await page.goto(new URL('../Keel.html#spray',import.meta.url).href);
  assert.equal(await page.textContent('#buildNo'),'35');
  await key('h');
  await shot(2,'Orbit camera','spray');
  await key('2');
  const start=await shot(1,'Eye-level flyby');
  const pass=await shot(13,'Eye-level flyby','flyby');
  assert.equal(start.eye[0],pass.eye[0]);assert.equal(start.eye[2],pass.eye[2]);
  assert.ok(pass.eye[1]>0&&pass.eye[1]<4&&pass.fov>65);
  await key('3');
  const high=await shot(1,'Helicopter','approach');
  const punch=await shot(20,'Helicopter','punch');
  const middle=await shot(16,'Helicopter','wake');
  assert.ok(punch.fov<40&&punch.tilt>10&&middle.tilt< -7);
  const low=await shot(20,'Helicopter','helicopter');
  assert.ok(middle.eye[1]<high.eye[1]&&middle.eye[1]>low.eye[1]);
  assert.ok(high.eye[1]>3*low.eye[1]&&low.fov>60);
  await key('Space');
  const paused=await shot(3,'Helicopter');
  assert.ok(low.shutter>0);
  assert.equal(paused.shutter,0);
  assert.deepEqual(low.eye,paused.eye);
  assert.equal(low.tilt,paused.tilt);assert.equal(low.fov,paused.fov);
  assert.deepEqual(low.rect,paused.rect);
  await key('Space');
  const wide=await shot(88,'Helicopter','pullback');
  const bow=await shot(45,'Helicopter','crossing');
  const port=await shot(51,'Helicopter','port');
  console.log('Oldest airborne mist above 0.8% opacity',port.mistAge,'s · shutter',port.shutter);
  assert.ok(port.mistAge>=20);
  assert.ok(wide.eye[1]>2*low.eye[1]&&port.eye[1]<wide.eye[1]*.6);
  assert.ok(low.eye[0]>low.stern[0]&&port.eye[0]<port.stern[0]);
  assert.ok(bow.eye[2]<bow.stern[1]-10);
  assert.ok(wide.fov<54&&bow.fov<48&&port.fov>60);
  assert.ok(Math.abs(bow.tilt)>5);
  await key('Space');
  await key('3');
  assert.ok((await shot(1,'Helicopter')).eye[1]>low.eye[1]*3);
  await key('h');
  await page.click('[data-id="waves"]');
  assert.match(await page.textContent('#layerTab0'),/Gerstner 1/);
  assert.equal(await page.locator('#wwStatus').count(),0);
  await page.fill('#set-sprayGain','0');
  await page.fill('#set-driveSprayGain','0');
  const muted=await page.evaluate(()=>{
    window.trialFrame(window.t+=100);
    const gl=document.querySelector('#scene').getContext('webgl2');
    return gl.getUniform(window.ocean,gl.getUniformLocation(window.ocean,'sprayRect'))[2];
  });
  assert.equal(muted,0);
  await page.fill('#set-sprayGain','1');
  await shot(1,'Helicopter');
  assert.deepEqual(errors,[]);
  console.log('Zoom / roll',punch.fov,punch.tilt,middle.tilt,wide.fov,bow.fov,port.fov);
  console.log('Eye level',pass.eye[1],'helicopter',high.eye[1],low.eye[1],
    'spray footprint',1/low.rect[2],1/low.rect[3]);
}finally{await browser.close()}
