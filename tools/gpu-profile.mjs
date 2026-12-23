// GPU time per render pass of the built page, from WebGL timer queries.
//   node tools/gpu-profile.mjs --html Keel-dev.html --scene keys --view 1 --seconds 6 --frames 90 --width 2560 --height 1440
// Every renderer.render() call is timed on its own and grouped by target and
// first visible object. The card is shared with other programs, so compare the
// medians of two builds in one run: --html A.html,B.html
//
// A timer query also counts the gaps in which the GPU waits for the driver, so
// a pass with many draws looks slow without any pixel work. --load 25 puts 25 ms
// of other work in front of every frame. All commands are then queued before the
// GPU reaches them and the queries show what the passes really cost. The columns
// are the lower quartile of the GPU time and the median main-thread time.
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {gpuSlot} from './gpu-slots.mjs';

const args={html:'Keel-dev.html',scene:'keys',view:1,seconds:6,frames:90,width:2560,height:1440,env:'{}',load:0};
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
    const out=await page.evaluate(async({warm,frames,load})=>{
      const {renderer}=window.KEEL,gl=renderer.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
      for(let i=0;i<warm;i++){trialFrame(1000+trialIndex++*1000/60);if(i%2)await new Promise(r=>setTimeout(r,0))}
      if(!ext)return {error:'No GPU timer queries on this device'};
      const pending=[],times={},spent={},draws={},render=renderer.render.bind(renderer);
      // Work without draws of its own: a long loop on a private target.
      const {T}=window.KEEL,busy=load>0&&new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({depthTest:false,depthWrite:false,uniforms:{n:{value:400}},
        vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader:'uniform int n;void main(){vec4 a=gl_FragCoord*1e-3;for(int i=0;i<n;i++)a=fract(a.yzwx*1.7+sin(a));gl_FragColor=a;}'}));
      const busyTarget=busy&&new T.WebGLRenderTarget(2048,2048,{depthBuffer:false}),flat=new T.OrthographicCamera(-1,1,1,-1,0,1);
      if(busy)busy.frustumCulled=false;
      const occupy=()=>{const old=renderer.getRenderTarget();renderer.setRenderTarget(busyTarget);render(busy,flat);renderer.setRenderTarget(old)};
      const timed=async run=>{
        const q=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,q);run();gl.endQuery(ext.TIME_ELAPSED_EXT);gl.flush();
        while(!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE))await new Promise(r=>setTimeout(r,1));
        const ms=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;gl.deleteQuery(q);return ms;
      };
      if(busy){occupy();for(let i=0;i<4;i++){const ms=await timed(occupy);busy.material.uniforms.n.value=Math.max(50,Math.min(200000,Math.round(busy.material.uniforms.n.value*load/Math.max(.05,ms))))}}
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
        const start=performance.now();
        try{render(scene,camera)}finally{gl.endQuery(ext.TIME_ELAPSED_EXT);depth--}
        ((spent[key]??={})[frame]??=0);spent[key][frame]+=performance.now()-start;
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
        if(busy)occupy();
        const a=performance.now();
        trialFrame(1000+trialIndex++*1000/60);
        cpu.push(performance.now()-a);
        await collect();
      }
      renderer.render=render;
      const at=(a,f)=>{a=[...a].sort((x,y)=>x-y);return a[Math.floor(a.length*f)]??0},median=a=>at(a,.5);
      const totals=Array.from({length:frames},(_,i)=>Object.values(times).reduce((s,t)=>s+(t[i]??0),0));
      const submit=Array.from({length:frames},(_,i)=>Object.values(spent).reduce((s,t)=>s+(t[i]??0),0));
      return {total:median(totals),low:at(totals,.1),cpu:median(cpu),submit:median(submit),
        rows:Object.entries(times).map(([k,t])=>[k,at(Object.values(t),.25),Object.keys(t).length,draws[k],median(Object.values(spent[k]))]).sort((a,b)=>b[1]-a[1])};
    },{warm:Math.round(+args.seconds*60),frames:+args.frames,load:+args.load});
    if(out.error)console.log(html,out.error);
    else{
      console.log(`\n${html} · #${args.scene} view ${args.view} · ${args.width}x${args.height} · GPU median ${out.total.toFixed(2)} ms, best decile ${out.low.toFixed(2)} ms · callback ${out.cpu.toFixed(2)} ms, of it render calls ${out.submit.toFixed(2)} ms`);
      for(const [k,ms,n,calls,cpu] of out.rows)if(ms>.008||cpu>.1)console.log('  '+ms.toFixed(3).padStart(8)+' ms GPU '+cpu.toFixed(2).padStart(6)+' ms CPU  '+String(n).padStart(3)+' frames  '+String(calls).padStart(4)+' draws  '+k);
    }
    await page.close();
  }
}finally{await browser.close();release()}
