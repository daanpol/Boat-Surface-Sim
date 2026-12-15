// Original, approximate station plans for two historic boats and two
// design studies. Dimensions and power refer to representative versions,
// not offsets measured from the named vessels. All coordinates in metres.
import * as T from 'three';
import {yard} from './vessel.js';
import {makeDrive,bollardThrust} from './drives.js';

const plans={
  warpath:{
    name:'Apache 41 Warpath',length:12.50,beam:2.49,height:1.55,
    mass:5216,cg:[0,.70,1.66],helm:[0,2.035,1.46],drive:'stern',hp:1000,spacing:.55,
    // station from stem, half-breadth ratio, keel ordinate, chine, sheer
    lines:[[0,.012,1.22,1.40,1.55],[.024,.11,.73,1.10,1.54],[.08,.29,.43,.86,1.53],
      [.17,.52,.21,.69,1.50],[.29,.75,.064,.58,1.48],[.47,.94,0,.53,1.43],
      [.65,1,0,.51,1.39],[.82,.991,0,.50,1.36],[1,.964,0,.485,1.32]]
  },
  aquarama:{
    name:'Riva Aquarama',length:8.02,beam:2.62,height:1.26,
    mass:2600,cg:[0,.60,.84],helm:[-.57,1.844,-.06],drive:'shaft',hp:220,spacing:.54,
    lines:[[0,.012,1.02,1.15,1.26],[.02,.16,.63,.94,1.25],[.06,.36,.33,.68,1.24],
      [.15,.667,.14,.53,1.22],[.30,.903,.028,.43,1.17],[.48,1,0,.38,1.10],
      [.65,.993,0,.346,1.03],[.82,.925,.015,.32,.998],[.94,.852,.026,.29,1.005],
      [1,.773,.037,.27,1.025]]
  },
  sport:{
    name:'Sport 19',length:5.8,beam:2.2,height:1.14,
    mass:1180,cg:[0,.53,.58],helm:[.51,1.693,.26],drive:'mercury',hp:150,spacing:0,
    lines:[[0,.03,.87,1.00,1.14],[.04,.331,.43,.67,1.14],[.13,.685,.18,.54,1.13],
      [.26,.888,.034,.419,1.096],[.46,1,0,.348,1.04],[.65,.994,0,.31,.98],
      [.88,.953,0,.288,.92],[1,.903,0,.277,.89]]
  },
  offshore:{
    name:'Vortex 38',length:11.58,beam:2.80,height:1.39,
    mass:4680,cg:[0,.68,1.53],helm:[.39,1.82,1.24],drive:'arneson',hp:700,spacing:.55,
    lines:[[0,.018,1.08,1.23,1.39],[.025,.124,.69,.97,1.39],[.09,.296,.36,.76,1.39],
      [.20,.576,.147,.647,1.37],[.36,.866,.02,.57,1.35],[.55,.986,0,.504,1.32],
      [.70,1,0,.493,1.285],[.84,.951,0,.46,1.213],[1,.86,0,.43,1.15]]
  }
};

const sides=[-1,1],pi=Math.PI;
const mix=(a,b,t)=>a+(b-a)*t;
const blend=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t));
const seq=(n,fn)=>Array.from({length:n+1},(_,i)=>fn(i/n,i));

// Fair the tabulated offsets with local, shape-preserving Hermite spans.
function form({lines,length,beam},wood){
  const n=lines.length-1,depth=length/2;
  const span=i=>lines[i+1][0]-lines[i][0];
  const slopes=lines.map((row,i)=>row.map((_,j)=>{
    const m=k=>(lines[k+1][j]-lines[k][j])/span(k);
    if(i===0||i===n)return m(i===0?0:n-1);
    const a=m(i-1),b=m(i);
    return a*b>0?2*a*b/(a+b):0;
  }));
  function section(z,s){
    const u=T.MathUtils.clamp((z+depth)/length,0,1);
    let i=0;
    while(i<n-1 && u>lines[i+1][0])i++;
    const t=(u-lines[i][0])/span(i);
    const [,w,k,c,h]=lines[i].map((v,j)=>mix(v,lines[i+1][j],t*t*(3-2*t))+
      span(i)*t*(1-t)*mix(slopes[i][j],-slopes[i+1][j],t));
    const x=w*beam/2*s,flare=Math.max(0,1-u/.385)**2;
    const turn=wood?T.MathUtils.smoothstep(u,.52,1):0;
    const chine=.895-.33*flare+.042*turn;
    return [
      [0,k,z],[x*.45*chine,mix(k,c,.43),z],[x*chine,c,z],
      [x*(chine+.039),c-.007,z],[x*(.985-.17*flare),mix(c,h,.47),z],
      [x*(1-.055*turn),mix(c,h,.92),z],[x*(.97-.128*turn),h,z],[0,h+.033*w,z]
    ];
  }
  // The sealed shell includes a single deck cap. The same offsets drive
  // the visible skin, which has open cockpit wells and deck furniture.
  const triangles=[];
  for(const s of sides){
    const tri=(a,b,c)=>s>0?triangles.push(...a,...b,...c):triangles.push(...a,...c,...b);
    const rows=seq(42,t=>section(mix(-depth,depth,t),s));
    for(let i=1;i<rows.length;i++){
      const a=rows[i-1],b=rows[i];
      for(let j=1;j<a.length;j++){
        tri(a[j-1],a[j],b[j]);tri(b[j],b[j-1],a[j-1]);
      }
    }
    const a=rows[0],b=rows.at(-1);
    for(let j=1;j<a.length-1;j++){
      tri(a.at(-1),a[j],a[j-1]);tri(b.at(-1),b[j-1],b[j]);
    }
  }
  return {section,triangles:new Float32Array(triangles)};
}

// Block lettering follows the flare on either side. Each outline is
// specified in a five-by-seven grid, so no font loader or DOM is needed.
const glyphs={
  A:['01110','10001','10001','11111','10001','10001','10001'],
  P:['11110','10001','10001','11110','10000','10000','10000'],
  C:['01111','10000','10000','10000','10000','10000','01111'],
  H:['10001','10001','10001','11111','10001','10001','10001'],
  E:['11111','10000','10000','11110','10000','10000','11111'],
  3:['11110','00001','00001','01110','00001','00001','11110'],
  6:['01111','10000','10000','11110','10001','10001','01110'],
  8:['01110','10001','10001','01110','10001','10001','01110'],
  9:['01110','10001','10001','01111','00001','00001','11110']
};
function lettering(quad,material,label,width,height,point){
  const n=label.length*6-1;
  const at=(x,y)=>point(width*(x/n-.5)+height*(.13-y*.26/7),height*(.5-y/7));
  [...label].forEach((ch,i)=>glyphs[ch].forEach((row,j)=>{
    for(const run of row.matchAll(/1+/g)){
      const a=i*6+run.index,b=a+run[0].length;
      quad(material,at(a,j),at(b,j),at(b,j+1),at(a,j+1),true);
    }
  }));
}

export function makeClassic(id){
  if(!Object.hasOwn(plans,id))throw Error('Unknown hull plan');
  const spec=plans[id];
  const {name,length,beam,height,mass,cg,helm}=spec;
  const apache=id==='warpath',wood=id==='aquarama',sport=id==='sport',race=id==='offshore';
  const group=new T.Group();
  group.name=name;
  const {section,triangles}=form(spec,wood),D=length/2;
  const {finish,geometry,box,tube,tubeLine:line,cylinder,quad,ribbon,build}=yard(group);
  const silver=finish(0xd2e1e9,.15,.54),black=finish(0x0d1523,.29,.28);
  const navy=finish(0x082746,.25,.13),white=finish(0xfffcf4,.22,.11);
  const trim=finish(wood?0x38c8c0:apache?0xf09d42:race?0xff5523:0x25cbc2,.23,.14);
  const paint=finish(wood?0x863411:apache?0x1261bd:race?0x182338:0x047f99,.23,.14);
  const top=apache?finish(0xf3cb87,.25,.09):wood?paint:race?trim:white;
  const leather=finish(wood?0xffefd7:apache?0xe8c083:race?0x2d3843:0xefefed,.65);
  const textile=finish(wood?0x28bfb9:apache?0x125db8:race?0xef501e:0x72838a,.57);
  const glass=finish(wood?0x7dcaba:0x406879,.13,.29,{transparent:true,opacity:race?.86:wood?.35:.55,depthWrite:false,side:race?T.FrontSide:T.DoubleSide});
  const screen=finish(0x152a3a,.16,.3,{emissive:0x0f3040});
  const lights=[0xf83223,0x04c581].map(color=>finish(color,.2,0,{emissive:color,emissiveIntensity:.75}));
  const timber=wood?[0xad491b,0x8f3713,0x963c16,0xbe5625,0xa14012].map(c=>finish(c,.26,.08)):[];
  const toe=wood?silver:black;
  const station=(z,s=1)=>section(z,s);
  const rail=(z,s,frac,dy=0)=>{
    const f=station(z,s),p=blend(f[7],f[6],frac);
    return [p[0],p[1]+dy,z];
  };
  const full=(a,b,fn,n=28)=>seq(n,t=>fn(mix(a,b,t),t));
  const cleat=(p,r=.8)=>{
    const [x,y,z]=p;
    box(silver,[x,y+.01,z],[.079*r,.023,.24*r],.01);
    for(const s of sides)cylinder(silver,[x,y+.046*r,z+s*.041*r],.014*r,.067*r);
    box(silver,[x,y+.084*r,z],[.033*r,.03*r,.204*r],.012*r);
  };
  function peel(s){
    const zs=seq(66,t=>mix(-D,D,t));
    const fs=zs.map(z=>station(z,s));
    const strip=(material,i,from=0,to=1)=>
      ribbon(material,fs.map(f=>blend(f[i],f[i+1],from)),fs.map(f=>blend(f[i],f[i+1],to)),s<0);
    const bottom=wood?white:apache?paint:sport?white:black;
    strip(bottom,0);strip(bottom,1);strip(wood?trim:top,2);
    // Outer strakes trace the V bottom. The rounded shoulders above the
    // chine carry tapering coloured strakes that meet the transom.
    if(!wood)for(const d of [.52,.79]){
      const ridge=fs.slice(d>.7?14:7).map(f=>blend(f[1],f[2],d));
      const lip=ridge.map(([x,y,z])=>[x-s*.044,y-.046,z]);
      ribbon(bottom,ridge,lip,s<0);
      ribbon(bottom,lip,ridge.map(([x,y,z])=>[x,y-.046,z]),s<0);
    }
    if(wood){
      strip(white,3,0,.23);strip(trim,3,.23,.352);strip(white,3,.352,.40);
      strip(paint,3,.40,.48);strip(timber[2],3,.48,1);
      for(let k=0;k<6;k++)strip(timber[[2,4,0,2,4,1][k]],4,k/6,(k+1)/6);
      strip(timber[1],5);
      tube(silver,fs.map(f=>blend(f[3],f[4],.40)),.012);
    }else{
      strip(sport?white:paint,3,0,.31);strip(trim,3,.31,.4);
      strip(paint,3,.4);strip(paint,4);strip(top,5);
    }
    tube(toe,fs.map(f=>f[5]),.021);
    tube(silver,fs.map(f=>f[6]),.013);
    for(const z of [-D,D]){
      const f=station(z,s);
      for(let i=1;i<7;i++)quad(i<3?bottom:paint,f[7],f[i-1],f[i],f[7],s*z<0);
    }
    const hull=(z,h,extra=.007)=>{
      const f=station(z,s);
      const p=h<.47?blend(f[3],f[4],h/.47):blend(f[4],f[5],(h-.47)/.45);
      return [p[0]+extra*s,p[1],z];
    };
    const graphic=(m,a,b,curve,w,bias=.007)=>{
      // Split every stripe at the facet edge so wide marks stay on
      // top of the flared skin instead of passing through it.
      const edge=side=>full(a,b,(z,t)=>{
        const c=curve(t),r=w(t)>1e-8?w(t):0;
        return hull(z,side===0?T.MathUtils.clamp(.47,c-r,c+r):c+side*r,bias);
      },48);
      const shoulder=edge(0);
      ribbon(m,edge(-1),shoulder,s<0);
      ribbon(m,shoulder,edge(1),s<0);
    };
    if(apache){
      const shape=t=>.61-.36*Math.sin(t*pi*.96);
      graphic(top,-5.7,D,shape,t=>.105*Math.sin(pi*t*.96));
      graphic(white,-5.7,D,t=>shape(t)+.124*Math.sin(pi*t*.96),t=>.014);
      graphic(navy,-5.7,D,t=>shape(t)-.139*Math.sin(pi*t*.96),t=>.017);
      for(let j=0;j<7;j++){
        graphic(j%2?white:trim,1.15+j*.38,2.43+j*.38,t=>.87-t*.57,t=>.043*Math.sin(pi*t),.013);
      }
      lettering(quad,white,'APACHE',2.94,.36,(u,v)=>hull(-1.39-s*u,.622+v,.016));
      graphic(white,4.52,5.63,()=>.57,()=>.298,.015);
      lettering(quad,black,'69',.803,.468,(u,v)=>hull(5.075-s*u,.57+v,.025));
    }
    if(sport){
      graphic(white,-2.36,D,t=>.69-.39*Math.sin(t*pi),t=>.119*Math.sin(pi*t));
      graphic(trim,-2.37,D,t=>.71-.22*Math.sin(t*pi),t=>.043*Math.sin(pi*t));
      tube(black,full(-2.10,D,z=>hull(z,.821,.01)),.017);
    }
    if(race){
      graphic(trim,-5.33,D,t=>.55-.23*Math.sin(pi*t)+.07*Math.sin(2*pi*t),
        t=>.215*t+.025);
      graphic(white,-5.2,D,t=>.56-.178*Math.sin(pi*t)+.31*t,t=>.022);
      for(let j=0;j<4;j++)graphic(black,2.18+.45*j,3.8+.45*j,t=>.74-.53*t,t=>.114*Math.sin(pi*t),.017);
      graphic(black,-2.16,-.80,()=>.56,()=>.334,.015);
      lettering(quad,white,'38',.84,.517,(u,v)=>hull(-1.48-s*u,.56+v,.025));
    }
  }
  // Plan the deck independently of the sealed cap. On each hull a continuous
  // covering board runs from the stem around the outside of its cockpit.
  const forward=wood?-1.15:apache?.38:sport?-2.25:.18;
  const rear=wood?3.39:apache?2.16:sport?2.17:2.47;
  const sole=wood?.53:sport?.494:apache?.53:.61;
  function cut(z){
    if(z<=forward||z>=rear)return 0;
    const r=wood?.814:apache?.855:sport?.835:.664;
    const taper=wood?1-.155*T.MathUtils.smoothstep(z,1.76,2.1):1;
    return taper*r*T.MathUtils.smoothstep(z,forward,forward+(sport?.32:.18))*
      (1-T.MathUtils.smoothstep(z,rear-.16,rear));
  }
  function deck(s){
    const deckZone=(a,b,n)=>full(a,b,z=>z,n).slice(0,-1);
    const zs=[...deckZone(-D,forward,37),...deckZone(forward,forward+.32,8),
      ...deckZone(forward+.32,rear-.16,36),...deckZone(rear-.16,rear,6),...deckZone(rear,D,29),D];
    const edge=zs.map(z=>rail(z,s,1)),inner=zs.map(z=>rail(z,s,cut(z)));
    ribbon(top,edge,inner,s<0);
    const well=inner.filter(p=>p[2]>=forward&&p[2]<=rear);
    const sill=well.map(([x,,z])=>[x,sole,z]);
    ribbon(wood?timber[1]:top,well,sill,s<0);
    ribbon(wood?timber[0]:race?black:navy,sill,sill.map(([,,z])=>[0,sole,z]),s<0);
    tube(wood?silver:toe,well,.017);
    for(const z of [-D*.63,D*.91])cleat(rail(z,s,.86));
    box(lights[s>0?1:0],rail(-D*.56,s,.948,.039),[.06,.051,.13],.023);
    if(wood){
      // Alternating colour and hairline caulking between individually
      // tapered mahogany planks. The centre king plank remains wider.
      for(const [a,b] of [[-D+.13,forward-.03],[rear+.017,D-.04]]){
        const plank=(x,dy=.009)=>full(a,b,z=>{
          const p=rail(z,s,.822),r=Math.min(.822,x*.822/Math.abs(p[0]));
          return rail(z,s,r,dy);
        });
        ribbon(leather,plank(1.2,.004),plank(0,.004),s<0);
        for(let i=0;i<14;i++){
          const x=.047+i*.071;
          ribbon(timber[(i*3+Math.floor(i/3))%5],plank(x+.067),plank(x),s<0);
        }
        ribbon(timber[1],plank(.042,.012),plank(0,.012),s<0);
        tube(timber[1],plank(1.2),.014);
      }
      tube(silver,full(-2.01,2.38,z=>rail(z,s,.934,.028)),.017);
      for(const z of [.22,1.27]){
        box(silver,rail(z,s,.873,.023),[.096,.061,.274],.025);
        for(let i=-2;i<=2;i++)box(black,rail(z+i*.04,s,.873,.058),[.071,.012,.014]);
      }
    }else if(!sport){
      for(const [a,b] of [[-D+.14,forward-.05],[rear+.03,D-.04]]){
        const blade=(r,dy=.008)=>full(a,b,z=>rail(z,s,r,dy));
        ribbon(apache?paint:black,blade(race?.46:.39),blade(.075),s<0);
        ribbon(white,blade(.533),blade(.501),s<0);
      }
      tube(silver,full(-D*.84,forward-.24,z=>rail(z,s,.834,.061)),.015);
      for(const t of [.06,.30,.60,.94]){
        const z=mix(-D*.84,forward-.24,t);
        line(silver,rail(z,s,.834),rail(z,s,.834,.061),.013);
      }
    }
  }
  for(const s of sides){peel(s);deck(s);}
  function wheel(x,y,z,r){
    line(black,[x,y-.08,z-.22],[x,y,z],.044);
    geometry(wood?leather:black,new T.TorusGeometry(r,.018,8,32),[x,y,z],[-.42,0,0]);
    cylinder(silver,[x,y,z],.046,.048,[pi/2-.42,0,0]);
    for(const a of [.18,pi-.18,1.5*pi])line(silver,[x,y,z],
      [x+Math.cos(a)*r,y+Math.sin(a)*r*.91,z-Math.sin(a)*r*.41],.013);
  }
  function helmPanel(x,y,z,width){
    box(wood?timber[1]:black,[x,y,z],[width,.41,.32],.052,[.15,0,0]);
    const dials=apache?13:wood?7:4;
    for(let i=0;i<dials;i++){
      const dx=x+(i-(dials-1)/2)*(width-.19)/(dials-1);
      const r=i===Math.floor(dials*.5)?.069:.047;
      cylinder(silver,[dx,y+.079,z+.164],r,.021,[pi/2+.15,0,0]);
      cylinder(wood?leather:screen,[dx,y+.075,z+.179],r*.8,.012,[pi/2+.15,0,0]);
      line(wood?black:white,[dx,y+.075,z+.188],
        [dx+Math.sin(i*1.52)*.028,y+.094,z+.19],.003);
    }
    const tx=x+width*.395;
    for(let i=0;i<(sport?1:2);i++){
      line(silver,[tx+.031*i,y-.14,z+.157],[tx+.031*i,y-.028,z+.28],.009);
      cylinder(black,[tx+.031*i,y-.024,z+.28],.019,.025,[0,0,pi/2]);
    }
  }
  function chair(x,z,y,width){
    const w=width;
    box(textile,[x,y,z],[w,.143,.527],.06);
    box(leather,[x,y+.038,z-.028],[w*.866,.123,.493],.049);
    box(textile,[x,y+.286,z+.23],[w,.65,.15],.073,[.13,0,0]);
    box(leather,[x,y+.29,z+.167],[w*.81,.527,.127],.053,[.13,0,0]);
    box(textile,[x,y+.643,z+.253],[w*.672,.176,.153],.058,[.13,0,0]);
    for(const s of sides){
      box(textile,[x+s*w*.43,y+.282,z+.043],[w*.154,.461,.322],.039,[.17,0,0]);
      line(silver,[x+s*w*.31,sole,z],[x+s*w*.31,y-.059,z],.034);
      line(silver,[x+s*w*.31,y+.4,z+.337],[x+s*w*.31,y+.46,z+.39],.011);
    }
    line(silver,[x-w*.31,y+.46,z+.39],[x+w*.31,y+.46,z+.39],.011);
    for(let i=0;i<3;i++)box(textile,[x,y+.20+i*.073,z+.086+i*.01],[w*.64,.003,.009]);
  }
  function bench(x,y,z,width){
    box(textile,[x,(sole+y)*.5,z],[width,y-sole,.467],.035);
    box(leather,[x,y,z],[width,.136,.55],.058);
    box(textile,[x,y+.216,z+.237],[width,.519,.136],.059,[.15,0,0]);
    box(leather,[x,y+.198,z+.188],[width*.956,.37,.11],.051,[.15,0,0]);
    line(textile,[x-width*.44,y+.079,z-.194],[x+width*.44,y+.079,z-.194],.008);
    const n=Math.floor(width/.117);
    for(let i=1;i<n;i++){
      const p=x+(i/n-.5)*width;
      line(textile,[p,y+.079,z-.235],[p,y+.079,z+.135],.003);
      line(textile,[p,y+.071,z+.114],[p,y+.343,z+.155],.003);
    }
  }
  // Wraparound screens follow elliptical rails in plan. Taper the wings
  // to the coaming behind each seat, leaving a clear centre walk-through
  // for the bowrider.
  function windscreen(w,z,curve,y,rise,rake,tail,opening=0){
    for(const s of sides){
      const start=Math.asin(opening/w);
      const low=[],high=[];
      for(let i=0;i<=19;i++){
        const a=mix(start,pi/2,i/19),t=1-Math.cos(a);
        low.push([s*w*Math.sin(a),y-t*.083,z+curve*t]);
        high.push([s*(w-.094)*Math.sin(a),y+rise-t*.084,z+rake+curve*t]);
      }
      for(let i=1;i<=9;i++){
        const t=i/9;
        low.push([s*(w-.033*t),y-.083-.05*t,z+curve+tail*t]);
        high.push([s*(w-.094+.061*t),y+rise-.084-(rise+.047)*t**1.36,z+rake+curve+(tail-rake)*t]);
      }
      ribbon(top,low.map(([x,h,a])=>[x,h-.17,a]),low,s<0);
      ribbon(glass,low,high,s<0);
      const bright=wood?silver:navy;
      tube(bright,low,.024);tube(bright,high,.023);
      tube(silver,high.map(([x,y,z])=>[x,y+.013,z]),.011);
      for(const j of [0,16,19])line(bright,low[j],high[j],.014);
      if(!apache){
        line(black,low[3],blend(low[9],high[9],.48),.007);
        line(black,blend(low[9],high[9],.18),blend(low[9],high[9],.84),.009);
      }
    }
  }
  function transomPipes(x,y,z,r){
    for(const s of sides)for(const d of sides){
      const p=s*(x+d*r*1.19);
      cylinder(silver,[p,y,z+.065],r,.183,[pi/2,0,0]);
      cylinder(black,[p,y,z+.160],r*.76,.012,[pi/2,0,0]);
    }
  }
  function hatch(z,w,d){
    const h=rail(z,1,.07)[1];
    box(silver,[0,h+.016,z],[w,.051,d],.022,[.019,0,0]);
    box(black,[0,h+.039,z],[w-.042,.031,d-.052],.014,[.019,0,0]);
    box(screen,[0,h+.06,z],[w-.087,.014,d-.106],.006,[.019,0,0]);
    for(const s of sides)box(silver,[s*w*.342,h+.075,z+.46*d],[.124,.043,.049],.019);
  }
  if(wood){
    // Mahogany runabout with a split front bench, turquoise head rolls,
    // aft sunwell, stainless bathing ladder and recessed exhaust ports.
    windscreen(1.161,-1.23,.61,1.229,.516,.381,1.18);
    box(timber[2],[0,.917,-.857],[2.133,.65,.286],.048);
    helmPanel(-.53,1.115,-.646,1.021);wheel(-.57,1.09,-.265,.167);
    box(silver,[.54,1.104,-.659],[.659,.035,.086],.016);
    for(const z of [.031,1.044]){
      if(z<1){bench(-.583,.78,z,.702);bench(.425,.78,z,1.17);}
      else bench(0,.765,z,1.92);
    }
    box(timber[1],[0,.771,1.60],[1.94,.515,.406],.067);
    for(const s of sides){
      const x=s*.375;
      box(textile,[x,.984,2.54],[.744,.169,1.694],.059);
      box(leather,[x,1.029,2.54],[.675,.127,1.605],.061);
      box(textile,[x,1.139,1.915],[.701,.163,.33],.063,[.15,0,0]);
      for(let j=0;j<4;j++)line(textile,[x-.221+j*.147,1.096,2.112],[x-.221+j*.147,1.096,3.257],.004);
      tube(silver,[[s*.34,1.085,3.70],[s*.34,1.213,3.83],[s*.34,1.227,4.06],
        [s*.34,1.078,4.21],[s*.34,.58,4.342]],.023);
      box(timber[1],[s*.906,.892,.412],[.156,.267,2.11],.058);
      tube(silver,[[s*.814,1.051,.303],[s*.823,1.144,.418],[s*.823,1.141,.804],[s*.811,1.018,.906]],.015);
    }
    for(let i=0;i<3;i++)box(timber[3],[0,1.047-.211*i,4.214+.051*i],[.691,.048,.161],.023);
    transomPipes(.723,.481,D,.052);
    box(timber[1],[0,1.286,-3.15],[.584,.049,.52],.022,[.043,0,0]);
    box(timber[3],[0,1.311,-3.15],[.531,.033,.467],.015,[.043,0,0]);
    box(silver,[0,1.334,-3.32],[.163,.03,.044],.012);
    cylinder(silver,[0,1.189,3.761],.084,.056);
    line(silver,[0,1.092,3.764],[0,1.46,3.88],.012);
    cleat(rail(-3.69,1,0,.014));
    for(const x of [-.274,.274]){
      box(silver,[x,1.27,-1.467],[.141,.05,.256],.018);
      cylinder(silver,[x,1.313,-1.487],.047,.25,[pi/2,0,0]);
    }
  }
  if(apache){
    // Three standing bolsters, central helm, dual ram tabs and twin
    // raised induction scoops on the long split engine cover.
    windscreen(1.121,.285,.427,1.554,.269,.336,1.25);
    helmPanel(0,1.49,.74,2.027);wheel(0,1.47,1.14,.167);
    for(const x of [-.661,0,.661])chair(x,1.57,1.192,.634);
    hatch(-2.21,.86,.665);hatch(-4.116,.51,.405);
    transomPipes(.604,.894,D,.087);
    for(const s of sides){
      const x=.491*s;
      box(top,[x,1.438,4.048],[.943,.138,3.21],.055,[.021,0,0]);
      box(black,[x,1.542,4.09],[.781,.136,2.612],.065,[.018,0,0]);
      box(paint,[x,1.656,4.128],[.73,.219,2.594],.103,[.018,0,0]);
      box(black,[x,1.656,2.84],[.58,.12,.021],.009);
      for(let j=-2;j<=2;j++)box(silver,[x+j*.087,1.65,2.823],[.011,.108,.015]);
      for(let j=-2;j<=2;j++)box(black,[x,1.757,4.673+j*.088],[.50,.022,.042],.009,[.32,0,0]);
      box(silver,[s*.886,.361,D+.244],[.323,.041,.508],.018,[.066,0,0]);
      for(const d of sides){
        const a=s*.886+d*.092;
        line(silver,[a,.689,D],[a,.359,D+.294],.028);
      }
      line(black,[s*.946,1.43,2.51],[s*.954,2.257,2.701],.011);
      cylinder(silver,[s*.946,1.479,2.51],.037,.076);
    }
  }
  if(sport){
    // Bowrider with opening split screen, low forward lounge and a
    // separate swimming step on each side of the transom motor.
    windscreen(.949,-.613,.252,1.151,.431,.351,.781,.188);
    for(const s of sides){
      const x=s*.511;
      chair(x,.328,.795,.591);
      box(white,[x,.856,-.388],[.632,.705,.465],.086);
      box(black,[x,1.172,-.379],[.607,.13,.487],.062);
      if(s>0)helmPanel(x,1.07,-.224,.593);
      else {
        box(textile,[x,1.065,-.14],[.52,.184,.058],.027);
        tube(silver,[[x-.17,1.08,-.13],[x-.149,1.08,-.069],[x+.148,1.08,-.069],[x+.17,1.08,-.13]],.018);
      }
      box(textile,[x,.918,-.726],[.581,.472,.143],.052,[-.14,0,0]);
      box(white,[x,.609,-1.23],[.49,.215,1.134],.067);
      box(leather,[s*.469,.759,-1.26],[.454,.167,1.147],.074,[0,-s*.145,0]);
      box(textile,[s*.73,.934,-1.287],[.108,.244,1.02],.046,[0,s*.202,0]);
      tube(silver,full(-2.086,-.82,(z,t)=>rail(z,s,.874,.042+.085*Math.sin(pi*t))),.021);
      for(const z of [.072,1.07]){
        cylinder(silver,rail(z,s,.907,.014),.049,.021);
        cylinder(black,rail(z,s,.907,.025),.039,.014);
      }
      const foot=s*.64;
      box(white,[foot,.757,D+.146],[.578,.147,.355],.066);
      box(black,[foot,.831,D+.146],[.54,.029,.31],.014);
      for(let j=0;j<5;j++)box(textile,[foot,.849,D+.032+j*.057],[.501,.011,.043],.005);
    }
    bench(0,.758,1.607,1.564);
    box(textile,[0,.897,-1.943],[.684,.199,.277],.086);
    box(white,[0,.779,2.064],[1.572,.567,.265],.073);
    box(leather,[0,1.007,2.324],[1.624,.162,.584],.069);
    wheel(.511,1.045,.033,.151);
  }
  if(race){
    // Enclosed side-by-side coupe. Sills, glazing, roof and rear fairing
    // share each section, retaining visible pillars from the helm view.
    const rows=[
      [-.93,.522,1.371,1.461],[-.50,.706,1.367,1.57],[.011,.852,1.346,1.852],
      [.57,.944,1.326,2.073],[.959,.954,1.315,2.136],[1.41,.961,1.29,2.147],
      [1.894,.967,1.29,2.091],[2.267,.973,1.285,1.967],[2.83,.96,1.263,1.815],
      [3.58,.891,1.237,1.672],[4.42,.82,1.19,1.511],[5.16,.65,1.16,1.274]
    ];
    for(const s of sides){
      const cage=rows.map(([z,w,y,roof])=>[[s*w,y-.06,z],[s*w*.954,mix(y,roof,.29),z],
        [s*w*.759,mix(y,roof,.895),z],[s*w*.623,mix(y,roof,.981),z],[0,roof,z]]);
      for(let i=1;i<cage.length;i++){
        const a=cage[i-1],b=cage[i];
        for(let j=0;j<4;j++){
          let m=trim;
          if(j===1&&i>=2&&i<=6)m=glass;
          if(j>=2&&i>=2&&i<=4)m=glass;
          if(j===3&&i>=7)m=black;
          quad(m,a[j],a[j+1],b[j+1],b[j],s<0);
        }
      }
      for(const end of [0,cage.length-1]){
        const f=cage[end];
        for(let j=1;j<4;j++)quad(trim,f[4],f[j-1],f[j],f[4],end===0?s>0:s<0);
      }
      for(const j of [1,2,4])tube(black,cage.slice(1,j===4?5:7).map(f=>f[j]),.028);
      for(const i of [1,4,6])tube(black,cage[i].slice(1,i===6?3:5),.026);
      chair(s*.389,1.407,.933,.592);
      const x=s*1.081;
      box(black,[x,1.311,2.196],[.216,.223,1.178],.094,[.046,0,0]);
      for(let j=0;j<8;j++)box(silver,[x,1.415-j*.006,1.861+j*.097],[.174,.018,.036],.008,[.23,0,0]);
      box(black,[s*.679,1.254,4.671],[.721,.145,1.313],.071,[.049,0,0]);
      for(let j=0;j<9;j++)box(trim,[s*.752,1.334-j*.005,4.228+j*.106],[.404,.034,.064],.015,[.34,0,0]);
      box(black,[s*.526,1.229,5.363],[.089,.181,.252],.03,[.29,0,0]);
      line(black,[s*.893,1.684,.698],[s*1.134,1.732,.643],.023);
      box(trim,[s*1.183,1.73,.628],[.174,.077,.141],.032);
      box(silver,[s*1.183,1.73,.699],[.153,.062,.015],.007);
    }
    box(trim,[0,1.338,5.402],[2.174,.069,.321],.033,[.15,0,0]);
    box(black,[0,1.338,5.448],[1.687,.083,.237],.032,[.15,0,0]);
    helmPanel(0,1.411,.452,1.56);wheel(.39,1.39,.826,.151);
    hatch(-2.093,.931,.54);transomPipes(.769,.792,D,.077);
  }
  build();
  const lightsAtDusk=amount=>{
    for(const lamp of lights)lamp.emissiveIntensity=.75+amount*3;
    screen.emissiveIntensity=1+1.6*amount;
  };
  const boat={name,length,beam,height,mass,cg:cg.slice(),helm:helm.slice(),triangles,group,lightsAtDusk};
  const items=(spec.spacing?sides:[0]).map(s=>{
    const d={...makeDrive(spec.drive,boat),x:s*spec.spacing,hp:spec.hp};
    if(wood)d.y=.135;
    // Small race-helm travel on the narrow, high-powered deep V. Full
    // cruise-drive lock at racing speed can roll the hull over.
    if(apache)d.steer=7;
    d.thrust=Math.round(bollardThrust(d,boat));
    return d;
  });
  return {boat,items};
}
