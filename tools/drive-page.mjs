// Opens the built page in a browser of its own and runs it frame by frame.
//
// Every frame gets the same input, the same clock and exactly one 60 Hz step,
// so frame n shows the same picture in every run. Frames start on the display
// rhythm: workers get the time between two frames, as they do for a player.
// One browser per page: drawing calls cost more with every further page that
// holds a graphics context. The graphics slot is held only while it is open.
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {gpuSlot} from './gpu-slots.mjs';

export const cameras={orbit:0,chase:1,follow:2,helm:3,starboard:4,overhead:5,flyby:6,underwater:7,bow:8,stern:9,pass:10,helicopter:11};
process.setMaxListeners(0); // every slot listens for the end of the process

// Sent to the page as text. The page keeps its own frame function, budgetFrames
// decides when it runs.
function harness(){
  window.KEEL_DEV=true;
  const request=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=fn=>{
    const s=fn.toString();
    if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
    return request(fn);
  };
  let index=0;
  window.budgetFrames=async function(frames,pace){
    const wall=[],heap=[],period=1000/pace;
    let due=performance.now();
    for(let i=0;i<frames;i++){
      await new Promise(done=>{
        const wait=()=>performance.now()+.3>=due?done():setTimeout(wait,Math.max(0,due-performance.now()-1.5));
        wait();
      });
      // After a slow frame start afresh instead of rushing to catch up.
      due=Math.max(due+period,performance.now()+period*.25);
      const before=performance.memory?.usedJSHeapSize??0,start=performance.now();
      performance.mark('budget-start');
      window.trialFrame(1000+index++*1000/60);
      performance.mark('budget-end');
      wall.push(performance.now()-start);
      heap.push((performance.memory?.usedJSHeapSize??0)-before);
    }
    return {wall,heap};
  };
}

// use(drive) gets {page, load, run(frames), session()} on a page that is ready
// for its first frame. Before the page opens, before(session) can start a
// profiler. Returns what use returns, with the errors of the page.
export async function drivePage({html,scene,view='',boat='',width=1920,height=1080,pace=60,env={},keys='KeyW',exclusive=false,before},use){
  const release=await gpuSlot({exclusive});
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
      args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--mute-audio','--enable-precise-memory-info',
        '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
    const page=await browser.newPage({viewport:{width:+width,height:+height}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300))});
    const session=()=>page.context().newCDPSession(page);
    if(before){
      // A profiler survives a step from one local file to another, but not the
      // change of process from the empty start page.
      await page.goto(pathToFileURL(path.resolve('tests/water-probe.js')).href);
      await before(await session());
    }
    await page.addInitScript(harness);
    const start=Date.now();
    await page.goto(pathToFileURL(path.resolve(html)).href+'#'+scene,{timeout:240000});
    await page.waitForFunction(()=>window.trialFrame,{timeout:240000,polling:20});
    const load=Date.now()-start;
    const run=frames=>page.evaluate(([n,pace])=>window.budgetFrames(n,pace),[frames,+pace]);
    if(!before){
      if(boat)await page.evaluate(id=>window.KEEL.boatOnly(id),boat);
      await page.keyboard.press('h');
      await page.evaluate(([env,view])=>{window.KEEL.set(env);if(view!=='')window.KEEL.view(view)},[env,cameras[view]??'']);
      await page.keyboard.down(keys);
    }
    const result=await use({browser,page,load,run,session});
    const ended=await page.evaluate(()=>window.KEEL.trial?.result??'');
    if(ended)errors.push('The trial ended early: '+ended);
    return {...result,load,errors};
  }finally{
    try{await browser?.close()}finally{release()}
  }
}
