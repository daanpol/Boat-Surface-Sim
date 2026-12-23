// The old monochrome Garmin GPSmap on the navigator's side of the V24: two
// lines of large numerals over a track map in four greys of an LCD.
import {reading} from '../signals.js';
import {chartIn,chartKey,chartRange,nextGate,project} from '../chart.js';
import {Lcd} from './lcd.js';
import {digits,fontFace} from './type.js';
import {keyOf} from './screen.js';
import {compact,bearing,scaleBar,distance} from './format.js';
const {round}=Math;

const bold=fontFace('swiss',700,.88),W=160,H=180,map=[0,75,W,H-75];
// Land in the first grey, everything else in full ink.
const ink='#000',none='rgba(0,0,0,0)';
const plain={key:'dots',water:Array(7).fill('#fff'),land:'#a4a4a4',flat:'#fff',coast:ink,contour:none,text:ink,name:ink,halo:'#fff',route:ink,leg:ink,track:ink,fence:none,grid:'#aaa'};
const out=[0,0];
export const gpsmapMono={
  px:[320,360],hz:5,
  themes:{day:{back:'#7e8a74',look:{ground:[126,138,116],ink:[30,36,28]}},night:{back:'#4a5a34',look:{ground:[86,104,58],ink:[12,15,10]}}},
  layout:()=>({glass:[0,0,320,360]}),
  parts(L,{unit}){
    const speed=reading('speed','',unit.speed);
    let lcd;
    // One line of data: small name, large figure, stacked unit.
    const line=(y,name,str,a,b)=>{
      const q=lcd.g;
      lcd.rect(0,y+36,W,1);
      lcd.text(name,3,y+3);
      digits(q,str??'---',142,y+33,{face:bold,size:27,color:ink,align:'right'});
      lcd.text(a,146,y+6);lcd.text(b,146,y+20);
    };
    return {glass:{hz:1,opaque:true,value:(s,view)=>keyOf(speed(s)*10,chartKey(s,view,.25)),draw(g,w,h,t,s,view){
      lcd??=new Lcd(W,H,2);
      const chart=chartIn(view),q=lcd.g,range=chartRange(chart.data)*1.15,next=nextGate(chart.data,s);
      lcd.clear();
      const seen=chart.draw(q,{x:s.x,z:s.z,heading:s.heading,range,box:map,anchor:[.5,.64],style:plain,em:7,soundings:false,plain:true});
      q.save();q.beginPath();q.rect(...map);q.clip();
      for(const m of chart.data.gates){
        project(seen,m.x,m.z,out);
        const x=round(out[0]),y=round(out[1]),r=m.n===next?4:2;
        q.fillStyle='#fff';q.fillRect(x-r-1,y-r-1,2*r+3,2*r+3);
        for(let i=-r;i<=r;i++){const n=r-Math.abs(i);if(m.n===next){lcd.rect(x-n,y+i,1,1);lcd.rect(x+n,y+i,1,1)}else lcd.rect(x-n,y+i,2*n+1,1)}
        if(m.n===next)lcd.text(m.n?String(m.n):'S',x+7,y-3);
      }
      // The boat: a solid arrow with a clear edge.
      const cx=round(seen.cx),cy=round(seen.cy);
      for(const [grow,c] of [[1.6,'#fff'],[0,ink]]){q.fillStyle=c;q.beginPath();q.moveTo(cx,cy-8-grow*1.6);q.lineTo(cx+5+grow,cy+6+grow);q.lineTo(cx,cy+3+grow);q.lineTo(cx-5-grow,cy+6+grow);q.fill()}
      const bar=scaleBar(seen.scale,unit.distance,44),px=round(bar.px);
      lcd.rect(2,H-13,px+4,12,0);lcd.text(bar.label,4+px/2,H-13,{align:'center'});lcd.rect(4,H-3,px,1);lcd.rect(4,H-5,1,2);lcd.rect(3+px,H-5,1,2);
      if(s.gateRange>0){const [d,u]=distance(s.gateRange,unit.distance),str=d+u;lcd.rect(W-48,H-11,48,11,0);lcd.text(str,W-3,H-9,{align:'right'})}
      q.restore();
      lcd.rect(0,0,W,74,0);
      const [a,b]=unit.speed==='mph'?['m','h']:unit.speed==='kn'?['k','t']:['k','h'];
      line(0,'SPEED',compact(speed(s),2).replace(/(\.\d)\d$/,'$1'),a,b);line(37,'TRACK',bearing(s.cog),'°','M');
      lcd.rect(0,74,W,1);
      lcd.show(g,0,0,w,h,t.look,3);
    }}};
  }
};
