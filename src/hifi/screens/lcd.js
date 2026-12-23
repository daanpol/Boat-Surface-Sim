// Monochrome dot matrix displays. A page is drawn with ordinary canvas calls on
// a tiny canvas of one pixel per dot, black on white. show() turns that into
// levels of ink, enlarges every dot and adds what makes a reflective LCD look
// real: a fine grid between the dots and the soft shadow that the ink throws on
// the reflector behind it.
import {canvasOf} from './screen.js';
const {max,min,round}=Math;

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

export class Lcd{
  constructor(w,h,k){
    this.w=w;this.h=h;this.k=k;
    [this.canvas,this.g]=canvasOf(w,h,{willReadFrequently:true});
    [this.glass,this.out]=canvasOf(w*k,h*k);
    this.image=this.out.createImageData(w*k,h*k);this.pixels=new Uint32Array(this.image.data.buffer);
    this.level=new Uint8Array(w*h);
    this.clear();
  }
  clear(){this.g.fillStyle='#fff';this.g.fillRect(0,0,this.w,this.h);this.g.fillStyle=this.g.strokeStyle='#000'}
  // ink 0..1. sx, sy: whole numbers that stretch the letters. Returns the width.
  text(str,x,y,{align='left',ink=1,sx=1,sy=1}={}){
    const c=dotColumns(str),w=c.length*sx,at=round(align==='right'?x-w:align==='center'?x-w/2:x);
    c.forEach((bits,i)=>{for(let j=0;j<7;j++)if(bits>>j&1)this.rect(at+i*sx,y+j*sy,sx,sy,ink)});
    return w;
  }
  rect(x,y,w,h,ink=1){const v=round(255*(1-ink));this.g.fillStyle=`rgb(${v},${v},${v})`;this.g.fillRect(x,y,w,h)}
  // look: {ground,ink} as [r,g,b]. levels: steps of ink that the panel can show.
  show(g,x,y,w,h,{ground,ink},levels=1){
    const {level,pixels,k}=this,W=this.w,H=this.h,n=W*k,src=this.g.getImageData(0,0,W,H).data;
    for(let i=0;i<level.length;i++)level[i]=round((255-src[i*4+1])/255*levels);
    const colour=(share,light)=>{
      const c=ground.map((v,i)=>round(min(255,max(0,(v+(ink[i]-v)*share)*light))));
      return (255<<24|c[2]<<16|c[1]<<8|c[0])>>>0;
    };
    // Tables: a dot, its grid line, and both in the shadow of a neighbour.
    const dot=[],gap=[],dotShade=[],gapShade=[];
    for(let l=0;l<=levels;l++){
      const s=l/levels;
      dot.push(colour(s,1));gap.push(colour(s*.86,l?1:.985));
      dotShade.push(colour(max(s,.13),1));gapShade.push(colour(max(s*.86,.12),1));
    }
    for(let j=0;j<H;j++)for(let i=0;i<W;i++){
      const l=level[j*W+i],shadow=l<levels&&i&&j&&level[(j-1)*W+i-1]>l,a=(shadow?dotShade:dot)[l],b=(shadow?gapShade:gap)[l];
      for(let v=0;v<k;v++)for(let u=0;u<k;u++)pixels[(j*k+v)*n+i*k+u]=u===k-1||v===k-1?b:a;
    }
    this.out.putImageData(this.image,0,0);
    g.imageSmoothingEnabled=false;g.drawImage(this.glass,x,y,w,h);g.imageSmoothingEnabled=true;
  }
}
