// Display hardware in mount metres. +Z points aft, +Y up. The motion
// pivots, force application points and ground-contact samples live in drives.js.
import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {yardMaterial} from './marine-finish.js';

const sides=[-1,1],circle=2*Math.PI;
const v=(...p)=>new T.Vector3(...p);

export function finishes(){
  const paint=(color,r,m,surface)=>yardMaterial(color,r,m,{side:T.DoubleSide,surface});
  return {
    black:paint(0x12171d,.235,.22,'paint'),red:paint(0xea1834,.25,.17,'paint'),
    dark:paint(0x2b3945,.27,.39,'paint'),rubber:paint(0x0d1318,.77,.02,'rubber'),
    steel:paint(0xc0ccd6,.205,.74,'chrome'),bronze:paint(0xd19a55,.27,.62,'alloy'),
    graphite:paint(0x566373,.30,.62,'alloy'),white:paint(0xf4f7f8,.28,.14,'paint'),
    accent:paint(0x30bcc7,.28,.17,'paint'),
    wire:new T.LineBasicMaterial({color:0x42f6ee,transparent:true,opacity:.98,depthTest:false,depthWrite:false,toneMapped:false})
  };
}

function section(parent,name,x=0,y=0,z=0){
  const child=new T.Group();
  child.position.set(x,y,z);
  child.name=name;
  parent.add(child);
  return child;
}

function indexed(points,indices){
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setIndex(indices);geo.computeVertexNormals();
  return geo;
}

// Batch each finish at its own moving joint. Tiny fittings share their
// parent's draw call. The stamp is a vector marking in the surface plane.
function tools(){
  const parts=new Map();
  function add(p,m,g,x=0,y=0,z=0){
    if(g.index)g=g.toNonIndexed();
    g.deleteAttribute('uv');
    g.translate(x,y,z);
    if(!parts.has(p))parts.set(p,new Map());
    const batch=parts.get(p);
    if(!batch.has(m))batch.set(m,[]);
    batch.get(m).push(g);
  }
  function box(p,m,x,y,z,w,h,d,r=0){
    add(p,m,r?new RoundedBoxGeometry(w,h,d,1,r):new T.BoxGeometry(w,h,d),x,y,z);
  }
  function tube(p,m,x,y,z,a,b,h,n=24,open=false){
    add(p,m,new T.CylinderGeometry(b,a,h,n,1,open).rotateX(Math.PI/2),x,y,z);
  }
  function ring(p,m,x,y,z,r,w,n=28){
    add(p,m,new T.TorusGeometry(r,w,5,n),x,y,z);
  }
  function pin(p,m,a,b,r,n=10){
    const from=v(...a),to=v(...b),dir=to.clone().sub(from);
    add(p,m,new T.CylinderGeometry(r,r,dir.length(),n)
      .applyQuaternion(new T.Quaternion().setFromUnitVectors(v(0,1,0),dir.normalize())),
      ...from.lerp(to,.5).toArray());
  }
  function hose(p,m,points,r){
    const path=new T.CatmullRomCurve3(points.map(q=>v(...q)));
    add(p,m,new T.TubeGeometry(path,points.length*2,r,6));
  }
  // Loft a sequence [height, half width, longitudinal centre, half chord]
  // along Y. Use explicit corner stations for rectangular cowl sections.
  function loft(p,m,rows,profile){
    const n=profile?.length??20,points=[],indices=[];
    for(const [y,w,z,l] of rows){
      const offset=points.length/3;
      for(let j=0;j<n;j++){
        const a=circle*j/n;
        const [u,t]=profile?.[j]??[Math.cos(a),Math.sin(a)];
        points.push(w*u,y,z+l*t);
        if(offset){
          const h=offset+j,k=offset+(j+1)%n;
          indices.push(h-n,h,k-n,k-n,h,k);
        }
      }
    }
    // Duplicate the end rings so that highlights on the round sides
    // don't leak onto the flat flanges.
    for(const high of [false,true]){
      const start=points.length/3,base=high?(rows.length-1)*n:0;
      points.push(...points.slice(base*3,(base+n)*3));
      for(let i=1;i<n-1;i++){
        if(high)indices.push(start,start+i+1,start+i);
        else indices.push(start,start+i,start+i+1);
      }
    }
    add(p,m,indexed(points,indices));
  }
  function stamp(p,m,point,outline){
    const path=outline.map(([x,y])=>new T.Vector2(x,y));
    const triangles=T.ShapeUtils.triangulateShape(path,[]);
    add(p,m,indexed(outline.flatMap(([x,y])=>point(x,y)),triangles.flat()));
  }
  // Constant-thickness cast plates, defined in side view (z,y) or
  // plan (x,z). Bevels catch the sky along the edges of the casting.
  function plate(p,m,outline,at,thick,bevel=.002,plan=false){
    const shape=new T.Shape(outline.map(([x,y])=>new T.Vector2(x,y)));
    const g=new T.ExtrudeGeometry(shape,{depth:thick-2*bevel,bevelThickness:bevel,bevelSize:bevel,bevelSegments:1});
    g.translate(0,0,bevel-.5*thick);
    if(plan)add(p,m,g.rotateX(Math.PI/2),0,at,0);
    else add(p,m,g.rotateY(-Math.PI/2),at,0,0);
  }
  function finish(){
    for(const [p,group] of parts)for(const [mat,geos] of group){
      const mesh=new T.Mesh(mergeGeometries(geos),mat);
      mesh.castShadow=mesh.receiveShadow=true;
      p.add(mesh);
    }
  }
  return {add,box,tube,ring,pin,hose,loft,stamp,plate,finish};
}

const shell=[
  [1,.59],[.98,.76],[.91,.89],[.74,.973],[.54,1],[-.54,1],
  [-.74,.973],[-.91,.89],[-.98,.76],[-1,.59],[-1,-.60],[-.977,-.78],
  [-.885,-.92],[-.72,-.99],[-.52,-1],[.52,-1],[.72,-.99],[.885,-.92],[.977,-.78],[1,-.60]
];

function bolt(f,p,m,x,y,z,r=.012){
  f.tube(p,m.graphite,x,y,z,r*1.35,r*1.35,r*.47,12);
  f.tube(p,m.steel,x,y,z+r*.56,r,r,r*.79,6);
}
function boltRing(f,p,m,z,r,n){
  for(let i=0;i<n;i++){
    const a=circle*i/n;
    bolt(f,p,m,r*Math.sin(a),r*Math.cos(a),z);
  }
}

// A large area paddle for submerged propellers and a narrow, more
// swept tip for the surface wheel. Each blade has a cambered back, a
// cupped pressure face and a continuous rim around its leading edge.
function propeller(f,p,m,metal,y,z,R,count){
  const rotor=section(p,'Propeller',0,y,z),surface=count===6;
  rotor.userData.blades=count;
  rotor.userData.radius=R;
  const sweepFactor=surface?.92:.64;
  rotor.userData.tipSweep=sweepFactor-.19;
  const {tube,ring}=f;
  tube(rotor,metal,0,0,-.045*R,.316*R,.26*R,.74*R);
  tube(rotor,m.graphite,0,0,.319*R,.235*R,.232*R,.022*R);
  ring(rotor,metal,0,0,.322*R,.244*R,.018*R);
  tube(rotor,m.steel,0,0,.355*R,.109*R,.109*R,.075*R,6);
  tube(rotor,m.graphite,0,0,.402*R,.07*R,.063*R,.03*R,12);
  f.pin(rotor,m.steel,[-.108*R,0,.39*R],[.108*R,0,.39*R],.012*R,6);
  const pts=[],idx=[],rows=14,n=16;
  for(let blade=0;blade<count;blade++){
    const start=pts.length/3;
    for(let i=0;i<=rows;i++){
      const t=i===rows?1:Math.sin(.5*Math.PI*i/rows);
      const radial=.238+.762*t;
      const chord=surface?.305*(1+.15*Math.sin(t*Math.PI))*Math.sqrt(1-.79*t**8):
        .57*(.91+.3*Math.sin(t*Math.PI))*Math.sqrt(1-.991*t**3);
      const sweep=circle*blade/count+sweepFactor*t*t-.19*t;
      for(let j=0;j<n;j++){
        const u=Math.cos(circle*j/n),v=Math.sin(circle*j/n);
        const a=sweep+chord*u;
        const twist=(.49-.13*t)*chord*u;
        const thickness=(.044-.035*t)*v;
        const depth=(surface?.229:.166)*t+twist+chord*(.07*t*u**3+.14*(1-u*u))+thickness;
        const k=pts.length/3,h=start+i*n+(j+1)%n;
        pts.push(R*radial*Math.cos(a),R*radial*Math.sin(a),R*depth);
        if(i)idx.push(k-n,h-n,k,k,h-n,h);
      }
    }
    const tip=start+rows*n;
    for(let i=1;i<n-1;i++)idx.push(tip,tip+i,tip+i+1);
  }
  f.add(rotor,metal,indexed(pts,idx));
  return rotor;
}

// Raised seven-segment lettering. One small vertex buffer
// follows custom horsepower settings without rebuilding the powerhead.
function ratingBadge(hood,material,initial){
  const geo=new T.BufferGeometry(),digits=6;
  const position=new T.BufferAttribute(new Float32Array(digits*7*6*3),3);
  geo.setAttribute('position',position);
  const normal=new T.BufferAttribute(new Float32Array(position.array.length),3);
  for(let i=0;i<normal.count;i++)normal.setZ(i,1);
  geo.setAttribute('normal',normal);
  const badge=new T.Mesh(geo,material);
  badge.name='Shaft rating';
  hood.add(badge);
  const pattern=[63,6,91,79,102,109,125,7,127,111];
  const bars=[[0,1,1,.21],[.78,.6,.22,.4],[.78,0,.22,.39],[0,-.21,1,.21],
    [0,0,.22,.39],[0,.6,.22,.4],[0,.39,1,.21]];
  let last;
  const set=hp=>{
    hood.scale.setScalar(T.MathUtils.clamp((hp/300)**.19,.86,1.10));
    hp=Math.round(hp);
    if(last===hp)return;
    last=hp;
    const value=String(hp);
    badge.visible=hp>0&&value.length<=digits;
    if(!badge.visible)return;
    const w=Math.min(.053,.21/value.length);
    let at=0;
    for(let i=0;i<value.length;i++)for(let j=0;j<7;j++){
      if(!(pattern[value[i]]&(1<<j)))continue;
      const [x,y,a,b]=bars[j];
      for(const [u,t] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]){
        const h=y+t*b;
        position.setXYZ(at++,w*(x+u*a+1.24*(i-(value.length-1)/2)-.5+.19*(h-.5)),.578+.064*h,.607);
      }
    }
    geo.setDrawRange(0,at);
    geo.boundingSphere=new T.Sphere(v(0,.61,.607),.16);
    position.needsUpdate=true;
  };
  set(initial);
  return set;
}

const letters={
  M:[[[0,0],[0,1],[.27,1],[.52,.48],[.75,1],[1,1],[1,0],[.8,0],[.8,.66],[.6,.21],[.44,.21],[.2,.66],[.2,0]]],
  E:[[[0,0],[0,1],[1,1],[1,.81],[.22,.81],[.22,.6],[.86,.6],[.86,.413],[.22,.413],[.22,.19],[1,.19],[1,0]]],
  R:[[[0,0],[0,1],[.22,1],[.22,0]],[[.22,1],[.8,1],[1,.855],[1,.59],[.79,.416],[.59,.416],[.59,.58],[.702,.58],[.78,.65],[.78,.779],[.71,.817],[.22,.817]],
    [[.22,.58],[.59,.58],[.59,.416],[.22,.416]],[[.41,.4],[.697,.4],[1,0],[.73,0]]],
  C:[[[1,.68],[.79,.68],[.7,.806],[.32,.806],[.218,.714],[.218,.27],[.32,.187],[.7,.187],[.8,.307],[1,.307],[1,.16],[.8,0],[.2,0],[0,.17],[0,.83],[.2,1],[.8,1],[1,.847]]],
  U:[[[0,1],[.217,1],[.217,.27],[.32,.183],[.68,.183],[.783,.27],[.783,1],[1,1],[1,.17],[.8,0],[.2,0],[0,.17]]],
  Y:[[[0,1],[.25,1],[.5,.61],[.75,1],[1,1],[.62,.4],[.62,0],[.38,0],[.38,.4]]]
};

function powerhead(f,p,m){
  const hood=section(p,'Mercury outboard');
  const {black,steel,rubber,red,graphite,white}=m;
  const {box,loft,stamp}=f;
  // A raked cowling with belt seal, separate upper and lower shells,
  // raised rear service panel and two recessed air galleries.
  const belt=[.275,.264,.337];
  loft(hood,black,[[.045,.14,.181,.135],[.12,.185,.217,.207],[.2,.225,.254,.258],
    [.305,.258,.261,.31],[.356,.274,.264,.334],[.376,...belt]],shell);
  loft(hood,rubber,[[.376,...belt],[.393,...belt]],shell);
  // A continuous polished reveal below the dark weather seal.
  loft(hood,graphite,[[.363,.276,.264,.337],[.371,.277,.264,.338]],shell);
  loft(hood,black,[[.393,...belt],[.409,.281,.264,.339],[.794,.281,.264,.339],
    [.882,.271,.249,.321],[.969,.255,.225,.28],[1.026,.218,.193,.23],
    [1.052,.168,.168,.174],[1.063,.104,.165,.118]],shell);
  loft(hood,graphite,[[1.026,.163,.213,.197],[1.059,.149,.21,.17],[1.072,.106,.181,.102]],shell);
  // Forward intake and flexible loom double back around the steering axis.
  box(hood,rubber,0,.67,-.076,.267,.182,.014,.006);
  for(let i=0;i<6;i++)box(hood,graphite,0,.606+.023*i,-.083,.242,.009,.012);
  box(hood,graphite,0,.437,-.078,.143,.071,.02,.007);
  box(hood,rubber,0,.439,-.089,.094,.035,.01);
  f.tube(hood,rubber,-.103,.258,-.034,.046,.048,.062);
  f.hose(hood,rubber,[[-.103,.258,-.036],[-.103,.258,-.092],[-.104,.198,-.123],
    [-.117,.128,-.126],[-.129,.097,-.077]],.026);
  for(const z of [-.058,-.068,-.078])f.ring(hood,graphite,-.103,.258,z,.026,.004,12);
  box(hood,rubber,0,.61,.603,.289,.148,.005);
  box(hood,red,0,.542,.607,.267,.009,.006);
  box(hood,steel,0,.472,.605,.155,.028,.018,.006);
  box(hood,rubber,0,.747,.603,.282,.112,.009,.004);
  for(let i=0;i<5;i++){
    box(hood,graphite,0,.709+i*.019,.61,.256,.007,.015);
    const y=.839+.028*i,z=y<.882?.603-.375*(y-.794):.57-.747*(y-.882);
    box(hood,rubber,0,y,z,.157,.021,.02);
    box(hood,graphite,0,y+.008,z+.007,.157,.004,.008);
  }
  for(const s of sides){
    box(hood,black,s*.128,.752,.602,.025,.113,.034,.01);
    for(let i=0;i<5;i++){
      const y=.817+.027*i,w=y<.882?.281-.114*(y-.794):.271-.184*(y-.882);
      box(hood,rubber,s*w,y,.237,.013,.017,.26);
      box(hood,graphite,s*(w+.006),y+.008,.237,.005,.004,.26);
    }
    const latch=(z,y)=>[s*(.258+.31*(y-.30)),y,z];
    stamp(hood,rubber,latch,[[.151,.237],[.351,.237],[.381,.321],[.121,.321]]);
    for(let i=0;i<3;i++){
      const y=.253+.022*i;
      box(hood,graphite,s*(.262+.31*(y-.30)),y,.25,.006,.007,.184);
    }
    const side=(z,y)=>[s*.2824,y,z];
    stamp(hood,graphite,side,[[.069,.503],[.464,.46],[.464,.701],[.385,.676],[.33,.546]]);
    stamp(hood,red,side,[[.064,.478],[.396,.42],[.46,.421],[.46,.444]]);
    stamp(hood,red,side,[[.067,.719],[.223,.754],[.457,.754],[.457,.714],[.353,.735]]);
    stamp(hood,white,side,[[.066,.74],[.21,.77],[.454,.77],[.454,.778],[.201,.778]]);
    const label=(i,x,y)=>[s*.284,.582+.082*y,.264-s*((i-3)*.052+.046*(x-.5+.18*(y-.5)))];
    for(const [i,c] of [...'MERCURY'].entries())for(const path of letters[c]){
      stamp(hood,white,(x,y)=>label(i,x,y),path);
    }
  }
  return hood;
}

// A telescoping ram is kept between two joint-local eyes. Its barrel
// has a fixed length. Only the length of exposed piston varies.
const up=v(0,1,0);
function hydraulic(f,m,fixed,joint,mount,end,r,barrel){
  const rod=section(fixed,'Hydraulic ram'),sleeve=section(fixed,'Cylinder');
  const axial=(p,mat,radius,start,stop)=>{
    f.pin(p,mat,[0,start,0],[0,stop,0],radius,12);
  };
  axial(rod,m.steel,.53*r,-.5,.5);
  axial(sleeve,m.graphite,r,0,barrel);
  axial(sleeve,m.steel,r*1.065,barrel*.838,barrel*.961);
  axial(sleeve,m.rubber,r*.95,barrel*.96,barrel*1.02);
  axial(sleeve,m.rubber,r*1.05,barrel*.16,barrel*.23);
  sleeve.position.set(...mount);
  for(const [parent,point] of [[fixed,mount],[joint,end]]){
    f.add(parent,m.graphite,new T.SphereGeometry(r*1.19,10,6),...point);
  }
  return {rod,sleeve,mount:sleeve.position,end:v(...end)};
}

export function poseHydraulics(link,joint,line){
  line.copy(link.end).applyQuaternion(joint.quaternion).add(joint.position).sub(link.mount);
  link.rod.position.copy(link.mount).addScaledVector(line,.5);
  link.rod.scale.y=line.length();
  link.rod.quaternion.setFromUnitVectors(up,line.normalize());
  link.sleeve.quaternion.copy(link.rod.quaternion);
}

function sterndrive(f,fixed,joint,m,outboard,links){
  const {dark,rubber,steel,graphite,accent}=m,paint=outboard?m.black:dark;
  const {tube,ring,box,loft,plate,pin,hose}=f;
  box(fixed,rubber,0,-.05,.011,.44,.54,.055,.026);
  box(fixed,graphite,0,-.05,.049,.401,.498,.063,.029);
  box(fixed,dark,0,-.05,.077,.369,.466,.042,.02);
  for(const s of sides)for(const y of [-.241,-.056,.144])bolt(f,fixed,m,s*.159,y,.099,.016);
  joint.position.z=.14;
  tube(fixed,rubber,0,0,.127,.148,.118,.089);
  for(let i=0;i<4;i++)ring(fixed,rubber,0,0,.105+.02*i,.15-.009*i,.009);
  tube(joint,graphite,0,0,.012,.124,.128,.081);
  ring(joint,steel,0,0,.051,.122,.007);
  // Upper gear housing and split inspection cap.
  loft(joint,paint,[[-.219,.072,.126,.133],[-.152,.113,.139,.161],
    [-.078,.129,.143,.175],[.07,.139,.142,.169],[.091,.139,.143,.163]],shell);
  loft(joint,graphite,[[.091,.14,.143,.164],[.104,.14,.143,.164]],shell);
  loft(joint,paint,[[.105,.141,.143,.162],[.144,.13,.142,.157],[.159,.103,.119,.124]],shell);
  box(joint,rubber,0,-.008,.315,.126,.086,.011,.005);
  box(joint,outboard?m.red:accent,0,-.029,.322,.111,.011,.005);
  for(let i=0;i<3;i++)box(joint,graphite,0,-.01+i*.015,.322,.103-i*.012,.006,.007);
  // Broad above the splash plate and tapered toward the torpedo.
  loft(joint,paint,[[-.524,.043,.115,.087],[-.425,.045,.112,.104],
    [-.294,.056,.104,.124],[-.259,.063,.111,.136],[-.184,.078,.131,.145],[-.127,.084,.144,.139]]);
  const wing=[[0,-.027],[.076,-.016],[.157,.112],[.168,.41],[.155,.467],[.122,.49]];
  plate(joint,paint,[...wing,...wing.slice(1).reverse().map(([x,z])=>[-x,z])],-.276,.021,.003,true);
  for(const s of sides){
    pin(joint,graphite,[s*.05,-.265,.042],[s*.14,-.265,.408],.006);
    plate(joint,paint,[[.19,-.267],[.37,-.267],[.218,-.193]],s*.032,.017);
    box(joint,graphite,s*.127,-.112,.105,.032,.064,.23,.015);
    for(const z of [.01,.189])pin(joint,steel,[s*.122,-.11,z],[s*.15,-.11,z],.014,6);
    hose(joint,rubber,[[s*.116,-.032,.04],[s*.144,-.045,.159],[s*.138,-.114,.237],
      [s*.098,-.153,.239]],.006);
    const mount=[s*.212,-.158,.032],end=[s*.096,-.194,.239];
    links.push(hydraulic(f,m,fixed,joint,mount,end,.026,.109));
    pin(joint,graphite,[s*.031,-.194,.239],[s*.096,-.194,.239],.022);
    for(let i=0;i<5;i++){
      const y=-.409+.018*i,x=s*(.045+.002*i);
      box(joint,rubber,x,y,.109,.006,.009,.087);
    }
    for(const z of [.005,.102,.205]){
      pin(joint,steel,[s*.084,.159,z],[s*.084,.165,z],.01,6);
    }
  }
  // Streamlined gearcase, exhaust collar and swept skeg. Its lowest point
  // is the same station used by the grounding probe.
  const profile=[[-.157,.005],[-.133,.033],[-.086,.055],[-.029,.072],[.027,.077],
    [.118,.077],[.238,.066],[.289,.063]];
  const shellGeo=new T.LatheGeometry(profile.map(([z,r])=>new T.Vector2(r,z)),24);
  f.add(joint,paint,shellGeo.rotateX(Math.PI/2),0,-.51,0);
  tube(joint,paint,0,-.51,-.157,.005,.005,.001,8);
  tube(joint,graphite,0,-.51,.299,.064,.063,.021);
  tube(joint,rubber,0,-.51,.315,.061,.061,.015);
  tube(joint,steel,0,-.51,.332,.031,.029,.03);
  loft(joint,paint,[[-.771,.005,.139,.019],[-.763,.007,.142,.038],[-.602,.015,.118,.089],[-.55,.019,.106,.112]]);
  return propeller(f,joint,m,steel,-.51,.403,.194,4);
}

function surfaceDrive(f,fixed,joint,m,rams){
  const {rubber,steel,graphite,bronze}=m;
  const {tube,ring,box,pin}=f;
  tube(fixed,rubber,0,0,.013,.253,.25,.034);
  tube(fixed,graphite,0,0,.052,.245,.242,.051);
  tube(fixed,steel,0,0,.076,.24,.221,.018);
  boltRing(f,fixed,m,.088,.192,12);
  joint.position.z=.137;
  f.add(joint,graphite,new T.SphereGeometry(.162,20,12));
  for(let i=0;i<5;i++)ring(joint,rubber,0,0,.097+.029*i,.143-.012*i,.015);
  ring(joint,steel,0,0,.215,.106,.009);
  tube(joint,graphite,0,0,.456,.101,.063,.563);
  for(const z of [.266,.292,.462,.538,.663]){
    const r=.107-.066*(z-.188);
    tube(joint,steel,0,0,z,r,r,.021);
  }
  tube(joint,steel,0,0,.706,.082,.08,.102);
  ring(joint,bronze,0,0,.742,.077,.008);
  tube(joint,graphite,0,0,.769,.071,.055,.037);
  tube(joint,steel,0,0,.827,.043,.039,.159);
  f.loft(joint,steel,[[-.256,.005,.67,.021],[-.249,.008,.67,.05],[-.089,.018,.646,.121],[-.058,.026,.649,.127]]);
  box(joint,graphite,0,.08,.506,.214,.067,.117,.012);
  for(const s of sides){
    pin(joint,steel,[s*.115,.023,.509],[s*.053,.023,.509],.035);
    pin(joint,steel,[s*.027,.059,.509],[s*.027,.134,.509],.021);
    pin(joint,graphite,[s*.05,.115,.511],[0,.115,.511],.02);
    box(fixed,graphite,s*.29,0,.042,.085,.131,.092,.012);
    for(const y of [-.046,.046])bolt(f,fixed,m,s*.29,y,.088,.011);
    rams.push(hydraulic(f,m,fixed,joint,[s*.29,0,.09],[s*.101,.023,.509],.033,.207));
    f.hose(fixed,rubber,[[s*.22,.116,.067],[s*.26,.13,.13],[s*.274,.077,.16],[s*.29,.018,.109]],.009);
  }
  box(fixed,graphite,0,.336,.054,.106,.161,.11,.015);
  for(const y of [.284,.394])bolt(f,fixed,m,0,y,.108);
  rams.push(hydraulic(f,m,fixed,joint,[0,.36,.107],[0,.115,.511],.034,.231));
  return propeller(f,joint,m,bronze,0,.953,.225,6);
}

function inboard(f,fixed,joint,m){
  const {graphite,steel,bronze}=m;
  const {tube,ring,pin}=f;
  tube(joint,graphite,0,0,.02,.109,.105,.063);
  boltRing(f,joint,m,.052,.086,6);
  tube(joint,bronze,0,0,.082,.073,.047,.093);
  ring(joint,graphite,0,0,.121,.045,.007);
  tube(joint,steel,0,0,.38,.028,.028,.631);
  tube(joint,bronze,0,0,.496,.047,.046,.139);
  for(const z of [.44,.55])ring(joint,graphite,0,0,z,.045,.006);
  for(const s of sides){
    f.box(joint,bronze,s*.154,.243,.465,.079,.023,.13,.009);
    pin(joint,bronze,[s*.154,.243,.465],[0,.011,.493],.021);
    for(const z of [.427,.501])pin(joint,steel,[s*.154,.243,z],[s*.154,.224,z],.011,6);
  }
  const rotor=propeller(f,joint,m,bronze,0,.731,.194,3);
  const rudder=section(fixed,'Rudder',0,-.10,1);
  pin(rudder,steel,[0,.20,0],[0,-.318,0],.024);
  pin(rudder,bronze,[0,.106,0],[0,.081,0],.059);
  pin(rudder,graphite,[0,.081,0],[0,.04,0],.039);
  f.loft(rudder,bronze,[[-.38,.009,.059,.119],[-.367,.011,.059,.12],
    [-.097,.023,.059,.12],[-.017,.02,.038,.099],[0,.014,.026,.084]]);
  for(const s of sides)for(const y of [-.273,-.088]){
    pin(rudder,bronze,[0,y,0],[s*.028,y,0],.014);
    pin(rudder,steel,[s*.027,y,0],[s*.031,y,0],.009,6);
  }
  return {rotor,rudder};
}

function waterjet(f,fixed,joint,m){
  const {dark,rubber,steel,graphite,accent}=m;
  const {tube,ring,pin,box,plate}=f;
  box(fixed,rubber,0,0,.019,.56,.52,.048,.023);
  tube(fixed,graphite,0,0,.045,.269,.26,.026,32);
  tube(fixed,dark,0,0,.123,.23,.195,.162);
  ring(fixed,steel,0,0,.061,.224,.009);
  boltRing(f,fixed,m,.062,.243,12);
  for(let i=0;i<8;i++){
    const a=(i+.5)*circle/8;
    pin(fixed,graphite,[.23*Math.cos(a),.23*Math.sin(a),.063],
      [.195*Math.cos(a),.195*Math.sin(a),.193],.011);
  }
  joint.position.z=.182;
  tube(joint,dark,0,0,.159,.19,.153,.328,32,true);
  tube(joint,rubber,0,0,.03,.175,.174,.017);
  tube(joint,graphite,0,0,.167,.167,.145,.31,32,true);
  tube(joint,graphite,0,0,.076,.061,.019,.102);
  for(let i=0;i<7;i++){
    const a=i*circle/7;
    pin(joint,graphite,[.051*Math.cos(a),.051*Math.sin(a),.046],
      [.165*Math.cos(a+.27),.165*Math.sin(a+.27),.076],.009);
  }
  ring(joint,steel,0,0,.323,.153,.013);
  ring(joint,graphite,0,0,.073,.18,.01);
  ring(joint,graphite,0,0,.247,.161,.008);
  const gate=section(joint,'Reverse bucket',0,.098,.162);
  for(const s of sides){
    pin(joint,graphite,[s*.11,.098,.162],[s*.213,.098,.162],.038);
    pin(joint,steel,[s*.205,.098,.162],[s*.238,.098,.162],.024,6);
    // Stiffened cast cheeks with bearing bosses and return channels.
    plate(gate,dark,[[-.032,.018],[.02,.043],[.225,.052],[.277,.004],
      [.311,-.096],[.274,-.202],[.161,-.294],[.105,-.276],[.087,-.18]],s*.201,.02);
    pin(gate,steel,[s*.214,0,0],[s*.214,-.036,.241],.012);
    pin(gate,graphite,[s*.21,0,0],[s*.21,-.254,.168],.013);
    for(const [z,y] of [[.124,-.031],[.232,-.091],[.153,-.2]]){
      pin(gate,steel,[s*.209,y,z],[s*.22,y,z],.012,6);
    }
    const rib=Array.from({length:11},(_,i)=>[s*.138,-.105+.188*Math.cos(i*Math.PI/10),.144+.188*Math.sin(i*Math.PI/10)]);
    f.hose(gate,graphite,rib,.007);
    f.hose(gate,graphite,rib.map(([x,y,z])=>[s*.039,y,z]),.007);
  }
  for(const [r,mat] of [[.19,dark],[.181,graphite]]){
    const scoop=new T.CylinderGeometry(r,r,.42,24,1,true,0,Math.PI).rotateZ(Math.PI/2).rotateX(Math.PI/2);
    f.add(gate,mat,scoop,0,-.105,.144);
  }
  box(gate,steel,0,-.293,.16,.443,.022,.086,.01);
  pin(gate,graphite,[-.214,.081,.144],[.214,.081,.144],.009);
  box(gate,rubber,0,-.105,.334,.235,.056,.011,.005);
  box(gate,accent,0,-.106,.342,.166,.012,.007);
  return gate;
}

function electric(f,joint,m){
  const {dark,steel,accent,graphite}=m;
  const {tube,ring,pin}=f;
  tube(joint,dark,0,0,0,.187,.187,.254,32,true);
  tube(joint,graphite,0,0,0,.175,.175,.254,32,true);
  for(const s of sides){
    ring(joint,steel,0,0,s*.127,.185,.013);
    ring(joint,accent,0,0,s*.085,.187,.005);
    ring(joint,graphite,0,0,s*.043,.187,.005);
  }
  tube(joint,dark,0,0,-.055,.071,.05,.136);
  for(let j=0;j<7;j++){
    const a=j*circle/7,t=a+.22;
    pin(joint,steel,[.053*Math.cos(a),.053*Math.sin(a),-.068],[.182*Math.cos(t),.182*Math.sin(t),-.092],.012);
    pin(joint,graphite,[.176*Math.cos(a),.176*Math.sin(a),-.115],[.176*Math.cos(a),.176*Math.sin(a),.114],.007);
  }
  return propeller(f,joint,m,steel,0,.059,.168,5);
}

function ducktail(f,fixed,joint,m,w,c,links){
  const {steel,graphite,dark}=m;
  const {pin,box}=f;
  pin(fixed,steel,[-w*.5,0,0],[w*.5,0,0],.024);
  box(joint,dark,0,0,c*.5,w,.031,c,.012);
  box(joint,steel,0,0,c-.01,w,.034,.025,.007);
  for(const s of sides){
    box(joint,dark,s*w*.495,.025,c*.5,.019,.07,c,.006);
    box(joint,graphite,s*w*.32,.025,c*.4,.074,.025,c*.72,.01);
    const x=s*w*.32;
    box(fixed,graphite,x,.274,.007,.108,.13,.021,.01);
    for(const y of [.23,.317])bolt(f,fixed,m,x,y,.018);
    pin(joint,steel,[x-.042,.044,c*.62],[x+.042,.044,c*.62],.016);
    links.push(hydraulic(f,m,fixed,joint,[x,.279,.043],[x,.044,c*.62],.027,Math.min(.169,c*.31)));
    for(let i=0;i<4;i++){
      const left=w*(i+.1)/8,right=w*(i+.75)/8;
      pin(joint,graphite,[s*left,0,0],[s*right,0,0],.03);
      pin(joint,steel,[s*right,.015,c*.09],[s*right,.022,c*.09],.011,6);
    }
  }
}

function template(d,scale,m){
  const fixed=new T.Group(),joint=section(fixed,'Drive axis');
  fixed.name='Mounting';
  fixed.scale.setScalar(scale);
  const f=tools(),rams=[],links=[];
  let rotor,gate,bounds,center,rudder,hood;
  if(d.type==='stern'||d.type==='mercury'){
    const outboard=d.type==='mercury';
    rotor=sterndrive(f,fixed,joint,m,outboard,links);
    bounds=[.55,1.08,.86];center=[0,-.265,.32];
    if(outboard){
      hood=powerhead(f,joint,m);
      bounds=[.64,1.94,.83];center=[0,.149,.213];
    }
  }else if(d.type==='arneson'){
    rotor=surfaceDrive(f,fixed,joint,m,rams);
    bounds=[.61,.64,1.26];center=[0,.03,.484];
  }else if(d.type==='shaft'){
    ({rotor,rudder}=inboard(f,fixed,joint,m));
    bounds=[.54,.6,1.35];center=[0,.024,.54];
  }else if(d.type==='jet'){
    gate=waterjet(f,fixed,joint,m);
    bounds=[.66,.87,.95];center=[0,.1,.428];
  }else if(d.type==='electric'){
    rotor=electric(f,joint,m);
    bounds=[.5,.5,.5];center=[0,0,0];
  }else{
    const w=Math.max(.01,d.width/scale),c=Math.max(.01,d.chord/scale);
    ducktail(f,fixed,joint,m,w,c,links);
    bounds=[w+.12,.5,c+.115];center=[0,.11,c/2];
  }
  f.finish();
  const cylinders=rams.length?rams:links;
  for(const link of cylinders)poseHydraulics(link,joint,v());
  return {fixed,joint,rotor,gate,bounds,center,rudder,cylinders,hood};
}

// Mirrored engines share immutable vertex buffers. Each installation
// still has its own moving pivots, actuator eyes and power decal.
export function buildHardware(cache,d,scale,m,hp){
  const key=d.type==='ducktail'?[d.type,d.width,d.chord].join('/'):d.type;
  if(!cache.has(key))cache.set(key,template(d,scale,m));
  const source=cache.get(key),parts=new Map();
  function copy(node){
    const object=node.clone(false);
    parts.set(node,object);
    for(const child of node.children)object.add(copy(child));
    return object;
  }
  const fixed=copy(source.fixed),hood=parts.get(source.hood);
  const cylinders=source.cylinders.map(link=>{
    const sleeve=parts.get(link.sleeve);
    return {rod:parts.get(link.rod),sleeve,mount:sleeve.position,end:link.end.clone()};
  });
  const badge=hood?ratingBadge(hood,m.white,hp):null;
  return {fixed,joint:parts.get(source.joint),rotor:parts.get(source.rotor),
    gate:parts.get(source.gate),bounds:source.bounds,center:source.center,
    rudder:parts.get(source.rudder),rams:d.type==='arneson'?cylinders:[],cylinders,hood,badge};
}
