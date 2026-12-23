// The 10.25 inch touch screen of the Sea-Doo: tachometer around the speed at
// the left, page keys, chart and a black status bar. White in the sun, dark at
// night. Proportions of the maker's own picture of the page.
import {reading} from '../signals.js';
import {chartIn,chartKey,chartRange,nextGate} from '../chart.js';
import {chartStyles} from './chart-styles.js';
import {text,textWidth,digits,digitsWidth,strokeFace,fontFace} from './type.js';
import {icon} from './icons.js';
import {keyOf} from './screen.js';
import {fixed,clockText,hourOf,minuteOf,distance} from './format.js';
import {trimUnits} from './garmin.js';
const {PI,cos,sin,floor,max,min,round}=Math;

const block=strokeFace({w:.64,t:.2,r:.15,gap:.15,hook:0}),din=fontFace('din',600);
const themes={
  day:{back:'#f4f5f4',ring:'#e4e6e7',ringIn:'#eceeee',ink:'#1d1f22',soft:'#6c7176',tick:'#4b5055',wedge:'#f5d2bd',arc:'#f26a1b',line:'#d6d9da',open:'#e9ebec',seg:'#d9dbdc',segOn:'#3a3d40',
    red:'#d2232a',card:'#ffffff',cardInk:'#141618',shade:'rgba(20,30,40,.28)',bar:'#101113',barInk:'#f3f4f5',handle:'#bfc3c5',chart:chartStyles.day.seadoo,go:'#12a04b'},
  night:{back:'#0c131d',ring:'#1a2534',ringIn:'#142030',ink:'#d3dae0',soft:'#7b8794',tick:'#8d99a5',wedge:'#4a2a18',arc:'#c9591a',line:'#1f2a38',open:'#192433',seg:'#1d2836',segOn:'#b9c2ca',
    red:'#a81e24',card:'#141d29',cardInk:'#c3ccd3',shade:'rgba(0,0,0,.5)',bar:'#05070a',barInk:'#b4bcc3',handle:'#3a4655',chart:chartStyles.night.seadoo,go:'#0f7a3b'}
};
const cx=176,cy=138,top=9;
// Zero sits left of the foot, the scale runs up the right side.
const at=k=>(90-(min(9.3,max(-.2,k))-1)*26)*PI/180;
const ring=(g,r,a,b)=>{g.beginPath();g.arc(cx,cy,r,a,b,true);g.stroke()};
const card=(g,t,x,y,w,h,r=8)=>{g.fillStyle=t.shade;g.beginPath();g.roundRect(x,y+2.5,w,h,r+1);g.fill();g.fillStyle=t.card;g.beginPath();g.roundRect(x,y,w,h,r);g.fill()};

const map=[455,0,569,333];
// Dial and trim steps interlock. The foot of the dial stands between the range
// and the battery, so it has a box of its own.
const dialBoxes={dial:[62,2,272,254],foot:[118,256,120,31]};
export const seaDoo={
  px:[1024,384],hz:10,themes,
  layout:()=>({...dialBoxes,gear:[6,166,54,66],range:[20,258,96,28],fuel:[24,288,134,40],battery:[184,288,138,34],chart:map,clock:[482,342,122,34],water:[690,342,84,34]}),
  backdrop(g,L,t){
    // Page keys: chart is open.
    g.fillStyle=t.open;g.fillRect(347,0,106,83);
    g.fillStyle=t.line;for(const y of [83,166,249])g.fillRect(347,y,106,1.6);g.fillRect(346,0,1.6,333);g.fillRect(453,0,2,333);
    ['map','route','pin','gear'].forEach((name,i)=>icon(g,name,400,41.5+i*83,31,t.ink,{width:1.9}));
    g.fillStyle=t.handle;g.beginPath();g.roundRect(339,133,5,66,2.5);g.fill();
    text(g,'SPORT',14,72,{size:20,family:'din',weight:600,color:t.soft});
    // Pictogram of the trim: a hull with an arrow up and down.
    g.strokeStyle=g.fillStyle=t.ink;g.lineWidth=2;g.beginPath();g.moveTo(284,19);g.lineTo(313,19);g.lineTo(308,24);g.lineTo(290,24);g.closePath();g.fill();g.beginPath();g.moveTo(290,18);g.lineTo(297,12);g.lineTo(303,12);g.stroke();
    g.beginPath();g.moveTo(322,10);g.lineTo(326,15);g.lineTo(318,15);g.moveTo(322,25);g.lineTo(326,20);g.lineTo(318,20);g.fill();
    // Status bar.
    g.fillStyle=t.bar;g.fillRect(0,333,1024,51);
    icon(g,'signal',468,359,22,t.barInk,{width:2.6});icon(g,'volume',638,359,27,t.barInk,{width:2.2});icon(g,'waves',676,359,24,t.barInk,{width:2.2});icon(g,'grid',999,359,27,t.barInk,{width:2,fill:true});
    g.strokeStyle=t.barInk;g.lineWidth=2.2;for(const [y,x0,x1] of [[353,402,428],[365,396,422]]){g.beginPath();g.moveTo(x0,y);g.lineTo(x1,y);g.stroke()}
    for(const [x,y] of [[398,353],[426,365]]){g.beginPath();g.arc(x,y,4.4,0,7);g.stroke()}
    g.beginPath();g.arc(806,359,14.5,0,7);g.stroke();text(g,'iDF',806,364,{size:13,family:'din',weight:700,color:t.barInk,align:'center',slant:.15});
  },
  parts(L,{unit,profile}){
    const speed=reading('speed','',unit.speed),[,,mw,mh]=map;
    const dial=([x,y])=>({hz:10,value:s=>keyOf(s.port.rpm/25,speed(s),trimUnits(s.trim)*.7,s.check?s.sweep*200:-1),draw(g,w,h,t,s){g.translate(-x,-y);face(g,t,s)}});
    const face=(g,t,s)=>{
        const k=s.check?s.sweep*top:s.port.rpm/1000;
        // Two pale rings, the filled sector and its bright rim.
        g.strokeStyle=t.ringIn;g.lineWidth=40;ring(g,104,at(-.2),at(9.3));g.strokeStyle=t.ring;g.lineWidth=7;ring(g,130,at(-.2),at(9.3));
        g.beginPath();g.arc(cx,cy,126,at(0),at(k),true);g.arc(cx,cy,70,at(k),at(0),false);g.closePath();g.fillStyle=t.wedge;g.fill();
        g.strokeStyle=k*1000>profile.max?t.red:t.arc;g.lineWidth=9;ring(g,125,at(0),at(k));
        for(let i=0;i<=top*2;i++){
          const a=at(i/2),major=i%2===0;
          g.strokeStyle=t.tick;g.lineWidth=major?2.6:1.8;g.beginPath();g.moveTo(cx+(major?99:103)*cos(a),cy+(major?99:103)*sin(a));g.lineTo(cx+110*cos(a),cy+110*sin(a));g.stroke();
          if(major)digits(g,String(i/2),cx+84*cos(a),cy+84*sin(a)+7,{face:din,size:14,color:t.tick,align:'center'});
        }
        text(g,'rpm X1000',cx,cy+145,{size:11,family:'din',weight:600,color:t.soft,align:'center'});
        const figure=fixed(speed(s)),three=figure.length>2;
        digits(g,figure,cx-(three?30:20),cy+(three?38:44),{face:block,size:three?62:75,color:t.ink,align:'center'});
        text(g,unit.speed,cx-6,cy+64,{size:18,family:'din',weight:500,color:t.soft,align:'center'});
        // Eight trim steps that follow the curve of the dial.
        const lit=7-round(trimUnits(s.trim)*.7);
        for(let i=0;i<8;i++){
          const y=30+i*27,edge=v=>cx+Math.sqrt(152*152-(v-cy)**2)-6;
          g.fillStyle=i===lit?t.segOn:t.seg;g.beginPath();g.moveTo(edge(y),y);g.lineTo(331,y);g.lineTo(331,y+19);g.lineTo(edge(y+19),y+19);g.closePath();g.fill();
        }
    };
    return {
      dial:dial(L.dial),foot:dial(L.foot),
      gear:{hz:5,value:s=>'RNF'.indexOf(s.gear),draw(g,w,h,t,s){text(g,s.gear,w/2,60,{size:78,family:'din',weight:700,color:t.ink,align:'center'})}},
      range:{hz:1,value:s=>round(min(99,s.endurance)*10),draw(g,w,h,t,s){
        const v=fixed(min(99,s.endurance),1);
        digits(g,v,w/2+16,22,{face:din,size:18,color:t.ink,align:'right'});text(g,'h',w/2+20,22,{size:17,family:'din',weight:500,color:t.soft});
      }},
      fuel:{hz:1,value:s=>round(s.fuel*60),draw(g,w,h,t,s){
        icon(g,'fuel',12,18,25,t.ink,{width:2});
        const lit=Math.ceil(s.fuel*10-.05);
        g.fillStyle=t.red;g.fillRect(30,5,2.4,28);
        for(let i=0;i<10;i++){g.fillStyle=i<lit?i<2&&lit<3?t.red:t.ink:t.seg;g.fillRect(34+i*9.4,5,7.4,23)}
        g.fillStyle=t.ink;g.fillRect(129,5,2,28);g.fillRect(80,30,2,4);
      }},
      battery:{hz:1,value:s=>round(s.volts*10),draw(g,w,h,t,s){
        g.strokeStyle=t.ink;g.lineWidth=2.2;g.strokeRect(5,10,27,17);g.fillStyle=t.ink;g.fillRect(9,6,6,4);g.fillRect(22,6,6,4);g.fillRect(9,17.4,6,2.2);g.fillRect(22,17.4,6,2.2);g.fillRect(23.9,15.5,2.2,6);
        const v=fixed(s.volts,1),wide=digitsWidth(g,v,din,18);
        digits(g,v,40,28,{face:din,size:18,color:t.ink});text(g,'V',42+wide,20,{size:15,family:'din',weight:600,color:t.ink});
      }},
      chart:{hz:10,opaque:true,value:(s,view)=>keyOf(chartKey(s,view,2),floor(s.raceTime),s.racing),draw(g,w,h,t,s,view){
        const chart=chartIn(view),next=nextGate(chart.data,s);
        chart.draw(g,{x:s.x,z:s.z,heading:s.heading,cog:s.cog,knots:s.knots,range:chartRange(chart.data)*.62,box:[0,0,mw,mh],anchor:[.5,.62],style:t.chart,next,em:12,unit:unit.depth});
        for(const [name,x,y] of [['map',454,13],['plus',510,13],['minus',510,67]]){card(g,t,x,y,47,46);icon(g,name,x+23.5,y+23,27,t.cardInk,{width:2.2})}
        g.fillStyle=t.shade;g.beginPath();g.arc(533,h-34,25,0,7);g.fill();g.fillStyle=t.card;g.beginPath();g.arc(533,h-36,24,0,7);g.fill();icon(g,'target',533,h-36,27,t.cardInk,{width:2.2});
        g.fillStyle=t.shade;g.beginPath();g.arc(36,h-33,25,0,7);g.fill();g.fillStyle=t.card;g.beginPath();g.arc(36,h-35,24,0,7);g.fill();icon(g,'users',36,h-35,26,t.cardInk,{width:2});
        g.fillStyle=t.go;g.beginPath();g.arc(54,h-51,5,0,7);g.fill();
        if(next>=0){
          // Route card: way to the next mark, seen from the bow.
          card(g,t,12,12,176,70,9);
          g.save();g.translate(44,47);g.rotate((s.gateBearing-s.heading)*PI/180);g.beginPath();g.moveTo(0,-20);g.lineTo(15,17);g.lineTo(0,9);g.lineTo(-15,17);g.closePath();g.fillStyle=t.cardInk;g.fill();g.restore();
          const [d,u]=distance(s.gateRange,unit.distance);
          digits(g,d,74,44,{face:din,size:23,color:t.cardInk});text(g,u,80+digitsWidth(g,d,din,23),44,{size:20,family:'din',weight:600,color:t.soft});
          text(g,next?'Gate '+next:'Start / finish',74,68,{size:16,family:'din',weight:600,color:t.soft});
        }
        const label=s.racing?'LAP '+s.lap+'/'+s.laps+'   '+floor(s.raceTime/60)+':'+String(floor(s.raceTime)%60).padStart(2,'0'):'RECORD RIDE',lw=textWidth(g,label,{size:20,family:'din',weight:700,wide:.92});
        card(g,t,w/2-lw/2-24,h-56,lw+58,42,7);
        g.fillStyle=s.racing?t.red:t.cardInk;g.beginPath();g.arc(w/2-lw/2-4,h-35,6,0,7);g.fill();
        text(g,label,w/2-lw/2+14,h-28,{size:20,family:'din',weight:700,color:t.cardInk,wide:.92});
      }},
      clock:{hz:1,value:minuteOf,draw(g,w,h,t,s){
        const [v,half]=clockText(hourOf(s)),wide=digitsWidth(g,v,din,20);
        digits(g,v,4,27,{face:din,size:20,color:t.barInk});text(g,half,10+wide,27,{size:17,family:'din',weight:500,color:t.barInk});
      }},
      water:{hz:1,value:()=>1,draw(g,w,h,t){digits(g,'26',6,27,{face:din,size:20,color:t.barInk});text(g,'°C',38,19,{size:14,family:'din',weight:600,color:t.barInk})}}
    };
  }
};
