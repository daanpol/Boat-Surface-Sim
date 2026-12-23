// Simrad NSS evo3: chart with an orange frame around the active panel, slate
// tabs at the corners and the instrument bar at the right.
import {reading} from '../signals.js';
import {chartIn,chartKey,chartRange,nextGate} from '../chart.js';
import {chartStyles} from './chart-styles.js';
import {text,digits,fontFace} from './type.js';
import {icon} from './icons.js';
import {quant,missing} from './screen.js';
import {fixed,compact,bearing,clockText,hourOf,scaleBar,wrap360} from './format.js';
const {PI,floor,round}=Math;

const figure=fontFace('plain',700,.84);
const themes={
  day:{back:'#1b1f23',top:'#23282d',tab:'#4b5c6d',side:'#36424e',panel:'#22262b',line:'#4a5259',label:'#ccd3d9',value:'#ffffff',frame:'#ee9a2e',tag:'#c9cfd4',tagInk:'#15181b',chart:chartStyles.day.simrad,ink:'#15191d',halo:'rgba(255,255,255,.8)',disc:'#3f4b57'},
  night:{back:'#040506',top:'#08090b',tab:'#18212a',side:'#10171d',panel:'#07090b',line:'#1b2126',label:'#6a737b',value:'#a8b0b6',frame:'#9a5f16',tag:'#4a5157',tagInk:'#040506',chart:chartStyles.night.simrad,ink:'#aab4bc',halo:'rgba(4,8,12,.75)',disc:'#1a2229'}
};
const top=30,left=34,right=896,rows=7,tall=(640-top)/rows;
const cell=i=>[right+2,round(top+i*tall)+24,1024-right-2,round(tall)-26];
const view0=[left+3,top+3,right-left-6,640-top-6];
export const simrad={
  px:[1024,640],hz:10,themes,
  layout:()=>({...Object.fromEntries(['sog','depth','cog','dtw','rpm','fuel','volts'].map((name,i)=>[name,cell(i)])),chart:view0,time:[440,2,200,26],tag:[300,4,110,22]}),
  backdrop(g,L,t,{unit,count}){
    g.fillStyle=t.top;g.fillRect(0,0,1024,top);
    g.fillStyle=t.tab;
    g.beginPath();g.moveTo(0,0);g.lineTo(84,0);g.lineTo(64,top);g.lineTo(0,top);g.fill();
    g.beginPath();g.moveTo(1024,0);g.lineTo(930,0);g.lineTo(950,top);g.lineTo(1024,top);g.fill();
    for(let i=0;i<9;i++){g.fillStyle=t.value;g.fillRect(24+(i%3)*8,6+floor(i/3)*7,4.6,4.6)}
    icon(g,'menu',986,15,24,t.value,{width:2.4});icon(g,'wheel',112,15,21,t.label,{width:2});icon(g,'signal',900,14,19,t.label,{width:2.6});
    // Folded pilot panel at the left.
    g.fillStyle=t.side;g.fillRect(0,top,left,640-top);
    g.save();g.translate(23,470);g.rotate(-PI/2);text(g,'AUTOPILOT',0,0,{size:16,family:'plain',weight:600,color:t.label,wide:.92});g.restore();
    icon(g,'wheel',17,350,20,t.label,{width:2});
    g.strokeStyle=t.frame;g.lineWidth=3;g.strokeRect(left+1.5,top+1.5,right-left-3,640-top-3);
    g.fillStyle=t.panel;g.fillRect(right,top,1024-right,640-top);
    const names=[['SOG',unit.speed==='kn'?'kn':unit.speed],['DEPTH',unit.depth],['COG','°M'],['DTW',unit.distance],[count>1?'RPM P':'RPM',''],['FUEL',unit.volume],['VSUPPLY','V']];
    names.forEach(([name,u],i)=>{
      const y=round(top+i*tall);
      if(i){g.fillStyle=t.line;g.fillRect(right+6,y,1024-right-12,1.6)}
      text(g,name,right+9,y+20,{size:17,family:'plain',weight:600,color:t.label,wide:.86});text(g,u,1016,y+20,{size:16,family:'plain',weight:600,color:t.label,align:'right',wide:.86});
    });
  },
  parts(L,{unit}){
    const speed=reading('speed','',unit.speed),american=unit.volume==='gal';
    const number=(hz,value,show)=>({hz,value,draw(g,w,h,t,s){digits(g,show(value(s))??'---',w-10,h-11,{face:figure,size:37,color:t.value,align:'right'})}});
    return {
      sog:number(5,s=>round(speed(s)*10),v=>compact(v/10,2).replace(/(\.\d)\d$/,'$1')),
      depth:number(2,s=>quant(s.depth,unit.depth==='ft'?32.8084:10),v=>v===missing?null:fixed(v/10,1)),
      cog:number(5,s=>wrap360(s.cog),bearing),
      dtw:number(2,s=>quant(s.gateRange>0?s.gateRange:NaN),v=>v===missing?null:compact(v/1852*unit.miles,2)),
      rpm:number(5,s=>round(s.port.rpm/10)*10,String),
      fuel:number(1,s=>round(s.litres*unit.litre*10),v=>compact(v/10,2)),
      volts:number(1,s=>round(s.volts*10),v=>fixed(v/10,1)),
      time:{hz:1,value:s=>floor(hourOf(s)*3600),draw(g,w,h,t,s){
        const n=floor(hourOf(s)*3600),[str,half]=clockText(hourOf(s),!american);
        text(g,str+':'+String(n%60).padStart(2,'0')+' '+half.toLowerCase(),w/2,19,{size:17,family:'plain',weight:600,color:t.label,align:'center',wide:.9});
      }},
      tag:{hz:2,value:s=>wrap360(s.heading),draw(g,w,h,t,s){
        g.fillStyle=t.tag;g.beginPath();g.roundRect(0,0,w,h,3);g.fill();
        text(g,'S   '+bearing(s.heading)+'°M',w/2,17,{size:16,family:'plain',weight:700,color:t.tagInk,align:'center',wide:.9});
      }},
      chart:{hz:10,opaque:true,value:chartKey,draw(g,w,h,t,s,view){
        const chart=chartIn(view),range=chartRange(chart.data);
        const seen=chart.draw(g,{x:s.x,z:s.z,heading:s.heading,cog:s.cog,knots:s.knots,range,box:[0,0,w,h],anchor:[.5,.68],style:t.chart,next:nextGate(chart.data,s),em:15,unit:unit.depth});
        // Compass button, zoom tab and scale.
        g.fillStyle='rgba(0,0,0,.3)';g.beginPath();g.arc(w-40,43,27,0,7);g.fill();g.fillStyle=t.disc;g.beginPath();g.arc(w-40,40,25,0,7);g.fill();
        g.save();g.translate(w-40,40);g.rotate(-s.heading*PI/180);
        for(const [k,c] of [[-1,'#e8542e'],[1,'#f1f3f4']]){g.beginPath();g.moveTo(0,17*k);g.lineTo(7,0);g.lineTo(-7,0);g.closePath();g.fillStyle=c;g.fill()}
        g.restore();
        g.fillStyle=t.tab;g.beginPath();g.moveTo(w/2-110,h);g.lineTo(w/2-90,h-42);g.lineTo(w/2+90,h-42);g.lineTo(w/2+110,h);g.fill();
        icon(g,'minus',w/2-45,h-21,28,t.value,{width:2.8});icon(g,'plus',w/2+45,h-21,28,t.value,{width:2.8});
        const bar=scaleBar(seen.scale,unit.distance,150),x=w-24-bar.px,y=h-20;
        g.lineWidth=6;g.strokeStyle=t.halo;g.beginPath();g.moveTo(x,y);g.lineTo(x+bar.px,y);g.stroke();
        g.lineWidth=2.4;g.strokeStyle=t.ink;g.beginPath();g.moveTo(x,y-7);g.lineTo(x,y);g.lineTo(x+bar.px,y);g.lineTo(x+bar.px,y-7);g.stroke();
        g.font='600 17px "Segoe UI",Arial,sans-serif';g.textAlign='center';g.textBaseline='alphabetic';g.lineWidth=5;g.strokeStyle=t.halo;g.strokeText(bar.label,x+bar.px/2,y-8);g.fillStyle=t.ink;g.fillText(bar.label,x+bar.px/2,y-8);
      }}
    };
  }
};
