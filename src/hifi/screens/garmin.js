// Garmin plotters: the gauge page of the 22 inch glass helm on the MTI and the
// navigation page of the smaller units. Layout read off photo cat2-046.
import {reading} from '../signals.js';
import {Chart,chartRange,nextGate} from '../chart.js';
import {chartStyles} from './chart-styles.js';
import {text,textWidth,digits,digitsWidth,strokeFace} from './type.js';
import {icon} from './icons.js';
import {keyOf} from './screen.js';
import {compact,fixed,bearing,clockText,position,distance,fraction,scaleBar} from './format.js';
const {PI,max,min,round,floor}=Math;

const face=strokeFace({w:.67,t:.15,r:.27,gap:.12,hook:0,lean:true});
const themes={
  day:{back:'#1b2530',bar:'#121920',line:'#51646f',bright:'#8ba3af',label:'#c6d2d9',value:'#f2f7f9',unit:'#e3ebef',dim:'#7d909b',button:'rgba(28,34,41,.86)',edge:'#5c6d78',
    ladder:'#e6eef2',low:'#ff4b3a',pointer:'#ff9a24',home:'#2a333d',chart:chartStyles.day.garmin,mark:'#10141a'},
  night:{back:'#070a0e',bar:'#05070a',line:'#1f2a32',bright:'#33444f',label:'#66757f',value:'#9fb0ba',unit:'#81929c',dim:'#3f4d56',button:'rgba(8,11,15,.86)',edge:'#33424c',
    ladder:'#8d9da7',low:'#b3362a',pointer:'#b36a1a',home:'#121820',chart:chartStyles.night.garmin,mark:'#9aa8b1'}
};
const nothing=-1e9;
const quant=(v,p=1)=>Number.isFinite(v)?round(v*p):nothing;
const clockHour=s=>s.hour+s.time/3600,minute=s=>floor(clockHour(s)*60);

// Units as Garmin sets them: a ring over the letter, or two words stacked.
function unitMark(g,unit,x,y,size,color){
  if(unit==='F'||unit==='C'||unit==='M'){
    text(g,unit,x,y,{size,weight:600,color,wide:.94});
    g.beginPath();g.arc(x+size*.3,y-size*1.06,size*.19,0,7);g.strokeStyle=color;g.lineWidth=size*.105;g.stroke();
  }else if(unit.includes('/')){
    const [a,b]=unit.split('/');
    text(g,a,x,y-size*.86,{size:size*.92,weight:600,color,wide:.94});text(g,'/'+b,x,y,{size:size*.92,weight:600,color,wide:.94});
  }else text(g,unit,x,y,{size,weight:600,color,wide:.94});
}
const unitWidth=(g,unit,size)=>unit==='F'||unit==='C'||unit==='M'?size*.62:
  unit.includes('/')?max(...unit.split('/').map((u,i)=>textWidth(g,(i?'/':'')+u,{size:size*.92,weight:600,wide:.94}))):textWidth(g,unit,{size,weight:600,wide:.94});
// A number whose place and size follow from the widest text it will ever hold.
function readout(g,str,mask,cx,base,{size,unit='',unitSize=size*.62,color,unitColor=color,room=Infinity}){
  let gap=size*.1,wide=digitsWidth(g,mask,face,size),tail=unit?gap+unitWidth(g,unit,unitSize):0;
  const fit=min(1,room/(wide+tail));
  if(fit<1){size*=fit;unitSize*=fit;gap*=fit;wide*=fit;tail*=fit}
  const end=round(cx+(wide+tail)/2-tail);
  digits(g,str??mask.replaceAll('0','_'),end,base,{face,size,color,align:'right'});
  if(unit)unitMark(g,unit,end+gap,base,unitSize,unitColor);
}
const number=(read,mask,opt)=>{
  const decimals=mask.includes('.')?mask.length-mask.indexOf('.')-1:0,p=10**decimals;
  return {hz:opt.hz??1,value:s=>quant(read(s),p),draw(g,w,h,t,s){
    const v=read(s);
    readout(g,opt.compact?compact(v,opt.compact):fixed(v,decimals),mask,w/2,h-(opt.rise??57),{...opt,room:w-26,color:t.value,unitColor:t.unit});
  }};
};

// Outlined window button with plus or minus.
function zoomButtons(g,x,y,w,h,gap,t){
  for(const [i,name] of ['plus','minus'].entries()){
    const top=y+i*(h+gap);
    g.fillStyle=t.button;g.fillRect(x,top,w,h);
    g.strokeStyle='rgba(190,205,215,.25)';g.lineWidth=1.5;g.strokeRect(x+.75,top+.75,w-1.5,h-1.5);
    icon(g,name,x+w/2,top+h/2,h*.48,'#f4f7f9',{width:2.2});
  }
}
// Scale bar with the needle that points to north.
function chartFoot(g,view,cx,base,em,unit,t,heading){
  const bar=scaleBar(view.scale,unit,em*8),x=cx-bar.px/2,c=t.mark;
  const halo=t===themes.night?'rgba(5,8,11,.8)':'rgba(255,255,255,.8)';
  g.lineWidth=em*.42;g.strokeStyle=halo;g.beginPath();g.moveTo(x,base);g.lineTo(x+bar.px,base);g.stroke();
  g.lineWidth=em*.13;g.strokeStyle=c;g.beginPath();g.moveTo(x,base-em*.32);g.lineTo(x,base);g.lineTo(x+bar.px,base);g.lineTo(x+bar.px,base-em*.32);g.stroke();
  g.font='600 '+em*1.12+'px '+'Inter,"Inter Variable",Arial';g.textAlign='center';g.textBaseline='alphabetic';
  g.lineWidth=em*.3;g.strokeStyle=halo;g.strokeText(bar.label,cx,base-em*.42);g.fillStyle=c;g.fillText(bar.label,cx,base-em*.42);
  g.save();g.translate(x+bar.px+em*1.5,base-em*.55);g.rotate(-heading*PI/180);g.scale(em,em);
  g.beginPath();g.moveTo(0,-.95);g.lineTo(.62,.8);g.lineTo(0,.42);g.lineTo(-.62,.8);g.closePath();
  g.lineWidth=.3;g.strokeStyle=halo;g.stroke();g.fillStyle=c;g.fill();g.restore();
}
// The moving chart with its overlays. It is painted again when the boat has
// moved half a pixel or turned a quarter of a degree.
function chartPart({em,anchor=[.5,.66],zoom,foot,rings=0,hz=10,reach=1,unit}){
  return {hz,opaque:true,value(s,view){
    const c=view.chart;
    c?.follow(s);
    const k=c?1/(chartRange(c.data)*reach):.001;
    return keyOf(s.x*k*900,s.z*k*900,s.heading*4,s.cog*4,s.knots*2,c?nextGate(c.data,s):0,c?.track.length??0);
  },draw(g,w,h,t,s,view){
    const chart=view.chart??openWater(),range=chartRange(chart.data)*reach;
    const seen=chart.draw(g,{x:s.x,z:s.z,heading:s.heading,cog:s.cog,knots:s.knots,range,box:[0,0,w,h],anchor,style:t.chart,
      next:nextGate(chart.data,s),em,unit:unit.depth,ringUnit:unit.distance,rings});
    zoomButtons(g,...zoom,t);
    chartFoot(g,seen,foot[0],foot[1],em*1.15,unit.distance,t,s.heading);
  }};
}
let spare;
// A plotter without a chart still shows the boat on open water.
const openWater=()=>spare??=new Chart();

const X=[0,281,562,844,1126,1407,1688,1920],Y=[0,266,531,764,995,1080];
// Soft keys: [x, icon, label].
const keys=[[290,'pin','Mark'],[487,'send','Where To'],[1425,'sos','SOS'],[1622,'bars','Toolbars'],[1819,'more','Options']];

// Column, row, caption and content of every tile of the gauge page.
function tiles({count,unit}){
  const american=unit.volume==='gal',F=unit.temperature,P=unit.pressure,press=P==='psi'?'00.0':'0.00',litres=american?.264172:1;
  const port=(name,u)=>reading(name,'P',u),starboard=(name,u)=>reading(name,'S',u);
  const big={size:72,unitSize:46},temperature={...big,unit:F},pressure={...big,unit:P},volts={...big,unit:'V'};
  const rpm=read=>number(s=>round(read(s)/10)*10,'0000',{size:62,unitSize:40,unit:'rpm',hz:5});
  const speed=reading('speed','',unit.speed),miles=perMile(unit);
  const common=[
    [0,0,'Clnt Temp',number(port('water',F),'000',temperature)],
    [0,1,'Coolant Pres',number(port('water_press',P),press,pressure)],
    [4,0,'Trim',trimTile(port('trim','deg'))],
    [4,1,'Engine RPM',rpm(port('rpm','rpm'))],
    [0,2,'Total Flow',number(s=>s.flow*litres,american?'00.0':'000',{...big,unit:american?'gal/hr':'L/hr',unitSize:44})],
    [1,2,'Total Econ.',number(s=>s.knots<2?NaN:american?s.mph/max(.5,s.flow*litres):s.flow/max(.5,s.knots),'0.00',{...big,unit:american?'mpg':'L/nm',unitSize:44})],
    [2,2,'Oil Temp.',number(port('oil_temp',F),'000',temperature)],
    [4,2,'Fuel Pres.',number(port('fuel_press',P),press,pressure)],
    // The unit remembers its record: 121 mph on the photographed boat.
    [0,3,'Max. Speed',number(s=>speed({knots:max(s.knots,s.maxKnots,s.id==='cat'?105.15:0)}),'000',{...big,unit:unit.speed,unitSize:44})],
    [1,3,'Eng. Voltage',number(port('volts','v'),'00.0',volts)],
    [2,3,'Oil Pres.',number(port('oil',P),press,pressure)],
    [5,3,'Unit Voltage',number(s=>s.volts-.35,'00.0',{size:82,unit:'V',unitSize:50})]
  ];
  return common.concat(count>1?[
    [1,0,'Clnt Temp',number(starboard('water',F),'000',temperature)],
    [1,1,'Coolant Pres',number(starboard('water_press',P),press,pressure)],
    [5,0,'Trim',trimTile(starboard('trim','deg'))],
    [5,1,'Engine RPM',rpm(starboard('rpm','rpm'))],
    [3,2,'Oil Temp.',number(starboard('oil_temp',F),'000',temperature)],
    [5,2,'Fuel Pres.',number(starboard('fuel_press',P),press,pressure)],
    [3,3,'Oil Pres.',number(starboard('oil',P),press,pressure)],
    [4,3,'Eng. Voltage',number(starboard('volts','v'),'00.0',volts)]
  ]:[
    [1,0,'Water Depth',number(sensor('depth',unit.depth),'00.0',{...big,unit:unit.depth})],
    [1,1,'Eng. Hours',number(port('hours','h'),'000.0',{size:62,unitSize:40,unit:'h'})],
    [5,0,'Range',number(s=>s.knots<2?NaN:s.endurance*s.knots*miles,'000',{...big,unit:unit.distance})],
    [5,1,'Engine Load',number(port('load',''),'000',{...big,unit:'%'})],
    [3,2,'Trip',number(s=>s.trip*miles,'00.0',{...big,unit:unit.distance})],
    [5,2,'Avg. Speed',number(s=>speed({knots:s.average}),'00.0',{...big,unit:unit.speed,unitSize:44})],
    [3,3,'Fuel Used',number(s=>s.fuelUsed*litres,'00.0',{...big,unit:american?'gal':'L'})],
    [4,3,'Heel',number(reading('heel','','deg'),'00.0',{...big,unit:'\u00b0'})]
  ]);
}
// Nautical miles in the distance unit of the boat.
const perMile=unit=>unit.distance==='mi'?1.150779:unit.distance==='km'?1.852:1;
const tileName=([i,j])=>'tile'+i+j;

export const garminEngine={
  px:[1920,1080],hz:10,themes,
  layout(boat){
    const boxes=Object.fromEntries(tiles(boat).map(t=>[tileName(t),[X[t[0]]+3,Y[t[1]]+46,X[t[0]+1]-X[t[0]]-6,Y[t[1]+1]-Y[t[1]]-49]]));
    const side=(y,h=112)=>[X[6]+3,y,226,h];
    return {...boxes,chart:[X[2]+1,0,X[4]-X[2]-2,Y[2]-1],
      speed:side(58),heading:side(222),remaining:side(386),fuel:side(550,118),time:side(716,108),place:side(882,108),clock:[20,1006,160,62]};
  },
  backdrop(g,L,t,boat){
    // Thin lines inside a block, brighter ones between the blocks.
    g.strokeStyle=t.line;g.lineWidth=2;g.beginPath();
    for(const x of [X[1],X[5]]){g.moveTo(x,0);g.lineTo(x,Y[4])}
    g.moveTo(X[3],Y[2]);g.lineTo(X[3],Y[4]);
    for(const [a,b,y] of [[0,2,Y[1]],[4,6,Y[1]],[0,6,Y[3]],[0,7,Y[4]]]){g.moveTo(X[a],y);g.lineTo(X[b],y)}
    g.stroke();
    g.strokeStyle=t.bright;g.beginPath();
    g.moveTo(0,Y[2]);g.lineTo(X[6],Y[2]);for(const x of [X[2],X[4]]){g.moveTo(x,0);g.lineTo(x,Y[4])}
    g.moveTo(X[6],0);g.lineTo(X[6],Y[4]);g.stroke();
    const caption=(str,x,y)=>text(g,str,x,y,{size:27,weight:500,color:t.label,align:'center',wide:.94});
    for(const [i,j,str] of tiles(boat))caption(str,(X[i]+X[i+1])/2,Y[j]+34);
    for(const [y,str] of [[46,'GPS Speed'],[212,'GPS Hdg (COG)'],[377,'Remaining'],[541,'Fuel Level'],[706,'Time of Day'],[872,'GPS Position']])caption(str,1804,y);
    toolBar(g,t);
  },
  parts(L,boat){
    const {unit}=boat,american=unit.volume==='gal',litres=american?.264172:1,speed=reading('speed','',unit.speed);
    return {...Object.fromEntries(tiles(boat).map(t=>[tileName(t),t[3]])),
      chart:chartPart({em:15,anchor:[.5,.7],zoom:[466,165,82,94,16],foot:[282,512],reach:.8,unit}),
      speed:number(speed,'00.0',{size:62,unit:unit.speed,unitSize:36,hz:5,rise:30,compact:2}),
      heading:{hz:5,value:s=>quant(s.cog),draw(g,w,h,t,s){readout(g,bearing(s.cog),'000',w/2,h-30,{size:62,unit:'M',unitSize:34,room:w-26,color:t.value,unitColor:t.unit})}},
      remaining:number(s=>s.litres*litres,'000.0',{size:52,unit:american?'gal':'L',unitSize:34,rise:34}),
      fuel:{hz:1,value:s=>round(s.fuel*200),draw(g,w,h,t,s){ladder(g,w/2-40,8,h-22,fraction(s.fuel*1.012,0,1),t);ladder(g,w/2+40,8,h-22,fraction(s.fuel*.985,0,1),t)}},
      time:{hz:1,value:minute,draw(g,w,h,t,s){
        const [str,half]=clockText(clockHour(s),!american),wide=digitsWidth(g,str,face,44)+(half?46:0);
        digits(g,str,w/2-wide/2,h-34,{face,size:44,color:t.value});
        if(half)text(g,half,w/2+wide/2,h-34,{size:26,weight:600,color:t.unit,align:'right'});
      }},
      place:{hz:2,value:s=>keyOf(s.lat*60000,s.lon*60000),draw(g,w,h,t,s){
        place(g,position(s.lat,'N','S',2),w/2,44,25.5,t);place(g,position(s.lon,'E','W',3),w/2,84,25.5,t);
      }},
      clock:clockPart(1)};
  }
};
// The time at the left end of the tool bar. k: scale of the bar.
const clockPart=k=>({hz:1,value:minute,draw(g,w,h,t,s){
  const [str,half]=clockText(clockHour(s));
  g.scale(k,k);
  digits(g,str,10,44,{face,size:26,color:t.value});
  text(g,half.toLowerCase(),14+digitsWidth(g,str,face,26),44,{size:18,weight:500,color:t.unit});
}});
// Drawn for 1920 pixels, scaled by the smaller units.
function toolBar(g,t){
  g.fillStyle=t.bar;g.fillRect(0,Y[4]+1,1920,85);
  for(const [x,name,str] of keys){
    icon(g,name,x,1024,name==='more'?32:30,t.value,{width:2.3,fill:name==='send'||name==='more'});
    text(g,str,x,1068,{size:22,weight:500,color:t.value,align:'center',wide:.95});
  }
  thumbnail(g,724,1000,86,74,'sonar',t);thumbnail(g,1104,1000,86,74,'chart',t);
  g.fillStyle=t.home;g.fillRect(866,997,182,83);
  icon(g,'home',957,1037,46,t.value,{width:2.6});
  icon(g,'left',838,1037,30,'#58a6e0',{width:2.6});icon(g,'right',1076,1037,30,'#58a6e0',{width:2.6});
  icon(g,'wheel',1252,1037,36,t.dim,{width:2});
}
// N 26°47.226' in the squared digits, the letters in the text face.
function place(g,str,cx,y,size,t){
  const cell=size*.79,wide=[...str].reduce((w,ch)=>w+slim(ch)*cell,0);
  let x=cx-wide/2;
  for(const ch of str){
    if(/[0-9.]/.test(ch))digits(g,ch,x,y,{face,size:size*.92,color:t.value});
    else if(ch==='°'){g.beginPath();g.arc(x+size*.19,y-size*.76,size*.13,0,7);g.strokeStyle=t.value;g.lineWidth=size*.08;g.stroke()}
    else if(ch==="'"){g.fillStyle=t.value;g.fillRect(round(x+size*.08),y-size*.92,size*.1,size*.32)}
    else text(g,ch,x,y,{size:size*1.2,weight:600,color:t.value});
    x+=slim(ch)*cell;
  }
}
const slim=ch=>ch==='.'?.36:ch==="'"?.34:ch==='°'?.5:ch==='W'?1.42:ch==='N'||ch==='E'||ch==='S'?1.1:ch===' '?.8:.97;

// Tank level between two rows of ticks.
function ladder(g,cx,y,h,level,t){
  g.fillStyle=t.line;g.fillRect(cx-13,y,26,h);
  g.fillStyle=t.back;g.fillRect(cx-11,y+2,22,h-4);
  g.fillStyle=level<.12?t.low:t.ladder;
  const fill=round((h-8)*level);g.fillRect(cx-9,y+h-4-fill,18,fill);
  g.strokeStyle=t.label;g.lineWidth=2;g.beginPath();
  for(let i=0;i<=4;i++){const at=round(y+2+(h-4)*i/4);g.moveTo(cx-28,at);g.lineTo(cx-18,at)}
  g.stroke();
}
// Leg angle as a scale with a pointer and the figure from 0 to 10.
export const trimUnits=deg=>10*fraction(deg,-15,25);
function trimTile(read){
  return {hz:5,value:s=>quant(trimUnits(read(s)),10),draw(g,w,h,t,s){
    const level=trimUnits(read(s)),x=74,top=20,bottom=h-34,at=v=>bottom-(bottom-top)*v/10;
    g.strokeStyle=t.label;g.lineWidth=3;g.beginPath();
    for(let i=0;i<=10;i++){const y=round(at(i));g.moveTo(x-(i%5?18:30),y);g.lineTo(x,y)}
    g.stroke();
    g.fillStyle=t.line;g.fillRect(x+7,top-1,14,bottom-top+3);
    g.fillStyle=t.value;g.fillRect(x+7,round(at(level)),14,bottom-round(at(level))+2);
    const y=round(at(level));g.beginPath();g.moveTo(x+26,y);g.lineTo(x+46,y-12);g.lineTo(x+46,y+12);g.closePath();g.fillStyle=t.pointer;g.fill();
    readout(g,fixed(level,1),'00.0',w/2+58,h-57,{size:58,color:t.value});
  }};
}
// Small pictures of the pages to the left and right of this one.
function thumbnail(g,x,y,w,h,kind,t){
  g.save();g.beginPath();g.rect(x,y,w,h);g.clip();g.globalAlpha=t===themes.night?.4:.85;
  if(kind==='chart'){
    const c=t.chart;
    g.fillStyle=c.water[1];g.fillRect(x,y,w,h);g.fillStyle=c.land;
    g.beginPath();g.moveTo(x,y);g.lineTo(x+w*.62,y);g.lineTo(x+w*.4,y+h*.35);g.lineTo(x+w*.52,y+h*.62);g.lineTo(x+w*.2,y+h);g.lineTo(x,y+h);g.fill();
    g.strokeStyle=c.route;g.lineWidth=4;g.beginPath();g.moveTo(x+w*.6,y+h);g.lineTo(x+w*.72,y+h*.5);g.lineTo(x+w*.95,y+h*.1);g.stroke();
  }else{
    g.fillStyle='#0a1a8c';g.fillRect(x,y,w,h);
    g.fillStyle='#b32012';g.beginPath();g.moveTo(x,y+h);g.lineTo(x,y+h*.66);g.quadraticCurveTo(x+w*.3,y+h*.45,x+w*.5,y+h*.62);g.quadraticCurveTo(x+w*.75,y+h*.82,x+w,y+h*.58);g.lineTo(x+w,y+h);g.fill();
    g.strokeStyle='#f2c21c';g.lineWidth=4;g.stroke();
  }
  g.restore();
}

// Distance off the leg between two marks, positive to starboard, in metres.
export function offCourse(data,next,s){
  const {gates}=data;
  if(next<0||gates.length<2)return NaN;
  const b=gates[next],a=gates[(next+gates.length-1)%gates.length],dx=b.x-a.x,dz=b.z-a.z;
  return ((s.z-a.z)*dx-(s.x-a.x)*dz)/Math.hypot(dx,dz);
}
const k=2/3,foot=round(Y[4]*k),column=1036,row=j=>j?53+124+(j-1)*97:53;
export const garminNav={
  px:[1280,720],hz:10,themes,
  layout:()=>({
    ...Object.fromEntries(['speed','heading','depth','range','bearing','time'].map((name,j)=>[name,[column+3,row(j)+(j?28:32),1280-column-6,(j?97:124)-(j?31:35)]])),
    ...Object.fromEntries([0,1,2,3].map(i=>['field'+i,[i*320+2,1,316,49]])),
    chart:[0,53,column-1,foot-54],clock:[14,round(1006*k),106,41]
  }),
  backdrop(g,L,t){
    g.fillStyle=t.bar;g.fillRect(0,0,1280,51);g.fillRect(column+1,53,1280-column,foot-53);
    g.fillStyle=t.line;g.fillRect(0,51,1280,2);g.fillRect(column-1,53,2,foot-53);
    for(let i=1;i<4;i++)g.fillRect(i*320-1,8,1.6,36);
    ['GPS Speed','GPS Hdg (COG)','Depth','Dist. to Next','Brg. to Next','Time of Day'].forEach((str,j)=>{
      if(j)g.fillRect(column+1,row(j)-1,1280-column,1.6);
      text(g,str,(column+1280)/2,row(j)+(j?24:27),{size:j?19:21,weight:500,color:t.label,align:'center',wide:.95});
    });
    g.save();g.scale(k,k);toolBar(g,t);g.restore();
  },
  parts(L,{unit}){
    const speed=reading('speed','',unit.speed),american=unit.speed==='mph';
    const angle=read=>({hz:5,value:s=>quant(read(s)),draw(g,w,h,t,s){readout(g,bearing(read(s)),'000',w/2,h-16,{size:47,unit:'M',unitSize:26,color:t.value,unitColor:t.unit})}});
    // Caption over value in the bar on top: the race, or the trip without one.
    const race=[
      ['Next Gate',(s,c)=>nextGate(c.data,s),v=>v<0?'---':v?String(v):'FIN'],
      ['Lap',s=>s.lap*100+s.laps,v=>floor(v/100)+' / '+v%100],
      ['Race Time',s=>floor(s.raceTime),v=>floor(v/60)+':'+String(v%60).padStart(2,'0')],
      ['Off Course',(s,c)=>quant(offCourse(c.data,nextGate(c.data,s),s)),v=>{if(v===nothing)return '---';const [d,u]=distance(Math.abs(v),unit.distance);return (v<0?'L ':'R ')+d+' '+u}]
    ],trip=[
      ['Trip',s=>quant(s.trip*perMile(unit),10),v=>fixed(v/10,1)+' '+unit.distance],
      ['Max. Speed',s=>round(speed({knots:s.maxKnots})),v=>v+' '+unit.speed],
      ['Avg. Speed',s=>round(speed({knots:s.average})),v=>v+' '+unit.speed],
      ['Fuel Range',s=>s.knots<2?nothing:round(min(999,s.endurance*s.knots*perMile(unit))),v=>v===nothing?'---':v+' '+unit.distance]
    ];
    const top=Object.fromEntries([0,1,2,3].map(i=>{
      let shown;
      return ['field'+i,{hz:2,value(s,view){
        const item=(s.racing?race:trip)[i],v=item[1](s,view.chart??openWater());
        shown=[item[0],item[2](v)];
        return s.racing?v:v+1e7;
      },draw(g,w,h,t){
        text(g,shown[0],w/2,17,{size:16,weight:500,color:t.label,align:'center',wide:.95});
        mixed(g,shown[1],w/2,43,22,t);
      }}];
    }));
    return {...top,
      speed:number(speed,'00.0',{size:62,unit:unit.speed,unitSize:35,hz:5,rise:21,compact:2}),
      heading:angle(s=>s.cog),bearing:angle(s=>s.gateRange>0?s.gateBearing:NaN),
      depth:number(sensor('depth',unit.depth),'00.0',{size:47,unit:unit.depth,unitSize:29,rise:16,compact:2,hz:2}),
      range:{hz:5,value:s=>quant(s.gateRange>0?s.gateRange:NaN,.5),draw(g,w,h,t,s){
        const d=s.gateRange>0?distance(s.gateRange,unit.distance):[null,unit.distance];
        readout(g,d[0],'0000',w/2,h-16,{size:47,unit:d[1],unitSize:29,room:w-26,color:t.value,unitColor:t.unit});
      }},
      time:{hz:1,value:minute,draw(g,w,h,t,s){
        const [str,half]=clockText(clockHour(s),!american),wide=digitsWidth(g,str,face,42)+(half?42:0);
        digits(g,str,w/2-wide/2,h-16,{face,size:42,color:t.value});
        if(half)text(g,half,w/2+wide/2,h-16,{size:24,weight:600,color:t.unit,align:'right'});
      }},
      chart:chartPart({em:17,anchor:[.5,.72],zoom:[column-88,150,66,76,12],foot:[(column-1)/2,foot-72],rings:2,unit}),
      clock:clockPart(k)};
  }
};
// Letters and digits in one line, the digits squared.
function mixed(g,str,cx,y,size,t){
  const parts=str.match(/[\d.:]+|[^\d.:]+/g)??[],cap=size/.727;
  const wide=parts.map(p=>/\d/.test(p)?digitsWidth(g,p,face,size)+size*.12:textWidth(g,p,{size:cap*.86,weight:600,wide:.94}));
  let x=cx-wide.reduce((a,b)=>a+b,0)/2;
  parts.forEach((p,i)=>{
    if(/\d/.test(p))digits(g,p,x,y,{face,size,color:t.value});else text(g,p,x,y,{size:cap*.86,weight:600,color:t.unit,wide:.94});
    x+=wide[i];
  });
}
// The transducer finds no bottom in deep water: a placeholder, not zero.
const sensor=(name,unit)=>{const read=reading(name,'',unit);return s=>Number.isFinite(s[name])?read(s):NaN};
