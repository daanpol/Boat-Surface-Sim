// Run with CHROME=/path/to/chromium node tests/sound.mjs after building.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';

const browser=await chromium.launch({
  executablePath:process.env.CHROME||'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
try {
  const page=await browser.newPage({viewport:{width:1140,height:760},deviceScaleFactor:.45});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  await page.addInitScript(()=>{
    // Measure the signal actually sent to the speakers without replacing any
    // synthesis, automation or browser audio nodes.
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(node,...args){
      if(node===this.context.destination){
        const meter=window.meter=this.context.createAnalyser();
        meter.fftSize=8192;
        connect.call(this,meter);
      }
      return connect.call(this,node,...args);
    };
    // One deterministic simulation step per reading. Audio still runs live.
    const request=window.requestAnimationFrame.bind(window);
    window.clock=1000;
    window.requestAnimationFrame=fn=>{
      if(fn.toString().includes('requestAnimationFrame(')&&fn.toString().includes('startup')){
        window.trialFrame=fn;return 0;
      }
      return request(fn);
    };
    for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced'])
      WebGL2RenderingContext.prototype[key]=()=>{};
  });
  const frame=()=>page.evaluate(()=>window.trialFrame(window.clock+=80));
  const measure=async()=>{
    await frame();
    assert.deepEqual(errors,[]);
    return page.evaluate(async()=>{
      const {context}=meter;
      // Discard the gain ramp and any earlier samples in the analyser.
      const until=context.currentTime+.25+meter.fftSize/context.sampleRate;
      const timeout=performance.now()+4000;
      while(context.currentTime<until){
        if(performance.now()>timeout)throw Error('Audio clock stalled');
        await new Promise(resolve=>setTimeout(resolve,20));
      }
      const x=new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(x);
      if(!x.every(sample=>Number.isFinite(sample)&&Math.abs(sample)<=1))throw Error('Invalid audio');
      return Math.sqrt(x.reduce((sum,value)=>sum+value*value,0)/x.length);
    });
  };
  await page.goto(new URL('../Keel.html#islands',import.meta.url).href);
  await frame();
  assert.ok(!await page.evaluate(()=>!!window.meter),'No playback before a gesture');
  await page.locator('#soundPrompt').click();
  await page.waitForFunction(()=>window.meter?.context.state==='running');
  const demo=await measure();
  assert.ok(demo>.001,'Expected audible output under power');
  assert.ok(await page.locator('#soundPrompt').isHidden());
  await page.locator('#options').click();
  const set=(name,value)=>page.locator('#set-'+name).fill(String(value));
  await set('waterVolume',0);
  await set('windVolume',0);
  await set('volume',.9);
  const engines=await measure();
  await set('volume',.1);
  const quiet=await measure();
  assert.ok(quiet>.0001&&engines>4*quiet,'Master must scale engine output');
  await set('engineVolume',0);
  assert.equal(await measure(),0,'Helicopter must be silent outside its camera');
  await set('volume',.7);
  await set('windVolume',.85);
  const wind=await measure();
  assert.ok(wind>.001,'Wind must be audible independently');
  await set('windVolume',0);
  await set('waterVolume',.85);
  const water=await measure();
  assert.ok(water>.001,'Water must be audible with engines muted');
  await page.locator('#soundToggle').click();
  assert.equal(await measure(),0,'Mute');
  await page.locator('#soundToggle').click();
  assert.equal(await page.locator('#set-volume').inputValue(),'0.7');
  assert.ok(await measure()>.001,'Unmute');
  await page.locator('#play').click();
  assert.equal(await measure(),0,'Pause');
  await page.locator('#play').click();
  assert.ok(await measure()>.001,'Resume');
  // Jet demo exercises a drive type switch on the existing audio graph.
  await page.locator('#close').click();
  await page.locator('#project').click();
  await page.getByRole('button',{name:'Waterjet demo',exact:true}).click();
  assert.equal(await measure(),0,'Silence while confirming the demo');
  await page.locator('#startJets').click();
  await page.locator('#options').click();
  await set('waterVolume',0);
  await set('windVolume',0);
  await set('engineVolume',.8);
  const jets=await measure();
  assert.ok(jets>.001,'Jet engines must be audible without water or wind');
  console.log('Audio output RMS',{demo,engines,quiet,wind,water,jets});
} finally {await browser.close()}
