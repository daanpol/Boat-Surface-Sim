// GPU time per render pass of the built page, from WebGL timer queries.
//   node tools/gpu-profile.mjs --html Keel-dev.html --scene keys --view 1 --seconds 6 --frames 90 --width 2560 --height 1440
// Every renderer.render() call is timed on its own and grouped by target and
// first visible object. The card is shared with other programs, so compare the
// medians of two builds in one run: --html A.html,B.html
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {gpuSlot} from './gpu-slots.mjs';

const args={html:'Keel-dev.html',scene:'keys',view:1,seconds:6,frames:90,width:2560,height:1440,env:'{}'};
for(let i=2;i<process.argv.length;i+=2)args[process.argv[i].slice(2)]=process.argv[i+1];
const release=await gpuSlot({exclusive:args.exclusive==='1'});
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio',
    '--enable-webgl-developer-extensions','--enable-webgl-draft-extensions','--disable-gpu-driver-bug-workarounds=disable_timestamp_queries']});
try{
  for(const html of args.html.split(',')){
    const page=await browser.newPage({viewport:{width:+args.width,height:+args.height}});
    page.on('pageerror',e=>console.log('ERROR',e.message));
    await page.addInitScript(()=>{
      window.KEEL_DEV=true;window.trialIndex=0;
      const request=requestAnimationFrame.bind(window);
      window.requestAnimationFrame=fn=>{
        const s=fn.toString();
        if(s.includes('startup')&&s.includes('requestAnimationFrame(')){window.trialFrame=fn;return 0}
        return request(fn);
      };
    });
    await page.goto(pathToFileURL(path.resolve(html)).href+'#'+args.scene,{timeout:240000});
    await page.waitForFunction(()=>window.trialFrame,{timeout:240000});
    await page.keyboard.press('h');
    await page.evaluate(([v,env])=>{window.KEEL.view(v);window.KEEL.set(env)},[+args.view,JSON.parse(args.env)]);
    await page.keyboard.down('KeyW');
    const out=await page.evaluate(async({warm,frames})=>{
      const {renderer}=window.KEEL,gl=renderer.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
      for(let i=0;i<warm;i++){trialFrame(1000+trialIndex++*1000/60);if(i%2)await new Promise(r=>setTimeout(r,0))}
      if(!ext)return {error:'No GPU timer queries on this device'};
      const pending=[],times={},draws={},render=renderer.render.bind(renderer);
      let depth=0,frame=0;
      const label=scene=>{
        const target=renderer.getRenderTarget();
        let first='';
        if(scene.isMesh)first=scene.material?.name||scene.name;
        else scene.traverseVisible(o=>{if(!first&&o.isMesh)first=o.material?.name||o.name||o.type});
        const size=target?target.width+'x'+target.height:'screen';
        return (target?.texture?.name||target?.textures?.[0]?.name||'')+' '+size+' · '+(scene.isMesh?'':'scene:')+first;
      };
      renderer.render=(scene,camera)=>{
        if(depth)return render(scene,camera);
        depth++;
        const key=label(scene),query=gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
        try{render(scene,camera)}finally{gl.endQuery(ext.TIME_ELAPSED_EXT);depth--}
        pending.push({key,query,frame});
        draws[key]=Math.max(draws[key]??0,renderer.info.render.calls);
      };
      const collect=async()=>{
        for(const p of pending.splice(0)){
          for(let i=0;i<400&&!gl.getQueryParameter(p.query,gl.QUERY_RESULT_AVAILABLE);i++)await new Promise(r=>setTimeout(r,1));
          const ns=gl.getQueryParameter(p.query,gl.QUERY_RESULT);
          ((times[p.key]??={})[p.frame]??=0);times[p.key][p.frame]+=ns/1e6;
          gl.deleteQuery(p.query);
        }
      };
      const cpu=[];
      for(;frame<frames;frame++){
        const a=performance.now();
        trialFrame(1000+trialIndex++*1000/60);
        cpu.push(performance.now()-a);
        await collect();
      }
      renderer.render=render;
      const median=a=>{a=[...a].sort((x,y)=>x-y);return a[a.length>>1]??0};
      const totals=Array.from({length:frames},(_,i)=>Object.values(times).reduce((s,t)=>s+(t[i]??0),0));
      return {total:median(totals),low:[...totals].sort((a,b)=>a-b)[Math.floor(frames*.1)],cpu:median(cpu),
        rows:Object.entries(times).map(([k,t])=>[k,median(Object.values(t)),Object.keys(t).length,draws[k]]).sort((a,b)=>b[1]-a[1])};
    },{warm:Math.round(+args.seconds*60),frames:+args.frames});
    if(out.error)console.log(html,out.error);
    else{
      console.log(`\n${html} · #${args.scene} view ${args.view} · ${args.width}x${args.height} · GPU median ${out.total.toFixed(2)} ms, best decile ${out.low.toFixed(2)} ms · callback ${out.cpu.toFixed(2)} ms`);
      for(const [k,ms,n,calls] of out.rows)if(ms>.01)console.log('  '+ms.toFixed(3).padStart(8)+' ms  '+String(n).padStart(3)+' frames  '+String(calls).padStart(4)+' draws  '+k);
    }
    await page.close();
  }
}finally{await browser.close();release()}
