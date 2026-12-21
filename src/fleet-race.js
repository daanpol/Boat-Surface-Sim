import {installStockModel} from './shipyard.js';
// Original racing and recreational study hulls. Local coordinates in
// metres, +X starboard, -Z forward, keel datum Y=0. Dimensions, load cases
// and appendages are representative starting estimates for editing.
import * as T from 'three';
import {yard} from './vessel.js';
import {paintWord,darts} from './race-graphics.js';
import {installHydroplane} from './hydroplane.js';
import {rearWing} from './flight.js';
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
    name:'U-11 Miss FLAV-R-PAC',length:9.2,beam:4.35,height:1.04,
    mass:3050,cg:[0,.59,.61],helm:[0,1.402,-2.14],
    base:0xd71f17,accent:0xffb321,contrast:0x15182b,join:-3.24,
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
    name:'DAC F1 · Team Vietnam 1',length:5.2,beam:2.20,height:.705,
    mass:550,cg:[0,.405,.72],helm:[0,1.079,-.53],
    base:0x0354d9,accent:0xaffb22,contrast:0x0b1633,join:-1.7,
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
    name:'MTI 340X',length:10.3632,beam:3.048,height:1.39,
    mass:3550,cg:[0,.754,1.49],helm:[.43,1.748,.38],
    base:0xeeeae0,accent:0xe94323,contrast:0x12354d,join:-3.32,
    lines:[
      [-5.1816,0.977265,1.029653,.971,.037,1.129,1.042,.96,1.154],
      [-4.952414,0.909637,1.13157,.765,.092,1.16,.965,.871,1.19],
      [-4.623582,0.810577,1.2192,.565,.163,1.207,.898,.835,1.255],
      [-4.035669,0.721043,1.326833,.382,.209,1.252,.835,.783,1.336],
      [-3.32,0.6477,1.403985,.246,.242,1.305,.772,.739,1.368],
      [-2.511083,0.61722,1.460182,.139,.264,1.325,.721,.69,1.39],
      [-1.434905,0.603885,1.503997,.055,.264,1.315,.676,.638,1.365],
      [-0.219222,0.612457,1.522095,.012,.246,1.278,.657,.587,1.315],
      [1.066214,0.618173,1.524,0,.246,1.221,.616,.529,1.268],
      [2.5908,0.637223,1.509713,0,.219,1.144,.579,.513,1.2],
      [3.786554,0.654368,1.491615,0,.215,1.092,.559,.49,1.133],
      [5.1816,0.665797,1.467802,0,.201,1.025,.541,.48,1.061]
    ]
  },
  pwc:{
    name:'Sea-Doo RXP-X 325',length:3.318,beam:1.25,height:.81,
    mass:475,cg:[0,.435,.44],helm:[0,1.50,.225],
    base:0x05bcb7,accent:0xd7f63a,contrast:0x132331,
    // Z, half-breadth, keel rise, chine, rub rail, deck.
    lines:[
      [-1.659,0.044355,.553,.618,.706,.721],[-1.579048,0.208669,.396,.532,.723,.751],
      [-1.419145,0.355847,.261,.456,.744,.789],[-1.189283,0.486895,.152,.398,.746,.81],
      [-0.919446,0.561492,.081,.337,.72,.776],[-0.567658,0.607863,.029,.284,.666,.688],
      [-0.309813,0.623992,.007,.247,.618,.625],[0.159904,0.625,0,.208,.572,.568],
      [0.639614,0.612903,0,.184,.539,.525],[1.159301,0.594758,0,.161,.498,.477],
      [1.529078,0.556452,0,.158,.467,.451],[1.659,0.511089,.015,.171,.442,.422]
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
// shell also drives the fallback view when the asset loader is absent.
function hull(id,d,f,m,embedded){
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
          const cat=id==='cat',u=id==='unlimited';
          const t=z=>z/d.length+.5;
          const splash=z=>T.MathUtils.smoothstep(t(z),.23,.89);
          // The lower field rises into the aft quarter. A narrow, divided
          // stripe carries the sheer in the opposite direction above it.
          const cut=z=>cat?.19+.51*splash(z):.43+.28*Math.sin(2*PI*t(z)-.83);
          coat(m.contrast,0,z=>cut(z)-.038);
          coat(m.accent,z=>cut(z)-.038,z=>cut(z)+.055);
          coat(m.base,z=>cut(z)+.055,z=>cut(z)+.092);
          coat(cat?m.contrast:m.white,z=>cut(z)+.092,z=>cut(z)+.109);
          coat(m.base,z=>cut(z)+.109,z=>.89+(u?.06:-.04)*t(z));
          coat(cat?m.base:m.contrast,z=>.89+(u?.06:-.04)*t(z));
        }else if(j===10){
          const a=z=>T.MathUtils.smoothstep(z/d.length,-.41,.03);
          const b=z=>T.MathUtils.smoothstep(z/d.length,.16,.46);
          const l=z=>.071+.14*a(z)-.105*b(z);
          const r=z=>.221+.61*a(z)-.185*b(z);
          coat(m.base,0,l);
          coat(m.accent,l,z=>l(z)+.045);
          coat(m.contrast,z=>l(z)+.045,r);
          coat(id==='cat'?m.accent:m.white,r,z=>r(z)+.035);
          coat(m.base,z=>r(z)+.035);
        }else if(j===11 && id!=='cat'){
          const sharp=z=>T.MathUtils.smoothstep(z/d.length,-.30,.07);
          const cut=z=>.46-.38*sharp(z);
          coat(m.base,0,cut);coat(m.accent,cut,z=>cut(z)+.042);
          coat(m.contrast,z=>cut(z)+.042,z=>cut(z)+.125);
          coat(m.base,z=>cut(z)+.125);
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
  loft(false);if(!embedded)loft(true);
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
  const embedded=installStockModel(id,group);
  const f=embedded?null:yard(group),paint=color=>f.finish(color,.236,.13,{surface:'paint'});
  const m=embedded?{}:{
    base:paint(d.base),accent:paint(d.accent),contrast:paint(d.contrast),
    white:paint(0xfafbf7),silver:f.finish(0xd2dbe3,.18,.72,{surface:'chrome'}),
    alloy:f.finish(0x929eab,.30,.68,{surface:'alloy'}),
    rubber:f.finish(0x16202a,.67,.015,{surface:'rubber'}),
    leather:f.finish(0x25313c,.59,.02,{surface:'leather'}),
    dark:f.finish(0x12161a,.43,.12),carbon:f.finish(0x252f39,.30,.34,{surface:'carbon'}),
    glass:f.finish(0x163850,.094,.36,{side:T.FrontSide,surface:'glass'}),
    screen:f.finish(0x0d293e,.22,.21,{emissive:0x087d99}),
    port:f.finish(0xf53218,.25,.19,{emissive:0xc41c04}),
    starboard:f.finish(0x10ee99,.25,.19,{emissive:0x02c941})
  };
  const triangles=hull(id,d,f,m,embedded);
  if(!embedded){fittings(id,d,f,m);f.build()}
  const boat={group,name:d.name,triangles,length:d.length,beam:d.beam,height:d.height,
    mass:d.mass,cg:[...d.cg],helm:[...(group.helmRig?.eye??d.helm)],
    lightsAtDusk:group.lightsAtDusk??function(amount){
      m.screen.emissiveIntensity=.9+1.6*amount;
      m.port.emissiveIntensity=m.starboard.emissiveIntensity=.6+4*amount;
    }};
  if(d.join)boat.tunnel=d.lines.filter(row=>row[0]>=d.join).map(([z,inner,outer,pad,chine,sheer,roof,centre])=>({z,inner,pad,roof,centre}));
  // Two separated running pads resist drift. The Unlimited also carries
  // a dedicated turning fin, so it only needs the single-bottom factor.
  if(boat.tunnel)boat.chineGrip=id==='unlimited'?1:2.6;
  if(id==='unlimited')installHydroplane(boat);
  const items=[];
  function drive(type,hp,y,x=0){
    const unit={...makeDrive(type,boat),x,y,hp};
    unit.thrust=Math.round(bollardThrust(unit,boat));
    items.push(unit);
  }
  if(id==='cat')for(const s of [-1,1])drive('mercury',400,.534,1.01*s);
  if(id==='f1')drive('mercury',360,.332);
  if(id==='pwc'){
    boat.planingHull=true;
    drive('jet',325,.10);
    items[0].steer=31;
  }
  if(id==='unlimited'){drive('arneson',2700,.11);items[0].steer=12;items[0].finBias=.92;}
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
  f.geometry(m.leather,new T.TorusGeometry(r,r*.116,10,48),[x,h,w],[-.27,0,0]);
  // Raised centring mark, machined spokes and paired thumb switches.
  const at=(a,q=1)=>[x+r*q*Math.cos(a),h+r*q*.964*Math.sin(a),w-r*q*.267*Math.sin(a)];
  f.tube(m.accent,[at(PI*.479),at(PI*.5),at(PI*.521)],r*.126,10);
  for(const s of [-1,1]){
    const x0=x+s*r*.69;
    f.box(m.carbon,[x0,h,w],[.32*r,.718*r,.16*r],.072*r,[-.27,0,0]);
    for(let i=0;i<3;i++){
      const q=(i-1)*r*.205;
      f.cylinder([m.accent,m.white,m.dark][i],[x0,h+q,w+.088*r-q*.267],.074*r,.06*r,[PI/2-.27,0,0]);
    }
    const bx=x+s*r*1.126,by=h+.358*r;
    f.cylinder(m.alloy,[bx,by,w-.274*r],.201*r,.14*r,[PI/2,0,0]);
    f.cylinder(m.rubber,[bx,by,w-.192*r],.166*r,.039*r,[PI/2,0,0]);
    for(let i=0;i<7;i++){
      const a=i*.666-.475;
      const p=q=>[bx+q*r*Math.cos(a),by+q*r*Math.sin(a),w-.164*r];
      f.tubeLine(i<2?m.accent:m.white,p(.111),p(.14),r*.008);
    }
    f.tubeLine(m.accent,[bx,by,w-.151*r],[bx+s*.089*r,by+.064*r,w-.151*r],.011*r);
  }
  for(const a of [.07,PI-.07,-PI/2])f.tubeLine(m.silver,[x,h,w],[x+r*Math.cos(a),h+r*.957*Math.sin(a),w-r*.267*Math.sin(a)],r*.071);
  f.cylinder(m.carbon,[x,h,w+.02*r],r*.279,.15*r,[PI/2,0,0]);
  f.cylinder(m.alloy,[x,h,w+.11*r],r*.157,.065*r,[PI/2,0,0]);
  for(let i=0;i<6;i++)f.cylinder(m.silver,[x+.221*r*Math.cos(i*PI/3),h+.221*r*Math.sin(i*PI/3),
    w+.107*r],.022*r,.037*r,[PI/2,0,0]);
}

// Planar and curved decals share these projection rules. The two
// sponson faces each have their own station-dependent width and rake.
function panel(d,s,j,z,t,lift){
  const row=frame(d,z),p=blend(row[j],row[j+1],t);
  if(j===8)p[0]+=lift;else p[1]+=lift;
  return mirror(p,s);
}

function rail(f,m,points,r,n=6){
  f.tube(m,points,r,n);
  for(const p of [points[0],points.at(-1)])f.geometry(m,new T.SphereGeometry(r,8,5),p);
}

// Loft a touring wing around a rounded nose and a fine trailing edge.
// Anhedral, sweep and chord taper are symmetric about the centreline.
function wing(f,m,y,z,span,chord,thickness,incidence,body){
  const stations=[0,.35,.74,.905,1];
  const edges=[0,.012,.038,.078,.135,.205,.28,.37,.48,.61,.75,.865,.946,1];
  for(const s of [-1,1]){
    const vertex=(t,q,face)=>{
      const x=t*span*.5;
      const run=chord*((q-.5)*(1-.078*t*t)+.06*t*t);
      const half=thickness*(.034+1.23*Math.sqrt(q)*(1-q))*(1-.19*t*t);
      return [s*x,y+face*half+.027*chord*(1-t*t)+incidence*run,z+run];
    };
    for(let i=1;i<edges.length;i++){
      const u=edges[i-1],v=edges[i];
      for(const face of [-1,1]){
        const edge=q=>stations.map(t=>vertex(t,q,face));
        f.ribbon(v<.08?m.carbon:u>.86?m.accent:face<0?m.contrast:body,
          edge(u),edge(v),s*face<0);
      }
      f.quad(m.carbon,vertex(1,u,1),vertex(1,v,1),vertex(1,v,-1),vertex(1,u,-1),s>0);
    }
    const edge=(q,face)=>stations.map(t=>vertex(t,q,face));
    for(const q of [0,1])f.ribbon(m.carbon,edge(q,-1),edge(q,1),q===1?s<0:s>0);
    f.tube(m.dark,edge(.86,1),.006*chord);
  }
}

// Recessed deck cap with a polished bezel and quarter-turn latch.
function cap(f,m,p,r){
  const [x,y,z]=p;
  f.cylinder(m.dark,p,r,.21*r);
  f.cylinder(m.alloy,[x,y+.108*r,z],r*.84,.12*r);
  f.cylinder(m.carbon,[x,y+.18*r,z],r*.59,.06*r);
  f.box(m.silver,[x,y+.225*r,z],[.92*r,.067*r,.17*r]);
  for(let i=0;i<5;i++){
    const a=2*PI*i/5;
    f.cylinder(m.dark,[x+.71*r*Math.cos(a),y+.173*r,z+.71*r*Math.sin(a)],r*.065,r*.045);
  }
}

function livery(d,f,m,big){
  const scale=big?1:.555;
  const number=big?'63':'27',name=big?'ORBITAL':'VECTOR';
  for(const s of [-1,1]){
    const draw=(z,w,h,t=.548)=>((u,v)=>panel(d,s,10,z-s*u*w,t+v*h,.005*scale));
    const side=(z,w,h,t)=>((u,v)=>panel(d,s,8,z-s*u*w,t+v*h,.009*scale));
    // The paint is broken at the deck joint, with race numbers separated
    // from the running surface so spray does not obscure the crew's mark.
    paintWord(f,m.white,name,draw(.67*scale,2.035*scale,.318));
    darts(f,m,draw(.67*scale+s*1.325*scale,.425*scale,.318));
    paintWord(f,m.white,number,side(-2.328*scale,.762*scale,.453,.313));
    paintWord(f,m.contrast,big?'U-63':'F1',side(1.256*scale,.704*scale,.179,.743));
    const deck=(z,t,lift=.004)=>panel(d,s,10,z,t,scale*lift);
    for(const [z,r] of [[-1.653,.061],[2.665,.079],[4.074,.042]])cap(f,m,deck(z*scale,.56),r*scale);
    // Moulded blister on the tip of the float, with an inset amber edge,
    // a trailing pressure relief grille and captive panel fasteners.
    const tip=[[-4.415,.056,.014],[-4.16,.145,.067],[-3.612,.248,.111],
      [-3.02,.244,.092],[-2.8,.188,.052],[-2.734,.173,.045]];
    const surface=(row,a)=>{
      const [z,w,h]=row,p=deck(z*scale,.5+w*Math.sin(a),.002);
      p[1]+=scale*h*Math.cos(a);return p;
    };
    for(let i=-6;i<6;i++){
      const edge=k=>tip.map(row=>surface(row,k*PI/12));
      const mat=i===-6||i===5?m.carbon:i===-4||i===3?m.accent:big?m.base:m.contrast;
      f.ribbon(mat,edge(i),edge(i+1),s<0);
    }
    for(const row of [tip[0],tip.at(-1)]){
      const midpoint=surface(row,0);midpoint[1]-=row[2]*scale;
      for(let j=-6;j<6;j++)f.quad(m.carbon,midpoint,surface(row,j*PI/12),surface(row,(j+1)*PI/12),midpoint);
    }
    for(const t of [.128,.893]){
      const seams=[-3.18,-1.78,-.874,.61,2.75,4.264].map(z=>deck(z*scale,t));
      for(const p of seams)f.cylinder(m.alloy,p,.0175*scale,.016*scale);
      for(const z of [-3.06,-2.36,-1.893,.22,1.79,3.98]){
        const p=deck(z*scale,t);
        f.box(m.carbon,p,[.049*scale,.016*scale,.092*scale],.007*scale);
        f.cylinder(m.silver,[p[0],p[1]+.01*scale,p[2]],.012*scale,.005*scale);
      }
    }
    for(const z of [-2.032,2.406]){
      const p=deck(z*scale,.05);
      f.tube(m.carbon,[p,deck(z*scale,.5),deck(z*scale,.976)],.006*scale);
    }
    // Aqua deflectors along the tunnel. A thin polished lip picks up
    // sky reflections as the hull trims out of the water.
    const rows=Array.from({length:25},(_,j)=>frame(d,lerp(d.join-.49*scale,4.52*scale,j/24)));
    for(const t of [.103,.76]){
      const points=rows.map(row=>mirror(blend(row[6],row[7],t),s));
      f.tube(m.carbon,points,.016*scale);
    }
    // Service hatch on the bridge between the sponson and engine.
    const up=(x,z)=>panel(d,s,11,z*scale,x,.006*scale);
    const loop=[up(.122,-1.835),up(.298,-1.795),up(.38,-1.721),up(.38,-1.033),up(.339,-.931),up(.138,-.926)];
    for(let i=0;i<loop.length;i++)f.tubeLine(m.contrast,loop[i],loop[(i+1)%loop.length],.007*scale);
    for(const z of [-1.76,-1.01])f.box(m.alloy,up(.174,z),[.068*scale,.025*scale,.119*scale],.009*scale);
    const plate=(x,z)=>panel(d,s,11,z*scale,x,.012*scale);
    paintWord(f,m.white,'KEEL',(u,v)=>plate(.235+v*.143,-1.375-u*s*.514));
  }
}

function cockpit(d,f,m,big,canopy,blister){
  const k=big?1:.63;
  // Curved cockpit tub and fire seals. The aft hoop mounts behind the
  // driver's eye. The external glass is one-sided for the helm camera.
  const hoop=(sections,z,extra)=>{
    const [,w,y,h]=interpolate(sections,z);
    return Array.from({length:25},(_,j)=>{
      const a=PI*(j/24-.5);
      return [(w+extra)*Math.sin(a),y+(h-y+extra)*Math.cos(a),z];
    });
  };
  const last=canopy.at(-1)[0],cowl=blister.at(-1)[0];
  f.tube(m.carbon,hoop(canopy,last-.063*k,.003*k),.023*k,9);
  f.tube(m.alloy,hoop(canopy,last-.045*k,.019*k),.006*k,7);
  for(const z of [last+.11*k,cowl-.14*k]){
    f.tube(m.contrast,hoop(blister,z,.002*k),.008*k);
  }
  for(const s of [-1,1]){
    for(let i=1;i<canopy.length;i++){
      const [z,w,b]=canopy[i];
      f.cylinder(m.alloy,[s*w,b+.033*k,z],.013*k,.026*k,[0,0,PI/2]);
    }
    const lastRow=canopy.at(-1),x=lastRow[1]+.026*k,h=lastRow[2]+.062*k,z=last-.125*k;
    f.box(m.carbon,[s*x,h,z],[.042*k,.111*k,.204*k],.02*k);
    f.tubeLine(m.silver,[s*(x+.021*k),h,z-.066*k],[s*(x+.021*k),h,z+.066*k],.014*k);
    // Airframe-coloured mirror shells mounted just above the cockpit sill.
    const mx=x+.16*k,my=h+.126*k,mz=z-.426*k;
    f.tube(m.carbon,[[s*(x-.08*k),h-.022*k,mz+.064*k],[s*(x+.054*k),my-.044*k,mz],[s*mx,my,mz]],.019*k,8);
    f.box(m.contrast,[s*mx,my,mz],[.196*k,.106*k,.099*k],.04*k,[-.09,s*.21,s*.085]);
    f.box(m.accent,[s*mx,my,mz-.028*k],[.162*k,.077*k,.07*k],.032*k,[-.09,s*.21,s*.085]);
    f.box(m.silver,[s*mx,my,mz+.043*k],[.153*k,.071*k,.019*k],.009*k,[-.09,s*.21,s*.085]);
    // Coaming chafe pads and a pair of steel tie-down plates.
    const from=big?-2.673:-1.185,to=big?-1.755:-.405;
    const bead=Array.from({length:9},(_,j)=>{
      const [z,w,b]=interpolate(canopy,lerp(from,to,j/8));
      return [s*(w+.011*k),b+.007*k,z];
    });
    f.tube(m.rubber,bead,.028*k,8);
    f.tube(m.accent,bead.map(([x,y,z])=>[x,y+.026*k,z]),.004*k,6);
  }
  if(big)return;
  // A dorsal inlet, removable side access panels and a raised fairlead
  // for the engine wiring loom on the tunnel racer.
  fairing(f,[[.048,.183,1.157,1.297],[.18,.212,1.119,1.31],
    [.548,.191,.994,1.148],[1.069,.12,.852,.927],[1.621,.06,.751,.803]],m.contrast,m.carbon,.011);
  fairing(f,[[.02,.148,1.19,1.269],[.056,.148,1.18,1.279]],m.rubber,m.accent,.009);
  for(let i=-3;i<=3;i++)f.tubeLine(m.alloy,[.037*i,1.201,.018],[.037*i,1.269-.005*i*i,.018],.004);
  for(const z of [.565,1.666,2.32])f.tube(m.carbon,hoop(blister,z,.003),.006);
  for(const s of [-1,1]){
    f.tube(m.rubber,[[s*.127,.465,2.584],[s*.166,.508,2.687],[s*.15,.552,2.831],[s*.11,.521,2.975]],.022,10);
    f.cylinder(m.alloy,[s*.126,.465,2.588],.039,.042,[PI/2,0,0]);
    const q=(t,z)=>panel(d,s,11,z,t,.012);
    const path=(t,lo,hi)=>Array.from({length:14},(_,j)=>q(t,lerp(lo,hi,j/13)));
    f.ribbon(m.carbon,path(.155,.863,1.93),path(.393,.863,1.93));
    for(let j=0;j<7;j++){
      const a=q(.301,.961+j*.126);a[1]+=.011;
      f.box(m.alloy,a,[.144,.035,.057],.016,[.26,0,0]);
    }
    for(const z of [.906,1.889])for(const x of [.173,.372]){
      const [a,y]=q(x,z);f.cylinder(m.silver,[a,y+.005,z],.011,.012);
    }
    f.tube(m.alloy,[q(.128,2.029),[s*.483,.551,2.251],q(.276,2.49)],.013,8);
    for(const i of [0,1])f.cylinder(m.rubber,[s*(.45+.098*i),.335,2.606],.043,.044,[PI/2,0,0]);
  }
}

function turbine(f,m){
  // Concentric sections form the flared hot nozzle. Break the outer
  // shroud into overlapping petals, leaving a dark annular throat.
  const lip=f.finish(0x95816f,.24,.8,{surface:'alloy'});
  const hot=f.finish(0x493c41,.32,.72,{surface:'alloy'});
  const centre=.857;
  const profile=[[3.54,.339,m.dark],[3.862,.395,m.carbon],[4.086,.389,m.alloy],
    [4.103,.369,m.silver],[4.291,.348,m.alloy],[4.445,.315,lip],
    [4.657,.344,hot],[4.797,.329,lip],[4.806,.309,m.silver],
    [4.643,.292,hot],[4.33,.268,m.dark],[4.071,.241,m.rubber]];
  const pt=([z,r],a,dr=0)=>[(r+dr)*Math.sin(a),centre+(r+dr)*Math.cos(a),z];
  for(let i=1;i<profile.length;i++){
    const ring=row=>Array.from({length:49},(_,j)=>pt(row,2*PI*j/48));
    f.ribbon(profile[i][2],ring(profile[i-1]),ring(profile[i]));
  }
  f.cylinder(m.rubber,[0,centre,4.622],.291,.016,[PI/2,0,0]);
  f.geometry(m.dark,new T.TorusGeometry(.221,.014,7,32),[0,centre,4.634]);
  for(let j=0;j<24;j++){
    const a=2*PI*j/24,b=a+.225;
    f.quad(j%2===0?hot:lip,pt(profile[5],a,.006),pt(profile[6],a,.006),
      pt(profile[6],b,.006),pt(profile[5],b,.006));
    const bolt=pt(profile[4],a,.006);
    f.geometry(m.silver,new T.IcosahedronGeometry(.012,0),bolt);
    if(!(j%2))f.tubeLine(m.alloy,pt([4.665,.274],a),pt([4.641,.191],a+.16),.011);
  }
  for(const [z,r] of [[4.065,.391],[4.315,.349],[4.788,.329]])
    f.geometry(m.alloy,new T.TorusGeometry(r,.009,6,40),[0,centre,z]);
  for(const s of [-1,1]){
    // Recessed duct with overlapping, polished leading edges.
    f.box(m.contrast,[s*.864,.815,1.526],[.468,.095,1.171],.045,[.051,0,0]);
    f.box(m.rubber,[s*.864,.861,1.526],[.39,.051,1.067],.022,[.051,0,0]);
    for(let i=0;i<8;i++){
      const y=.934-.0071*i,z=1.073+.132*i;
      f.box(m.carbon,[s*.864,y,z],[.377,.054,.099],.023,[.417,0,0]);
      f.tubeLine(m.alloy,[s*.687,y+.033,z-.032],[s*1.042,y+.033,z-.032],.006);
    }
    f.box(m.carbon,[s*.711,.761,3.546],[.309,.098,1.833],.046,[.044,0,0]);
    for(let i=0;i<11;i++){
      const y=.839-.006*i,z=2.888+.14*i;
      f.box(m.alloy,[s*.709,y,z],[.255,.047,.093],.02,[.314,0,0]);
    }
    // Rear-wing diagonal struts with threaded adjusters and rod ends.
    for(const [a,b] of [[[s*1.364,.748,3.385],[s*1.709,1.749,4.317]],
      [[s*1.683,.728,2.446],[s*1.699,1.669,4.354]]]){
      f.tubeLine(m.alloy,a,b,.018);
      f.tubeLine(m.carbon,blend(a,b,.148),blend(a,b,.791),.026);
      f.tubeLine(m.silver,blend(a,b,.126),blend(a,b,.166),.033);
      for(const p of [a,b])f.cylinder(m.silver,p,.044,.094,[0,0,PI/2]);
    }
    for(const z of [3.915,4.239])f.box(m.alloy,[s*1.706,1.884,z],[.128,.074,.149],.016);
    for(const x of [.961,1.345]){
      f.cylinder(m.dark,[s*x,.58,4.612],.074,.042,[PI/2,0,0]);
      f.cylinder(m.alloy,[s*x,.58,4.642],.053,.038,[PI/2,0,0]);
      f.cylinder(m.rubber,[s*x,.58,4.665],.036,.01,[PI/2,0,0]);
    }
  }
}

function racing(d,f,m,big){
  livery(d,f,m,big);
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
  cockpit(d,f,m,big,canopy,blister);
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
      paintWord(f,m.white,'27',(u,v)=>p(.728+v*.232,1.985-u*s*.489,.01));
      f.tubeLine(m.silver,p(.52,.632),p(.866,1.43),.013);
      f.tubeLine(m.carbon,p(.894,2.411),p(.385,2.49),.014);
      for(const z of [1.32,1.86,2.262]){
        f.cylinder(m.alloy,p(.5,z,.017),.029,.026,[0,0,PI/2]);
        f.cylinder(m.dark,p(.5,z,.032),.014,.007,[0,0,PI/2]);
      }
      f.box(m.carbon,p(.474,2.315),[.061,.101,.359],.024);
      f.box(m.silver,p(.52,1.396),[.071,.092,.218],.026);
    }
  }
  helm(f,m,d.helm,big?.16:.127);
  if(!big){
    wing(f,m,.551,-1.947,1.438,.409,.078,-.05,m.carbon);
    for(const x of [-.544,.544])f.box(m.alloy,[x,.545,-1.909],[.023,.098,.456],.011);
    f.box(m.dark,[0,.365,2.626],[.41,.349,.08],.02);
    return;
  }
  // The movable forward foil is installed separately with its pivot.
  const cowl=[[-.633,.391,1.206,1.719],[-.305,.421,1.132,1.751],[.55,.517,.991,1.573],
    [1.675,.478,.92,1.301],[2.861,.318,.826,1.151]];
  fairing(f,cowl,i=>i<7?m.base:m.contrast,m.carbon,.019);
  fairing(f,[[-.662,.327,1.265,1.657],[-.629,.327,1.265,1.657]],m.dark,m.silver,.012);
  for(const x of [-.231,-.158,-.079,0,.079,.158,.231])
    f.box(m.carbon,[x,1.408-.43*x*x,-.67],[.027,.255-.91*x*x,.031],.009);
  turbine(f,m);
  const stripe=(theta,s)=>Array.from({length:26},(_,j)=>{
    const [z,w,b,h]=interpolate(cowl,lerp(-.621,2.839,j/25));
    return [s*w*Math.sin(theta),b+(h-b)*Math.cos(theta),z];
  });
  for(const s of [-1,1]){
    f.tube(m.white,stripe(.587,s),.009,8);
    f.tube(m.accent,stripe(.667,s),.009,8);
    const p=(y,z,delta=0)=>[s*(1.744+delta),y,z];
    const paint=(mat,t,u)=>{
      const left=q=>p(.69+q*1.30,2.04+q*1.48,q===1?0:.002);
      const right=q=>p(.56+q*1.43,4.47+q*.17,q===1?0:.002);
      f.quad(mat,left(t),left(u),right(u),right(t),s<0);
    };
    paint(m.base,0,.23);paint(m.accent,.23,.341);paint(m.contrast,.341,.904);paint(m.accent,.904,1);
    f.tubeLine(m.base,p(.671,2.026),p(1.999,3.54),.033);
    f.tubeLine(m.carbon,p(.597,4.47),p(1.991,4.63),.028);
    paintWord(f,m.white,'63',(u,v)=>p(1.493+v*.496,3.907-u*s*.936,.016));
    paintWord(f,m.accent,'ORBITAL',(u,v)=>p(1.133+v*.108,3.815-s*u*.856,.016));
    for(const z of [3.681,4.422]){
      f.cylinder(m.carbon,p(1.934,z,.015),.084,.055,[0,0,PI/2]);
      f.cylinder(m.silver,p(1.934,z,.049),.052,.018,[0,0,PI/2]);
      f.cylinder(m.dark,p(1.934,z,.059),.026,.006,[0,0,PI/2]);
    }
    f.tubeLine(m.carbon,p(.588,4.432),p(.691,2.058),.024);
    f.tube(m.base,[p(1.954,3.515),p(1.996,3.588),p(2.011,4.326),p(1.951,4.719)],.018);
    for(const z of [2.4,2.77,3.26,3.93,4.32])f.cylinder(m.alloy,p(.746,z,.079),.031,.02,[0,0,PI/2]);
    f.tube(m.silver,[p(.728,2.94,-.372),p(1.013,3.4),p(.685,3.92,-.347)],.024);
    f.box(m.dark,p(.698,3.574),[.136,.126,1.835],.051,[.039,0,0]);
  }
  wing(f,m,rearWing.y,rearWing.z,rearWing.span,rearWing.chord,.172,rearWing.slope,m.base);
}

function scooterTrim(f,m,hood,saddle,seat,pillion){
  // Use the same elliptical sections as the seat cushions and front
  // cowl. Trim curves and seams wrap around the upholstery in 3D.
  function skin(lines,s,z,angle,lift){
    const [,w,y,h]=interpolate(lines,z);
    return [s*(w+lift)*Math.sin(angle),y+(h-y+lift)*Math.cos(angle),z];
  }
  for(const s of [-1,1]){
    const across=(u,v)=>skin(saddle,s,.396-.592*u*s,1.131-.322*v,.016);
    paintWord(f,m.white,'TIDAL',across);
    const line=(q,z0,z1)=>Array.from({length:20},(_,i)=>skin(saddle,s,lerp(z0,z1,i/19),q,.006));
    for(let i=0;i<4;i++)f.ribbon(m.contrast,line(.876+.13*i,-.139,.916),line(1.006+.13*i,-.139,.916),s<0);
    f.tube(m.accent,line(1.406,-.139,.916),.0045);
    for(const z of [-.117,.897])f.tubeLine(m.base,skin(saddle,s,z,.871,.012),skin(saddle,s,z,1.39,.012),.008);
    // Flowing side scallop with recessed vents. The face is slightly
    // proud of the cowl, inboard lips end beneath the primary fairing.
    const inset=Array.from({length:24},(_,j)=>{
      const t=j/23,z=-1.349+.831*t;
      const a=1.285-.35*t,b=.016+.221*Math.sin(PI*t);
      return [skin(hood,s,z,a-b,.01),skin(hood,s,z,a+b,.01)];
    });
    const high=inset.map(row=>row[0]),low=inset.map(row=>row[1]);
    const mid=inset.map(([a,b])=>skin(hood,s,a[2],1.285-.35*(a[2]+1.349)/.831,.01));
    f.ribbon(m.rubber,high,mid,s<0);f.ribbon(m.rubber,mid,low,s<0);
    f.tube(m.accent,high,.005);
    f.tube(m.carbon,low,.012);
    for(let i=0;i<5;i++){
      const j=10+2*i;
      const [x,y,z]=mid[j];
      f.tube(m.carbon,[low[j+1],[x+s*.021,y+.011,z],high[j-1]],.013);
      f.tube(m.alloy,[low[j],[x+s*.028,y+.022,z-.025],high[j-2]],.006);
    }
    const shoulder=Array.from({length:20},(_,j)=>skin(hood,s,lerp(-1.403,-.656,j/19),.44,.029));
    f.tube(m.alloy,shoulder,.004);
    paintWord(f,m.white,'170',(u,v)=>skin(hood,s,-.975-.184*u*s,.673-.143*v,.012));
    // Moulded, contrast-stitched saddle. Inset pads and transverse welts
    // follow a changing radius through the saddle and pillion riser.
    for(const cushion of [seat,pillion]){
      const [a,b]=cushion===seat?[-.236,.572]:[.67,1.121];
      const seam=(z,j,lift=.006)=>skin(cushion,s,z,j*PI/20,lift);
      for(const q of [3.7,5.5]){
        const curve=Array.from({length:19},(_,j)=>seam(lerp(a,b,j/18),q));
        f.tube(q<4?m.rubber:m.base,curve,.0035);
      }
      const n=cushion===seat?10:6;
      for(let j=1;j<n;j++){
        const z=lerp(a,b,j/n);
        const row=Array.from({length:9},(_,i)=>seam(z-.035*i/8,i*.446));
        f.tube(m.rubber,row,.0036,5);
      }
    }
    // Rear grab handle and pop-up mooring point.
    rail(f,m.rubber,[[s*.237,.628,1.192],[s*.333,.626,1.275],[s*.314,.592,1.401],[s*.222,.566,1.438]],.022,9);
    f.cylinder(m.dark,[s*.22,.504,1.448],.045,.085);
    f.cylinder(m.silver,[s*.22,.552,1.448],.032,.013);
    cap(f,m,[s*.468,.536,.835],.027);
    // Soft grips, hard bar-end weights, lines to the switch clusters.
    for(let j=0;j<9;j++){
      const x=.25+.016*j;
      f.cylinder(m.rubber,[s*x,1.154,-.268+.256*(x-.239)],.029,.008,[0,-s*.25,PI/2]);
    }
    f.cylinder(m.alloy,[s*.401,1.154,-.226],.026,.018,[0,-s*.25,PI/2]);
    f.cylinder(m.dark,[s*.412,1.154,-.224],.014,.007,[0,-s*.25,PI/2]);
    f.tube(m.rubber,[[s*.218,1.139,-.289],[s*.233,1.073,-.318],
      [s*.191,1.005,-.366],[s*.089,.976,-.43]],.009,8);
    f.box(m.carbon,[s*.184,1.153,-.277],[.061,.064,.071],.013);
    for(const y of [1.143,1.164])f.box(m.alloy,[s*.18,y,-.239],[.024,.012,.008],.004);
    f.tubeLine(m.dark,[s*.044,.459,1.617],[s*.044,.401,1.693],.026);
  }
  // Release handle, spray deflector and locking tabs on the front hatch.
  f.box(m.carbon,[0,1.127,-.815],[.124,.043,.115],.02,[.103,0,0]);
  f.box(m.alloy,[0,1.147,-.815],[.078,.016,.047],.008,[.103,0,0]);
  f.box(m.rubber,[0,.751,-1.584],[.229,.063,.078],.029,[.22,0,0]);
  f.tube(m.silver,[[-.033,.599,-1.636],[-.031,.616,-1.693],[.031,.616,-1.693],[.033,.599,-1.636]],.009);
  for(const s of [-1,1]){
    const strip=Array.from({length:14},(_,j)=>skin(hood,s,-1.548+.306*j/13,1.243-.12*j/13,.021));
    f.tube(m.dark,strip,.024,10);
    f.tube(m.silver,strip.map(([x,y,z])=>[x+s*.018,y+.01,z]),.007,8);
  }
  paintWord(f,m.white,'TIDAL',(u,v)=>[u*.137,1.149+v*.025,-.207-v*.009]);
}

function scooter(d,f,m){
  // Raised bow cowl with removable front hatch and a split vinyl saddle.
  const hood=[[-1.597,.102,.727,.778],[-1.432,.328,.745,.873],
    [-1.108,.446,.72,.993],[-.743,.472,.664,1.103],
    [-.397,.394,.617,1.035],[-.181,.244,.546,.803]];
  fairing(f,hood,
    i=>i<3?m.dark:i===3?m.accent:i<7?m.base:m.carbon,m.dark,.012);
  fairing(f,[[-1.438,.107,.812,.888],[-1.098,.213,.915,1.019],
    [-.842,.232,.973,1.108],[-.72,.218,.987,1.119]],m.carbon,m.dark,.009);
  const saddle=[[-.364,.164,.582,.998],[-.104,.198,.56,.931],
    [.226,.222,.535,.893],[.571,.256,.502,.987],
    [.806,.264,.478,.977],[1.16,.22,.435,.832],[1.27,.166,.421,.688]];
  fairing(f,saddle,
    i=>i<6?m.carbon:m.base,m.dark,.014);
  const seat=[[-.292,.117,.834,.99],[-.108,.157,.844,.969],[.217,.209,.832,.931],
    [.373,.214,.846,.946],[.515,.218,.864,1.019],[.607,.209,.878,1.021]];
  fairing(f,seat,
    i=>i<6?m.leather:i===6?m.accent:m.carbon,m.dark,.007);
  const pillion=[[.598,.218,.901,1.017],[.817,.252,.829,1.013],[1.064,.205,.764,.957],
    [1.161,.157,.781,.881]];
  scooterTrim(f,m,hood,saddle,seat,pillion);
  fairing(f,pillion,i=>i<6?m.leather:i===6?m.accent:m.dark,m.dark,.007);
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
      f.tubeLine(m.rubber,at(z,.787,.013),at(z+.031,.604,.013),.007);
      f.tubeLine(m.rubber,at(z+.031,.604,.013),at(z,.454,.013),.007);
    }
    f.tube(m.dark,[[s*.239,.807,.871],[s*.282,.859,1.064],
      [s*.252,.781,1.231],[s*.116,.635,1.165]],.022,8);
    f.tube(m.accent,[[s*.578,.498,-.464],[s*.61,.492,-.031],[s*.592,.479,.577],[s*.58,.474,.811]],.012);
    f.box(m.carbon,[s*.561,.283,1.067],[.067,.084,.783],.036,[.054,0,s*.15]);
    f.box(m.dark,[s*.596,.259,1.084],[.034,.112,.573],.016,[.042,0,s*.038]);
    for(let i=0;i<3;i++)f.cylinder(m.silver,[s*.617,.279,.874+i*.208],.012,.013,[0,0,PI/2]);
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

function bucket(f,m,cream,x){
  // The bucket narrows toward the headrest, then flares at the hips.
  // At each station a curved carbon shell wraps the padded outer bolster.
  const stations=[[1.389,.393,.959,.264],[1.449,.41,.968,.362],
    [1.587,.421,.999,.283],[1.719,.428,1.022,.24],
    [1.828,.432,1.044,.242],[1.941,.398,1.068,.183],
    [2.019,.284,1.088,.098],[2.034,.166,1.092,.051]];
  const rows=stations.slice(1).flatMap(([y],i)=>
    [0,.5].map(t=>interpolate(stations,lerp(stations[i][0],y,t)))).concat([stations.at(-1)]);
  const rear=(s,q,extra=0)=>rows.map(([y,w,z,d])=>
    [x+s*(w+extra)*Math.sin(PI*q/2),y,z+.135+extra-(d+.135)*(1-Math.cos(PI*q/2))]);
  const carbon=f.finish(0x26374a,.315,.155,{surface:'carbon'});
  for(const s of [-1,1]){
    for(let i=0;i<13;i++){
      f.ribbon(i===10?m.accent:i>=11?cream:carbon,rear(s,i/13),rear(s,(i+1)/13),s<0);
    }
    const edge=rear(s,1);
    f.tube(cream,edge,.035,9);
    f.tube(m.accent,rear(s,1,.034),.006,6);
    f.tube(m.silver,rear(s,.785,.004),.005);
    for(const i of [1,6,9,12]){
      const [a,y,z]=rear(s,.655,.008)[i];
      f.cylinder(m.alloy,[a,y,z],.017,.02,[PI/2,s*.69,0]);
    }
    f.box(cream,[x+s*.313,1.663,.849],[.132,.55,.244],.065,[.184,0,0]);
    f.box(m.contrast,[x+s*.335,1.453,.581],[.151,.179,.618],.073);
    f.box(cream,[x+s*.313,1.523,.571],[.119,.143,.574],.058);
    for(const z of [.398,.684])f.cylinder(m.dark,[x+s*.269,1.343,z],.059,.064);
    f.box(m.accent,[x+s*.245,1.546,.622],[.048,.119,.047],.022,[.43,0,0]);
  }
  f.box(m.contrast,[x,1.348,.648],[.794,.113,.834],.055);
  f.box(cream,[x,1.435,.621],[.606,.162,.779],.078);
  f.box(cream,[x,1.676,.936],[.628,.735,.232],.11,[.173,0,0]);
  f.box(cream,[x,2.073,1.061],[.478,.253,.225],.104,[.144,0,0]);
  f.box(m.contrast,[x,2.064,1.158],[.333,.12,.064],.031,[.144,0,0]);
  paintWord(f,m.white,'AZURA',(u,v)=>[x+.24*u,2.064+.052*v,1.192+.0076*v]);
  for(let j=0;j<5;j++){
    const y=1.55+.079*j;
    f.box(cream,[x,y,.795+(y-1.55)*.17],[.503,.076,.114],.036,[.173,0,0]);
    f.box(cream,[x,1.499,.37+j*.094],[.467,.075,.092],.037);
  }
  for(const s of [-1,1]){
    f.tube(m.accent,[[x+s*.24,1.534,.289],[x+s*.246,1.538,.601],
      [x+s*.247,1.604,.753],[x+s*.246,1.925,.821]],.006);
    f.box(m.dark,[x+s*.125,1.903,.837],[.152,.061,.092],.03,[.182,0,0]);
    f.box(m.alloy,[x+s*.125,1.905,.82],[.129,.034,.063],.016,[.182,0,0]);
  }
}

function catTrim(d,f,m){
  for(const s of [-1,1]){
    // The paint is indexed by the same sheer and step stations as the
    // display loft. Scale the label in the painted area of each section.
    paintWord(f,m.contrast,'AZURA',(u,v)=>panel(d,s,8,-2.16-s*u*1.829,.614+.319*v,.005));
    paintWord(f,m.white,'34',(u,v)=>panel(d,s,8,3.713-s*u*.772,.355+.388*v,.008));
    for(let j=0;j<3;j++){
      const z0=-3.691-.124*j;
      const p=(z,t)=>panel(d,s,8,z,t,.008);
      f.quad(j===1?m.accent:m.contrast,p(z0,.746),p(z0+.091,.746),p(z0+.397,.45),p(z0+.306,.45));
    }
    const section=(z,t)=>panel(d,s,10,z,t,.006);
    for(const z of [-2.472,-.069,2.766,4.228])cap(f,m,section(z,.595),.065);
    const fore=(x,z)=>panel(d,s,11,z,x,.007);
    // Twin flush hatches, recessed pull tabs and a polished foredeck rail.
    const hatch=[[.145,-3.124],[.758,-3.124],[.821,-3.043],[.849,-2.216],[.723,-2.074],[.171,-2.074],[.145,-2.207]];
    for(let i=0;i<hatch.length;i++)f.tubeLine(m.contrast,fore(...hatch[i]),fore(...hatch[(i+1)%hatch.length]),.006);
    for(const z of [-2.958,-2.243]){
      f.box(m.alloy,fore(.219,z),[.091,.027,.134],.012);
      f.box(m.dark,fore(.219,z),[.043,.036,.088],.013);
    }
    const railPath=[-4.383,-4.13,-3.621,-3.103,-2.633,-1.994,-1.786].map((z,i)=>{
      const p=section(z,.718);
      if(i!==0&&i!==6)p[1]+=.083;
      return p;
    });
    rail(f,m.silver,railPath,.014,9);
    for(const i of [2,4])f.tubeLine(m.silver,railPath[i],section(railPath[i][2],.718),.013);
    for(const z of [-2.664,-2.419,4.252])f.box(m.alloy,section(z,.093),[.062,.018,.112],.009);
    // Recessed transom hardware and a grab rail over each step.
    rail(f,m.silver,[[s*1.291,1.081,3.791],[s*1.292,1.192,3.918],
      [s*1.284,1.172,4.36],[s*1.272,1.046,4.495]],.023,8);
    for(const y of [.643,.961]){
      f.cylinder(m.silver,[s*.616,y,5.207],.065,.024,[PI/2,0,0]);
      f.cylinder(m.dark,[s*.616,y,5.223],.041,.014,[PI/2,0,0]);
    }
    f.tube(m.silver,[[s*.358,.751,5.187],[s*.358,.728,5.357],[s*.358,.539,5.386]],.02,8);
    for(const z of [.373,2.276]){
      const x=s*1.065,y=1.335-.038*z;
      f.cylinder(m.silver,[x,y,z],.109,.033,[0,0,PI/2]);
      f.cylinder(m.dark,[x-s*.021,y,z],.095,.019,[0,0,PI/2]);
      for(let j=0;j<7;j++){
        const a=PI*j/7;
        f.tubeLine(m.alloy,[x-s*.033,y+.086*Math.sin(a),z+.086*Math.cos(a)],
          [x-s*.033,y-.086*Math.sin(a),z-.086*Math.cos(a)],.004);
      }
    }
    // Sun deck air inlets. The aft grilles are lofted into each blister.
    const x=s*.502;
    fairing(f,[[2.977,.087,1.472,1.484],[3.204,.228,1.454,1.548],[3.501,.281,1.416,1.602],
      [3.801,.295,1.389,1.631],[4.07,.282,1.36,1.561],[4.279,.202,1.342,1.501]],
      i=>i<5?m.contrast:i===5?m.accent:m.carbon,m.carbon,.009,x);
    fairing(f,[[4.263,.188,1.348,1.482],[4.293,.186,1.35,1.47]],m.dark,m.alloy,.006,x);
    for(let i=-3;i<=3;i++)f.box(m.alloy,[x+i*.047,1.405-.003*i*i,4.303],[.009,.107-.007*i*i,.017],.003);
    for(let j=0;j<4;j++)f.box(m.rubber,[x,1.574+.021*j,3.329+.121*j],[.28,.031,.062],.015,[-.159,0,0]);
    const p=(u,v)=>[s*.831+u*.396,1.733+.081*v,2.843];
    paintWord(f,m.white,'34',p);
  }
  f.tubeLine(m.silver,[-.358,.539,5.386],[.358,.539,5.386],.02);
  f.tubeLine(m.rubber,[-.239,.539,5.386],[.239,.539,5.386],.032);
  // Contrasting inlaid planks leave clear walkways around the consoles.
  const teak=f.finish(0xb2794d,.447,.014,{surface:'teak'});
  for(let i=-11;i<=11;i++){
    const x=i*.086;
    f.box(teak,[x,1.321,1.394],[.081,.031,1.496],.012,[.034,0,0]);
  }
  f.box(m.contrast,[0,1.453,.531],[.204,.347,1.437],.08,[.053,0,0]);
  f.box(m.alloy,[0,1.616,.436],[.159,.022,.436],.011,[.043,0,0]);
  for(const x of [-.041,.041]){
    f.box(m.carbon,[x,1.629,.45],[.044,.021,.347],.01);
    f.tubeLine(m.silver,[x,1.635,.561],[x,1.756,.452],.014);
    f.box(m.rubber,[x,1.761,.446],[.058,.061,.127],.022);
  }
}

function cruiser(d,f,m){
  catTrim(d,f,m);
  // Longitudinal paint darts follow the true bridge deck all the way
  // to the front of the wraparound windscreen.
  const cream=f.finish(0xe4ccb4,.52,.015,{surface:'leather'});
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
  for(const x of [-.505,.505])bucket(f,m,cream,x);
  f.box(m.contrast,[0,1.439,2.618],[2.25,.685,.443],.102);
  paintWord(f,m.white,'AZURA',(u,v)=>[.991*u,1.636+.127*v,2.845]);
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
    f.box(m.silver,[s*1.035,.681,5.222],[.383,.492,.065],.029);
    f.box(m.contrast,[s*1.044,.57,5.328],[.392,.239,.246],.042);
  }
  f.box(m.carbon,[0,1.129,4.973],[.948,.046,.452],.02,[.11,0,0]);
  for(let i=-5;i<=5;i++)f.box(m.dark,[i*.075,1.158,4.973],[.056,.016,.335],.008,[.11,0,0]);
}
