// Volvo Penta EVC, the 2.5 inch reflective LCD beside the throttles. One unit
// per engine: side 0 is port. Engine speed large, four values beside it.
import {Lcd} from './lcd.js';
import {digits,fontFace} from './type.js';
import {keyOf} from './screen.js';
import {fixed} from './format.js';
const {floor,max,min,round}=Math;

const swiss=fontFace('swiss',700,.86),small=fontFace('swiss',700,.8);
const W=160,H=68;
export const evc={
  px:[320,136],hz:5,
  themes:{day:{back:'#7c9c78',look:{ground:[128,158,122],ink:[20,30,20]}},night:{back:'#33502c',look:{ground:[66,104,52],ink:[8,14,8]}}},
  layout:()=>({glass:[0,0,320,136]}),
  parts(L,{side}){
    let lcd,kept,tick;
    return {glass:{hz:5,opaque:true,value(s,view){
      const e=side?s.starboard:s.port,second=floor((view.now??0)+.02);
      // Speed moves five times a second, the slow values once.
      if(second!==tick){tick=second;kept=[round(e.coolT),round(e.oil*10),round(max(0,e.boost)*10),round(e.volts*10)]}
      return keyOf(round(e.rpm/10),...kept);
    },draw(g,w,h,t,s){
      lcd??=new Lcd(W,H,2);
      const e=side?s.starboard:s.port,q=lcd.g;
      lcd.clear();
      // Dotted rim, as on the real panel.
      for(let i=0;i<W;i+=2){lcd.rect(i,0,1,1);lcd.rect(i+1,H-1,1,1)}
      for(let j=0;j<H;j+=2){lcd.rect(0,j,1,1);lcd.rect(W-1,j+1,1,1)}
      lcd.text('Engine Speed',5,5);
      digits(q,fixed(round(e.rpm/10)*10),71,45,{face:swiss,size:24,color:'#000',align:'right'});
      lcd.text('rpm',86,38,{align:'right'});
      // Bar under the figure, full at rated speed.
      lcd.rect(5,54,80,1);lcd.rect(5,61,80,1);lcd.rect(5,54,1,8);lcd.rect(84,54,1,8);
      lcd.rect(7,56,round(76*min(1,e.rev)),4);
      for(let i=1;i<4;i++)lcd.rect(5+i*20,62,1,3);
      lcd.rect(89,2,1,H-4);lcd.rect(124,2,1,H-4);lcd.rect(90,34,W-92,1);
      const [cool,oil,boost,volts]=kept;
      [['Cool',fixed(cool),92,2],['Oil',fixed(oil/10,1),127,2],['Boost',fixed(boost/10,1),92,36],['Volt',fixed(volts/10,1),127,36]].forEach(([name,v,x,y])=>{
        lcd.text(name,x+1,y+2);
        digits(q,v,x+29,y+27,{face:small,size:13,color:'#000',align:'right'});
      });
      lcd.show(g,0,0,w,h,t.look);
    }}};
  }
};
