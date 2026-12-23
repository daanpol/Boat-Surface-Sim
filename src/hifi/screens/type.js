// Lettering of the displays. Digits sit in cells of equal width, so a value
// that changes never makes its neighbours jump. Two kinds of digits: a font of
// the system or the page, and squared digits built from strokes, because the
// numerals of a race logger or a plotter exist in no font of a browser.
const {max,round,tan}=Math;

// A page font can arrive after the first frame. Screens compare this counter
// and paint again when it moves.
let epoch=0;
export const fontEpoch=()=>epoch;
if(typeof document!=='undefined'&&document.fonts?.load){
  document.fonts.addEventListener('loadingdone',()=>{epoch++;cells.clear()});
  for(const f of ['500 20px Inter','500 20px "Inter Variable"'])document.fonts.load(f).catch(()=>{});
}

// src/ui.css names the page font Inter. The second name is the package's own.
export const families={
  ui:'Inter,"Inter Variable","Segoe UI",Arial,sans-serif',
  din:'Bahnschrift,"DIN Alternate",Inter,"Inter Variable",sans-serif',
  swiss:'Arial,"Helvetica Neue",Helvetica,"Liberation Sans",sans-serif',
  plain:'"Segoe UI","Noto Sans","Open Sans",Inter,"Inter Variable",sans-serif'
};
const shift={left:0,center:.5,right:1};

// One line of text. wide stretches or narrows the letters, as the condensed
// and extended cuts of the real devices do.
export function text(g,str,x,y,{size=20,family='ui',weight=500,color='#fff',align='left',base='alphabetic',wide=1,spacing=0,slant=0}={}){
  g.font=weight+' '+size+'px '+families[family];
  g.fillStyle=color;g.textAlign=align;g.textBaseline=base;
  if(spacing)g.letterSpacing=spacing+'px';
  if(wide===1&&!slant)g.fillText(str,x,y);
  else{g.save();g.transform(wide,0,-tan(slant),1,x,y);g.fillText(str,0,0);g.restore()}
  if(spacing)g.letterSpacing='0px';
}
export function textWidth(g,str,{size=20,family='ui',weight=500,wide=1,spacing=0}={}){
  g.font=weight+' '+size+'px '+families[family];
  return (g.measureText(str).width+spacing*str.length)*wide;
}

// Squared digits in a box of w by 1, stroke t, corner radius r. hook is the
// length of the turned ends (0: flat ends), lean draws the 2 with a diagonal.
// A glyph is a list of strokes, a stroke a list of [x,y,corner radius].
export function glyphStrokes(ch,{w=.6,t=.14,r=.2,hook=.27,lean=false}={}){
  const a=t/2,b=w-a,c=w/2,top=a,low=1-a,mid=.49;
  const loop=(x0,y0,x1,y1,r)=>[[(x0+x1)/2,y0,0],[x1,y0,r],[x1,y1,r],[x0,y1,r],[x0,y0,r],[(x0+x1)/2,y0,0]];
  // Ends of 2 3 5 6 9: turned towards the middle or cut off flat.
  const end=(x,y)=>hook?[[x,y===top?hook:1-hook,0],[x,y,r]]:[[x===a?.05*w:.95*w,y,0]];
  switch(ch){
    case '0':return [loop(a,top,b,low,r)];
    case '1':return [[[c+.12*w,0,0],[c+.12*w,1,0]],[[c-.3*w,.235,0],[c+.12*w,a*.62,0]]];
    case '2':return lean?[[...end(a,top),[b,top,r],[b,.43,r],[a*.8,low,0],[w,low,0]]]:
      [[...end(a,top),[b,top,r],[b,mid,r],[a,mid+.03,r],[a,low,0],[w,low,0]]];
    case '3':return [[...end(a,top),[b,top,r],[b,mid,r*.8],[.3*w,mid,0]],[[.3*w,mid,0],[b,mid,r*.8],[b,low,r],...end(a,low).reverse()]];
    // A heavy 4 would close its counter: it stays open on top instead.
    case '4':return w<2.7*t+.2?[[[a,0,0],[a,.72,0],[w,.72,0]],[[w-t*1.15,.3,0],[w-t*1.15,1,0]]]:[[[.56*w,0,0],[a*1.35,.72,0],[w,.72,0]],[[w-t*1.3,.36,0],[w-t*1.3,1,0]]];
    case '5':return [[[w*.95,top,0],[a,top,0],[a,mid-.03,0],[b,mid-.03,r],[b,low,r],...end(a,low).reverse()]];
    case '6':return [[...end(b,top),[a,top,r],[a,low,r],[b,low,r],[b,mid-.03,r],[a,mid-.03,0]]];
    case '7':return [lean?[[.02*w,top,0],[b,top,0],[.34*w,1,0]]:[[0,top,0],[b,top,r*.35],[b,.24,r*.5],[.36*w,1,0]]];
    case '8':return [loop(a+.02*w,top,b-.02*w,mid,r*.86),loop(a,mid,b,low,r*.95)];
    case '9':return [[...end(a,low),[b,low,r],[b,top,r],[a,top,r],[a,mid+.03,r],[b,mid+.03,0]]];
    case '-':return [[[.12*w,.52,0],[.88*w,.52,0]]];
    case '+':return [[[.06*w,.52,0],[.94*w,.52,0]],[[c,.52-.44*w,0],[c,.52+.44*w,0]]];
    case '_':return [[[.04*w,1-a*.62,0],[.96*w,1-a*.62,0]]];
    default:return [];
  }
}
const dots={'.':[1],':':[.31,.79]};

// wide stretches the finished digit: stems grow heavier than bars, as in the
// extended cuts of the seventies that race loggers still use.
export const strokeFace=({w=.6,t=.14,r=.2,gap=.12,slant=0,hook=.27,lean=false,wide=1}={})=>({kind:'stroke',w,t,r,gap,slant,hook,lean,wide,paths:new Map()});
export const fontFace=(family,weight,wide=1,slant=0)=>({kind:'font',family,weight,wide,slant});

const cells=new Map();
// Width of the digit cell and of every other character, for a height of 100.
function metrics(g,face){
  const key=face.family+face.weight;
  let m=cells.get(key);
  if(!m){
    g.font=face.weight+' 100px '+families[face.family];
    m={digit:max(...'0123456789'.split('').map(d=>g.measureText(d).width)),
      cap:g.measureText('0').actualBoundingBoxAscent||72,other:new Map()};
    cells.set(key,m);
  }
  return m;
}
// Advance of one character for digits of height 1.
function advance(g,face,ch){
  if(face.kind==='stroke'){
    if(ch==='.'||ch===':')return face.t*1.12*face.wide+face.gap;
    return (ch==='-'?.8:1)*face.w*face.wide+face.gap;
  }
  const m=metrics(g,face);
  if(ch>='0'&&ch<='9'||ch===' ')return m.digit*face.wide/m.cap;
  if(!m.other.has(ch)){g.font=face.weight+' 100px '+families[face.family];m.other.set(ch,g.measureText(ch).width)}
  return m.other.get(ch)*face.wide/m.cap;
}
export function digitsWidth(g,str,face,size){
  let w=0;
  for(const ch of str)w+=advance(g,face,ch);
  return (w-(face.kind==='stroke'?face.gap:0))*size;
}
function strokePath(face,ch){
  let path=face.paths.get(ch);
  if(!path){
    path=new Path2D();
    for(const line of glyphStrokes(ch,face)){
      path.moveTo(line[0][0],line[0][1]);
      for(let i=1;i<line.length;i++){
        const [x,y,r]=line[i];
        if(r&&i<line.length-1)path.arcTo(x,y,line[i+1][0],line[i+1][1],r);else path.lineTo(x,y);
      }
    }
    face.paths.set(ch,path);
  }
  return path;
}
// Draws a number with digits of height size on the baseline y. Returns its width.
export function digits(g,str,x,y,{face,size,color,align='left'}){
  const width=digitsWidth(g,str,face,size);
  let at=x-shift[align]*width;
  if(face.kind==='font'){
    const m=metrics(g,face);
    g.font=face.weight+' '+(100*size/m.cap).toFixed(2)+'px '+families[face.family];
    g.fillStyle=color;g.textAlign='center';g.textBaseline='alphabetic';
    for(const ch of str){
      const w=advance(g,face,ch)*size,cx=round(at+w/2);
      if(ch===' '){at+=w;continue}
      if(face.wide===1&&!face.slant)g.fillText(ch,cx,y);
      else{g.save();g.transform(face.wide,0,-tan(face.slant),1,cx,y);g.fillText(ch,0,0);g.restore()}
      at+=w;
    }
    return width;
  }
  g.strokeStyle=g.fillStyle=color;g.lineWidth=face.t;g.lineJoin='miter';g.lineCap='butt';g.miterLimit=2.6;
  for(const ch of str){
    g.save();g.translate(round(at),y-size);g.scale(size,size);
    if(face.slant)g.transform(1,0,-tan(face.slant),1,tan(face.slant),0);
    if(face.wide!==1)g.scale(face.wide,1);
    if(dots[ch])for(const low of dots[ch])g.fillRect(0,low-face.t*1.12,face.t*1.12,face.t*1.12);
    else{if(ch==='-')g.scale(.8,1);g.stroke(strokePath(face,ch))}
    g.restore();
    at+=advance(g,face,ch)*size;
  }
  return width;
}

// Seven segments in the order a to g, top, right side, bottom, left side, middle.
export const segments={0:'abcdef',1:'bc',2:'abged',3:'abgcd',4:'fgbc',5:'afgcd',6:'afgedc',7:'abc',8:'abcdefg',9:'abcdfg',' ':'','-':'g'};
