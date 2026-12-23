// Every helm display with a running boat: pictures, a contact sheet, timings.
//
//   node tools/screens.mjs [--only garmin_engine,vesselview] [--out shots/fleet-screens] [--single] [--seconds 75] [--courses src/courses.js]
//
// The boats follow the reference lap of the Keys course in three states: a
// cruise in the morning, full throttle at noon and a slow run at night. Each
// page gives <page>.png with the three states (--single: one file per state).
// contact.png holds all pages, helm.png the day pages at 40 percent, about the
// size they have in the helm view. timing.json: milliseconds of draw() alone,
// and of draw, texture upload and graphics card together. --seconds 0.75 stops
// every boat in the middle of the self test after the key turns.
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import {gpuSlot} from './gpu-slots.mjs';

// Runs in the browser. lib holds the modules of the simulator.
function inPage({createScreen,pages,Chart,chartData,HelmSignals,adventures,onLand,PaceLine,TimeTrial,Quaternion,Euler}){
  const {PI,sin,cos,min,max,hypot,atan2,exp}=Math;
  const course=adventures.find(c=>c.id==='keys'),land=(x,z)=>onLand(course,x,z);
  // A sea bed for the pictures: shelves around the islands, banks and a reef.
  const bed=course.chart?(x,z)=>-course.chart.depth(x,z):(x,z)=>{
    if(land(x,z))return 1.4;
    let shore=hypot(max(0,Math.abs(x+389)-9),max(0,Math.abs(z+160)-1333));
    for(const [cx,cz,rx,rz] of course.islands)shore=min(shore,(hypot((x-cx)/rx,(z-cz)/rz)-1)*min(rx,rz));
    const bank=7.5+3.4*sin(x/330+1.2)+2.6*cos(z/260-x/900)+1.1*sin(x/97+z/131)+.5*cos(x/41-z/57)+max(0,(x-900)/140);
    return -max(.18,min(.15+.052*shore,bank));
  };
  const data=chartData({course,depthAt:bed,onLand:land});
  // Boat, number of engines and top speed in knots behind each page.
  const boats={garmin_engine:['cat',2,105],garmin_nav:['offshore',2,86],vesselview:['cat',2,105],vesselview4:['offshore',2,86],raymarine_chart:['aster',2,44],
    raymarine_sonar:['aster',2,44],evc:['aster',2,44],p70:['aster',2,44],seadoo:['pwc',1,63],aim_f1:['f1',1,119],aim_h1:['unlimited',1,162],
    simrad:['warpath',2,78],gpsmap_mono:['b24',1,66],livorsi_trim:['offshore',2,86],stopwatch:['unlimited',1,162],fusion:['cat',2,105]};
  const states={
    cruise:{hour:10.4,speed:.56,rev:.66,load:.42,throttle:.5,trim:2.5},
    full:{hour:14.3,speed:1,rev:.985,load:.98,throttle:1,trim:6},
    night:{hour:21.7,speed:.38,rev:.5,load:.27,throttle:.33,trim:1}
  };
  const line=new PaceLine(course).curve,length=line.getLength(),dt=1/60;
  // A boat that starts from rest and settles in the wanted state.
  function boat(id,count,top,state){
    // The reference lap runs at the speed of this boat, so the gap stays small.
    const s=new HelmSignals(id,count),trial=new TimeTrial({...course,pace:top*state.speed/1.94384449*.985},3,true),idle=s.profile.idle/s.profile.max;
    const body={q:new Quaternion(),v:{x:0,y:0,z:0},omega:{y:0},pos:{x:0,z:0},stats:{bowImpactN:0},mass:3500,neck:{loads:{pilot_right_g:0,pilot_forward_g:0}}};
    let t=0,way=0,last=0;
    const tilt=new Euler(0,0,0,'YXZ');
    return {s,step(){
      t+=dt;
      const ease=1-exp(-max(0,t-2)/3.2),knots=top*state.speed*ease*(1+.006*sin(t*1.9)),v=knots/1.94384449;
      way+=v*dt;
      const u=way/length%1,p=line.getPointAt(u),d=line.getTangentAt(u),track=atan2(d.x,-d.z),turn=t>.1?atan2(sin(track-last),cos(track-last))/dt:0;
      last=track;
      const heading=track+.05*turn+.008*sin(t*2.3);
      tilt.set((3.2*ease+.7*sin(t*2.9))*PI/180,-heading,-(turn*40*ease+1.2*sin(t*1.7))*PI/180);
      body.q.setFromEuler(tilt);
      body.v.x=d.x*v;body.v.z=d.z*v;body.omega.y=-turn;body.pos.x=p.x;body.pos.z=p.z;
      const throttle=t<2?0:state.throttle,rev=max(idle,idle+(state.rev-idle)*ease*(1+.004*sin(t*7)));
      trial.step(dt,body,throttle);
      s.step(dt,{body,input:{throttle,steer:max(-1,min(1,turn*2.4)),trim:state.trim,flap:-3.5*state.speed},env:{hour:state.hour},depth:-bed(p.x,p.z),trial,
        engineOf:i=>({rpm:rev*s.profile.max*(1+.003*sin(t*5+i*2)),load:state.load*ease,throttle,trim:state.trim+(i?.4:0),on:true})});
    }};
  }
  const shots={};
  const copy=canvas=>{const c=document.createElement('canvas');c.width=canvas.width;c.height=canvas.height;c.getContext('2d').drawImage(canvas,0,0);return c};
  const gl=document.createElement('canvas').getContext('webgl2'),pixel=new Uint8Array(4);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());gl.bindFramebuffer(gl.FRAMEBUFFER,gl.createFramebuffer());
  // What the runtime does after a changed frame, and then wait for all of it.
  const upload=canvas=>{
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);gl.generateMipmap(gl.TEXTURE_2D);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,gl.getParameter(gl.TEXTURE_BINDING_2D),0);
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
  };
  function sheet(rows,width,pad,label){
    const c=document.createElement('canvas'),g=c.getContext('2d');
    c.width=width;c.height=rows.reduce((h,r)=>h+max(...r.map(i=>i.h))+pad+(label?22:0),pad);
    g.fillStyle='#24272b';g.fillRect(0,0,c.width,c.height);g.imageSmoothingQuality='high';g.font='600 14px Inter,Arial';
    let y=pad;
    for(const row of rows){
      let x=pad;
      for(const i of row){if(label){g.fillStyle='#cfd5da';g.fillText(i.name,x,y+14)}g.drawImage(i.c,x,y+(label?22:0),i.w,i.h);x+=i.w+pad}
      y+=max(...row.map(i=>i.h))+pad+(label?22:0);
    }
    return c.toDataURL('image/png');
  }
  return {
    async prepare(only){
      await Promise.all(['500 20px Inter','700 20px Inter','400 20px Plex'].map(f=>document.fonts.load(f)));
      return Object.keys(boats).filter(p=>Object.hasOwn(pages,p)&&(!only||only.includes(p))).map(page=>({page,px:pages[page].px,hz:pages[page].hz,boat:boats[page][0]}));
    },
    async page(name,seconds){
      const result={},shot=shots[name]={},[id,count,top]=boats[name];
      let screen,b,chart;
      for(const [key,state] of Object.entries(states)){
        screen=createScreen(name,{id});chart=new Chart(data);b=boat(id,count,top,state);
        const every=60/screen.hz;
        for(let i=0;i<60*seconds;i++){
          b.step();
          if(i%3===0)chart.follow(b.s);
          if(i%every<1){
            const t0=performance.now(),painted=screen.draw(b.s,{chart,night:b.s.night,now:i*dt});
            if(!i&&!painted)throw Error(name+' paints nothing on the first call');
            if(!i)result.first=performance.now()-t0;
          }
          if(i%600===0)await new Promise(r=>setTimeout(r));
        }
        shot[key]=copy(screen.canvas);
      }
      // Timing: twenty more seconds, first draw() alone, then with the upload.
      const every=60/screen.hz;
      let n=Math.round(60*seconds),ms=0;
      Object.assign(result,{calls:0,painted:0});
      for(let i=0;i<1200;i++,n++){
        b.step();if(i%every>=1)continue;
        const t0=performance.now(),painted=screen.draw(b.s,{chart,night:b.s.night,now:n*dt});
        ms+=performance.now()-t0;result.calls++;result.painted+=painted;
      }
      result.draw=ms/result.calls;ms=0;
      let k=0;
      for(let i=0;i<600;i++,n++){
        b.step();if(i%every>=1)continue;
        const t0=performance.now();
        if(screen.draw(b.s,{chart,night:b.s.night,now:n*dt})){upload(screen.canvas);ms+=performance.now()-t0;k++}
      }
      result.upload=k?ms/k:0;
      screen.dispose();chart.dispose();
      const list=Object.entries(shot).map(([key,c])=>({name:name+' '+key,c,w:c.width,h:c.height})),wide=list[0].w>700;
      result.picture=sheet(wide?list.map(i=>[i]):[list],wide?list[0].w+24:3*list[0].w+48,12,false);
      return result;
    },
    single(name,state){return shots[name][state].toDataURL('image/png')},
    contact(){
      const cells=Object.entries(shots).map(([page,shot])=>Object.entries(shot).map(([key,c])=>{
        const k=min(322/c.width,222/c.height);return {name:page+' · '+key,c,w:c.width*k,h:c.height*k,slot:322};
      }));
      const rows=[];for(let i=0;i<cells.length;i+=2)rows.push([...cells[i],...(cells[i+1]??[])]);
      // Equal columns: pad narrow pages to the slot.
      for(const r of rows)for(const i of r){const c=document.createElement('canvas');c.width=322;c.height=Math.ceil(i.h);const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(i.c,0,0,i.w,i.h);i.c=c;i.w=322;i.h=c.height}
      return sheet(rows,6*322+7*10,10,true);
    },
    helm(){
      const list=Object.entries(shots).map(([page,shot])=>({name:page,c:shot.full,w:shot.full.width*.4,h:shot.full.height*.4})).sort((a,b)=>b.h-a.h);
      const rows=[[]];let x=0;
      for(const i of list){if(x+i.w>1560){rows.push([]);x=0}rows.at(-1).push(i);x+=i.w+10}
      return sheet(rows,1600,10,true);
    }
  };
}

const args={};
for(let i=2;i<process.argv.length;i++){
  if(!process.argv[i].startsWith('--'))throw Error('Unexpected argument '+process.argv[i]);
  const next=process.argv[i+1];
  args[process.argv[i].slice(2)]=next===undefined||next.startsWith('--')?true:(i++,next);
}
const root=path.resolve(import.meta.dirname,'..');
const out=path.resolve(args.out||'C:/Claude Scratch/BoatSim/shots/fleet-screens');
await fs.mkdir(out,{recursive:true});
const bundle=await build({stdin:{contents:`
    import {createScreen,pages} from './src/hifi/screens/index.js';
    import {Chart,chartData} from './src/hifi/chart.js';
    import {HelmSignals} from './src/hifi/signals.js';
    import {adventures,onLand,PaceLine,TimeTrial} from ${JSON.stringify(path.resolve(args.courses||path.join(root,'src/courses.js')))};
    import {Quaternion,Euler} from 'three';
    window.shoot=(${inPage})({createScreen,pages,Chart,chartData,HelmSignals,adventures,onLand,PaceLine,TimeTrial,Quaternion,Euler});`,resolveDir:root},
  bundle:true,format:'iife',target:'es2022',write:false,logLevel:'error'});
// The page fonts exactly as the simulator embeds them.
let css=(await fs.readFile(path.join(root,'src/ui.css'),'utf8')).match(/@font-face\{[^}]*\}/g).join('');
for(const [key,file] of [['INTER','@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'],['MONO','@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2']])
  css=css.replace(key,(await fs.readFile(path.join(root,'node_modules',file))).toString('base64'));

const release=await gpuSlot();
const browser=await chromium.launch({executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,
  args:['--headless=new','--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu-rasterization','--disable-gpu-vsync','--disable-frame-rate-limit','--mute-audio']});
const errors=[];
let rows;
try{
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  page.setDefaultTimeout(240000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,600))});
  await page.setContent('<!doctype html><meta charset="utf-8"><style>'+css+'</style><body><script>'+bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')+'</script>');
  const save=(name,url)=>fs.writeFile(path.join(out,name),Buffer.from(url.slice(url.indexOf(',')+1),'base64'));
  const only=args.only?String(args.only).split(','):null;
  rows=await page.evaluate(only=>window.shoot.prepare(only),only);
  for(const row of rows){
    const {picture,...figures}=await page.evaluate(([name,seconds])=>window.shoot.page(name,seconds),[row.page,+(args.seconds??75)]);
    Object.assign(row,figures);
    if(args.single)for(const state of ['cruise','full','night'])await save(row.page+'-'+state+'.png',await page.evaluate(([p,s])=>window.shoot.single(p,s),[row.page,state]));
    else await save(row.page+'.png',picture);
    console.log(row.page.padEnd(16),row.px.join('x').padEnd(10),(row.hz+' Hz').padEnd(6),('draw '+row.draw.toFixed(3)+' ms').padEnd(15),
      ('with upload '+row.upload.toFixed(2)+' ms').padEnd(22),('painted '+row.painted+' of '+row.calls).padEnd(20),'first '+row.first.toFixed(1)+' ms');
  }
  if(!only){await save('contact.png',await page.evaluate(()=>window.shoot.contact()));await save('helm.png',await page.evaluate(()=>window.shoot.helm()))}
}finally{await browser.close();release()}
if(!args.only)await fs.writeFile(path.join(out,'timing.json'),JSON.stringify(rows,null,1));
for(const e of errors)console.error('ERROR',e);
console.log(out,errors.length?errors.length+' errors':'no console errors');
if(errors.length)process.exitCode=1;
