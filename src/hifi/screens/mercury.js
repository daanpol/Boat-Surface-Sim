// Mercury VesselView: the 9 inch glass unit of the MTI and the 4 inch unit
// between the tachometers of the Cigarette. Two tachometers face each other:
// zero sits at the inner side, both bars climb outward to the red zone.
import {reading} from '../signals.js';
import {text,digits,strokeFace,fontFace} from './type.js';
import {icon} from './icons.js';
import {keyOf} from './screen.js';
import {fixed,clockText,distance,fraction} from './format.js';
import {trimUnits} from './garmin.js';
const {PI,ceil,cos,floor,max,min,round,sin}=Math;

const wide=strokeFace({w:.8,t:.175,r:.2,gap:.13,hook:0}),italic=strokeFace({w:.74,t:.185,r:.2,gap:.13,slant:.2,hook:0}),narrow=fontFace('plain',700,.84);
const themes={
  day:{back:'#0b0c0e',bar:'#050607',tab:'#3d4b5e',frame:'#4c5d72',line:'#70787f',faint:'#3a4046',value:'#f6f8f9',label:'#c3cad0',dim:'#8d969d',arc:'#aab2b8',
    fill:'#e9edef',tip:'#ee2d22',zone:'#8a1d1b',zoneTick:'#d9a09c',orange:'#f59722',ok:'#17985a',low:'#ee2d22',shine:'rgba(210,222,232,.55)'},
  night:{back:'#040506',bar:'#020303',tab:'#1b222b',frame:'#232c36',line:'#343b41',faint:'#1b2024',value:'#a9b2b8',label:'#6d767d',dim:'#4b5359',arc:'#4b545a',
    fill:'#98a1a7',tip:'#a8241c',zone:'#4a1413',zoneTick:'#7a4a47',orange:'#a86615',ok:'#0f5f39',low:'#a8241c',shine:'rgba(120,132,142,.3)'},
};
// Keeps a figure for as long as the real unit does, while its bar moves on.
const latch=hz=>{let tick,kept;return (now,value)=>{const t=floor(now*hz+.02);if(t!==tick){tick=t;kept=value}return kept}};
const clock=s=>s.hour+s.time/3600;

// Scale of one tachometer. turn: +1 climbs clockwise, -1 is its mirror image.
export function tachometer(rated){
  const end=ceil((rated+200)/1000),zero=14,sweep=137;
  // Canvas angle in radians for a speed in rpm.
  const angle=(rpm,turn)=>{const a=180-zero+sweep*min(1.02,max(0,rpm/1000/end));return (turn>0?a:180-a)*PI/180};
  return {end,red:rated+100,angle};
}
function arc(g,cx,cy,r,a,b,turn){g.beginPath();g.arc(cx,cy,r,a,b,turn<0);g.stroke()}

function dialFace(g,cx,cy,R,scale,turn,t){
  const at=(rpm,r)=>{const a=scale.angle(rpm,turn);return [cx+r*cos(a),cy+r*sin(a)]};
  // Rim, bright in the middle and fading at both ends.
  const rim=g.createLinearGradient(0,cy-R,0,cy+R*.6);
  rim.addColorStop(0,t.arc);rim.addColorStop(.62,t.arc);rim.addColorStop(1,'rgba(120,130,138,0)');
  g.strokeStyle=rim;g.lineWidth=2.4;arc(g,cx,cy,R,scale.angle(-0,turn)-turn*.34,scale.angle(scale.end*1000,turn)+turn*.2,turn);
  g.strokeStyle=t.faint;g.lineWidth=1.6;arc(g,cx,cy,R*.6,scale.angle(0,turn)-turn*.3,scale.angle(scale.end*1000,turn)+turn*.1,turn);
  g.strokeStyle=t.zone;g.lineWidth=R*.2;arc(g,cx,cy,R*.845,scale.angle(scale.red,turn),scale.angle(scale.end*1000,turn),turn);
  for(let rpm=0;rpm<=scale.end*1000;rpm+=500){
    const major=rpm%1000===0;
    g.strokeStyle=rpm>=scale.red?t.zoneTick:t.value;g.lineWidth=major?4:2.4;
    g.beginPath();g.moveTo(...at(rpm,R*(major?.76:.8)));g.lineTo(...at(rpm,R*.915));g.stroke();
    if(major){const [x,y]=at(rpm,R*.655);digits(g,String(rpm/1000),x+1,y+R*.052,{face:italic,size:R*.104,color:t.value,align:'center'})}
  }
}
// The filled part of the scale with its red tip.
function dialBar(g,cx,cy,R,scale,turn,rpm,t){
  const from=scale.angle(0,turn),to=scale.angle(rpm,turn),tip=min(.055,Math.abs(to-from));
  if(tip<.004)return;
  g.lineWidth=R*.155;g.strokeStyle=t.fill;arc(g,cx,cy,R*.838,from,to,turn);
  g.strokeStyle=t.back;g.lineWidth=2.6;
  for(let n=500;n<rpm-60;n+=500){const a=scale.angle(n,turn);g.beginPath();g.moveTo(cx+R*.75*cos(a),cy+R*.75*sin(a));g.lineTo(cx+R*.925*cos(a),cy+R*.925*sin(a));g.stroke()}
  g.lineWidth=R*.18;g.strokeStyle=t.tip;arc(g,cx,cy,R*.845,to-turn*tip,to,turn);
}
// A bright line that fades to both ends, the only ornament of the page.
function shine(g,x0,x1,y,t,h=2){
  const f=g.createLinearGradient(x0,0,x1,0);
  f.addColorStop(0,'rgba(0,0,0,0)');f.addColorStop(.5,t.shine);f.addColorStop(1,'rgba(0,0,0,0)');
  g.fillStyle=f;g.fillRect(x0,y,x1-x0,h);
}
function trimLadder(g,x,y,w,h,level,t,rows=8){
  for(let i=0;i<=rows;i++){g.fillStyle=i===0||i===rows?t.value:t.dim;g.fillRect(x,round(y+h*i/rows),w,i===0||i===rows?2.6:2)}
  g.fillStyle=t.orange;g.fillRect(x-5,round(y+h*(1-level/10))-3,w+10,7);
}
const engines=(count,make)=>count>1?{...make('_p',0),...make('_s',1)}:make('_p',0);

const R=172,dials=count=>count>1?[[222,338,-1],[802,338,1]]:[[320,338,1]];
export const vesselView={
  px:[1024,600],hz:10,themes,
  layout({count}){
    const box=Object.fromEntries(dials(count).map(([x,y],i)=>['dial'+'_p_s'.slice(2*i,2*i+2),[x-R-2,y-R-4,2*R+4,R+104]]));
    return {...box,clock:[412,2,200,24],volts:[372,36,190,44],
      ...(count>1?{speed:[402,214,220,146],flow:[402,384,220,40]}:{speed:[620,214,300,146],flow:[620,384,300,40]}),
      water:[28,502,262,82],trim:[402,474,220,106],fuel:[744,502,256,82]};
  },
  backdrop(g,L,t,{count,unit,profile}){
    g.fillStyle=t.bar;g.fillRect(0,0,1024,28);
    // Corner tabs with the page and menu keys.
    g.fillStyle=t.tab;
    g.beginPath();g.moveTo(0,0);g.lineTo(118,0);g.lineTo(98,28);g.lineTo(0,28);g.fill();
    g.beginPath();g.moveTo(1024,0);g.lineTo(906,0);g.lineTo(926,28);g.lineTo(1024,28);g.fill();
    for(let i=0;i<9;i++){g.fillStyle=t.value;g.beginPath();g.arc(42+(i%3)*8,6.5+floor(i/3)*7.5,2.1,0,7);g.fill()}
    icon(g,'menu',972,14,22,t.value,{width:2.2});icon(g,'signal',146,13,19,t.label,{width:2.4});
    g.fillStyle=t.frame;g.fillRect(0,28,1024,2.4);
    text(g,'Volts',582,71,{size:27,family:'plain',weight:600,color:t.label,wide:.92});
    shine(g,300,724,84,t);
    // Status line: a white check on green.
    g.fillStyle=t.ok;g.beginPath();g.arc(449,113,13,0,7);g.fill();
    g.strokeStyle='#fff';g.lineWidth=3;g.lineCap='round';g.lineJoin='round';g.beginPath();g.moveTo(443,113.5);g.lineTo(447.5,118);g.lineTo(455.5,108.5);g.stroke();g.lineCap='butt';
    text(g,'System OK',470,121,{size:24,family:'plain',weight:600,color:t.value,wide:.92});
    for(const [i,[x,y,turn]] of dials(count).entries()){
      dialFace(g,x,y,R,tachometer(profile.max),turn,t);
      text(g,'RPM',x-(turn<0?66:-66)+(turn<0?0:-40),y+44,{size:18,family:'plain',weight:600,color:t.label,wide:.9});
      if(count>1)text(g,i?'S':'P',x+turn*-128,y+92,{size:23,family:'plain',weight:600,color:t.value,align:'center'});
    }
    const mid=count>1?512:770;
    text(g,unit.speed.toUpperCase(),mid,345,{size:22,family:'plain',weight:600,color:t.label,align:'center',wide:.92});
    // Foot: water temperature, trim, fuel.
    shine(g,250,774,452,t,2.4);
    for(const x of [324,700]){const f=g.createLinearGradient(0,484,0,584);f.addColorStop(0,'rgba(0,0,0,0)');f.addColorStop(.5,t.line);f.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=f;g.fillRect(x,484,2,100)}
    text(g,'WATER TEMP',32,494,{size:18,family:'plain',weight:600,color:t.label,wide:.9});
    text(g,'FUEL',992,494,{size:18,family:'plain',weight:600,color:t.label,align:'right',wide:.9});
    if(count>1)for(const [x,s] of [[464,'P'],[560,'S']])text(g,s,x,472,{size:18,family:'plain',weight:700,color:t.value,align:'center'});
  },
  parts(L,{count,unit,profile}){
    const scale=tachometer(profile.max),american=unit.volume==='gal',litres=american?.264172:1,speed=reading('speed','',unit.speed);
    const parts={
      clock:{hz:1,value:s=>floor(clock(s)*60),draw(g,w,h,t,s){text(g,clockText(clock(s),!american).join(' ').trim(),w/2,18,{size:18,family:'plain',weight:600,color:t.label,align:'center',wide:.92})}},
      volts:{hz:1,value:s=>keyOf(s.port.volts*10,s.starboard.volts*10),draw(g,w,h,t,s){
        digits(g,fixed(s.port.volts,1),count>1?82:186,35,{face:narrow,size:25,color:t.value,align:'right'});
        if(count>1)digits(g,fixed(s.starboard.volts,1),186,35,{face:narrow,size:25,color:t.value,align:'right'});
      }},
      speed:{hz:5,value:s=>round(speed(s)),draw(g,w,h,t,s){digits(g,fixed(speed(s)),w/2,96,{face:wide,size:74,color:t.value,align:'center'})}},
      flow:{hz:1,value:s=>round(s.flow*litres*10),draw(g,w,h,t,s){
        digits(g,fixed(s.flow*litres,1),w/2+14,29,{face:narrow,size:22,color:t.value,align:'right'});
        text(g,american?'GPH':'L/H',w/2+22,29,{size:18,family:'plain',weight:600,color:t.label,wide:.92});
      }},
      water:{hz:1,value:s=>keyOf(s.port.coolT*4,s.starboard.coolT*4),draw(g,w,h,t,s){
        const C=reading('water','P',unit.temperature),D=reading('water','S',unit.temperature);
        digits(g,fixed(C(s)),86,46,{face:narrow,size:36,color:t.value,align:'right'});
        if(count>1)digits(g,fixed(D(s)),180,46,{face:narrow,size:36,color:t.value,align:'right'});
        text(g,'°'+unit.temperature,count>1?190:96,46,{size:22,family:'plain',weight:600,color:t.label});
        // Normal range in white, the hot end in red.
        const x=4,len=count>1?176:90;
        g.fillStyle=t.faint;g.fillRect(x,64,len,6);g.fillStyle=t.zone;g.fillRect(x+len*.84,64,len*.16,6);
        const at=v=>x+len*fraction(v,40,s.profile.coolWarn+10);
        for(const e of count>1?[s.port,s.starboard]:[s.port]){g.fillStyle=e.hot?t.low:t.value;g.fillRect(round(at(e.coolT))-2,60,5,14)}
      }},
      trim:{hz:5,value:s=>keyOf(trimUnits(s.port.trim)*20,trimUnits(s.starboard.trim)*20),draw(g,w,h,t,s){
        const row=count>1?[[37,s.port],[133,s.starboard]]:[[85,s.port]];
        for(const [x,e] of row)trimLadder(g,x,8,50,62,trimUnits(e.trim),t);
        text(g,'TRIM',w/2,96,{size:19,family:'plain',weight:700,color:t.value,align:'center',wide:.95});
        g.fillStyle=t.orange;g.fillRect(24,88,w/2-54,3);g.fillRect(w/2+30,88,w/2-54,3);
      }},
      fuel:{hz:1,value:s=>round(s.litres*litres*2),draw(g,w,h,t,s){
        text(g,american?'GAL':'L',248,46,{size:22,family:'plain',weight:600,color:t.label,align:'right',wide:.92});
        digits(g,fixed(s.litres*litres),american?192:226,46,{face:narrow,size:36,color:t.value,align:'right'});
        const cells=10,lit=ceil(s.fuel*cells-.05);
        for(let i=0;i<cells;i++){g.fillStyle=i<lit?s.fuel<.12?t.low:t.fill:t.faint;g.fillRect(62+i*18.8,62,15,11)}
      }}
    };
    const mine=dials(count);
    return {...parts,...engines(count,(end,i)=>{
      const kept=latch(5),[,,turn]=mine[i];
      let shown;
      return {['dial'+end]:{hz:10,value(s,view){
        const e=i?s.starboard:s.port;
        shown=kept(view.now??0,round(e.rpm/10)*10);
        return keyOf(shown,s.check?s.sweep*300:e.rpm/12,s.check);
      },draw(g,w,h,t,s){
        const e=i?s.starboard:s.port,cx=R+2,cy=R+4;
        dialBar(g,cx,cy,R,scale,turn,s.check?s.sweep*scale.end*1000:e.rpm,t);
        digits(g,String(shown),cx-turn*-16+(turn>0?70:42),cy+14,{face:wide,size:41,color:t.value,align:'right'});
      }}};
    })};
  }
};

// The unit in the brow of the Cigarette (photo c42-067) has the black page of
// the 403 series behind a reflective film: in the sun its black turns grey-green.
const small={
  day:{back:'#1a211d',bar:'#232b26',tab:'#c9d2c8',ink:'#141a17',line:'#59645b',faint:'#39433c',value:'#e4ebe0',label:'#b0bbaf',dim:'#7f8b80',arc:'#9aa69a',
    fill:'#d7dfd4',tip:'#d8432f',zone:'#7c2a24',zoneTick:'#c99a90',orange:'#e59a3a',ok:'#2f9a5c',low:'#d8432f'},
  night:{back:'#060807',bar:'#0b0e0c',tab:'#5d655e',ink:'#060807',line:'#262d28',faint:'#171c19',value:'#9aa49a',label:'#68726a',dim:'#434c45',arc:'#475048',
    fill:'#8d968c',tip:'#96301f',zone:'#40160f',zoneTick:'#6c453d',orange:'#96641f',ok:'#1b5c37',low:'#96301f'}
};
const r=138,centre=[338,212];
export const vesselView4={
  px:[480,360],hz:10,themes:small,
  layout:()=>({speed:[40,10,112,54],trim:[42,104,146,172],dial:[196,70,244,204],gear:[442,104,36,164],status:[42,298,146,52],fuel:[196,292,280,62]}),
  backdrop(g,L,t,{count,unit,profile}){
    // Page strip at the left: home is open.
    g.fillStyle=t.bar;g.fillRect(0,0,36,360);
    ['home','fuel','battery','gauge','lines','check'].forEach((name,i)=>{
      const y=i*60;
      if(!i){g.fillStyle=t.tab;g.fillRect(0,0,36,60)}
      if(name==='check'){g.fillStyle=t.ok;g.beginPath();g.arc(18,y+30,11.5,0,7);g.fill();icon(g,name,18,y+30.5,16,'#fff',{width:3.4})}
      else icon(g,name,18,y+30,23,i?t.dim:t.ink,{width:2});
      if(i){g.fillStyle=t.faint;g.fillRect(0,round(y),36,1.6)}
    });
    text(g,unit.speed.toUpperCase(),157,57,{size:17,family:'plain',weight:600,color:t.label,wide:.9});
    g.fillStyle=t.line;g.fillRect(44,74,146,2);g.fillRect(44,284,430,2);g.fillRect(190,294,2,58);
    text(g,'TRIM & TAB',117,97,{size:16,family:'plain',weight:600,color:t.label,align:'center',wide:.92});
    const scale=tachometer(profile.max),[x,y]=centre;
    dialFace(g,x,y,r,scale,1,t);
    text(g,'RPM',x+38,y+52,{size:15,family:'plain',weight:600,color:t.label,align:'center',wide:.92});
    if(count>1)for(const [i,s] of ['P','S'].entries())text(g,s,x-54,y-15+i*35,{size:16,family:'plain',weight:600,color:t.label,align:'center'});
    text(g,'FUEL FLOW',206,320,{size:16,family:'plain',weight:600,color:t.label,wide:.92});
  },
  parts(L,{count,unit,profile}){
    const scale=tachometer(profile.max),american=unit.volume==='gal',litres=american?.264172:1,speed=reading('speed','',unit.speed),kept=latch(5);
    let shown=[0,0];
    return {
      speed:{hz:5,value:s=>round(speed(s)),draw(g,w,h,t,s){digits(g,fixed(speed(s)),w-4,47,{face:wide,size:40,color:t.value,align:'right'})}},
      trim:{hz:5,value:s=>keyOf(trimUnits(s.port.trim)*20,trimUnits(s.starboard.trim)*20),draw(g,w,h,t,s){
        const ladders=[[2,16,2.5,'TAB'],[34,30,trimUnits(s.port.trim),'P'],[78,30,trimUnits(s.starboard.trim),'S'],[122,16,2.5,'TAB']];
        for(const [x,wide,level,name] of count>1?ladders:[ladders[0],[52,38,trimUnits(s.port.trim),''],ladders[3]]){
          text(g,name,x+wide/2,11,{size:13,family:'plain',weight:600,color:t.label,align:'center',wide:.9});
          trimLadder(g,x,21,wide,142,level,t,12);
        }
      }},
      dial:{hz:10,value(s,view){
        shown=kept(view.now??0,[s.port,s.starboard].map(e=>round(e.rpm/10)*10));
        return keyOf(...shown,s.check?s.sweep*300:s.port.rpm/15,s.check?0:s.starboard.rpm/15,s.check);
      },draw(g,w,h,t,s){
        const cx=centre[0]-L.dial[0],cy=centre[1]-L.dial[1],all=s.sweep*scale.end*1000;
        // Two thin bars on one scale, port outside.
        for(const [i,e] of (count>1?[s.port,s.starboard]:[s.port]).entries()){
          const rpm=s.check?all:e.rpm,from=scale.angle(0,1),to=scale.angle(rpm,1),R=count>1?r*(i?.795:.882):r*.838,thick=r*(count>1?.072:.155);
          if(to-from<.02)continue;
          g.lineWidth=thick;g.strokeStyle=t.fill;arc(g,cx,cy,R,from,to,1);g.strokeStyle=t.tip;arc(g,cx,cy,R,max(from,to-.06),to,1);
        }
        for(let i=0;i<min(2,count);i++)digits(g,String(shown[i]),cx+92,cy-10+i*35+(count>1?0:16),{face:wide,size:count>1?27:35,color:t.value,align:'right'});
      }},
      gear:{hz:5,value:s=>'RNF'.indexOf(s.gear),draw(g,w,h,t,s){
        for(let e=0;e<(count>1?2:1);e++)for(const [i,name] of ['F','N','R'].entries()){
          const y=18+i*23+e*82,on=s.gear===name;
          if(on){g.fillStyle=t.fill;g.fillRect(5,y-15,24,20)}
          text(g,name,17,y,{size:16,family:'plain',weight:700,color:on?t.ink:t.dim,align:'center'});
        }
      }},
      status:{hz:1,value:s=>+s.engines.some(e=>e.hot||e.lowOil),draw(g,w,h,t,s){
        const bad=s.engines.some(e=>e.hot||e.lowOil);
        text(g,bad?'CHECK ENGINE':'SYSTEM OK',4,34,{size:bad?18:21,family:'plain',weight:700,color:bad?t.low:t.value,wide:.92});
      }},
      fuel:{hz:1,value:s=>keyOf(s.flow*litres*10,s.fuel*100),draw(g,w,h,t,s){
        digits(g,fixed(s.flow*litres,1),w-52,30,{face:narrow,size:27,color:t.value,align:'right'});
        text(g,american?'GPH':'L/H',w-4,30,{size:16,family:'plain',weight:600,color:t.label,align:'right',wide:.9});
        icon(g,'fuel',20,48,18,t.dim,{width:2.2});
        const lit=ceil(s.fuel*12-.05);
        for(let i=0;i<12;i++){g.fillStyle=i<lit?s.fuel<.12?t.low:t.fill:t.faint;g.fillRect(38+i*19.6,43,16,11)}
      }}
    };
  }
};
