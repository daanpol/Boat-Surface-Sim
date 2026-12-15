// Original racing and recreational study hulls. Local coordinates in
// metres, +X starboard, -Z forward, keel datum Y=0. Dimensions, load cases
// and appendages are representative starting estimates for editing.
import * as T from 'three';
import {yard} from './vessel.js';
import {makeDrive,bollardThrust} from './drives.js';

const lerp=(a,b,t)=>a+(b-a)*t;
const blend=(a,b,t)=>a.map((x,i)=>lerp(x,b[i],t));
const mirror=(p,s)=>[s*p[0],p[1],p[2]];
const {PI}=Math;

// Z, inner breadth, outer breadth, pad height, chine rise, gunwale,
// outer tunnel roof, central underbody, deck crown. The prongs ahead
// of the bridge are lofted and capped separately so a real wave can
// pass between their inside faces without meeting an invisible plate.
const classes={
  unlimited:{
    name:'Unlimited hydroplane',length:9.2,beam:4.35,height:1.04,
    mass:3050,cg:[0,.59,.61],helm:[0,1.402,-2.14],
    base:0xe32d19,accent:0xffae0b,contrast:0x151e34,join:-3.24,
    lines:[
      [-4.6,1.72,1.77,.68,.018,.77,.735,.712,.79],
      [-4.36,1.55,1.933,.495,.06,.795,.65,.60,.82],
      [-3.91,1.37,2.035,.312,.13,.853,.63,.58,.89],
      [-3.24,1.27,2.120,.158,.166,.91,.58,.43,.97],
      [-2.27,1.23,2.168,.052,.175,.94,.523,.27,1.04],
      [-1.25,1.22,2.175,.004,.161,.916,.494,.214,1.015],
      [-.68,1.225,2.169,0,.148,.895,.48,.175,.983],
      [-.52,1.235,2.165,.029,.145,.885,.478,.164,.976],
      [-.43,1.245,2.161,.264,.095,.877,.478,.159,.966],
      [.31,1.31,2.144,.335,.072,.816,.465,.126,.927],
      [1.68,1.385,2.084,.335,.065,.745,.446,.09,.855],
      [2.91,1.482,2.033,.317,.057,.701,.424,.044,.795],
      [3.8,1.525,2.014,.297,.046,.68,.404,.015,.76],
      [4.6,1.554,2.002,.263,.04,.65,.38,0,.729]
    ]
  },
  f1:{
    name:'F1 tunnel racer',length:5.2,beam:2.20,height:.705,
    mass:550,cg:[0,.405,.72],helm:[0,1.079,-.53],
    base:0x086afa,accent:0xd9ff30,contrast:0x111939,join:-1.7,
    lines:[
      [-2.6,.863,.898,.448,.015,.515,.491,.43,.525],
      [-2.48,.778,.949,.367,.04,.559,.469,.403,.57],
      [-2.2,.714,1.016,.263,.077,.599,.456,.385,.625],
      [-1.7,.616,1.068,.123,.114,.664,.435,.352,.701],
      [-1.09,.593,1.093,.052,.131,.654,.382,.312,.705],
      [-.24,.597,1.10,.01,.123,.602,.34,.292,.656],
      [.52,.601,1.094,0,.112,.541,.3,.26,.61],
      [1.31,.61,1.083,0,.101,.481,.275,.228,.544],
      [2.12,.628,1.073,0,.083,.446,.256,.2,.496],
      [2.6,.639,1.063,0,.077,.402,.242,.173,.458]
    ]
  },
  cat:{
    name:'Offshore tunnel cat',length:10.4,beam:3.20,height:1.39,
    mass:3550,cg:[0,.754,1.49],helm:[.43,1.748,.38],
    base:0xf5f3ed,accent:0xf53f24,contrast:0x0b3245,join:-3.32,
    lines:[
      [-5.2,1.026,1.081,.971,.037,1.129,1.042,.96,1.154],
      [-4.97,.955,1.188,.765,.092,1.16,.965,.871,1.19],
      [-4.64,.851,1.28,.565,.163,1.207,.898,.835,1.255],
      [-4.05,.757,1.393,.382,.209,1.252,.835,.783,1.336],
      [-3.32,.68,1.474,.246,.242,1.305,.772,.739,1.368],
      [-2.52,.648,1.533,.139,.264,1.325,.721,.69,1.39],
      [-1.44,.634,1.579,.055,.264,1.315,.676,.638,1.365],
      [-.22,.643,1.598,.012,.246,1.278,.657,.587,1.315],
      [1.07,.649,1.6,0,.246,1.221,.616,.529,1.268],
      [2.6,.669,1.585,0,.219,1.144,.579,.513,1.2],
      [3.8,.687,1.566,0,.215,1.092,.559,.49,1.133],
      [5.2,.699,1.541,0,.201,1.025,.541,.48,1.061]
    ]
  },
  pwc:{
    name:'Water scooter',length:3.32,beam:1.24,height:.81,
    mass:475,cg:[0,.435,.44],helm:[0,1.50,.225],
    base:0x04c9bc,accent:0xeffd43,contrast:0x122431,
    // Z, half-breadth, keel rise, chine, rub rail, deck.
    lines:[
      [-1.66,.044,.553,.618,.706,.721],[-1.58,.207,.396,.532,.723,.751],
      [-1.42,.353,.261,.456,.744,.789],[-1.19,.483,.152,.398,.746,.81],
      [-.92,.557,.081,.337,.72,.776],[-.568,.603,.029,.284,.666,.688],
      [-.31,.619,.007,.247,.618,.625],[.16,.62,0,.208,.572,.568],
      [.64,.608,0,.184,.539,.525],[1.16,.59,0,.161,.498,.477],
      [1.53,.552,0,.158,.467,.451],[1.66,.507,.015,.171,.442,.422]
    ]
  }
};

// Monotonic cubic interpolation keeps pad edges, contact planes and
// extremal beam at the designed station values.
function interpolate(lines,z){
  const n=lines.length-1;
  let i=0;
  while(i<n-1 && z>lines[i+1][0])i++;
  const dz=j=>lines[j+1][0]-lines[j][0];
  const d=dz(i),t=(z-lines[i][0])/d;
  return lines[i].map((v,col)=>{
    if(!col)return z;
    const slope=j=>(lines[j+1][col]-lines[j][col])/dz(j);
    function tangent(j){
      if(j===0||j===n)return slope(j===0?0:n-1);
      const a=slope(j-1),b=slope(j);
      return a*b>0?2*a*b/(a+b):0;
    }
    return lerp(v,lines[i+1][col],t*t*(3-2*t))+d*t*(1-t)*((1-t)*tangent(i)-t*tangent(i+1));
  });
}
function frame(d,z){
  const [,b,c,k,h,r,a,y,deck]=interpolate(d.lines,z);
  if(!d.join){
    const keel=c,chine=k;
    return [[0,keel],[b*.17,keel+.013],[b*.55,lerp(keel,chine,.48)],
      [b*.859,chine],[b*.911,chine-.014],[b*.977,lerp(chine,h,.70)],
      [b,h-.025],[b*.994,h],[b*.956,h+.018],[b*.845,r],
      [b*.43,r],[0,r]].map(([x,Y])=>[x,Y,z]);
  }
  const w=c-b;
  // 3 and 11 are the lower and upper inner corner of each sponson.
  return [[0,y],[.322*b,lerp(y,a,.14)],[.539*b,lerp(y,a,.87)],[b,a],
    [b+.049*w,lerp(a,k,.83)],[b+.128*w,k],[b+.371*w,k+.002],
    [b+.884*w,k+h],[b+.951*w,k+.961*h],[c,r-.20*(r-k-h)],
    [c-.087*w,r],[b,r+.21*(deck-r)],[0,deck]].map(([x,Y])=>[x,Y,z]);
}

// All section edges have a matching opposite edge, including the front
// bridge bulkhead and both separate closed bows. The coarser pressure
// shell and the visible loft use the same equations at different pitches.
function hull(id,d,f,m){
  const shell=[];
  function loft(display){
    const step=d.length/(display?70:24);
    const sections=d.lines.slice(1).flatMap(([z],i)=>{
      const start=d.lines[i][0],count=Math.ceil((z-start)/step);
      return Array.from({length:count},(_,j)=>frame(d,lerp(start,z,j/count)));
    }).concat([frame(d,d.length/2)]);
    const atJoin=d.join?sections.findIndex(a=>a[0][2]===d.join):0;
    for(const s of [-1,1]){
      const frames=sections.map(row=>row.map(p=>mirror(p,s)));
      function tri(a,b,c,material,back=false){
        if((s<0)!==back)[b,c]=[c,b];
        if(display)f.quad(material,a,b,c,a);
        else shell.push(...a,...b,...c);
      }
      function cap(row,bow){
        const shape=row.map(([x,y])=>new T.Vector2(x*s,y));
        for(const [a,b,c] of T.ShapeUtils.triangulateShape(shape,[]))
          tri(row[a],row[b],row[c],bow?m.base:m.carbon,bow);
      }
      const bow=frames[0],stern=frames.at(-1),join=frames[atJoin];
      if(d.join){
        cap(bow.slice(3,12),true);
        cap([...join.slice(0,4),...join.slice(11)],true);
      }else cap(bow,true);
      cap(stern,false);
      for(let j=0;j<bow.length-1;j++){
        const start=d.join&&(j<3||j>=11)?atJoin:0;
        const span=frames.slice(start);
        if(!display){
          for(let k=1;k<span.length;k++){
            const l=span[k-1],r=span[k];
            tri(l[j],l[j+1],r[j+1]);tri(r[j+1],r[j],l[j]);
          }
          continue;
        }
        // Panel seams and sheer stripes are interpolated on each curved
        // face. No hovering decals or flat rectangular hull proxies.
        function coat(mat,t=0,u=1){
          const edge=frac=>span.map((row,i)=>blend(row[j],row[j+1],typeof frac==='function'?frac(row[j][2],i):frac));
          f.ribbon(mat,edge(t),edge(u),s<0);
        }
        if(!d.join){
          if(j<5)coat(m.dark);
          if(j===5)coat(m.base);
          if(j===6||j===7)coat(m.carbon);
          if(j===8)coat(m.base);
          if(j>8)coat(m.dark);
        }else if(j===8){
          const point=z=>.5+.24*Math.sin(z*PI*2/d.length+.75);
          coat(m.contrast,0,z=>point(z)-.067);
          coat(m.accent,z=>point(z)-.067,z=>point(z)+.055);
          coat(m.base,z=>point(z)+.055);
        }else if(j===10){
          coat(m.base,0,.185);coat(m.accent,.185,.217);
          coat(m.contrast,.217,.437);coat(m.accent,.437,.502);
          coat(m.base,.502);
        }else if(j===11 && id!=='cat'){
          coat(m.base,0,.074);coat(m.accent,.074,.11);coat(m.base,.11);
        }else coat(j<=3||j===7?m.carbon:j<7?m.dark:j===9?m.base:m.white);
      }
      if(d.join){
        if(display)f.ribbon(m.carbon,frames.slice(0,atJoin+1).map(row=>row[11]),
          frames.slice(0,atJoin+1).map(row=>row[3]),s<0);
        if(!display)for(let k=1;k<=atJoin;k++){
          const a=frames[k-1],b=frames[k];
          tri(a[11],a[3],b[3]);tri(b[3],b[11],a[11]);
        }
      }
      if(display){
        f.tube(m.carbon,frames.map(row=>row[d.join?9:6]),d.length*.0024);
        f.tube(m.silver,frames.map(row=>row[d.join?10:7]),d.length*.00135);
      }
    }
  }
  loft(false);loft(true);
  return new Float32Array(shell);
}

function fittings(id,d,f,m){
  if(id==='unlimited'||id==='f1')racing(d,f,m,id==='unlimited');
  if(id==='pwc')scooter(d,f,m);
  if(id==='cat')cruiser(d,f,m);
}

export function makeRace(id){
  if(!Object.hasOwn(classes,id))throw Error('Unknown race hull');
  const d=classes[id],group=new T.Group();
  group.name=d.name;
  const f=yard(group),paint=color=>f.finish(color,.255,.19);
  const m={
    base:paint(d.base),accent:paint(d.accent),contrast:paint(d.contrast),
    white:paint(0xfafbf7),silver:f.finish(0xd2dbe3,.20,.67),
    dark:f.finish(0x12161a,.43,.12),carbon:f.finish(0x252f39,.30,.34),
    glass:f.finish(0x0b243a,.125,.55,{side:T.FrontSide}),
    screen:f.finish(0x0d293e,.22,.21,{emissive:0x087d99}),
    port:f.finish(0xf53218,.25,.19,{emissive:0xc41c04}),
    starboard:f.finish(0x10ee99,.25,.19,{emissive:0x02c941})
  };
  const triangles=hull(id,d,f,m);
  fittings(id,d,f,m);
  f.build();
  const boat={group,name:d.name,triangles,length:d.length,beam:d.beam,height:d.height,
    mass:d.mass,cg:[...d.cg],helm:[...d.helm],
    lightsAtDusk(amount){
      m.screen.emissiveIntensity=.9+1.6*amount;
      m.port.emissiveIntensity=m.starboard.emissiveIntensity=.6+4*amount;
    }};
  const items=[];
  function drive(type,hp,y,x=0){
    const unit={...makeDrive(type,boat),x,y,hp};
    unit.thrust=Math.round(bollardThrust(unit,boat));
    items.push(unit);
  }
  if(id==='cat')for(const s of [-1,1])drive('mercury',450,.534,1.035*s);
  if(id==='f1')drive('mercury',360,.332);
  if(id==='pwc'){
    drive('jet',170,.10);
    items[0].steer=40;
  }
  if(id==='unlimited')drive('arneson',2700,.11);
  return {boat,items};
}

// Half-elliptical cross sections form the race cockpit, engine blisters
// and saddle. End faces are buried beneath the adjacent fairing or closed
// with an inset. The cockpit glass is outward facing for the driver's view.
function fairing(f,sections,material,trim,thickness=.015,offset=0){
  const spread=(row,s,a)=>{
    const [z,w,b,h]=row;
    return [offset+s*w*Math.sin(a),lerp(b,h,Math.cos(a)),z];
  };
  const rows=sections.slice(1).flatMap(([z],i)=>
    [0,1,2].map(n=>interpolate(sections,lerp(sections[i][0],z,n/3)))).concat([sections.at(-1)]);
  for(const s of [-1,1]){
    for(let i=0;i<10;i++){
      const side=a=>rows.map(row=>spread(row,s,PI*.05*a));
      const mat=typeof material==='function'?material(i):material;
      f.ribbon(mat,side(i),side(i+1),s>0);
    }
    if(trim)f.tube(trim,rows.map(row=>spread(row,s,PI*.485)),thickness,8);
  }
  for(const front of [true,false]){
    const row=front?rows[0]:rows.at(-1);
    const loop=Array.from({length:25},(_,j)=>spread(row,1,(j-12)*PI/24));
    const mat=typeof material==='function'?material(4):material;
    if(trim)f.tube(trim,loop,thickness,8);
    for(let i=1;i<loop.length;i++){
      const p=[offset,row[2],row[0]];
      f.quad(mat,p,loop[i-1],loop[i],p,!front);
    }
  }
}

function helm(f,m,location,r){
  const [x,y,z]=location,h=y-r*1.6,w=z-r*2.35;
  f.box(m.dark,[x,h,w-r*.84],[r*2.7,r*1.65,r],r*.23);
  f.box(m.screen,[x,h+r*.44,w-.28*r],[r*1.85,r*.56,r*.14],r*.068,[.2,0,0]);
  for(let i=-3;i<=3;i++)f.box(i<2?m.white:m.accent,[x+i*r*.21,h+r*.49,w-r*.19],[r*.1,r*.057,r*.035]);
  f.cylinder(m.carbon,[x,h,w-r*.35],.18*r,r*.9,[PI/2,0,0]);
  f.geometry(m.dark,new T.TorusGeometry(r,r*.12,8,36),[x,h,w],[-.27,0,0]);
  for(const a of [.07,PI-.07,-PI/2])f.tubeLine(m.silver,[x,h,w],[x+r*Math.cos(a),h+r*.957*Math.sin(a),w-r*.267*Math.sin(a)],r*.071);
  f.cylinder(m.carbon,[x,h,w+.02*r],r*.236,.15*r,[PI/2,0,0]);
}

// Racing numerals, drawn as solid geometry on the swept side plates.
function numeral(f,mat,n,center,s,h){
  const [x,y,z]=center;
  const corners=[[-.29,.5],[.29,.5],[.29,0],[.29,-.5],[-.29,-.5],[-.29,0]];
  const bars=[[0,1],[1,2],[2,3],[3,4],[4,5],[5,0],[5,2]];
  const code=['012345','12','01643','01623','5612','05623','056432','012','0123456','012356'][n];
  function p(a,b){return [x,y+b*h,z-s*h*(a+b*.12)];}
  for(const index of code){
    const [u,v]=bars[index], [a,b]=corners[u],[c,d]=corners[v];
    const l=Math.min(a,c)-.073,r=Math.max(a,c)+.073;
    const top=Math.max(b,d)+.073,bottom=Math.min(b,d)-.073;
    f.quad(mat,p(l,top),p(r,top),p(r,bottom),p(l,bottom),s>0);
  }
}

function racing(d,f,m,big){
  const canopy=big?
    [[-3.18,.108,.963,1.003],[-2.96,.28,.988,1.156],[-2.61,.373,1.023,1.409],
      [-2.16,.403,1.025,1.56],[-1.85,.412,1.027,1.594],[-1.64,.421,1.015,1.58]]:
    [[-1.687,.105,.69,.74],[-1.487,.205,.696,.826],[-1.152,.305,.692,1.054],
      [-.771,.338,.672,1.212],[-.374,.341,.648,1.238],[-.266,.343,.641,1.235]];
  const blister=big?
    [[-1.65,.43,1.002,1.595],[-1.28,.473,.958,1.594],[-1.01,.487,.928,1.478],
      [-.241,.54,.869,1.336],[.509,.584,.783,1.297],[2.943,.553,.665,1.127],[4.58,.44,.636,.994]]:
    [[-.278,.358,.591,1.26],[.107,.354,.566,1.187],[.579,.355,.532,1.017],
      [1.223,.313,.472,.882],[1.896,.267,.441,.693],[2.484,.224,.421,.552]];
  const trim=big?.021:.014;
  fairing(f,canopy,m.glass,m.contrast,trim);
  fairing(f,blister,i=>i===4?m.white:i===5?m.accent:i>7?m.contrast:m.base,m.contrast,trim);
  for(const s of [-1,1]){
    f.tube(m.accent,canopy.map(([z,w,b,h])=>[s*w*.169,b+.991*(h-b),z]),trim*.45);
    f.tube(m.base,canopy.map(([z,w,b,h])=>[s*w*.981,b+.236*(h-b),z]),trim);
    const marker=frame(d,big?-1.4:-.39)[10];
    f.box(s<0?m.port:m.starboard,[s*marker[0],marker[1]+.012,marker[2]],[.053,.028,.147],.012);
    const c=big?1:.66,baseZ=big?-.642:.37,y=big?1.118:.764;
    for(let j=0;j<5;j++)f.box(m.dark,[s*(big?.503:.344),y-j*.023*c,baseZ+j*.132*c],
      [.057*c,.21*c,.071*c],.023*c,[.51,0,0]);
    if(!big){
      // Low vertical fences aft of the driver, including race numbers.
      const p=(y,z,delta=0)=>[s*(.906+delta),y,z];
      const side=(a,b,c,d,mat)=>f.quad(mat,a,b,c,d,s<0);
      side(p(.52,.63),p(.866,1.43),p(.894,2.411),p(.385,2.49),m.contrast);
      side(p(.61,.872,.005),p(.732,1.136,.005),p(.512,2.48,.005),p(.453,2.48,.005),m.accent);
      f.tubeLine(m.base,p(.866,1.43),p(.894,2.411),.016);
      numeral(f,m.white,2,p(.744,1.952+s*.106,.009),s,.213);
      numeral(f,m.white,7,p(.744,1.952-s*.106,.009),s,.213);
      f.box(m.carbon,p(.474,2.315),[.061,.101,.359],.024);
      f.box(m.silver,p(.52,1.396),[.071,.092,.218],.026);
    }
  }
  helm(f,m,d.helm,big?.16:.127);
  if(!big){
    f.box(m.carbon,[0,.582,-1.974],[1.31,.069,.294],.028,[.093,0,0]);
    f.box(m.accent,[0,.593,-2.116],[1.31,.056,.046],.02,[.093,0,0]);
    f.box(m.dark,[0,.365,2.626],[.41,.349,.08],.02);
    return;
  }
  // Forward canard, raised turbine induction duct and aft jet-pipe.
  f.box(m.base,[0,.705,-3.666],[2.816,.102,.592],.049,[.083,0,0]);
  f.box(m.accent,[0,.73,-3.94],[2.851,.107,.099],.043,[.083,0,0]);
  for(const x of [-.979,.979])f.box(m.carbon,[x,.73,-3.639],[.046,.137,.692],.019,[.083,0,0]);
  fairing(f,[[-.633,.391,1.206,1.719],[-.305,.421,1.132,1.751],[.55,.517,.991,1.573],
    [1.675,.478,.92,1.301],[2.861,.318,.826,1.151]],i=>i<7?m.base:m.contrast,m.carbon,.019);
  fairing(f,[[-.662,.327,1.265,1.657],[-.629,.327,1.265,1.657]],m.dark,m.silver,.012);
  for(const x of [-.231,-.158,-.079,0,.079,.158,.231])
    f.box(m.carbon,[x,1.408-.43*x*x,-.67],[.027,.255-.91*x*x,.031],.009);
  for(const [z,r,l,mat] of [[4.216,.366,.886,m.carbon],[4.59,.334,.416,m.silver],[4.797,.302,.017,m.dark]])
    f.cylinder(mat,[0,.835,z],r,l,[PI/2,0,0]);
  f.geometry(m.silver,new T.TorusGeometry(.298,.013,8,34),[0,.835,4.809]);
  f.geometry(m.carbon,new T.TorusGeometry(.2,.024,8,32),[0,.835,4.809]);
  for(const s of [-1,1]){
    const p=(y,z,delta=0)=>[s*(1.744+delta),y,z];
    const paint=(mat,t,u)=>{
      const left=q=>p(.69+q*1.30,2.04+q*1.48,q===1?0:.002);
      const right=q=>p(.56+q*1.43,4.47+q*.17,q===1?0:.002);
      f.quad(mat,left(t),left(u),right(u),right(t),s<0);
    };
    paint(m.base,0,.23);paint(m.accent,.23,.341);paint(m.contrast,.341,.904);paint(m.accent,.904,1);
    f.tubeLine(m.base,p(.671,2.026),p(1.999,3.54),.033);
    f.tubeLine(m.carbon,p(.597,4.47),p(1.991,4.63),.028);
    numeral(f,m.white,6,p(1.557,3.906+s*.212,.015),s,.445);
    numeral(f,m.white,3,p(1.557,3.906-s*.212,.015),s,.445);
    f.tube(m.silver,[p(.728,2.94,-.372),p(1.013,3.4),p(.685,3.92,-.347)],.024);
    f.box(m.dark,p(.698,3.574),[.136,.126,1.835],.051,[.039,0,0]);
    for(let i=0;i<6;i++)f.box(m.dark,[s*.852,.839-.009*i,1.198+.151*i],[.367,.105,.096],.026,[.108,0,0]);
  }
  f.box(m.base,[0,1.941,4.151],[3.62,.109,.841],.052,[-.072,0,0]);
  f.box(m.accent,[0,1.978,4.546],[3.63,.092,.102],.043,[-.072,0,0]);
  for(const x of [-.83,.83])f.box(m.white,[x,1.966,4.15],[.248,.07,.852],.019,[-.072,0,0]);
}

function scooter(d,f,m){
  // Raised bow cowl with removable front hatch and a split vinyl saddle.
  fairing(f,[[-1.597,.102,.727,.778],[-1.432,.328,.745,.873],
    [-1.108,.446,.72,.993],[-.743,.472,.664,1.103],
    [-.397,.394,.617,1.035],[-.181,.244,.546,.803]],
    i=>i<3?m.dark:i===3?m.accent:i<7?m.base:m.carbon,m.dark,.012);
  fairing(f,[[-1.438,.107,.812,.888],[-1.098,.213,.915,1.019],
    [-.842,.232,.973,1.108],[-.72,.218,.987,1.119]],m.carbon,m.dark,.009);
  fairing(f,[[-.364,.164,.582,.998],[-.104,.198,.56,.931],
    [.226,.222,.535,.893],[.571,.256,.502,.987],
    [.806,.264,.478,.977],[1.16,.22,.435,.832],[1.27,.166,.421,.688]],
    i=>i<6?m.carbon:m.base,m.dark,.014);
  fairing(f,[[-.292,.117,.834,.99],[-.108,.157,.844,.969],[.217,.209,.832,.931],
    [.373,.214,.846,.946],[.515,.218,.864,1.019],[.607,.209,.878,1.021]],
    i=>i<6?m.dark:i===6?m.accent:m.carbon,m.dark,.007);
  fairing(f,[[.598,.218,.901,1.017],[.817,.252,.829,1.013],[1.064,.205,.764,.957],
    [1.161,.157,.781,.881]],i=>i<6?m.carbon:i===6?m.accent:m.dark,m.dark,.007);
  for(const s of [-1,1]){
    // Outer moulded step, two grip pads and rear sponson rail.
    const at=(z,q,dy)=>{
      const [,w,,,,r]=interpolate(d.lines,z);
      return [s*q*w,r+dy,z];
    };
    const path=(q,dy)=>Array.from({length:27},(_,j)=>at(lerp(-.403,1.583,j/26),q,dy));
    f.ribbon(m.carbon,path(.837,.007),path(.425,.007),s<0);
    f.tube(m.base,path(.846,.019),.025);
    for(let i=0;i<24;i++){
      const z=lerp(-.307,1.523,i/23);
      f.tubeLine(m.dark,at(z,.787,.013),at(z+.045,.454,.013),.009);
    }
    f.tube(m.dark,[[s*.239,.807,.871],[s*.282,.859,1.064],
      [s*.252,.781,1.231],[s*.116,.635,1.165]],.022,8);
    f.tube(m.accent,[[s*.578,.498,-.464],[s*.61,.492,-.031],[s*.592,.479,.577],[s*.58,.474,.811]],.012);
    f.box(m.carbon,[s*.561,.283,1.067],[.067,.084,.783],.036,[.054,0,s*.15]);
    f.box(m.dark,[s*.596,.259,1.084],[.034,.112,.573],.016,[.042,0,s*.038]);
    for(let i=0;i<3;i++)f.cylinder(m.silver,[s*.617,.279,.874+i*.208],.012,.013,[0,0,PI/2]);
    for(let j=0;j<4;j++)f.box(m.dark,[s*(.395-j*.018),.853+.022*j,-.873+.065*j],
      [.116,.033,.031],.012,[.14,0,-s*.72]);
    // Mirror stems, backs and silvered faces.
    f.tubeLine(m.dark,[s*.314,.947,-.579],[s*.449,1.066,-.606],.026);
    f.box(m.carbon,[s*.493,1.058,-.605],[.197,.097,.074],.036,[-.17,s*.26,s*.157]);
    f.box(m.silver,[s*.498,1.065,-.57],[.166,.076,.022],.01,[-.17,s*.26,s*.157]);
  }
  // Instrument pod and reversible jet controls.
  f.tube(m.carbon,[[0,.858,-.503],[0,1.046,-.42],[0,1.121,-.316]],.064,12);
  f.box(m.dark,[0,1.107,-.542],[.329,.191,.164],.051,[-.49,0,0]);
  f.box(m.screen,[0,1.143,-.469],[.247,.118,.023],.011,[-.49,0,0]);
  for(let i=0;i<7;i++)f.box(i<4?m.white:m.accent,[(i-3)*.027,1.168,-.466],[.016,.031,.011],.004,[-.49,0,0]);
  f.tube(m.silver,[[-.382,1.154,-.231],[-.186,1.154,-.281],[0,1.11,-.317],
    [.186,1.154,-.281],[.382,1.154,-.231]],.018,10);
  f.box(m.dark,[0,1.117,-.275],[.237,.122,.115],.042,[-.33,0,0]);
  f.box(m.base,[0,1.149,-.221],[.164,.051,.026],.012,[-.33,0,0]);
  for(const s of [-1,1]){
    f.tubeLine(m.dark,[s*.22,1.154,-.274],[s*.399,1.154,-.226],.026);
    f.tubeLine(m.accent,[s*.211,1.154,-.276],[s*.239,1.154,-.268],.032);
    f.tube(m.carbon,[[s*.221,1.15,-.287],[s*.232,1.128,-.341],[s*.357,1.129,-.312]],.009,8);
    f.box(s<0?m.port:m.starboard,[s*.176,1.17,-.244],[.026,.018,.024],.008);
  }
  f.box(m.dark,[0,.469,1.445],[.782,.04,.32],.019,[.147,0,0]);
  for(let i=-6;i<=6;i++)f.box(m.carbon,[i*.054,.49,1.445],[.041,.014,.235],.005,[.147,0,0]);
  f.tube(m.silver,[[-.177,.301,1.657],[-.165,.247,1.782],[.165,.247,1.782],[.177,.301,1.657]],.014);
  f.box(m.dark,[0,.244,1.801],[.313,.044,.058],.018);
}

function cruiser(d,f,m){
  // Longitudinal paint darts follow the true bridge deck all the way
  // to the front of the wraparound windscreen.
  const cream=f.finish(0xf2e5d4,.58),belt=f.finish(0x863328,.43);
  for(const s of [-1,1]){
    const fore=(q0,q1)=>Array.from({length:30},(_,j)=>{
      const t=j/29,z=lerp(d.join,-1.035,t);
      const row=frame(d,z);
      const v=blend(row[12],row[11],lerp(q0,q1,t));
      return [s*v[0],v[1]+.005,z];
    });
    f.ribbon(m.contrast,fore(.052,.073),fore(.21,.648),s>0);
    f.ribbon(m.accent,fore(.253,.702),fore(.345,.867),s>0);
    // Laminated blue windscreen with swept sides and metal cap.
    const line=t=>{
      const row=[];
      for(let j=0;j<=20;j++){
        const a=j*PI/40;
        row.push([s*(1.249-.131*t)*Math.sin(a),1.357+.529*t-.162*(1-Math.cos(a)),
          -1.087+.462*t+.808*(1-Math.cos(a))]);
      }
      for(let j=1;j<=16;j++){
        const u=j/16;
        row.push([s*lerp(1.249-.131*t,1.151,u),1.195+.529*t*(1-u**1.95)-.028*u,
          lerp(-.279+.462*t,2.821,u)]);
      }
      return row;
    };
    const low=line(0),upper=line(1);
    f.ribbon(m.contrast,low,line(.22),s<0);
    f.ribbon(m.glass,line(.22),upper,s<0);
    f.tube(m.carbon,low,.039);
    f.tube(m.silver,upper,.024,8);
    for(const i of [17,25])f.tubeLine(m.carbon,low[i],upper[i],.036);
    // Closed gunwales with console inserts, speaker rims and cupholders.
    f.box(m.contrast,[s*1.153,1.337,1.038],[.125,.273,3.151],.057,[.05,0,0]);
    f.box(cream,[s*1.082,1.373,1.333],[.114,.159,2.557],.05,[.04,0,0]);
    for(const z of [.29,1.407,2.344]){
      f.cylinder(m.silver,[s*1.15,1.51-.049*z,z],.06,.022);
      f.cylinder(m.dark,[s*1.15,1.522-.049*z,z],.046,.009);
    }
    f.box(s<0?m.port:m.starboard,[s*1.515,1.325,-1.196],[.067,.047,.18],.019);
    for(const z of [-3.02,1.38,4.52]){
      const [,a,b,,,r]=interpolate(d.lines,z);
      const x=s*lerp(a,b,.75);
      f.box(m.silver,[x,r+.061,z],[.045,.04,.247],.019);
      for(const q of [-1,1])f.cylinder(m.silver,[x,r+.022,z+.062*q],.016,.064);
    }
  }
  f.box(m.contrast,[0,1.177,1.136],[2.365,.254,3.758],.087,[.034,0,0]);
  f.box(m.carbon,[0,1.391,-.422],[2.164,.272,.389],.102,[.178,0,0]);
  f.box(m.dark,[.452,1.525,-.297],[.736,.214,.166],.061,[.4,0,0]);
  f.box(m.screen,[.46,1.526,-.219],[.568,.146,.034],.014,[.4,0,0]);
  helm(f,m,d.helm,.166);
  for(const x of [-.505,.505]){
    // Bolstered twin front buckets with contoured headrests and piping.
    f.box(m.contrast,[x,1.321,.648],[.794,.138,.834],.065);
    f.box(cream,[x,1.403,.621],[.703,.133,.779],.061);
    f.box(m.contrast,[x,1.663,.995],[.807,.829,.215],.098,[.176,0,0]);
    f.box(cream,[x,1.671,.949],[.692,.737,.247],.116,[.173,0,0]);
    f.box(cream,[x,2.073,1.061],[.478,.253,.225],.104,[.144,0,0]);
    f.box(m.accent,[x,2.083,1.183],[.227,.061,.021],.01,[.144,0,0]);
    for(const s of [-1,1]){
      f.box(m.accent,[x+s*.328,1.616,.787],[.124,.535,.252],.056,[.144,0,0]);
      f.box(cream,[x+s*.324,1.507,.498],[.138,.19,.54],.058);
    }
    for(let j=0;j<5;j++)f.box(belt,[x,1.521+.088*j,.791+.015*j],[.478,.009,.021],.004,[.173,0,0]);
  }
  f.box(m.contrast,[0,1.407,2.618],[2.25,.567,.393],.102);
  for(const i of [-1,0,1]){
    const x=i*.684;
    f.box(cream,[x,1.309,2.115],[.676,.186,.685],.079);
    f.box(cream,[x,1.495,2.449],[.676,.519,.23],.1,[.105,0,0]);
    f.box(m.accent,[x,1.658,2.34],[.535,.054,.03],.013,[.105,0,0]);
  }
  f.box(m.base,[0,1.234,3.833],[2.32,.29,2.304],.106,[.105,0,0]);
  for(const s of [-1,1]){
    f.box(m.contrast,[s*.559,1.383,3.724],[1.081,.144,1.702],.064,[.105,0,0]);
    f.box(m.accent,[s*.846,1.457,3.724],[.19,.031,1.707],.015,[.105,0,0]);
    for(let j=0;j<7;j++)f.box(m.carbon,[s*.422,1.503-.023*j,3.433+.132*j],[.526,.054,.087],.023,[.17,0,0]);
    f.box(m.silver,[s*1.035,.681,5.222],[.383,.492,.065],.029);
    f.box(m.contrast,[s*1.044,.57,5.328],[.392,.239,.246],.042);
  }
  f.box(m.carbon,[0,1.129,4.973],[.948,.046,.452],.02,[.11,0,0]);
  for(let i=-5;i<=5;i++)f.box(m.dark,[i*.075,1.158,4.973],[.056,.016,.335],.008,[.11,0,0]);
}
