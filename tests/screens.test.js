import test from 'node:test';
import assert from 'node:assert/strict';
import {fixed,compact,bearing,clockText,lapText,deltaText,countdown,position,distance,fraction,unitsOf,scaleBar} from '../src/hifi/screens/format.js';
import {pages,pageName,createScreen} from '../src/hifi/screens/index.js';
import {boatOf,Screen} from '../src/hifi/screens/screen.js';
import {glyphStrokes,segments} from '../src/hifi/screens/type.js';
import {dotColumns} from '../src/hifi/screens/lcd.js';
import {tachometer} from '../src/hifi/screens/mercury.js';
import {trimUnits,offCourse} from '../src/hifi/screens/garmin.js';
import {sonarRange,echoColours,Echo} from '../src/hifi/screens/raymarine.js';
import {lapClock,egtCode} from '../src/hifi/screens/aim.js';
import {segmentShapes} from '../src/hifi/screens/small.js';
import {HelmSignals} from '../src/hifi/signals.js';
import {Chart,chartData} from '../src/hifi/chart.js';
import {adventures,onLand} from '../src/courses.js';

const none=[NaN,Infinity,-Infinity,undefined,null];

test('Numbers round like a person does and never print a minus zero',()=>{
  assert.equal(fixed(0),'0');
  assert.equal(fixed(-.04,1),'0.0');
  assert.equal(fixed(-.06,1),'-0.1');
  assert.equal(fixed(9.95,1),'10.0');
  assert.equal(fixed(-9.95,1),'-10.0');
  assert.equal(fixed(6399.6),'6400');
  for(const x of none)assert.equal(fixed(x,1),null);
});

test('A compact number keeps its width when it passes ten and a hundred',()=>{
  const cases=[[0,'0.00'],[8.3,'8.30'],[9.994,'9.99'],[9.996,'10.0'],[40.63,'40.6'],[99.94,'99.9'],[99.96,'100'],[121.4,'121'],[-8.3,'-8.30']];
  for(const [x,text] of cases)assert.equal(compact(x),text);
  assert.equal(compact(9.95,1),'10');
  assert.equal(compact(9.94,1),'9.9');
  for(const x of none)assert.equal(compact(x),null);
});

test('Bearings have three digits and stay below 360',()=>{
  assert.equal(bearing(0),'000');
  assert.equal(bearing(359.6),'000');
  assert.equal(bearing(9.4),'009');
  assert.equal(bearing(-1),'359');
  assert.equal(bearing(NaN),null);
});

test('Clock, lap time, gap and countdown carry into the next unit',()=>{
  assert.deepEqual(clockText(10+32/60),['10:32','AM']);
  assert.deepEqual(clockText(0),['12:00','AM']);
  assert.deepEqual(clockText(12.999),['12:59','PM']);
  assert.deepEqual(clockText(23.9999),['11:59','PM']);
  assert.deepEqual(clockText(15+8/60,true),['15:08','']);
  assert.deepEqual(clockText(24.25,true),['00:15','']);
  assert.equal(lapText(0),'0:00.00');
  assert.equal(lapText(59.996),'1:00.00');
  assert.equal(lapText(83.554),'1:23.55');
  assert.equal(lapText(83.554,1),'1:23.6');
  assert.equal(lapText(null),null);
  assert.equal(deltaText(1.014),'+1.01');
  assert.equal(deltaText(-.004),'+0.00');
  assert.equal(deltaText(-.35),'-0.35');
  assert.equal(deltaText(NaN),null);
  // The watch counts down from five minutes and then shows the race time.
  assert.equal(countdown(0,0),'5:00');
  assert.equal(countdown(.4,0),'5:00');
  assert.equal(countdown(1.2,0),'4:59');
  assert.equal(countdown(299.5,0),'0:01');
  assert.equal(countdown(400,0),'0:00');
  assert.equal(countdown(12,75.9),'1:15');
});

test('A position is written in degrees and decimal minutes with a carry',()=>{
  assert.equal(position(24.55,'N','S',2),"N 24°33.000'");
  assert.equal(position(-81.8,'E','W',3),"W081°48.000'");
  assert.equal(position(26.999999,'N','S',2),"N 27°00.000'");
  assert.equal(position(0,'N','S',2),"N 00°00.000'");
  assert.equal(position(NaN,'N','S',2),null);
});

test('Distances change unit where a skipper would',()=>{
  assert.deepEqual(distance(0,'mi'),['0','ft']);
  assert.deepEqual(distance(100,'mi'),['330','ft']);
  assert.deepEqual(distance(1609.344,'mi'),['1.00','mi']);
  assert.deepEqual(distance(120.4,'nm'),['120','m']);
  assert.deepEqual(distance(1852*12.34,'nm'),['12.3','nm']);
  assert.deepEqual(distance(999.7,'km'),['1.00','km']);
  assert.deepEqual(distance(340.2,'km'),['340','m']);
  assert.equal(distance(NaN,'km'),null);
});

test('Bar fractions stay between nothing and full',()=>{
  assert.equal(fraction(5,0,10),.5);
  assert.equal(fraction(-5,0,10),0);
  assert.equal(fraction(15,0,10),1);
  assert.equal(fraction(NaN,0,10),0);
  assert.equal(fraction(80,40,120),.5);
});

test('Units follow the boat',()=>{
  for(const id of ['cat','offshore','sport','warpath','unlimited'])assert.equal(unitsOf(id).speed,'mph',id);
  for(const id of ['aster','aquarama','b24'])assert.equal(unitsOf(id).speed,'kn',id);
  for(const id of ['pwc','f1'])assert.equal(unitsOf(id).speed,'km/h',id);
  assert.equal(unitsOf('cat').depth,'ft');
  assert.equal(unitsOf('aster').depth,'m');
  assert.equal(unitsOf('constructor').speed,'kn');
});

test('The scale bar is a round distance that fits the space',()=>{
  for(const unit of ['mi','nm','km'])for(const scale of [.05,.25,.6,2.5,9]){
    const bar=scaleBar(scale,unit,120);
    assert.ok(bar.px<=120&&bar.px>=40,`${unit} at ${scale} px/m: ${bar.px} px`);
    assert.ok(Math.abs(bar.metres*scale-bar.px)<1e-6);
    assert.match(bar.label,/^[\d.]+ ?(ft|mi|nm|m|km)$/);
  }
});

// ---- pages -------------------------------------------------------------------
const fleet=[['aster',2],['warpath',2],['b24',1],['aquarama',2],['sport',1],['pwc',1],['offshore',2],['cat',2],['unlimited',1],['f1',1]];

test('Every page of the fleet exists, aliases and unknown names still give a display',()=>{
  const wanted='garmin_nav garmin_engine vesselview vesselview4 raymarine_chart raymarine_sonar evc p70 seadoo aim_f1 aim_h1 simrad gpsmap_mono livorsi_trim stopwatch fusion'.split(' ');
  assert.deepEqual(Object.keys(pages).sort(),wanted.sort());
  assert.equal(pageName('raymarine'),'raymarine_chart');
  assert.equal(pageName('toaster'),'garmin_engine');
  assert.equal(pageName('constructor'),'garmin_engine');
  for(const [name,page] of Object.entries(pages)){
    assert.ok(page.hz>=1&&page.hz<=20,name);
    assert.ok(page.themes.day&&page.themes.night,name);
    assert.deepEqual(Object.keys(page.themes.day).sort(),Object.keys(page.themes.night).sort(),name+' has the same colours by day and night');
  }
});

for(const [name,page] of Object.entries(pages))test(name+': boxes lie on the page, do not overlap, and each has one part',()=>{
  const [W,H]=page.px;
  for(const [id,count] of fleet)for(const side of [0,1]){
    const boat=boatOf(id,count,side),boxes=page.layout(boat),list=Object.entries(boxes);
    assert.ok(list.length>0);
    assert.deepEqual(Object.keys(page.parts(boxes,boat)).sort(),Object.keys(boxes).sort(),id);
    for(const [part,[x,y,w,h]] of list){
      assert.ok(w>0&&h>0&&x>=0&&y>=0&&x+w<=W&&y+h<=H,`${id} ${part}: ${[x,y,w,h]} on ${W} x ${H}`);
    }
    list.forEach(([a,[ax,ay,aw,ah]],i)=>{for(const [b,[bx,by,bw,bh]] of list.slice(i+1))
      assert.ok(ax+aw<=bx||bx+bw<=ax||ay+ah<=by||by+bh<=ay,`${id}: ${a} overlaps ${b}`)});
  }
});

test('Every part can read a boat at rest, without a chart and without a sounder',()=>{
  for(const [id,count] of fleet)for(const [name,page] of Object.entries(pages)){
    const s=new HelmSignals(id,count),boat=boatOf(id,count),parts=page.parts(page.layout(boat),boat);
    for(const [key,part] of Object.entries(parts)){
      const v=part.value(s,{now:0,night:0});
      assert.ok(['number','string','boolean'].includes(typeof v),`${name} ${key}`);
      assert.ok(part.hz>=1&&part.hz<=20,`${name} ${key} at ${part.hz} Hz`);
    }
  }
});

// A canvas that paints nothing. It notes every text and refuses numbers that no
// canvas can draw, because those leave holes in a real picture.
const written=[];
const context=()=>{
  const g=new Proxy({},{get:(o,k)=>{
    if(k in o||typeof k==='symbol')return o[k];
    if(k==='measureText')return str=>({width:String(str).length*9,actualBoundingBoxAscent:72});
    if(k==='getImageData'||k==='createImageData')return (...a)=>{const [w,h]=a.slice(-2);return {data:new Uint8ClampedArray(w*h*4)}};
    if(k.startsWith('create'))return ()=>({addColorStop:(at,c)=>assert.ok(at>=0&&at<=1&&typeof c==='string')});
    return (...a)=>{
      for(const v of a)if(typeof v==='number'&&!Number.isFinite(v))assert.fail(`${k}(${a})`);
      if(k==='fillText'||k==='strokeText'){assert.doesNotMatch(String(a[0]),/NaN|undefined|null|Infinity/);written.push(String(a[0]))}
    };
  },set:(o,k,v)=>{assert.ok(v!==undefined&&v===v,k+' = '+v);o[k]=v;return true}});
  return g;
};
globalThis.document??={createElement:()=>{const g=context();return {width:0,height:0,getContext:()=>g}}};
globalThis.Path2D??=class{constructor(){return context()}};

const keys=adventures.find(c=>c.id==='keys');
const chart=new Chart(chartData({course:keys,depthAt:(x,z)=>onLand(keys,x,z)?1:-2-Math.abs(x)/90,onLand:(x,z)=>onLand(keys,x,z),cells:96}));
// Readings at rest, on a hard run, and with every sensor lost.
function readings(id,count,state){
  const s=new HelmSignals(id,count);
  if(state==='rest')return s;
  Object.assign(s,{time:75,since:75,knots:62.4,maxKnots:80,cog:359.7,heading:2.1,turn:-7,steer:-.4,throttle:.9,trim:4,depth:state==='run'?5.2:Infinity,x:120,z:-700,hour:23.99,
    racing:true,lap:2,laps:3,raceTime:73.2,lastLap:61.5,bestLap:61.5,delta:state==='run'?-.35:null,gateRange:180,gateBearing:35,gear:'F',flow:210,fuel:state==='run'?.5:.03,impact:.4});
  s.engines.forEach((e,i)=>Object.assign(e,{on:true,rpm:s.profile.max*(1.04-.01*i),rev:1.04,load:.97,oil:4.2,oilT:99,coolT:state==='run'?77:120,boost:.8,fuelP:3,flow:100,egt:690,n1:98,n2:112,trim:5+i,volts:13.9}));
  return s;
}
for(const state of ['rest','run','lost'])test('Every page paints a boat '+{rest:'at rest without a chart',run:'at full speed on the course',lost:'with a dead sounder, an empty tank and hot engines'}[state],()=>{
  // Twin outboards, twin diesels, one engine with km/h: every unit and layout.
  for(const [id,count] of [['cat',2],['aster',2],['f1',1]])for(const name of Object.keys(pages)){
    const screen=createScreen(name,{id,side:count-1}),s=readings(id,count,state);
    written.length=0;
    for(const [k,night] of [0,1].entries())assert.equal(screen.draw(s,{chart:state==='rest'?null:chart,night,now:100+k}),true,`${name} on ${id}`);
    // The next tick has nothing new, except on the fish finder that scrolls.
    if(name!=='raymarine_sonar')assert.equal(screen.draw(s,{chart:state==='rest'?null:chart,night:1,now:101.01}),false,`${name} on ${id} repaints without need`);
    screen.dispose();
  }
});
test('Boats read their own units',()=>{
  const words=(page,id,count)=>{written.length=0;createScreen(page,{id}).draw(readings(id,count,'run'),{chart,night:0,now:1});return written};
  assert.ok(words('garmin_nav','cat',2).includes('mph')&&words('garmin_nav','aster',2).includes('kn'));
  assert.ok(words('simrad','offshore',2).includes('gal')&&words('simrad','aster',2).includes('L'));
  assert.ok(words('vesselview','cat',2).includes('S')&&!words('vesselview','sport',1).includes('S'),'one engine, one tachometer');
});
test('A screen reports a change only when a value moved, and keeps the rate of each part',()=>{
  const seen=[],page={px:[100,50],hz:10,themes:{day:{back:'#000'},night:{back:'#000'}},layout:()=>({fast:[0,0,50,50],slow:[50,0,50,50]}),
    parts:()=>({fast:{hz:10,value:s=>Math.round(s.a),draw:()=>seen.push('fast')},slow:{hz:1,value:s=>Math.round(s.b),draw:()=>seen.push('slow')}})};
  const screen=new Screen('test',page,{id:'cat'}),s={engines:[1,2],a:1,b:1},run=(now,night=0)=>screen.draw(s,{now,night});
  assert.equal(run(10),true);assert.deepEqual(seen.splice(0),['fast','slow']);
  assert.equal(run(10.1),false,'nothing moved');
  s.a=2;s.b=2;
  assert.equal(run(10.2),true);assert.deepEqual(seen.splice(0),['fast'],'the slow part waits for its second');
  assert.equal(run(10.25),false,'called twice within one tick');
  assert.equal(run(11),true);assert.deepEqual(seen.splice(0),['slow']);
  // Night changes the look of everything, dusk does not make it flicker.
  assert.equal(run(11.1,.5),false);
  assert.equal(run(11.2,.6),true);assert.deepEqual(seen.splice(0),['fast','slow']);
  assert.equal(run(11.3,.5),false);
  assert.equal(run(11.4,.4),true);
  screen.dispose();assert.equal(screen.canvas.width,0);
});
test('A picture size of the model stretches the page, the default is its own',()=>{
  assert.equal(createScreen('p70').canvas.width,480);
  const small=createScreen('garmin_engine',{px:[960,540],id:'cat'});
  assert.deepEqual([small.canvas.width,small.canvas.height,small.hz],[960,540,10]);
});

// ---- scales --------------------------------------------------------------------
test('Both tachometers climb from the inner side and mirror each other',()=>{
  const t=tachometer(6400),deg=(rpm,turn)=>t.angle(rpm,turn)*180/Math.PI;
  assert.equal(t.end,7);
  assert.ok(t.red>6400);
  assert.ok(deg(3000,1)>deg(0,1)&&deg(3000,-1)<deg(0,-1));
  for(const rpm of [0,1500,6400])assert.ok(Math.abs(deg(rpm,1)+deg(rpm,-1)-180)<1e-9);
  assert.equal(t.angle(-50,1),t.angle(0,1));
  assert.ok(t.angle(99999,1)-t.angle(7000,1)<.1);
});
test('Trim runs from 0 to 10 over the travel of the legs',()=>{
  assert.equal(trimUnits(-15),0);assert.equal(trimUnits(25),10);assert.equal(trimUnits(5),5);assert.equal(trimUnits(NaN),0);
});
test('Off course is positive to starboard of the leg',()=>{
  const data={gates:[{x:0,z:0},{x:0,z:-1000}]};
  assert.equal(offCourse(data,1,{x:25,z:-500}),25);
  assert.equal(offCourse(data,1,{x:-25,z:-500}),-25);
  assert.ok(Number.isNaN(offCourse(data,-1,{x:0,z:0})));
});
test('The running lap follows the race time through all laps and a restart',()=>{
  const lap=lapClock(),at=(raceTime,n,lastLap=null)=>lap({racing:true,raceTime,lap:n,lastLap});
  assert.equal(at(0,1),0);assert.equal(at(30,1),30);
  assert.equal(at(61,2,60),1);assert.equal(at(100,2,60),40);
  assert.equal(at(116,3,55),1);
  assert.equal(at(0,1),0,'a new race');
  assert.ok(Number.isNaN(lap({racing:false})));
  // First look during lap two.
  assert.equal(lapClock()({racing:true,raceTime:75,lap:2,lastLap:60}),15);
});
test('Exhaust colours follow the decal of the race boat',()=>{
  assert.equal(egtCode(610),'#ffffff');assert.equal(egtCode(670),'#ff3322');assert.equal(egtCode(900),egtCode(670));assert.equal(egtCode(20),egtCode(610));
  assert.equal(new Set([610,620,630,640,650,660,670].map(egtCode)).size,7);
});

// ---- fish finder -----------------------------------------------------------------
test('The sounder keeps its scale until the bottom leaves the picture',()=>{
  assert.equal(sonarRange(8),12);
  assert.equal(sonarRange(8,20),20,'no hunting between two scales');
  assert.equal(sonarRange(4,20),8);
  assert.equal(sonarRange(19,20),28);
  assert.equal(sonarRange(Infinity,20),20);
  assert.ok(sonarRange(Infinity)>0);
  assert.equal(sonarRange(500),200);
});
test('A ping shows the surface, quiet water and a strong bottom at its depth',()=>{
  const rows=new Float32Array(500),echo=new Echo(7),mean=(a,b)=>rows.slice(a,b).reduce((x,y)=>x+y,0)/(b-a);
  for(let i=0;i<40;i++){
    echo.ping(rows,{depth:12,range:20,speed:20});
    assert.ok(rows.every(v=>v>=0&&v<=1));
    assert.ok(rows[1]>.9);
    // 12 m of 20 m on 500 rows is row 300.
    assert.ok(mean(303,309)>.95,'bottom line');
    assert.ok(mean(200,240)<.35&&mean(200,240)<mean(312,340),'quiet water above the bottom');
  }
  echo.ping(rows,{depth:Infinity,range:60,speed:20});
  assert.ok(mean(300,500)<.2,'no bottom in deep water');
});
test('Echo colours run from navy to maroon and get darker at night',()=>{
  const c=echoColours(),part=(v,s)=>v>>>s&255;
  assert.equal(c.length,256);
  assert.ok(part(c[0],16)>90&&part(c[0],0)===0,'silence is blue');
  assert.ok(part(c[255],0)>90&&part(c[255],16)===0,'a hard echo is red');
  assert.ok(part(echoColours(.5)[200],0)<part(c[200],0));
});

// ---- lettering --------------------------------------------------------------------
test('Built digits stay inside their cell in every cut',()=>{
  for(const face of [{w:.67,t:.15,r:.27,hook:0,lean:true},{w:.8,t:.185,r:.21,hook:.3},{w:.64,t:.2,r:.15,hook:0}])for(const ch of '0123456789-+_'){
    const lines=glyphStrokes(ch,face);
    assert.ok(lines.length>0,ch);
    for(const line of lines)for(const [x,y,r] of line)assert.ok(x>=0&&x<=face.w&&y>=0&&y<=1&&r>=0&&r<=.5,`${ch} at ${x}, ${y}`);
  }
  assert.deepEqual(glyphStrokes('?'),[]);
});
test('Seven segment digits differ from each other and fit the box',()=>{
  assert.equal(new Set(Object.values(segments).map(s=>[...s].sort().join(''))).size,12);
  const shapes=segmentShapes(49,100,13.5);
  for(const pts of Object.values(shapes))for(const [x,y] of pts)assert.ok(x>=0&&x<=49&&y>=0&&y<=100);
});
test('Dot letters are proportional, unknown signs leave a gap',()=>{
  assert.ok(dotColumns('I').length<dotColumns('M').length);
  assert.equal(dotColumns('AA').length,2*dotColumns('A').length+1);
  assert.equal(dotColumns('§').filter(c=>c).length,0);
  assert.ok(dotColumns('A B').length>dotColumns('AB').length);
  assert.ok(dotColumns('°C').some(c=>c));
});
