// AiM MXS race logger with two pages: the F1 tunnel boat (engine speed, exhaust
// temperature, lap time) and the turbine hydroplane (N2, fuel flow, speed).
// The scale sweeps up from the lower left and runs flat across the top, as on
// the maker's own page. Light on black: it is read in half a second.
import {reading,shiftLights} from '../signals.js';
import {text,digits,strokeFace} from './type.js';
import {keyOf,quant} from './screen.js';
import {trimUnits} from './garmin.js';
import {fixed,lapText,deltaText,fraction,gallon} from './format.js';
const {ceil,floor,hypot,max,min,round}=Math;

const face=strokeFace({w:.8,t:.185,r:.21,gap:.17,hook:.3,wide:1.3}),lean=strokeFace({w:.8,t:.19,r:.21,gap:.15,hook:.3,wide:1.22,slant:.2});
const slim=strokeFace({w:.76,t:.175,r:.2,gap:.14,hook:.3,wide:1.08});
const themes={
  day:{back:'#06090c',panel:'#0d1a24',box:'#020304',rim:'#aeb6bc',edge:'#1d3a50',grille:'#123a63',value:'#ffffff',label:'#8d979e',unit:'#38d3e6',fill:'#f7f9fa',ink:'#0d2350',off:'#23272b',
    yellow:'#ffd60a',green:'#22d13a',red:'#ff2a1e',blue:'#1779ff',card:'#0c3a86',lamp:['#24d62f','#ffd400','#ff1f14'],info:'#d7dde1'},
  night:{back:'#020304',panel:'#050a0e',box:'#010101',rim:'#4b5156',edge:'#0c1a24',grille:'#081b2e',value:'#a5acb1',label:'#4d555a',unit:'#1d7580',fill:'#979da1',ink:'#030812',off:'#0f1113',
    yellow:'#a78c08',green:'#168726',red:'#a81c14',blue:'#0f4ea5',card:'#061d44',lamp:['#178a1f','#a78c08','#a81510'],info:'#767d82'}
};
const caps=(g,str,x,y,size,color,align='right',weight=600)=>text(g,str,x,y,{size,family:'din',weight,color,align,wide:1.28,spacing:.4});

// ---- the band -------------------------------------------------------------
// Middle line and half width of the band for a place 0..1 along it.
const steps=96,band=(()=>{
  const pts=[],bend=.27;
  for(let i=0;i<=steps;i++){
    const f=i/steps;
    let x,y;
    if(f<bend){const u=f/bend;x=-14+u*(1.12-.12*u)*184;y=262-184*Math.sin(u*Math.PI/2)**.92}
    else{x=170+(f-bend)/(1-bend)*640;y=78}
    pts.push([x,y,20+14*min(1,f/bend)]);
  }
  return pts.map(([x,y,half],i)=>{
    const a=pts[max(0,i-1)],b=pts[min(steps,i+1)],d=hypot(b[0]-a[0],b[1]-a[1]),nx=-(b[1]-a[1])/d,ny=(b[0]-a[0])/d;
    return {x,y,nx,ny,half,out:[x-nx*half,y-ny*half],in:[x+nx*half,y+ny*half]};
  });
})();
const place=f=>{const k=max(0,min(steps,f*steps)),i=min(steps-1,floor(k)),u=k-i,a=band[i],b=band[i+1],m=key=>a[key]+(b[key]-a[key])*u;
  return {x:m('x'),y:m('y'),nx:m('nx'),ny:m('ny'),half:m('half')}};
function strip(g,from,to){
  const i0=ceil(from*steps),i1=floor(to*steps),a=place(from),b=place(to);
  g.beginPath();g.moveTo(a.x-a.nx*a.half,a.y-a.ny*a.half);
  for(let i=i0;i<=i1;i++)g.lineTo(...band[i].out);
  g.lineTo(b.x-b.nx*b.half,b.y-b.ny*b.half);g.lineTo(b.x+b.nx*b.half,b.y+b.ny*b.half);
  for(let i=i1;i>=i0;i--)g.lineTo(...band[i].in);
  g.lineTo(a.x+a.nx*a.half,a.y+a.ny*a.half);g.closePath();
}
// Empty scale with its grille, rims, ticks and figures. marks: [value,text].
function bandFace(g,t){
  strip(g,0,1);g.fillStyle=t.box;g.fill();
  g.save();strip(g,0,1);g.clip();g.fillStyle=t.grille;for(let x=0;x<800;x+=9)g.fillRect(x,30,2.4,250);g.restore();
  g.lineJoin='round';
  for(const [side,wide] of [['out',4],['in',5]]){
    g.beginPath();band.forEach((b,i)=>{const [x,y]=b[side];i?g.lineTo(x,y):g.moveTo(x,y)});
    g.strokeStyle=t.rim;g.lineWidth=wide;g.stroke();
  }
}
function bandMarks(g,scale,t,level){
  for(const [v,str] of scale.marks){
    const f=scale.at(v),p=place(f),lit=f<level-.012;
    // A wedge at the inner rim under every figure.
    g.beginPath();g.moveTo(p.x+p.nx*(p.half-15),p.y+p.ny*(p.half-15));
    g.lineTo(p.x+p.nx*p.half-p.ny*8,p.y+p.ny*p.half+p.nx*8);g.lineTo(p.x+p.nx*p.half+p.ny*8,p.y+p.ny*p.half-p.nx*8);g.closePath();
    g.fillStyle=lit?'#7d868d':t.rim;g.fill();
    if(str)digits(g,str,p.x-p.nx*7,p.y-p.ny*7+9,{face:lean,size:22,color:lit?t.ink:t.unit,align:'center'});
  }
}

// ---- shared parts -----------------------------------------------------------
const box=(g,t,x,y,w,h)=>{g.beginPath();g.roundRect(x,y,w,h,9);g.fillStyle=t.box;g.fill();g.strokeStyle=t.edge;g.lineWidth=2;g.stroke()};
// Figure right aligned in its box, unit in cyan behind it.
function figure(read,{places=0,hz=2,size=38,unit='',pad=14,tail=0,colour}){
  const p=10**places;
  return {hz,value:s=>keyOf(quant(read(s),p),colour?colour(s).charCodeAt(0):0),draw(g,w,h,t,s){
    digits(g,fixed(read(s),places)??'---',w-pad-tail,h/2+size/2,{face:slim,size,color:t[colour?.(s)??'value'],align:'right'});
    if(unit)text(g,unit,w-pad-tail+6,h/2+size/2,{size:20,family:'din',weight:600,color:t.unit,wide:1.1});
  }};
}
// Name and figure over a thin bar that grows from zero.
const slider=(name,read,lo,hi,places,unit)=>({hz:5,value:s=>quant(read(s),20),draw(g,w,h,t,s){
  const v=read(s),x=v=>12+(w-24)*fraction(v,lo,hi);
  caps(g,name,12,22,14,t.label,'left');
  digits(g,fixed(v,places),w-(unit?28:12),25,{face:slim,size:19,color:t.value,align:'right'});text(g,unit,w-24,25,{size:15,family:'din',weight:600,color:t.unit});
  g.fillStyle=t.off;g.fillRect(12,31,w-24,5);g.fillStyle=t.blue;g.fillRect(min(x(0),x(v)),31,max(2,Math.abs(x(v)-x(0))),5);
  g.fillStyle=t.rim;g.fillRect(x(0)-1,29,2,9);
}});
// Time of the running lap. The signals give the race time and the last lap.
export function lapClock(){
  let done=0,lap=0,before=0;
  return s=>{
    if(!s.racing)return NaN;
    if(s.raceTime<before)lap=0;
    before=s.raceTime;
    if(s.lap!==lap){
      // Seen from the start the finished laps add up. Else only lap two is known.
      done=s.lap<2?0:lap===s.lap-1?done+s.lastLap:s.lap===2?s.lastLap:s.raceTime;
      lap=s.lap;
    }
    return s.raceTime-done;
  };
}
// The band bends around the figures, so two boxes carry it: the flat run and
// the sweep below its left end. Both paint the same drawing.
const bandBoxes={band:[0,40,800,78],sweep:[0,118,204,168]};
function bandParts(value,paint){
  const part=([x,y])=>({hz:20,value,draw(g,w,h,t,s){g.translate(-x,-y);paint(g,t,s)}});
  return {band:part(bandBoxes.band),sweep:part(bandBoxes.sweep)};
}
const infoLine=(str,read)=>({hz:1,value:read,draw(g,w,h,t,s){caps(g,str(s),w/2,20,17,t.info,'center')}});

// ---- F1 ---------------------------------------------------------------------
const lampBox=i=>[52+i*70,10,62,17];
// Exhaust temperature code of the decal on the dash of the DAC boat, Celsius.
export const egtCode=t=>['#ffffff','#23d5c8','#ff63c8','#2f8cff','#2ed23c','#ffd51f','#ff3322'][max(0,min(6,floor((t-605)/10)))];
export const aimF1={
  px:[800,480],hz:20,themes,
  layout:()=>({lamps:[48,6,704,26],...bandBoxes,speed:[206,140,124,72],rpm:[366,132,278,96],lapno:[668,136,132,104],
    trim:[14,290,194,40],lap:[222,262,330,66],delta:[570,262,216,66],water:[14,356,184,58],egt:[208,356,206,58],fuel:[424,356,172,58],volts:[606,356,180,58],info:[0,452,800,28]}),
  backdrop(g,L,t){
    g.fillStyle=t.panel;strip(g,.02,1);g.fill();
    g.beginPath();band.forEach((b,i)=>i?g.lineTo(...b.in):g.moveTo(...b.in));g.lineTo(800,448);g.lineTo(0,448);g.closePath();g.fill();
    for(const name of ['trim','lap','delta','water','egt','fuel','volts']){const [x,y,w,h]=L[name];box(g,t,x,y,w,h)}
    g.fillStyle=t.rim;g.fillRect(664,132,136,112);g.fillStyle=t.card;g.fillRect(668,136,132,104);
    caps(g,'km/h',328,232,17,t.unit);caps(g,'rpm',642,250,17,t.unit);
    for(const [name,str] of [['lap','LAP TIME'],['delta','GAP'],['water','WATER TEMP'],['egt','EXHAUST'],['fuel','FUEL'],['volts','BATTERY']]){const [x,y,w,h]=L[name];caps(g,str,x+w-4,y+h+19,15,t.label)}
    g.fillStyle=t.rim;g.fillRect(0,448,800,3);
  },
  parts(L,{profile}){
    const running=lapClock(),end=11,scale={at:v=>.015+.965*v/end/1000,marks:Array.from({length:9},(_,i)=>[(i+2)*1000,String(i+2)])};
    const level=s=>s.check?s.sweep:scale.at(s.port.rpm);
    let lapTime=NaN;
    return {
      lamps:{hz:20,value:s=>shiftLights(s.port.rev,10,s.check),draw(g,w,h,t,s){
        const lit=shiftLights(s.port.rev,10,s.check);
        for(let i=0;i<10;i++){
          const [x,y,bw,bh]=lampBox(i),c=t.lamp[i<4?0:i<7?1:2];
          g.beginPath();g.roundRect(x-L.lamps[0],y-L.lamps[1],bw,bh,8);g.fillStyle=i<lit?c:t.off;g.fill();
          if(i<lit){g.beginPath();g.roundRect(x-L.lamps[0]+9,y-L.lamps[1]+4,bw-18,5,2.5);g.fillStyle='rgba(255,255,255,.55)';g.fill()}
        }
      }},
      ...bandParts(s=>round(level(s)*700),(g,t,s)=>{
        const f=max(.004,min(1,level(s)));
        bandFace(g,t);
        strip(g,0,f);g.fillStyle=t.fill;g.fill();
        // The last thousand is red: the engine is at its limit.
        const red=scale.at(profile.max);
        if(f>red){strip(g,red,f);g.fillStyle=t.red;g.fill()}
        bandMarks(g,scale,t,f);
      }),
      speed:figure(s=>s.kmh,{hz:5,size:36,pad:2}),
      rpm:{hz:5,value:s=>round(s.port.rpm/10),draw(g,w,h,t,s){digits(g,fixed(round(s.port.rpm/10)*10),w,h-10,{face,size:58,color:t.value,align:'right'})}},
      // Lift of the engine: the second thing a tunnel boat driver watches.
      trim:slider('TRIM',s=>trimUnits(s.port.trim),0,10,1,''),
      lapno:{hz:1,value:s=>s.lap*10+s.laps,draw(g,w,h,t,s){
        digits(g,s.racing?String(s.lap):'-',w/2-16,84,{face,size:62,color:t.value,align:'center'});
        caps(g,s.racing?'/'+s.laps:'',w-6,84,22,t.unit);caps(g,'LAP',w-6,102,14,t.info);
      }},
      lap:{hz:10,value(s){lapTime=running(s);return quant(lapTime,10)},draw(g,w,h,t){digits(g,lapText(lapTime,1)??'-:--.-',w-16,h/2+21,{face,size:42,color:t.yellow,align:'right'})}},
      delta:{hz:2,value:s=>quant(s.delta??NaN,100),draw(g,w,h,t,s){
        const d=s.delta;digits(g,d===null?'--.--':deltaText(d),w-14,h/2+18,{face:slim,size:36,color:d===null?t.label:d>0?t.red:t.green,align:'right'});
      }},
      water:figure(reading('water','P','c'),{hz:1,size:36,unit:'°C',tail:30}),
      egt:{hz:2,value:s=>round(s.port.egt),draw(g,w,h,t,s){
        g.fillStyle=t===themes.night?t.label:egtCode(s.port.egt);g.beginPath();g.roundRect(12,14,20,h-28,4);g.fill();
        digits(g,fixed(s.port.egt),w-44,h/2+18,{face:slim,size:36,color:t.value,align:'right'});text(g,'°C',w-38,h/2+18,{size:20,family:'din',weight:600,color:t.unit,wide:1.1});
      }},
      fuel:figure(s=>s.litres,{hz:1,size:36,unit:'L',tail:22,colour:s=>s.fuel<.12?'red':'value'}),
      volts:figure(s=>s.volts,{hz:1,places:1,size:36,unit:'V',tail:22}),
      info:infoLine(s=>s.bestLap?'LAST '+lapText(s.lastLap)+'    BEST '+lapText(s.bestLap):'DAC RACING    LAP TIMER READY',s=>round((s.bestLap??0)*100+(s.lastLap??0)))
    };
  }
};

// ---- turbine hydroplane -------------------------------------------------------
// N2 is the speed of the free turbine that drives the propeller, in percent.
const zones=[[40,'blue'],[80,'green'],[100,'yellow'],[110,'red'],[120]];
export const aimH1={
  px:[800,480],hz:20,themes,
  layout:()=>({...bandBoxes,n2:[206,140,336,112],egt:[628,132,158,54],n1:[628,204,158,54],speed:[14,300,258,94],flow:[290,300,232,94],throttle:[540,300,246,40],canard:[540,354,246,40],lap:[14,420,772,24],info:[0,452,800,28]}),
  backdrop(g,L,t){
    g.fillStyle=t.panel;strip(g,.02,1);g.fill();
    g.beginPath();band.forEach((b,i)=>i?g.lineTo(...b.in):g.moveTo(...b.in));g.lineTo(800,448);g.lineTo(0,448);g.closePath();g.fill();
    for(const name of ['egt','n1','speed','flow','throttle','canard']){const [x,y,w,h]=L[name];box(g,t,x,y,w,h)}
    caps(g,'N2 %',538,276,17,t.unit,'right',700);
    caps(g,'EGT °C',620,166,15,t.label);caps(g,'N1 %',620,238,15,t.label);
    caps(g,'MPH',266,412,15,t.label);caps(g,'FUEL GAL/MIN',516,412,15,t.label);
    g.fillStyle=t.rim;g.fillRect(0,448,800,3);
  },
  parts(L){
    const running=lapClock(),scale={at:v=>.015+.965*fraction(v,40,125),marks:[50,60,70,80,90,100,110,120].map(v=>[v,String(v)])};
    const level=s=>s.check?.015+.965*s.sweep:scale.at(s.port.n2),limit=4.2,gallons=s=>s.flow*gallon/60;
    return {
      ...bandParts(s=>round(level(s)*700),(g,t,s)=>{
        const f=max(.004,min(1,level(s)));
        bandFace(g,t);
        for(let i=0;i<zones.length-1;i++){
          const a=i?scale.at(zones[i][0]):0,b=min(f,i===zones.length-2?1:scale.at(zones[i+1][0]));
          if(b>a){strip(g,a,b);g.fillStyle=t[zones[i][1]];g.fill()}
        }
        bandMarks(g,scale,t,f);
      }),
      n2:{hz:5,value:s=>round(s.port.n2*10),draw(g,w,h,t,s){
        const v=s.port.n2;digits(g,fixed(v,1),w,h-14,{face,size:76,color:v>110?t.red:v>100?t.yellow:t.value,align:'right'});
      }},
      egt:figure(s=>s.port.egt,{hz:2,size:32,colour:s=>s.port.egt>s.profile.egt[1]*1.02?'red':'value'}),
      n1:figure(s=>s.port.n1,{hz:2,size:32,places:1}),
      speed:figure(s=>s.mph,{hz:5,size:60}),
      flow:figure(gallons,{hz:5,places:2,size:50,colour:s=>gallons(s)>limit?'red':'value'}),
      throttle:slider('THROTTLE',s=>100*s.throttle,0,100,0,'%'),
      canard:slider('CANARD',s=>s.flap,-15,15,1,'°'),
      lap:{hz:5,value:s=>quant(running(s),10),draw(g,w,h,t,s){
        const v=running(s);
        caps(g,s.racing?'LAP '+s.lap+'/'+s.laps:'TEST RUN',2,19,17,t.info,'left');
        digits(g,lapText(v,1)??'-:--.-',w/2+60,20,{face:slim,size:19,color:t.yellow,align:'right'});
        if(s.delta!==null)digits(g,deltaText(s.delta),w,20,{face:slim,size:19,color:s.delta>0?t.red:t.green,align:'right'});
      }},
      info:infoLine(s=>gallons(s)>limit?'FUEL FLOW LIMIT':'U-11    N2 LIMIT 110    FLOW LIMIT 4.2',s=>+(gallons(s)>limit))
    };
  }
};
