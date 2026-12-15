import {CatmullRomCurve3,Vector3} from 'three';
import {sign,cursive} from './classic-lettering.js';

const sides=[-1,1],pi=Math.PI;
const seq=(n,fn)=>Array.from({length:n+1},(_,i)=>fn(i/n,i));

// Half sections lofted along the cowl. The lower chine turns up into a
// rounded shoulder. The crown and stripes use the same smooth centreline.
function cowl(f,m,x,rows,base,colour,crown,accent){
  const {quad,ribbon,tube,box,tubeLine:line}=f;
  const {alloy,black,inset,silver}=m;
  const path=new CatmullRomCurve3(rows.map(([z,w,h])=>new Vector3(z,w,h)));
  const section=(t,s,u,dy=0)=>{
    const {x:z,y:w,z:h}=path.getPoint(t);
    const a=pi*.5*u;
    const px=x+s*w*Math.sin(a);
    return [px,base(z)+dy+h*Math.pow(Math.max(0,Math.cos(a)),.63),z];
  };
  const n=28,steps=14;
  for(const s of sides){
    const row=(u,dy)=>seq(n,t=>section(t,s,u,dy));
    for(let i=0;i<steps;i++){
      const mat=i<4?crown:i===4?accent:colour;
      ribbon(mat,row(i/steps),row((i+1)/steps),s<0);
    }
    const rim=row(1);
    ribbon(black,rim,rim.map(([u,v,z])=>[u,v-.028,z]),s<0);
    tube(black,rim,.011);
    tube(alloy,row(.932,.004),.006);
    for(const t of [0,1]){
      const arc=seq(steps,u=>section(t,s,u));
      const foot=arc.map(([px,,z])=>[px,base(z),z]);
      ribbon(t===0?inset:colour,arc,foot,s*(t-.5)<0);
      tube(t===0?silver:colour,arc,.013);
    }
  }
  const [z,w,h]=rows[0];
  const y=base(z);
  box(black,[x,y,z],[2*w,.031,.072],.013);
  const ribs=w>.31?11:7;
  for(let i=0;i<ribs;i++){
    const u=(i/(ribs-1)-.5)*1.77;
    const top=.88*h*(1-u*u)**.315;
    line(alloy,[x+u*w,y+.014,z-.008],[x+u*w,y+top,z-.008],.007);
  }
  for(const k of [.31,.59]){
    const a=Math.sqrt(1-k**(2/.63));
    line(black,[x-a*w,y+k*h,z-.013],[x+a*w,y+k*h,z-.013],.006);
  }
  // Trailing outlets have a dark open throat below each polished lip.
  for(let i=0;i<6;i++)for(const s of sides){
    const t=.54+i*.05;
    const edge=(q,dy=0)=>seq(7,u=>section(q,s,u*.4,dy));
    ribbon(inset,edge(t,.007),edge(t+.032,.006),s<0);
    ribbon(accent,edge(t,.007),edge(t+.016,.026),s<0);
    tube(alloy,edge(t+.016,.026),.004,4);
  }
}

export function deckHardware(f,m,{rail,sole,D,wood,sport,apache,race}){
  const {box,cylinder,tube,tubeLine:line,quad,ribbon}=f;
  const {alloy,silver,teak,paint,hard,top,black,inset,leather,textile,white,trim,navy,red,screen}=m;
  const flat=[pi/2,0,0],side=[0,0,pi/2];
  const bolt=(x,y,z,r=.008)=>{
    cylinder(silver,[x,y,z],r,.007);
    box(inset,[x,y+.0039,z],[r*.18,.0018,r*1.22]);
  };

  function fill([x,y,z],r){
    cylinder(black,[x,y+.009,z],r,.019);
    cylinder(silver,[x,y+.017,z],r*.93,.017);
    cylinder(alloy,[x,y+.021,z],r*.67,.016);
    for(const s of sides)bolt(x+s*r*.804,y+.027,z,.004);
    box(black,[x,y+.03,z],[.011,.005,r*.95],.002);
  }
  for(const s of sides){
    const z=wood?3.5:apache?5.821:sport?2.425:3.475;
    fill(rail(z,s,wood?.89:sport?.92:.871),sport?.052:.062);
    const p=rail(-D*.56,s,.948);
    box(black,[p[0],p[1]+.026,p[2]],[.077,.036,.165],.017);
    box(silver,[p[0],p[1]+.066,p[2]],[.068,.022,.151],.011);
    for(const a of sides)bolt(p[0],p[1]+.077,p[2]+a*.051,.005);
    // Fold-down transom towing eye with four shouldered bolt heads.
    const x=(wood?.606:apache?.996:sport?.79:.917)*s,h=wood?.732:sport?.596:.99;
    box(alloy,[x,h,D+.013],[.122,.156,.022],.01);
    tube(silver,[[x,h+.044,D+.021],[x,h+.038,D+.075],[x,h,D+.094],[x,h-.038,D+.075],[x,h-.044,D+.021]],.011);
    for(const a of sides)for(const b of sides)cylinder(silver,[x+a*.039,h+b*.052,D+.026],.01,.012,flat);
    if(!race){
      // Low step lights cast into the interior side liners.
      const k=wood?.638:sport?.96:1.324;
      const dx=rail(k,s,wood?.798:sport?.823:.83)[0];
      box(hard,[dx,sole+.18,k],[.048,.088,.212],.022);
      box(screen,[dx-s*.022,sole+.18,k],[.018,.037,.164],.008);
    }
  }
  // Pad seams and individual longitudinal boards end inside the cockpit.
  const floorWidth=wood?.899:apache?.931:sport?.744:.773;
  const fore=wood?-.681:apache?.63:sport?-.103:.5;
  const aft=wood?1.32:apache?1.88:sport?1.694:2.022;
  const deck=(material,x,z,w,d,h=.0)=>box(material,[x,sole+.006+h,z],[w,.014,d]);
  const n=wood?22:sport?15:16;
  const mid=(fore+aft)*.5;
  deck(black,0,mid,2*floorWidth+.012,aft-fore+.012);
  for(let j=0;j<n;j++){
    const w=2*floorWidth/n,x=w*(j+.5-n*.5);
    deck(teak,x,mid,w-.005,aft-fore,.006);
  }
  for(const s of sides){
    const x=s*floorWidth;
    deck(alloy,x,mid,.016,aft-fore,.011);
    for(const z of [fore+.037,aft-.037])bolt(x,sole+.03,z,.006);
  }

  // Open offshore racer. Flush engine-bay lids with twin ram-air boxes
  // and a second set of top-side extractor slots.
  function apacheCover(s){
    const x=s*.502;
    box(hard,[s*.985,.925,1.347],[.084,.358,1.12],.04);
    box(textile,[s*.939,1.174,1.347],[.122,.166,1.169],.055);
    tube(silver,[[s*.966,.961,1.119],[s*.89,.972,1.209],[s*.89,.972,1.638],[s*.966,.961,1.728]],.013);
    const base=z=>1.51-.020*(z-4.03);
    box(black,[x,1.411,4.047],[.985,.143,3.407],.068,[.021,0,0]);
    box(top,[x,1.444,4.047],[.974,.142,3.393],.052,[.021,0,0]);
    cowl(f,m,x,[[2.87,.304,.183],[2.98,.356,.226],[3.233,.398,.268],[3.818,.412,.267],
      [4.685,.390,.211],[5.28,.337,.096],[5.47,.255,.047],[5.504,.162,.024]],
      base,paint,navy,white);
    for(const k of sides){
      const px=x+k*.351,h=base(2.587);
      box(silver,[px,h+.02,2.587],[.119,.032,.136],.014);
      box(inset,[px,h+.038,2.587],[.078,.015,.089],.007);
      line(alloy,[px,h+.046,2.546],[px,h+.046,2.626],.009);
      for(const d of sides)bolt(px+k*.048,h+.036,2.587+d*.044,.006);
      box(silver,[px,base(5.645)+.012,5.645],[.153,.026,.148],.008);
      cylinder(alloy,[px,base(5.645)+.027,5.645],.021,.18,side);
    }
    box(navy,[x,base(2.606)+.012,2.606],[.474,.012,.22],0,[.021,0,0]);
    sign(quad,white,'69',.277,.145,(u,v)=>[x+u,base(2.606-v)+.022,2.606-v]);
    // Transom trim planes with a hinge barrel and two hydraulic plungers.
    const px=s*.852;
    box(alloy,[px,.414,D+.245],[.335,.032,.493],.014,[.066,0,0]);
    cylinder(silver,[px,.432,D+.018],.024,.366,side);
    for(const k of sides){
      const a=px+k*.101;
      box(black,[a,.727,D+.021],[.079,.106,.053],.023);
      line(silver,[a,.727,D+.031],[a,.429,D+.345],.022);
      line(alloy,[a,.727,D+.031],[a,.552,D+.218],.036);
      cylinder(silver,[a,.434,D+.345],.029,.073,side);
      box(silver,[px+k*.157,.448,D+.329],[.014,.096,.288],.005,[.067,0,0]);
    }
    // A slim cable and antenna foot stay inside the boat's overall beam.
    line(black,[s*.946,1.43,2.51],[s*.954,2.257,2.701],.011);
    cylinder(silver,[s*.946,1.479,2.51],.037,.076);
    tube(black,[[s*.766,1.576,2.523],[s*.842,1.583,2.472],[s*.94,1.525,2.495]],.009);
  }
  if(apache){
    for(const s of sides)apacheCover(s);
    sign(quad,white,'APACHE',1.494,.19,(u,v)=>[u,1.153+v,D+.013],.203);
    // Inlaid foredeck race panel, with room for both access hatches.
    for(const s of sides){
      const side=(u,v)=>{
        const z=-.946-v;
        const p=rail(z,s,Math.abs(u)/Math.abs(rail(z,s,1)[0]),.023);p[0]=u;return p;
      };
      const a=(u,v)=>side(s*u,v);
      quad(navy,a(0,-.415),a(.638,-.415),a(.554,.416),a(0,.416),s<0);
      quad(white,a(.635,-.415),a(.649,-.415),a(.565,.416),a(.551,.416),s<0);
    }
    sign(quad,white,'69',.834,.542,(u,v)=>{
      const z=-.946-v;
      return [u,rail(z,Math.sign(u),Math.abs(u)/Math.abs(rail(z,1,1)[0]),.035)[1],z];
    },.215);
  }
  if(wood){
    // Mahogany dashboard with polished glovebox, thin pull, brass insert
    // and a reading lamp. The narrow plinth follows the chrome trim line.
    box(hard,[.51,1.046,-.67],[.914,.286,.127],.033,[.15,0,0]);
    box(silver,[.51,1.043,-.602],[.716,.226,.016],.008,[.15,0,0]);
    box(paint,[.51,1.043,-.595],[.702,.214,.018],.008,[.15,0,0]);
    cursive(tube,silver,(a,b)=>[.51+a,1.076+b,-.578+.15*b],.095);
    line(silver,[.4,.986,-.581],[.62,.986,-.581],.009);
    for(const s of sides){
      const x=.408*s;
      cylinder(alloy,[x,1.045,3.589],.074,.039);
      cylinder(silver,[x,1.094,3.589],.042,.103);
      cylinder(silver,[x,1.152,3.589],.061,.014);
      line(silver,[x,1.109,3.6],[x,1.083,3.783],.017);
      for(const k of sides)bolt(x+k*.053,1.067,3.589);
    }
    // Narrow chromed off-centre ensign staff with a tapered, rippled flag.
    const pole=(u,v)=>[.591+u,1.658+v+.026*Math.sin(20*u),3.941+(.34+v)*.157+u*.44+.061*Math.sin(24*u)];
    cylinder(silver,[.591,1.068,3.90],.037,.094);
    line(silver,[.591,1.05,3.913],pole(0,.063),.009);
    cylinder(silver,pole(0,.053),.018,.031);
    const green=f.finish(0x008d53,.61);
    for(const [j,mat] of [green,white,red].entries()){
      const edge=v=>seq(5,t=>pole(.116*(t+j),v));
      ribbon(mat,edge(-.21),edge(.015));
    }
  }
  if(sport){
    // Forepeak anchor locker, recessed catch and flush hinges.
    const anchor=(x,z,h)=>{
      const [,y]=rail(z,1,Math.abs(x)/rail(z,1,1)[0],h);
      return [x,y,z];
    };
    for(const s of sides){
      for(const [mat,h,d] of [[textile,.007,0],[white,.012,.014]]){
        const edge=(x,z)=>anchor(s*x,z,h);
        quad(mat,edge(0,-2.36-d),edge(.373-d,-2.36-d),edge(.168-d,-2.688+d),edge(0,-2.688+d),s<0);
      }
      cylinder(silver,anchor(.182*s,-2.398,.021),.013,.083,side);
    }
    cylinder(silver,anchor(0,-2.591,.018),.048,.013);
    cylinder(inset,anchor(0,-2.591,.026),.034,.009);
    cylinder(alloy,anchor(0,-2.591,.032),.007,.06,side);
    // Continue the centre planks through the split windscreen. The
    // narrow sole clears both consoles and the bow seat bases.
    box(white,[0,.615,-1.941],[.676,.253,.241],.052);
    box(leather,[0,.797,-1.951],[.695,.17,.312],.067);
    deck(black,0,-1.05,.404,1.89);
    for(let i=-1;i<=1;i++)deck(teak,.0992*i,-1.05,.0942,1.89,.006);
    for(const s of sides){
      deck(alloy,.164*s,-1.05,.012,1.89,.009);
      const x=s*.506;
      for(let j=0;j<8;j++){
        const z=-1.674+.121*j;
        const u=s*(.47+.146*(z+1.26));
        line(textile,[u-.159,.843,z-s*.023],[u+.159,.843,z+s*.023],.0026);
      }
      box(leather,[s*.514,.932,-.784],[.478,.319,.121],.056,[-.14,0,0]);
      for(const v of [.827,.894,.961,1.028])
        line(textile,[x-.202,v,-.847-.141*(v-.934)],[x+.202,v,-.847-.141*(v-.934)],.003);
      // Open storage below the side bolster. A slatted insert hides
      // the lower half of the two speaker cones from the passenger.
      box(white,[s*.848,.728,.623],[.101,.362,1.37],.042);
      box(inset,[s*.797,.729,.653],[.032,.157,.879],.015);
      box(leather,[s*.794,.901,.65],[.102,.135,1.241],.05);
      line(trim,[s*.742,.884,.091],[s*.742,.884,1.199],.006);
      for(const [mat,r,dx] of [[silver,.11,.785],[black,.092,.777],[alloy,.047,.764]])
        cylinder(mat,[s*dx,.727,.028],r,.024,side);
      for(let j=-2;j<=2;j++){
        const span=Math.sqrt(.087**2-(.03*j)**2);
        line(silver,[s*.743,.727+.03*j,.028-span],[s*.743,.727+.03*j,.028+span],.005);
      }
      tube(silver,[[s*.788,.695,.451],[s*.737,.711,.523],[s*.737,.711,.818],[s*.788,.695,.89]],.017);
      // Dash screen coaming with a shallow recessed display.
      box(black,[x,1.187,-.364],[.527,.098,.254],.039,[.21,0,0]);
      box(hard,[x,1.228,-.347],[.485,.055,.207],.026,[.21,0,0]);
      if(s>0){
        box(black,[x,1.274,-.318],[.323,.103,.155],.022,[.31,0,0]);
        box(alloy,[x,1.317,-.305],[.287,.038,.143],.014,[.31,0,0]);
        box(screen,[x,1.33,-.296],[.265,.032,.124],.014,[.31,0,0]);
        const chart=(u,v)=>[x+u,1.348-.305*v,-.291+.952*v];
        tube(trim,[chart(-.112,.024),chart(-.052,-.015),chart(-.033,.014),chart(.034,-.029)],.002);
        for(let i=0;i<3;i++)line(white,chart(.058,-.026+.023*i),chart(.107-.01*i,-.026+.023*i),.002);
      }
    }
    // Boarding ladder stored below the starboard swim step.
    for(const x of [.493,.786]){
      tube(silver,[[x,.753,2.982],[x,.752,3.199],[x,.65,3.286],[x,.501,3.285]],.016);
      box(alloy,[x,.736,3.082],[.053,.091,.131],.018);
    }
    for(const y of [.51,.65]){
      line(silver,[.494,y,3.285],[.785,y,3.285],.016);
      box(black,[.64,y+.011,3.285],[.234,.032,.081],.013);
    }
    for(const s of sides){
      // Tufted sun pad with centre seam and a teal outer roll.
      const x=s*.404;
      box(leather,[x,1.007,2.324],[.787,.162,.584],.069);
      box(trim,[x+s*.339,1.059,2.324],[.071,.071,.468],.032);
      for(let j=1;j<=6;j++){
        const u=x+s*(j*.09-.32);
        line(textile,[u,1.088,2.111],[u,1.088,2.537],.0025);
      }
    }
    line(silver,[-.264,1.064,2.63],[.264,1.064,2.63],.017);
    for(const x of [-.26,.26])line(silver,[x,1.064,2.63],[x,.935,2.659],.016);
  }
  if(race){
    for(const s of sides){
      const x=s*.772,base=z=>1.270-.076*(z-4.1);
      cowl(f,m,x,[[3.835,.197,.133],[3.936,.228,.16],[4.219,.279,.174],[4.64,.282,.127],
        [4.985,.242,.077],[5.163,.185,.021]],base,hard,trim,white);
      box(black,[s*1.081,1.311,2.196],[.216,.223,1.178],.094,[.046,0,0]);
      for(let j=0;j<8;j++)box(alloy,[s*1.081,1.418-j*.005,1.861+j*.097],[.174,.022,.051],.01,[.27,0,0]);
      // Rear deck vents with a raised carbon bridge in the airstream.
      box(hard,[s*.768,1.272,5.44],[.084,.247,.25],.036,[.3,0,0]);
      cylinder(alloy,[s*.768,1.364,5.452],.045,.111,side);
    }
    box(trim,[0,1.407,5.402],[2.155,.079,.372],.039,[.15,0,0]);
    box(hard,[0,1.413,5.441],[1.969,.083,.301],.039,[.15,0,0]);
    sign(quad,white,'VORTEX',1.075,.141,(u,v)=>[u,1.471+v*.149,5.44-v]);
    sign(quad,white,'38',.61,.269,(u,v)=>[u,.892+v,D+.024],.186);
  }
}
