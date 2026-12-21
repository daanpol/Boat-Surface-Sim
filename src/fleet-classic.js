import {installStockModel} from './shipyard.js';
// Original, approximate station plans for two historic boats and two
// design studies. Dimensions and power refer to representative versions,
// not offsets measured from the named vessels. All coordinates in metres.
import * as T from 'three';
import {yard} from './vessel.js';
import {outfit} from './classic-outfit.js';
import {deckHardware} from './classic-deck.js';
import {sign,cursive} from './classic-lettering.js';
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
    name:'Riva Aquarama Special',length:8.78,beam:2.60,height:1.26,
    mass:2600,cg:[0,.60,.84],helm:[-.57,1.844,-.06],drive:'shaft',hp:220,spacing:.54,
    lines:[[0,.012,1.02,1.15,1.26],[.02,.16,.63,.94,1.25],[.06,.36,.33,.68,1.24],
      [.15,.667,.14,.53,1.22],[.30,.903,.028,.43,1.17],[.48,1,0,.38,1.10],
      [.65,.993,0,.346,1.03],[.82,.925,.015,.32,.998],[.94,.852,.026,.29,1.005],
      [1,.773,.037,.27,1.025]]
  },
  sport:{
    name:'Sea Ray SPX 190 OB',length:5.944,beam:2.54,height:1.14,
    mass:1180,cg:[0,.53,.58],helm:[.596,1.725,.454],drive:'mercury',hp:115,spacing:0,
    lines:[[0,.03,.87,1.00,1.14],[.04,.331,.43,.67,1.14],[.13,.685,.18,.54,1.13],
      [.26,.888,.034,.419,1.096],[.46,1,0,.348,1.04],[.65,.994,0,.31,.98],
      [.88,.953,0,.288,.92],[1,.903,0,.277,.89]]
  },
  offshore:{
    name:'Cigarette 42X',length:12.65,beam:2.44,height:1.39,
    mass:4680,cg:[0,.68,1.53],helm:[.39,1.82,1.24],drive:'stern',hp:860,spacing:.49,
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
  // The pressure shell includes a sealed cap. The Blender model carries
  // the open cockpit, crew stations and deck fittings.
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

export function makeClassic(id){
  if(!Object.hasOwn(plans,id))throw Error('Unknown hull plan');
  const spec=plans[id];
  const {name,length,beam,height,mass,cg,helm}=spec;
  const apache=id==='warpath',wood=id==='aquarama',sport=id==='sport',race=id==='offshore';
  const group=new T.Group();
  group.name=name;
  const {section,triangles}=form(spec,wood),D=length/2;
  const lightsAtDusk=installStockModel(id,group)?group.lightsAtDusk:legacyShell();
  function legacyShell(){
  const {finish,geometry,box,tube,tubeLine:line,cylinder,quad,ribbon,build}=yard(group);
  const coat=surface=>({surface});
  const silver=finish(0xd8e3e5,.142,.74,coat('chrome')),black=finish(0x0b121e,.37,.11,coat('rubber'));
  const navy=finish(0x072145,.21,.18,coat('paint')),white=finish(0xfffcf4,.22,.11,coat('paint'));
  const trim=finish(wood?0x47c7b9:apache?0xf8ab4a:race?0xf14716:0x34d9c9,.23,.14,coat('paint'));
  const paint=finish(wood?0x7d2f15:apache?0x12488e:race?0x1b2c40:0x006f83,.23,.14,coat(wood?'mahogany':'paint'));
  const top=apache?finish(0xe5bb7d,.25,.09,coat('paint')):wood?paint:race?trim:white;
  const leather=finish(wood?0xffeed6:apache?0xecd2a2:race?0x333e4b:0xf0f0ea,.56,0,coat('leather'));
  const textile=finish(wood?0x23acac:apache?0x10437a:race?0xe3461e:0x566270,.59,0,coat('leather'));
  const glass=finish(wood?0x6dbaba:0x304966,.12,.19,{transparent:true,opacity:race?.90:wood?.23:.50,
    depthWrite:false,side:race?T.FrontSide:T.DoubleSide,surface:'glass'});
  const screen=finish(0x13314a,.16,.3,{emissive:0x0f3040});
  const lights=[0xf83223,0x04c581].map(color=>finish(color,.2,0,{emissive:color,emissiveIntensity:.75}));
  const timber=wood?[0x96401e,0x7d2b11,0x883318,0xaa5024,0x963b1b].map(c=>finish(c,.18,.065,coat('mahogany'))):[];
  const hard=wood?timber[1]:finish(0x202731,.285,.23,coat('carbon'));
  const red=finish(0xc52020,.24,.14,coat('paint'));
  const alloy=finish(0x98a7ab,.28,.59,coat('alloy'));
  const teak=wood?timber[2]:sport?finish(0xc29467,.53,.025,coat('teak')):hard;
  const inset=finish(0x090d11,.7);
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
    // Continue the waterline and planks across the stern. Split the end
    // faces on the chine so the antifouling stops at the boot stripe.
    for(const z of [-D,D]){
      const f=station(z,s),flip=s*z<0;
      const centre=p=>[0,p[1],z],root=centre(f[3]);
      const band=(m,a,b)=>quad(m,centre(a),a,b,centre(b),flip);
      for(let j=1;j<=3;j++)quad(bottom,root,f[j-1],f[j],root,flip);
      const at=t=>blend(f[3],f[4],t);
      if(wood){
        band(white,f[3],at(.23));band(trim,at(.23),at(.352));
        band(white,at(.352),at(.40));band(paint,at(.40),at(.48));band(timber[2],at(.48),f[4]);
        for(let k=0;k<6;k++)band(timber[[2,4,0,2,4,1][k]],blend(f[4],f[5],k/6),blend(f[4],f[5],(k+1)/6));
        if(z>0)line(silver,centre(at(.40)),at(.40),.012);
      }else{
        band(sport?white:paint,f[3],at(.31));band(trim,at(.31),at(.4));
        band(paint,at(.4),f[4]);band(paint,f[4],f[5]);
      }
      band(wood?timber[1]:top,f[5],f[6]);band(top,f[6],f[7]);
      if(z>0)line(silver,f[6],f[7],.012);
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
      const shape=t=>.51-.30*Math.sin(t*pi*.94);
      graphic(top,-5.7,D,shape,t=>.122*Math.sin(pi*t*.96));
      graphic(white,-5.7,D,t=>shape(t)+.15*Math.sin(pi*t*.96),t=>.014);
      graphic(navy,-5.7,D,t=>shape(t)-.162*Math.sin(pi*t*.96),t=>.017);
      graphic(top,-5.6,D,()=>.866,()=>.041);
      // A broken chevron fan separates the forward name from the team mark.
      for(let j=0;j<7;j++){
        const a=1.07+j*.297;
        graphic([white,red,top][j%3],a,a+1.24,t=>.809-.57*t,t=>.083*Math.sin(pi*t),.013);
      }
      const title=offset=>(u,v)=>hull(-.96-s*u,.616+v,offset);
      sign(quad,white,'WARPATH',3.76,.30,title(.018),.244,.24);
      sign(quad,red,'WARPATH',3.76,.30,title(.024),.149,.24);
      sign(quad,top,'TEAM',1.005,.076,(u,v)=>hull(4.865-s*u,.757+v,.016),.175);
      sign(quad,white,'APACHE',2.12,.148,(u,v)=>hull(4.865-s*u,.594+v,.019),.207);
      // Race identification panel follows the bow flare.
      graphic(navy,-4.40,-3.18,()=>.56,()=>.322,.013);
      graphic(white,-4.38,-3.20,()=>.56,()=>.294,.019);
      sign(quad,navy,'69',.824,.394,(u,v)=>hull(-3.79-s*u,.56+v,.028),.212);
    }
    if(sport){
      const flank=t=>.622-.295*Math.sin(t*pi);
      graphic(white,-2.36,D,flank,t=>.14*Math.sin(pi*t));
      graphic(trim,-2.37,D,t=>flank(t)+.176*Math.sin(pi*t),t=>.034*Math.sin(pi*t),.010);
      graphic(navy,-2.35,D,t=>.222-.055*Math.sin(pi*t),t=>.096*Math.sin(pi*t),.013);
      tube(black,full(-2.10,D,z=>hull(z,.846,.01)),.017);
      sign(quad,silver,'SPORT',.766,.132,(u,v)=>hull(1.235-s*u,.676+v,.021),.19);
      sign(quad,white,'19',.258,.134,(u,v)=>hull(1.235-s*(u+.596),.676+v,.021));
    }
    if(race){
      // A diagonal split climbs from the spray rail to the rear shoulder.
      const dart=t=>.43-.222*Math.sin(pi*t)+.145*t;
      graphic(trim,-5.33,D,dart,t=>.193*t+.028);
      graphic(white,-5.20,D,t=>dart(t)+.261*t+.062,t=>.014);
      graphic(black,-5.05,D,t=>dart(t)-.23*t-.032,t=>.018);
      graphic(black,-3.91,-2.546,()=>.56,()=>.318,.015);
      sign(quad,white,'38',.84,.439,(u,v)=>hull(-3.228-s*u,.56+v,.022),.199);
      const badge=offset=>(u,v)=>hull(-.242-s*u,.637+v,offset);
      sign(quad,black,'VORTEX',3.05,.25,badge(.018),.27,.33);
      sign(quad,white,'VORTEX',3.05,.25,badge(.025),.177,.33);
      for(let j=0;j<6;j++){
        const a=1.513+.359*j;
        graphic(j%3===0?white:j%3===1?black:navy,a,a+1.62,t=>.802-.538*t,t=>.085*Math.sin(pi*t),.017);
      }
      sign(quad,white,'OFFSHORE',1.30,.096,(u,v)=>hull(4.985-s*u,.602+v,.026),.17,.23);
    }
    if(wood){
      for(const z of [-2.49,.62,2.77]){
        for(const [m,r,gap] of [[silver,.037,.005],[inset,.023,.016]])
          cylinder(m,hull(z,.819,gap),r,.019,[0,0,pi/2]);
      }
      cursive(tube,silver,(a,b)=>hull(3.127-s*a,.628+b,.025),.158);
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
  const tools={finish,geometry,box,tube,tubeLine:line,cylinder,quad,ribbon};
  const finishes={silver,black,leather,textile,hard,screen,red,trim,alloy,inset,white,teak,paint,top,navy};
  const {wheel,helmPanel,chair,bench,ring}=outfit(tools,finishes,sole,{wood,sport,apache,race});
  deckHardware(tools,finishes,{rail,sole,D,wood,sport,apache,race});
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
      cylinder(black,[p,y,z+.012],r*1.25,.04,[pi/2,0,0]);
      cylinder(alloy,[p,y,z+.023],r*1.21,.026,[pi/2,0,0]);
      cylinder(silver,[p,y,z+.065],r,.183,[pi/2,0,0]);
      ring(silver,[p,y,z+.157],r*.896,r*.099);
      ring(black,[p,y,z+.163],r*.786,r*.058);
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
        const mid=[0,f[0][1],f[0][2]];
        quad(trim,mid,f[0],f[4],mid,end===0?s>0:s<0);
        for(let j=1;j<4;j++)quad(trim,f[4],f[j-1],f[j],f[4],end===0?s>0:s<0);
      }
      // Twin flush roof hatches and gilled carbon extractors. Project
      // their outlines onto the same stations as the fastback panels.
      const crown=(x,z,dy=.009)=>{
        const i=rows.findIndex(a=>a[0]>=z);
        const a=rows[i-1],b=rows[i],t=(z-a[0])/(b[0]-a[0]);
        const [,w,y,h]=a.map((v,k)=>mix(v,b[k],t));
        return [s*x,h-.019*(h-y)*x/(.623*w)+dy,z];
      };
      const path=(x,a,b,h)=>full(a,b,z=>crown(x,z,h),12);
      const patch=(m,x1,x2,a,b,h)=>ribbon(m,path(x1,a,b,h),path(x2,a,b,h),s>0);
      patch(black,.045,.528,1.04,1.785,.009);
      patch(trim,.064,.509,1.059,1.766,.015);
      line(alloy,crown(.119,1.529,.021),crown(.119,1.677,.021),.012);
      for(const z of [1.209,1.62])line(silver,crown(.517,z-.057,.023),crown(.517,z+.057,.023),.013);
      patch(hard,.006,.394,1.91,5.151,.009);
      patch(white,.372,.393,1.92,5.151,.012);
      patch(trim,.016,.046,1.92,5.151,.012);
      patch(inset,.076,.336,2.273,3.456,.014);
      for(let j=0;j<9;j++){
        const z=2.3+j*.128;
        quad(paint,crown(.066,z,.018),crown(.066,z+.083,.066),
          crown(.347,z+.071,.059),crown(.347,z-.032,.018),s<0);
        line(alloy,crown(.066,z+.083,.066),crown(.347,z+.071,.059),.005);
      }
      for(const j of [1,2,4])tube(black,cage.slice(1,j===4?5:7).map(f=>f[j]),.028);
      for(const i of [1,4,6])tube(black,cage[i].slice(1,i===6?3:5),.026);
      chair(s*.389,1.407,.933,.592);
      line(black,[s*.893,1.684,.698],[s*1.134,1.732,.643],.023);
      box(trim,[s*1.183,1.73,.628],[.174,.077,.141],.032);
      box(silver,[s*1.183,1.73,.699],[.153,.062,.015],.007);
    }
    helmPanel(0,1.411,.452,1.56);wheel(.39,1.39,.826,.151);
    hatch(-2.093,.931,.54);transomPipes(.769,.792,D,.077);
  }
  build();
  return amount=>{
    for(const lamp of lights)lamp.emissiveIntensity=.75+amount*3;
    screen.emissiveIntensity=1+1.6*amount;
  };
  }
  const boat={name,length,beam,height,mass,cg:cg.slice(),helm:(group.helmRig?.eye??helm).slice(),triangles,group,lightsAtDusk,planingHull:true};
  const items=(spec.spacing?sides:[0]).map(s=>{
    const d={...makeDrive(spec.drive,boat),x:s*spec.spacing,hp:spec.hp};
    if(wood)d.y=.135;
    // Small race-helm travel on the narrow, high-powered deep V. Full
    // cruise-drive lock at racing speed can roll the hull over.
    if(apache)d.steer=7;
    if(race)d.steer=10;
    d.thrust=Math.round(bollardThrust(d,boat));
    return d;
  });
  return {boat,items};
}
