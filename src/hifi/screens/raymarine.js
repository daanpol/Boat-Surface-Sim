// Raymarine on the Aster: two glass displays with the LightHouse II software
// (chart and fish finder) and the pilot head beside the wheel.
import {reading} from '../signals.js';
import {chartIn,chartKey,chartRange,nextGate} from '../chart.js';
import {chartStyles} from './chart-styles.js';
import {text,digits,digitsWidth,fontFace} from './type.js';
import {icon} from './icons.js';
import {canvasOf,quant,missing} from './screen.js';
import {fixed,bearing,hourOf,scaleBar,wrap360} from './format.js';
const {abs,exp,floor,max,min,round,sin,PI}=Math;

const bold=fontFace('swiss',700,.92);
const themes={
  day:{back:'#101316',top:'#4c4e51',foot:'#242527',strip:'#3a3c3f',key:'#26415f',keyFoot:'#12233a',rule:'#8b8e92',label:'#c4c8cc',value:'#ffffff',chart:chartStyles.day.raymarine,
    panel:'rgba(214,219,230,.82)',panelLabel:'#4b5057',panelValue:'#0d0f12',outline:'#05070a',scale:'#ffffff',gain:1,ink:'#101317',halo:'rgba(255,255,255,.7)'},
  night:{back:'#030405',top:'#17191b',foot:'#0b0c0d',strip:'#131517',key:'#0e1a27',keyFoot:'#070e17',rule:'#3a3d40',label:'#6b7075',value:'#a9afb4',chart:chartStyles.night.raymarine,
    panel:'rgba(20,24,30,.82)',panelLabel:'#6b7075',panelValue:'#a9afb4',outline:'#000000',scale:'#a9afb4',gain:.5,ink:'#aab4bc',halo:'rgba(4,8,12,.7)'}
};
const shade=(g,y,h,a,b)=>{const f=g.createLinearGradient(0,y,0,y+h);f.addColorStop(0,a);f.addColorStop(1,b);return f};

// ---- data bar -------------------------------------------------------------
const bar=44,strip=19,left=116,right=908;
const fieldBox=i=>[left+i*(right-left)/5+2,1,(right-left)/5-4,bar-2];
function dataBar(g,t,names,notes){
  g.fillStyle=shade(g,0,bar,t.top,t.foot);g.fillRect(0,0,1024,bar);
  g.fillStyle=shade(g,0,bar,t.key,t.keyFoot);g.fillRect(0,0,left,bar);g.fillRect(right,0,1024-right,bar);
  g.fillStyle=t.rule;for(let i=0;i<=5;i++)g.fillRect(round(left+i*(right-left)/5)-1,0,1.6,bar);
  icon(g,'home',31,21,20,t.value,{width:2.6,fill:true});text(g,'Home',47,29,{size:19,family:'swiss',weight:700,color:t.value,wide:.95});
  icon(g,'menu',934,22,18,t.value,{width:2.6});text(g,'Menu',949,29,{size:19,family:'swiss',weight:700,color:t.value,wide:.95});
  names.forEach((name,i)=>text(g,name,fieldBox(i)[0]+3,13,{size:12,family:'swiss',weight:700,color:t.label,wide:.95}));
  g.fillStyle=t.strip;g.fillRect(0,bar,1024,strip);g.fillStyle=t.outline;g.fillRect(0,bar,1024,1.2);
  for(const [x,str,align] of notes)text(g,str,x,bar+14,{size:13,family:'swiss',weight:700,color:t.value,align,wide:.95});
}
// Whole part large, decimals two sizes smaller, unit at the foot.
function split(g,str,x,y,size,color,align='center',unit='',unitSize=12){
  const [whole,part]=(str??'---').split('.'),small=size*.7;
  const a=digitsWidth(g,whole,bold,size),b=part===undefined?0:digitsWidth(g,'.'+part,bold,small),at=align==='center'?x-(a+b)/2:align==='right'?x-a-b:x;
  digits(g,whole,at,y,{face:bold,size,color});
  if(part!==undefined)digits(g,'.'+part,at+a,y,{face:bold,size:small,color});
  if(unit)text(g,unit,at+a+b+5,y,{size:unitSize,family:'swiss',weight:700,color});
}
const field=(hz,read,show)=>({hz,value:read,draw(g,w,h,t,s){const [str,unit]=show(read(s));split(g,str,w/2-(unit?8:0),34,20,t.value,'center',unit)}});
function fields({unit}){
  const speed=reading('speed','',unit.speed);
  return {
    time:{hz:1,value:s=>floor(hourOf(s)*3600),draw(g,w,h,t,s){
      const n=floor(hourOf(s)*3600)%86400,two=v=>String(v).padStart(2,'0');
      digits(g,two(floor(n/3600))+':'+two(floor(n/60)%60)+':'+two(n%60),w/2,34,{face:bold,size:19,color:t.value,align:'center'});
    }},
    sog:field(5,s=>round(speed(s)*10),v=>[fixed(v/10,1),unit.speed]),
    heading:field(5,s=>wrap360(s.heading),v=>[bearing(v)+'°','M']),
    depth:field(2,s=>quant(s.depth,10),v=>[v===missing?'--.-':fixed(v/10,1),'m']),
    next:field(2,s=>quant(s.gateRange>0?s.gateRange:NaN),v=>v===missing?['---','nm']:v<1852?[fixed(v/1852,3),'nm']:[fixed(v/1852,2),'nm'])
  };
}
const names=['time','sog','heading','depth','next'],captions=['Time','SOG','Heading','Depth','DTW'];
const fieldBoxes=()=>Object.fromEntries(names.map((name,i)=>{const [x,y,w,h]=fieldBox(i);return [name,[x,y+13,w,h-13]]}));
const lifted=parts=>Object.fromEntries(Object.entries(parts).map(([name,p])=>[name,{...p,draw(g,...rest){g.translate(0,-13);p.draw(g,...rest)}}]));

// ---- chart ----------------------------------------------------------------
export const raymarineChart={
  px:[1024,640],hz:10,themes,
  layout:()=>({...fieldBoxes(),chart:[0,bar+strip,1024,640-bar-strip]}),
  backdrop(g,L,t){dataBar(g,t,captions,[[8,'CRUISING','left'],[330,'HEAD-UP','center'],[560,'RELATIVE MOTION','center'],[790,'CHART 1','center'],[1016,'NAV','right']])},
  parts(L,boat){
    const {unit}=boat,[,,w,h]=L.chart,overview=overviewPart();
    return {...lifted(fields(boat)),chart:{hz:10,opaque:true,value:chartKey,draw(g,W,H,t,s,view){
      const chart=chartIn(view),range=chartRange(chart.data),next=nextGate(chart.data,s);
      const own={x:s.x,z:s.z,heading:s.heading,cog:s.cog,knots:s.knots,style:t.chart,next,unit:unit.depth,ringUnit:unit.distance};
      const seen=chart.draw(g,{...own,range,box:[0,0,w,h],anchor:[.5,.68],em:15});
      // Range bar of the window, black on white at the upper left.
      const b=scaleBar(seen.scale,unit.distance,190);
      g.fillStyle=t.halo;g.fillRect(12,12,b.px+14,32);
      g.fillStyle=t.ink;g.fillRect(19,34,b.px,4);g.fillRect(19,28,2.5,10);g.fillRect(16.5+b.px,28,2.5,10);
      text(g,b.label,19+b.px/2,29,{size:15,family:'swiss',weight:700,color:t.ink,align:'center'});
      overview(g,chart,own,t,h,s,view.now??0);
      northMark(g,w-44,46,s.heading,t);
    }}};
  }
};
// The whole course north up in the lower left corner. Land and lines change
// slowly: they are kept as a picture for two seconds, only the boat moves.
const inset=[228,158];
function overviewPart(){
  let canvas,q,until=-1,look,data;
  return (g,chart,own,t,h,s,now)=>{
    const [w,tall]=inset,x=10,y=h-tall-10,{gates}=chart.data;
    if(!gates.length)return;
    const xs=gates.map(m=>m.x),zs=gates.map(m=>m.z),cx=(max(...xs)+min(...xs))/2,cz=(max(...zs)+min(...zs))/2;
    const scale=min((w-34)/(max(...xs)-min(...xs)),(tall-30)/(max(...zs)-min(...zs)));
    if(!canvas)[canvas,q]=canvasOf(w,tall);
    if(!(now<until)||look!==t||data!==chart.data){
      until=now+2;look=t;data=chart.data;
      chart.draw(q,{...own,x:cx,z:cz,heading:0,rotate:false,range:tall/2/scale,box:[0,0,w,tall],anchor:[.5,.5],em:8,soundings:false,plain:true});
    }
    g.fillStyle=t.outline;g.fillRect(x-3,y-3,w+6,tall+6);g.fillStyle=t.scale;g.fillRect(x-1.5,y-1.5,w+3,tall+3);
    g.drawImage(canvas,x,y);
    g.save();g.translate(x+w/2+(s.x-cx)*scale,y+tall/2+(s.z-cz)*scale);g.rotate(s.heading*PI/180);
    g.beginPath();g.moveTo(0,-10);g.lineTo(6,7);g.lineTo(0,4);g.lineTo(-6,7);g.closePath();
    g.fillStyle=t.chart.ship;g.strokeStyle=t.halo;g.lineWidth=2.5;g.stroke();g.fill();g.restore();
  };
}
function northMark(g,x,y,heading,t){
  g.save();g.translate(x,y);
  g.fillStyle=t.halo;g.beginPath();g.arc(0,0,25,0,7);g.fill();g.strokeStyle=t.ink;g.lineWidth=2;g.stroke();
  g.rotate(-heading*PI/180);
  g.beginPath();g.moveTo(0,-19);g.lineTo(7,4);g.lineTo(-7,4);g.closePath();g.fillStyle='#c8202a';g.fill();
  g.beginPath();g.moveTo(0,19);g.lineTo(7,4);g.lineTo(-7,4);g.closePath();g.fillStyle=t.ink;g.fill();
  g.restore();
}

// ---- fish finder ----------------------------------------------------------
const depths=[4,8,12,16,20,28,40,60,80,120,200];
// Full scale that puts the bottom at about two thirds, with some slack so that
// it does not hunt between two scales.
export function sonarRange(depth,range=0){
  if(!Number.isFinite(depth))return range||60;
  if(range&&depth<range*.86&&depth>range*.3)return range;
  return depths.find(r=>r>depth*1.45)??depths.at(-1);
}
// Echo colours: navy for silence, then blue, cyan, green, yellow, red, maroon.
export function echoColours(gain=1){
  const stops=[[0,0,0,126],[.10,0,0,150],[.2,0,60,235],[.34,0,190,255],[.48,90,255,150],[.62,250,250,20],[.76,255,130,0],[.88,232,12,0],[1,122,0,0]];
  const table=new Uint32Array(256);
  for(let i=0;i<256;i++){
    const v=i/255,k=stops.findIndex((s,j)=>j&&v<=s[0]),[a,...p]=stops[k-1],[b,...q]=stops[k],f=(v-a)/(b-a);
    const [r,gr,bl]=p.map((c,j)=>round((c+(q[j]-c)*f)*gain));
    table[i]=(255<<24|bl<<16|gr<<8|r)>>>0;
  }
  return table;
}
// One ping: echo strength 0..1 for every row between the surface and range.
// Reflections of bubbles below the hull grow with speed and with slams.
export class Echo{
  constructor(seed=1){this.seed=seed;this.t=0;this.fish=[]}
  random(){this.seed=Math.imul(this.seed^this.seed>>>15,2246822519)+3266489917|0;this.seed^=this.seed>>>13;return (this.seed>>>0)/4294967296}
  ping(rows,{depth,range,speed=0,shake=0}){
    const n=rows.length,t=++this.t,metre=n/range,rush=min(1,speed/40);
    this.water(rows,metre,(.9+1.6*rush*(.5+.5*sin(t*.061+2*sin(t*.017)))+3*shake)*(.75+.5*this.random()),rush);
    this.ground(rows,metre,depth);
    if(this.random()<.012&&depth>3)this.fish.push({at:t+14,y:(.3+.6*this.random())*min(depth,range),r:9+6*this.random()});
    this.fish=this.fish.filter(f=>t<f.at+16);
    for(const f of this.fish)this.arch(rows,metre,f,depth*metre-6);
    return rows;
  }
  // Ringing of the transducer, a cloud of bubbles with ragged ends, specks.
  water(rows,metre,bubbles,rush){
    const n=rows.length,layer=(.42+.03*sin(this.t*.03))*n;
    for(let y=0;y<n;y++){
      const r=this.random();
      let v=y<5?1:.98*exp(-max(0,y/metre-.18*bubbles)*3.2/bubbles)*(.55+.6*r);
      if(r>.985-.02*rush)v=max(v,.14+.2*this.random()*(1-.6*y/n));
      if(abs(y-layer)<n*.012&&r>.72)v=max(v,.17);
      rows[y]=min(1,v);
    }
  }
  // Hard ground gives a thick red line and a long tail, soft ground with weed a
  // thin one. The sound that bounces twice paints the bottom again, weaker.
  ground(rows,metre,depth){
    if(!Number.isFinite(depth))return;
    const n=rows.length,t=this.t,hard=.55+.45*sin(t*.023+sin(t*.007)*3),thick=max(5,metre*(.35+.3*hard));
    const bottom=depth*metre+2.2*(this.random()-.5)+1.5*sin(t*.41)*sin(t*.13),weed=hard<.35&&this.random()<.5?metre*.5*this.random():0;
    for(let y=max(0,floor(bottom-4-weed));y<n;y++){
      const d=y-bottom,again=y-2*bottom,r=this.random();
      let v=d<0?.35+.3*r:d<thick?1:.95*exp(-(d-thick)/(metre*(1.2+1.7*hard)))*(.5+.7*r);
      if(again>0)v=max(v,(again<thick*1.5?.62:.5*exp(-(again-thick*1.5)/(metre*1.6)))*(.5+.6*r));
      rows[y]=min(1,max(rows[y],v));
    }
  }
  // A fish that passes the cone of sound draws an arch.
  arch(rows,metre,f,deepest){
    const x=(this.t-f.at)/f.r,y=round(f.y*metre+x*x*7);
    if(abs(x)>=1||y>=deepest)return;
    for(let k=y;k<min(rows.length,y+4);k++)rows[k]=max(rows[k],(.86-.12*(k-y))*(1-.5*x*x));
  }
}
export const raymarineSonar={
  px:[1024,640],hz:10,themes,
  layout:()=>({...fieldBoxes(),sonar:[0,bar+strip,1024,640-bar-strip]}),
  backdrop(g,L,t){dataBar(g,t,captions,[[8,'CP450C','left'],[330,'High CHIRP','center'],[640,'Auto Range','center'],[1016,'FISH','right']])},
  parts(L,boat){
    const [,,w,h]=L.sonar,wide=2,echo=new Echo(20261223),rows=new Float32Array(h);
    let trace,tg,column,pixels,head=0,range=0,table,gain;
    const setup=()=>{
      [trace,tg]=canvasOf(w,h,{alpha:false});column=tg.createImageData(wide,h);pixels=new Uint32Array(column.data.buffer);
    };
    // A new scale applies to the whole picture, as on the real unit.
    const rescale=k=>{
      const [old,og]=canvasOf(w,h,{alpha:false});
      og.drawImage(trace,0,0);tg.fillStyle='#'+(table[8]&0xffffff).toString(16).padStart(6,'0').replace(/(..)(..)(..)/,'$3$2$1');tg.fillRect(0,0,w,h);
      tg.imageSmoothingEnabled=false;tg.drawImage(old,0,0,w,h,0,0,w,h*k);old.width=0;
    };
    let shown,due=NaN;
    return {...lifted(fields(boat)),sonar:{hz:10,opaque:true,value(s,view){
      const tick=floor((view.now??0)*2+.02);
      if(tick!==due){due=tick;shown=s.depth}
      return NaN;
    },draw(g,W,H,t,s){
      if(!trace)setup();
      if(gain!==t.gain){gain=t.gain;table=echoColours(gain)}
      const first=!range,push=()=>{
        const next=sonarRange(s.depth,range);
        if(range&&next!==range)rescale(range/next);
        range=next;
        echo.ping(rows,{depth:s.depth,range,speed:s.knots,shake:s.impact});
        for(let y=0;y<h;y++)for(let x=0;x<wide;x++)pixels[y*wide+x]=table[rows[y]*255|0];
        tg.putImageData(column,head,0);head=(head+wide)%w;
      };
      // The unit has been running before the driver looks at it.
      if(first)for(let i=0;i<w/wide;i++)push();else push();
      g.drawImage(trace,head,0,w-head,h,0,0,w-head,h);
      if(head)g.drawImage(trace,0,0,head,h,w-head,0,head,h);
      // Depth scale at the right.
      g.lineJoin='round';
      for(let i=0;i<=8;i++){
        const y=min(h-2,max(1.5,h*i/8)),long=i%2===0;
        g.fillStyle=t.outline;g.fillRect(w-(long?17:12),y-2,20,4.5);g.fillStyle=t.scale;g.fillRect(w-(long?16:11),y-1,16,2.4);
        if(long)outlined(g,fixed(range*i/8),w-22,i?min(h-8,y+6):18,17,t,'right');
      }
      g.fillStyle=t.scale;g.fillRect(w*.56-14,h*.44-1,28,2);g.fillRect(w*.56-1,h*.44-14,2,28);
      // Two data boxes over the picture.
      for(const [i,[name,v,u]] of [['Depth',fixed(shown,1),'m'],['Water',fixed(26.4,1),'°C']].entries()){
        const y=h-126+i*62;
        g.fillStyle=t.panel;g.fillRect(6,y,116,58);
        text(g,name,11,y+15,{size:13,family:'swiss',weight:700,color:t.panelLabel});
        split(g,v,86,y+47,25,t.panelValue,'right',u,14);
      }
    }}};
  }
};
function outlined(g,str,x,y,size,t,align){
  g.font='700 '+size+'px Arial,sans-serif';g.textAlign=align;g.textBaseline='alphabetic';
  g.strokeStyle=t.outline;g.lineWidth=4;g.strokeText(str,x,y);g.fillStyle=t.scale;g.fillText(str,x,y);
}

// ---- pilot head -----------------------------------------------------------
const tall=fontFace('swiss',700,.8);
export const p70={
  px:[480,360],hz:5,
  themes:{
    day:{back:'#f7f8fa',ink:'#090a0c',soft:'#59627a',line:'#1c1f26',pill:'#f0201c',pillInk:'#120303',port:'#e5251f',starboard:'#17a23c',halo:'#f7f8fa'},
    night:{back:'#040101',ink:'#c41d18',soft:'#7c1512',line:'#5d100d',pill:'#7a1512',pillInk:'#040101',port:'#c41d18',starboard:'#7c1512',halo:'#040101'}
  },
  layout:()=>({rudder:[0,0,480,28],heading:[8,84,464,196],turn:[250,316,222,40]}),
  backdrop(g,L,t){
    g.fillStyle=t.line;g.fillRect(0,28,480,2);g.fillRect(0,312,480,2);
    g.fillStyle=t.pill;g.beginPath();g.roundRect(6,36,142,40,20);g.fill();
    text(g,'Standby',77,66,{size:29,family:'swiss',weight:700,color:t.pillInk,align:'center',wide:.95});
    text(g,'Track',10,347,{size:27,family:'swiss',weight:700,color:t.soft,wide:.92});
    text(g,'Mag',470,304,{size:25,family:'swiss',weight:700,color:t.soft,align:'right',wide:.92});
  },
  parts:()=>({
    rudder:{hz:5,value:s=>round(s.steer*60),draw(g,w,h,t,s){
      const x=v=>240+v*7.5,a=30*max(-1,min(1,s.steer));
      if(abs(a)>.4){g.fillStyle=a>0?t.starboard:t.port;g.fillRect(min(x(0),x(a)),0,abs(x(a)-x(0)),28)}
      for(let v=-30;v<=30;v+=5){const major=v%10===0;g.fillStyle=t.line;g.fillRect(x(v)-(major?2:.7),0,major?4:1.4,28)}
      for(const v of [10,20,30])for(const side of [-1,1]){
        const at=x(side*v)-side*17;
        g.lineWidth=5;g.strokeStyle=t.halo;g.font='700 19px Arial,sans-serif';g.textAlign='center';g.textBaseline='alphabetic';g.lineJoin='round';
        g.strokeText(v,at,21);g.fillStyle=t.ink;g.fillText(v,at,21);
      }
    }},
    heading:{hz:5,value:s=>wrap360(s.heading),draw(g,w,h,t,s){
      digits(g,bearing(s.heading),4,192,{face:tall,size:184,color:t.ink});
      g.strokeStyle=t.ink;g.lineWidth=18;g.beginPath();g.arc(420,43,33,0,7);g.stroke();
    }},
    // Rate of turn beside the soft key.
    turn:{hz:2,value:s=>round(s.turn),draw(g,w,h,t,s){
      const v=round(s.turn);
      text(g,abs(v)+'°/s',w-2,31,{size:25,family:'swiss',weight:700,color:t.soft,align:'right',wide:.92});
      if(!v)return;
      const x=w-92,d=v<0?-1:1;
      g.beginPath();g.moveTo(x+11*d,22);g.lineTo(x-7*d,12);g.lineTo(x-7*d,32);g.closePath();g.fillStyle=v<0?t.port:t.starboard;g.fill();
    }}
  })
};
