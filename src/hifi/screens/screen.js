// The machine behind every page. A page is a set of boxes. Each box has one
// part that says how often it looks at its value and how it paints it. Between
// two values nothing is drawn, and the caller uploads nothing.
import {engineProfile} from '../signals.js';
import {fontEpoch} from './type.js';
import {unitsOf} from './format.js';
const {floor,round}=Math;

export function canvasOf(w,h,options){
  const canvas=document.createElement('canvas');
  canvas.width=round(w);canvas.height=round(h);
  const g=canvas.getContext('2d',options);
  g.imageSmoothingQuality='medium';
  return [canvas,g];
}

// What a page may know about its boat before the first signal arrives.
export const boatOf=(id,count=0,side=0)=>({id,count,side,unit:unitsOf(id),profile:engineProfile(id)});

// page: {px, hz, themes:{day,night}, layout(boat), backdrop(g,boxes,theme,boat), parts(boxes,boat)}
//   layout   {name:[x,y,w,h]} in the pixels of page.px, pure
//   parts    {name:{hz, value(s,view), draw(g,w,h,theme,s,view)}}, drawn in a clipped box with its origin at 0,0
export class Screen{
  constructor(name,page,{px=page.px,id='',side=0}={}){
    this.page=name;this.def=page;this.hz=page.hz;
    [this.canvas,this.g]=canvasOf(px[0],px[1],{alpha:false});
    this.sx=px[0]/page.px[0];this.sy=px[1]/page.px[1];
    this.boat=boatOf(id,0,side);
    this.mode='day';this.now=0;
  }
  build(count,view){
    this.boat.count=count;
    this.boxes=this.def.layout(this.boat);
    this.parts=Object.entries(this.def.parts(this.boxes,this.boat)).map(([name,part])=>({...part,box:this.boxes[name],tick:NaN,last:undefined}));
    this.repaint(view);
  }
  // Static artwork once per look: day, night, a new chart or a new font.
  repaint(view){
    this.theme=this.def.themes[this.mode];this.epoch=fontEpoch();this.chart=view.chart;
    if(!this.back)[this.back,this.backG]=canvasOf(this.canvas.width,this.canvas.height,{alpha:false});
    const g=this.backG;
    g.save();g.setTransform(this.sx,0,0,this.sy,0,0);
    g.fillStyle=this.theme.back??'#000';g.fillRect(0,0,...this.def.px);
    this.def.backdrop?.(g,this.boxes,this.theme,this.boat);
    g.restore();
    this.g.drawImage(this.back,0,0);
    for(const p of this.parts){p.tick=NaN;p.last=undefined}
  }
  draw(s,view={}){
    const now=this.now=Number.isFinite(view.now)?view.now:performance.now()/1000,count=s.engines.length;
    // Dusk flickers around the threshold: change the look with some slack.
    const mode=view.night>(this.mode==='night'?.45:.55)?'night':'day';
    let changed=false;
    if(count!==this.boat.count){this.mode=mode;this.build(count,view);changed=true}
    else if(mode!==this.mode||this.epoch!==fontEpoch()||view.chart!==this.chart){this.mode=mode;this.repaint(view);changed=true}
    for(const p of this.parts){
      const tick=floor(now*p.hz+.02);
      if(tick===p.tick)continue;
      p.tick=tick;
      const value=p.value?p.value(s,view):0;
      // A part that cannot tell returns NaN and is always painted.
      if(value===p.last)continue;
      p.last=value;
      this.paint(p,s,view);
      changed=true;
    }
    return changed;
  }
  paint(p,s,view){
    const {g,sx,sy}=this,[x,y,w,h]=p.box;
    const x0=floor(x*sx),y0=floor(y*sy),x1=Math.ceil((x+w)*sx-1e-6),y1=Math.ceil((y+h)*sy-1e-6);
    g.save();
    g.beginPath();g.rect(x0,y0,x1-x0,y1-y0);g.clip();
    if(!p.opaque)g.drawImage(this.back,x0,y0,x1-x0,y1-y0,x0,y0,x1-x0,y1-y0);
    g.setTransform(sx,0,0,sy,x*sx,y*sy);
    p.draw(g,w,h,this.theme,s,view);
    g.restore();
  }
  dispose(){
    for(const c of [this.canvas,this.back])if(c)c.width=c.height=0;
    this.parts=[];this.back=this.chart=null;
  }
}

// A reading in steps of 1/p. A missing one has a value of its own, because NaN
// never equals itself and would be painted again and again.
export const missing=-1e9;
export const quant=(v,p=1)=>Number.isFinite(v)?round(v*p):missing;

// Mixes numbers into one key for a part that depends on several values.
export function keyOf(...values){
  let h=17;
  for(const v of values)h=Math.imul(h,31)+(v===v?round(v):-7919)|0;
  return h;
}
