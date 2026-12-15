// CHROME=/path/to/chromium node tests/offshore.mjs after building Keel.html.
// Measure the geometry itself, before lighting, haze, foam and anti-aliasing.
// The companion horizon.mjs checks the colour contrast seen by the camera.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {waterProbe} from './water-probe.js';

const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
  const {page,errors}=await waterProbe(browser);
  await page.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,link=gl.linkProgram,draw=gl.drawElements;
    const ocean=new WeakSet();
    gl.linkProgram=function(program){
      // Capture the same production varyings that set world-space height
      // and the on-screen position of each vertex, without replacing GLSL.
      if(this.getAttachedShaders(program).some(s=>this.getShaderSource(s).includes('uniform sampler2D responseMap'))){
        this.transformFeedbackVaryings(program,['world','gl_Position'],this.INTERLEAVED_ATTRIBS);
        ocean.add(program);
      }
      return link.call(this,program);
    };
    gl.drawElements=function(...args){
      const result=draw.apply(this,args);
      if(!window.measure||args[0]!==this.TRIANGLES||this.canvas.id!=='scene')return result;
      const program=this.getParameter(this.CURRENT_PROGRAM);
      if(!ocean.has(program))return result;
      // WebGL cannot feed an indexed draw to transform feedback. Replay
      // each vertex once in the existing VAO with rasterisation disabled.
      const loc=this.getAttribLocation(program,'position');
      const old=this.getParameter(this.ARRAY_BUFFER_BINDING);
      this.bindBuffer(this.ARRAY_BUFFER,this.getVertexAttrib(loc,this.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING));
      const stride=this.getVertexAttrib(loc,this.VERTEX_ATTRIB_ARRAY_STRIDE)||
        4*this.getVertexAttrib(loc,this.VERTEX_ATTRIB_ARRAY_SIZE);
      const n=this.getBufferParameter(this.ARRAY_BUFFER,this.BUFFER_SIZE)/stride;
      this.bindBuffer(this.ARRAY_BUFFER,old);
      const target=this.TRANSFORM_FEEDBACK_BUFFER,buffer=this.createBuffer();
      const p=new Float32Array(7*n);
      this.bindBufferBase(target,0,buffer);
      this.bufferData(target,p.byteLength,this.STREAM_READ);
      // Move only the display clock during the replay. The boat, camera,
      // wave harmonics, mesh and actual rendered frame all stay frozen.
      const clock=this.getUniformLocation(program,'time'),now=this.getUniform(program,clock);
      if(window.shift)this.uniform1f(clock,now+window.shift);
      this.enable(this.RASTERIZER_DISCARD);
      this.beginTransformFeedback(this.POINTS);
      this.drawArrays(this.POINTS,0,n);
      this.endTransformFeedback();
      this.disable(this.RASTERIZER_DISCARD);
      if(window.shift)this.uniform1f(clock,now);
      this.getBufferSubData(target,0,p);
      this.bindBufferBase(target,0,null);
      this.deleteBuffer(buffer);
      const uniform=name=>this.getUniform(program,this.getUniformLocation(program,name));
      window.measured={p,eye:uniform('cameraPosition'),hull:uniform('hullZone'),triangles:args[1]/3};
      return result;
    };
  });
  await page.goto(new URL('../Keel.html#atlantic',import.meta.url).href);
  const runs=await page.evaluate(()=>{
    const click=sel=>document.querySelector(sel).click();
    const gl=document.querySelector('#scene').getContext('webgl2');
    const tick=()=>window.trialFrame(window.t+=100);
    tick();
    click('#play');
    let reference;
    function frame(reach,preset){
      click('[data-id="waves"]');
      if(preset)[...document.querySelectorAll('#editor .seg button')].find(b=>b.textContent===preset).click();
      const control=document.querySelector('#set-reach');
      control.value=String(reach);
      control.dispatchEvent(new Event('input'));
      click('#close');
      window.measure=true;
      window.measured=null;
      tick();
      window.measure=false;
      if(!window.measured)throw Error('Missing production ocean vertex draw');
      const {p,eye,hull,triangles}=window.measured;
      if(reference&&reference.length!==p.length)throw Error('Reach changed the mesh vertex count');
      const bands=[[220,540],[700,1300],[1300,2200]].map(([near,far])=>({
        near,far,count:0,low:Infinity,high:-Infinity,sum:0,change:0,screen:0
      }));
      // Upper envelope of the actual projected water in 64 view sectors.
      // This separates a rolling skyline from waves hidden below it.
      const skyline=Array(64).fill(-Infinity);
      let hullSamples=0,hullChange=0;
      for(let j=0;j<p.length;j+=7){
        const x=p[j],y=p[j+1],z=p[j+2],w=p[j+6];
        if(!Number.isFinite(x+y+z+w))throw Error('Invalid ocean vertex');
        if(Math.hypot(x-hull[0],z-hull[1])<=36){
          hullSamples++;
          if(reference)hullChange=Math.max(hullChange,Math.abs(x-reference[j]),Math.abs(y-reference[j+1]),Math.abs(z-reference[j+2]));
          continue;
        }
        // Every vertex inside the frustum can affect the silhouette.
        // The hull check above is independent of camera occlusion.
        if(w<=0||Math.max(Math.abs(p[j+3]),Math.abs(p[j+4]),Math.abs(p[j+5]))>w)continue;
        const distance=Math.hypot(x-eye[0],z-eye[2]);
        const column=Math.min(63,Math.floor(32*(1+p[j+3]/w)));
        if(distance>150)skyline[column]=Math.max(skyline[column],540*p[j+4]/w);
        const b=bands.find(b=>distance>=b.near&&distance<b.far);
        if(!b)continue;
        b.count++;b.sum+=y*y;b.low=Math.min(b.low,y);b.high=Math.max(b.high,y);
        if(reference){
          b.change=Math.max(b.change,Math.abs(y-reference[j+1]));
          const shift=p[j+4]/w-reference[j+4]/reference[j+6];
          b.screen=Math.max(b.screen,540*Math.abs(shift));
        }
      }
      if(preset==='Swell')reference=p;
      return {reach,triangles,skyline,error:gl.getError(),hullSamples,hullChange,bands:bands.map(b=>({
        from:b.near,count:b.count,min:b.low,max:b.high,rms:Math.sqrt(b.sum/b.count),change:b.change,pixels1080:b.screen
      }))};
    }
    const baseline=frame(0),demo=frame(1);
    window.shift=2;
    const later=frame(1);
    window.shift=0;
    const zero=frame(0,'Swell'),normal=frame(1),high=frame(2),restored=frame(0);
    reference=null;
    click('#camera');
    [...document.querySelectorAll('#pop button')].find(b=>b.textContent==='Stern view').click();
    const stern=frame(1);
    click('#options');
    const quality=document.querySelector('#waterResolution');
    quality.value='standard';quality.dispatchEvent(new Event('change'));
    click('#close');
    const standard=frame(1);
    // The survey camera must show the load-bearing surface even at max reach.
    // Inspect every vertex, including those outside the camera frustum.
    click('#xray');
    const survey=frame(0),saved=window.measured.p;
    const inspection=frame(2);
    if(saved.some((v,i)=>i%7<3&&v!==window.measured.p[i]))throw Error('Distant waves altered X-ray geometry');
    click('#xray');
    const flat=frame(2,'Flat');
    return {baseline,demo,later,zero,normal,high,restored,stern,standard,survey,inspection,flat};
  });
  console.table(['demo','zero','normal','high','stern','standard','flat'].flatMap(label=>runs[label].bands.map(b=>({
    label,from:b.from,count:b.count,min:b.min.toFixed(3),max:b.max.toFixed(3),
    rms:b.rms.toFixed(3),shift1080:b.pixels1080.toFixed(2)
  }))));
  assert.deepEqual(errors,[]);
  for(const sample of Object.values(runs))assert.equal(sample.error,0);
  // Subtract the same view at zero reach, cancelling perspective,
  // roll and the very distant boundary of the square water mesh.
  const relief=(r,ref)=>{
    const delta=r.skyline.map((y,i)=>y-ref.skyline[i]);
    return Math.max(...delta)-Math.min(...delta);
  };
  const motion=Math.max(...runs.demo.skyline.map((y,i)=>Math.abs(y-runs.later.skyline[i])));
  const envelope={demo:relief(runs.demo,runs.baseline),swell:relief(runs.normal,runs.zero),motion};
  console.log('Projected skyline in pixels at 1080p',envelope);
  for(const v of Object.values(envelope))assert.ok(Number.isFinite(v));
  assert.ok(envelope.demo>1 && envelope.swell>2,'Horizon stays flat');
  assert.ok(motion>.5,'Offshore clock did not move the skyline');
  assert.equal(runs.standard.triangles,165888);
  assert.equal(runs.zero.triangles,401408);
  assert.deepEqual(runs.restored,runs.zero);
  for(const sample of [runs.normal,runs.high]){
    assert.equal(sample.triangles,runs.zero.triangles);
    assert.ok(sample.hullSamples>1000);
    assert.equal(sample.hullChange,0,'Distant waves altered vertices within 36 m of the hull');
  }
  for(const [i,b] of runs.normal.bands.entries()){
    for(const name of ['demo','normal','stern','standard']){
      const band=runs[name].bands[i];
      assert.ok(band.count>15);
      assert.ok(band.min<0&&band.max>0,'Missing '+name+' troughs or crests beyond '+b.from+' m');
    }
    assert.ok(b.min<-.02&&b.max>.02,'Expected measurable offshore swell');
    assert.ok(b.change>.01&&b.pixels1080>.5,'Distant waves must move offshore geometry by at least half a pixel at 1080p');
    assert.ok(runs.high.bands[i].rms>b.rms,'Extra reach must reinforce offshore swell');
    assert.ok(runs.flat.bands[i].count>15);
    assert.equal(runs.flat.bands[i].rms,0);
  }
} finally {await browser.close()}
