// Small single purpose displays: the Livorsi position indicator of the
// Cigarette, the starting watch on the wheel of the hydroplane and the Fusion
// stereo remote.
import {text,digits,strokeFace,segments} from './type.js';
import {Lcd} from './lcd.js';
import {canvasOf,keyOf} from './screen.js';
import {countdown,lapText} from './format.js';
import {trimUnits} from './garmin.js';
const {floor,max,round,tan}=Math;

// ---- Livorsi LED position indicator ----------------------------------------
// The printed face behind the window, 62 by 90 mm.
const mm=v=>v*256/62,column=[6.5,22.5,39.5,55.5].map(mm),row=i=>mm(10+(16-i)*3.73),led=mm(2.9),warning=mm(77);
const block=strokeFace({w:.8,t:.2,r:.22,gap:.15,hook:.3,wide:1.3});
const caps=(g,str,x,y,size,color)=>text(g,str,x,y,{size,family:'din',weight:700,color,align:'center',wide:1.42,spacing:.3});
// A lit diode with its light on the face around it, painted once per colour.
const glows=new Map();
function glow(colour){
  if(!glows.has(colour)){
    const [c,g]=canvasOf(72,72),f=g.createRadialGradient(36,36,2,36,36,35);
    f.addColorStop(0,colour);f.addColorStop(.22,colour+'c0');f.addColorStop(.5,colour+'48');f.addColorStop(1,colour+'00');
    g.fillStyle=f;g.fillRect(0,0,72,72);glows.set(colour,c);
  }
  return glows.get(colour);
}
const square=(g,x,y,c)=>{g.fillStyle=c;g.beginPath();g.roundRect(round(x-led/2),round(y-led/2),round(led),round(led),1.6);g.fill()};
function light(g,x,y,colour,core){g.drawImage(glow(colour),x-36,y-36);square(g,x,y,colour);g.fillStyle=core;g.beginPath();g.roundRect(x-led/2+1.5,y-led/2+1.5,led-3,led-3,3);g.fill()}
const groups={drives:[0,28,126,300],tabs:[128,28,128,300]};
function leds(i,[left,top],read){
  return {hz:5,value:s=>s.check?-1:keyOf(...read(s).map(v=>round(16*v))),draw(g,w,h,t,s){
    g.translate(-left,-top);
    for(const [k,v] of read(s).entries()){
      const x=column[2*i+k],one=round(16*v);
      for(let n=0;n<17;n++)if(s.check||n===one)light(g,x,row(n),n===8?t.green:t.blue,t.core);
      if(s.check)light(g,x,warning,t.red,t.core);
    }
  }};
}
export const livorsiTrim={
  px:[256,372],hz:5,
  themes:{day:{back:'#0a0b0c',ink:'#eef1f3',off:'#b9bda4',blue:'#4a50ff',green:'#19e03a',red:'#ff2a20',core:'#f4f6ff',sensor:'#1d1f22',rim:'#3b3f44'},
    night:{back:'#030304',ink:'#5b6064',off:'#26281f',blue:'#3338d8',green:'#12a82a',red:'#c01c14',core:'#c9ccf6',sensor:'#0a0b0c',rim:'#1b1d20'}},
  layout:()=>groups,
  backdrop(g,L,t){
    for(const [i,name] of ['DRIVES','TABS'].entries()){
      const [a,b]=column.slice(2*i),mid=(a+b)/2;
      caps(g,name,mid,mm(5)+5.4,15,t.ink);
      for(let n=0;n<17;n++){
        for(const x of [a,b])square(g,x,row(n),t.off);
        const y=round(row(n));
        g.fillStyle=t.ink;
        if(n%2)g.fillRect(round(a+mm(2.3)),y-1,round(b-a-mm(4.6)),1.6);
        else{
          for(const x of [a+mm(2.3),b-mm(4.6)])g.fillRect(round(x),y-1.4,round(mm(2.3)),2.8);
          digits(g,String(n/2),mid,y+5.6,{face:block,size:11.2,color:t.ink,align:'center'});
        }
      }
      for(const x of [a,b])square(g,x,warning,t.off);
      g.beginPath();g.arc(mid,warning,mm(1.7),0,7);g.fillStyle=t.sensor;g.fill();g.strokeStyle=t.rim;g.lineWidth=1.6;g.stroke();
      caps(g,'WARNING',mid,mm(83.3),9.2,t.ink);
    }
    // Travel of drives and tabs between the groups.
    text(g,'UP',128,row(16)+4,{size:11,family:'din',weight:700,color:t.ink,align:'center',wide:1.25});text(g,'DN',128,row(0)+4,{size:11,family:'din',weight:700,color:t.ink,align:'center',wide:1.25});
    g.fillStyle=t.ink;g.fillRect(127,row(15)-2,2.4,row(1)-row(15)+4);
    // Slanted word mark with the long foot of the L.
    text(g,'LIVORSI',131,mm(88),{size:16,family:'din',weight:700,color:t.ink,align:'center',wide:1.18,slant:.32});
    g.beginPath();g.moveTo(88,mm(88)+1.4);g.lineTo(163,mm(88)+1.4);g.lineTo(162,mm(88)+3.4);g.lineTo(86,mm(88)+3.4);g.closePath();g.fillStyle=t.ink;g.fill();
  },
  parts:()=>({drives:leds(0,groups.drives,s=>[s.port,s.starboard].map(e=>trimUnits(e.trim)/10)),
    // No boat of the fleet moves its tabs: they rest just above the stop.
    tabs:leds(1,groups.tabs,()=>[.125,.125])})
};

// ---- starting watch ---------------------------------------------------------
// Outlines of the seven segments in a box of w by h with bars t thick.
export function segmentShapes(w,h,t,gap=1.6){
  const m=h/2,s=t/2;
  return {
    a:[[gap,0],[w-gap,0],[w-t-gap,t],[t+gap,t]],d:[[t+gap,h-t],[w-t-gap,h-t],[w-gap,h],[gap,h]],
    g:[[s+gap,m],[t+gap,m-s],[w-t-gap,m-s],[w-s-gap,m],[w-t-gap,m+s],[t+gap,m+s]],
    f:[[0,gap],[t,t+gap],[t,m-s-gap],[s,m-gap],[0,m-gap-s*.4]],e:[[0,m+gap+s*.4],[s,m+gap],[t,m+s+gap],[t,h-t-gap],[0,h-gap]],
    b:[[w,gap],[w,m-gap-s*.4],[w-s,m-gap],[w-t,m-s-gap],[w-t,t+gap]],c:[[w-s,m+gap],[w,m+gap+s*.4],[w,h-gap],[w-t,h-t-gap],[w-t,m+s+gap]]
  };
}
const dw=47,dh=99,shapes=segmentShapes(dw,dh,13.5),places=[4,60,134,190],lean=.105;
function segment(g,x,y,names){
  for(const n of names){g.beginPath();for(const [i,[a,b]] of shapes[n].entries()){const px=x+a+(dh-b)*tan(lean),py=y+b;i?g.lineTo(px,py):g.moveTo(px,py)}g.closePath();g.fill()}
}
const colon=(g,y)=>{for(const v of [.35,.66]){g.beginPath();g.arc(122+(1-v)*dh*tan(lean),y+v*dh,4.6,0,7);g.fill()}};
export const stopwatch={
  px:[256,128],hz:5,
  themes:{day:{back:'#8f9a8a',ink:'#0d100d',ghost:'rgba(20,28,18,.055)',shade:'rgba(20,28,18,.2)'},night:{back:'#3d5048',ink:'#060807',ghost:'rgba(0,0,0,.09)',shade:'rgba(0,0,0,.22)'}},
  layout:()=>({time:[0,20,256,108]}),
  backdrop(g,L,t){
    g.fillStyle=t.ghost;for(const x of places)segment(g,x,23,'abcdefg');
    // Fixed signs: the programme, count down then up, sound on.
    text(g,'5,4,1,0',14,16,{size:15,family:'swiss',weight:700,color:t.ink,wide:.86,spacing:.8});
    g.fillStyle=t.ink;
    const arrow=(x,d)=>{g.fillRect(x-.9,5,1.8,10);g.beginPath();g.moveTo(x-4,d>0?11:9);g.lineTo(x+4,d>0?11:9);g.lineTo(x,d>0?17:3);g.fill()};
    arrow(190,1);g.fillRect(197,9.2,9,1.8);g.fillRect(200.6,5.6,1.8,9);arrow(213,-1);
    g.beginPath();g.moveTo(222,15);g.lineTo(238,15);g.quadraticCurveTo(235,12,235,8.5);g.arc(230,8,5,0,Math.PI,true);g.quadraticCurveTo(225,12,222,15);g.fill();g.beginPath();g.arc(230,16.6,2,0,7);g.fill();
  },
  parts(){
    const show=s=>countdown(s.since,s.racing?s.raceTime:0);
    return {time:{hz:5,value:s=>s.racing&&s.raceTime>0?floor(s.raceTime):-1-floor(max(0,300-s.since)),draw(g,w,h,t,s){
      const [m,sec]=show(s).split(':'),four=(m.length>1?m.slice(-2):' '+m)+sec;
      // The ink floats above the reflector: its shadow falls down and right.
      for(const [dx,dy,c] of [[2.6,3.2,t.shade],[0,0,t.ink]]){
        g.fillStyle=c;
        [...four].forEach((ch,i)=>segment(g,places[i]+dx,3+dy,segments[ch]));
        g.save();g.translate(dx,dy);colon(g,3);g.restore();
      }
    }}};
  }
};

// ---- stereo remote ------------------------------------------------------------
// Invented songs, so that nobody's work is shown.
const songs=[['SLACK TIDE','MARLA BAY','NIGHT HARBOUR',248],['OVERRUN','THE DRY DOCKS','TUNNEL VISION',195],['SEVEN MILES','CORAL AND CHROME','LIVE AT THE PIER',222],['GLASS OFF','LEE SHORE','BLUEWATER',264]];
const total=songs.reduce((a,s)=>a+s[3],0);
export const fusion={
  px:[320,160],hz:2,
  themes:{day:{back:'#c3d5e8',look:{ground:[196,214,234],ink:[22,34,74]}},night:{back:'#40597a',look:{ground:[72,98,134],ink:[6,10,24]}}},
  layout:()=>({glass:[0,0,320,160]}),
  parts(){
    let lcd;
    return {glass:{hz:1,opaque:true,value:s=>floor(s.time),draw(g,w,h,t,s){
      lcd??=new Lcd(160,80,2);
      let at=(floor(s.time)+71)%total,i=0;
      while(at>=songs[i][3])at-=songs[i++][3];
      const [title,artist,album,length]=songs[i],q=lcd.g;
      lcd.clear();
      // Source tab, dithered as on the unit.
      for(let y=0;y<12;y++)for(let x=46+max(0,y-7);x<114-max(0,y-7);x++)if(y<2||x<62||x>97?(x+y)%2:1)lcd.rect(x,y,1,1);
      const n=lcd.text('BT',80,3,{align:'center',ink:0,sx:2});
      lcd.text('VOL 14',3,2);
      q.fillStyle='#000';q.beginPath();q.moveTo(148,1);q.lineTo(156,5.5);q.lineTo(148,10);q.fill();
      lcd.text(title,5,19,{sx:2});lcd.text(artist,5,33);lcd.text(album,5,46);
      lcd.rect(5,59,150,1);lcd.rect(5,65,150,1);lcd.rect(5,59,1,7);lcd.rect(154,59,1,7);lcd.rect(6,60,round(148*at/length),5);
      lcd.text(lapText(at,0),5,70);lcd.text(lapText(length,0),155,70,{align:'right'});
      lcd.show(g,0,0,w,h,t.look);
      return n;
    }}};
  }
};
