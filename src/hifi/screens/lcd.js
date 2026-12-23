// Monochrome dot matrix displays. A page is drawn with ordinary canvas calls on
// a tiny canvas of one pixel per dot, black on white. show() cuts that to the
// levels of ink the panel has, enlarges it and adds what makes a reflective LCD
// look real: a fine mesh between the dots and the soft shadow that the ink
// throws on the reflector behind it.
import {canvasOf} from './screen.js';
const {round}=Math;

// Letters of 5 by 7 dots, one byte per column, lowest bit on top.
const letters=Object.fromEntries((
  ' 0000000000|!00005F0000|%2313086462|&3649552250|\'0005030000|(001C224100|)0041221C00|+08083E0808|,0050300000|-0808080808|.0060600000|/2010080402|'+
  '03E5149453E|100427F4000|24261514946|32141454B31|41814127F10|52745454539|63C4A494930|70171090503|83649494936|9064949291E|:0036360000|'+
  'A7E1111117E|B7F49494936|C3E41414122|D7F4141221C|E7F49494941|F7F09090901|G3E4149497A|H7F0808087F|I00417F4100|J2040413F01|K7F08142241|L7F40404040|M7F020C027F|'+
  'N7F0408107F|O3E4141413E|P7F09090906|Q3E4151215E|R7F09192946|S4649494931|T01017F0101|U3F4040403F|V1F2040201F|W3F4038403F|X6314081463|Y0708700807|Z6151494543|'+
  'a2054545478|b7F48444438|c3844444420|d384444487F|e3854545418|f087E090102|g0C5252523E|h7F08040478|i00447D4000|k7F10284400|l00417F4000|m7C04780478|n7C08040478|'+
  'o3844444438|p7C14141408|r7C08040408|s4854545420|t043F444020|u3C4040207C|v1C2040201C|w3C4030403C|x4428102844|y0C5050503C|z4464544C44|°0006090600'
).split('|').map(s=>[s[0],s.slice(1).match(/../g).map(h=>parseInt(h,16))]));
// Columns of a word without the empty margins of narrow letters.
export function dotColumns(str){
  const out=[];
  for(const ch of str){
    const c=letters[ch]??letters[ch.toUpperCase()]??letters[' '];
    const used=ch===' '?[0,0,0]:c.slice(c.findIndex(v=>v),c.findLastIndex(v=>v)+1);
    if(out.length)out.push(0);
    out.push(...used);
  }
  return out;
}

const css=([r,g,b],a=1)=>`rgba(${r},${g},${b},${a})`;
export class Lcd{
  constructor(w,h,k){
    this.w=w;this.h=h;this.k=k;
    [this.canvas,this.g]=canvasOf(w,h,{willReadFrequently:true});
    [this.mask,this.ink]=canvasOf(w,h);
    [this.mesh,this.lines]=canvasOf(w*k,h*k);
    this.clear();
  }
  clear(){this.g.fillStyle='#fff';this.g.fillRect(0,0,this.w,this.h);this.g.fillStyle=this.g.strokeStyle='#000'}
  // ink 0..1. sx, sy: whole numbers that stretch the letters. Returns the width.
  text(str,x,y,{align='left',ink=1,sx=1,sy=1}={}){
    const c=dotColumns(str),w=c.length*sx,at=round(align==='right'?x-w:align==='center'?x-w/2:x);
    this.shade(ink);
    c.forEach((bits,i)=>{for(let j=0;j<7;j++)if(bits>>j&1)this.g.fillRect(at+i*sx,y+j*sy,sx,sy)});
    return w;
  }
  shade(ink){const v=round(255*(1-ink));this.g.fillStyle=`rgb(${v},${v},${v})`}
  rect(x,y,w,h,ink=1){this.shade(ink);this.g.fillRect(x,y,w,h)}
  // look: {ground,ink} as [r,g,b]. levels: steps of ink that the panel can show.
  show(g,x,y,w,h,look,levels=1){
    if(this.look!==look){
      this.look=look;
      const n=this.k,q=this.lines;
      q.clearRect(0,0,this.w*n,this.h*n);q.fillStyle=css(look.ground,.15);
      for(let i=n-1;i<this.w*n;i+=n)q.fillRect(i,0,1,this.h*n);
      for(let j=n-1;j<this.h*n;j+=n)q.fillRect(0,j,this.w*n,1);
      const [r,gr,b]=look.ink,ink=b<<16|gr<<8|r;
      this.table=Uint32Array.from({length:256},(_,v)=>(round(round((255-v)/255*levels)/levels*255)<<24|ink)>>>0);
    }
    const image=this.g.getImageData(0,0,this.w,this.h),dots=new Uint32Array(image.data.buffer),{table}=this;
    for(let i=0;i<dots.length;i++)dots[i]=table[dots[i]&255];
    this.ink.putImageData(image,0,0);
    g.imageSmoothingEnabled=false;
    g.fillStyle=css(look.ground);g.fillRect(x,y,w,h);
    g.globalAlpha=.14;g.drawImage(this.mask,x+this.k*.9,y+this.k*1.1,w,h);
    g.globalAlpha=1;g.drawImage(this.mask,x,y,w,h);g.drawImage(this.mesh,x,y,w,h);
    g.imageSmoothingEnabled=true;
  }
}
