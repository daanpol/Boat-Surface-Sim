// Body axes: +X starboard, +Y up, -Z forward. Hardware positions are in
// hull metres. The force accumulator and moment about CG are in world axes.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const { clamp, degToRad: rad, smoothstep } = T.MathUtils;
const v = (...a) => new T.Vector3(...a);
const round = x => Math.round(x * 1000) / 1000;
const scaleOf = boat => clamp(Math.min(boat.beam / 3.5, boat.length / 9), 0.1, 4);
const sides = [-1, 1];

export const HP_WATTS=745.6998715822702;
// Hydraulic and shaft losses are estimates, not measured engine maps.
// r=2 uses the nozzle velocity u+2v for jet mass flow. r=1 uses disc
// velocity u+v. Radius is in metres at unit hardware scale. The surface
// drive's design working area is half its disc.
const ratings={
  stern:    {eff:.69,radius:.194,r:1,u0:9.5},
  mercury:  {eff:.70,radius:.194,r:1,u0:9.5},
  arneson:  {eff:.73,radius:.225,r:1,u0:12},
  shaft:    {eff:.68,radius:.194,r:1,u0:9.5},
  jet:      {eff:.72,radius:.153,r:2,u0:11},
  electric: {eff:.59,radius:.168,r:1,u0:2.2}
};

export const hasLeg=d=>d.type==='stern'||d.type==='mercury'||d.type==='arneson'||d.type==='shaft';
export function ratedHorsepower(d){
  const cfg=ratings[d.type];
  if(!cfg)return 0;
  // Old projects specify only force. Their legacy high-speed limit
  // T0*u0 supplies the equivalent rating for display and effects.
  return Math.max(0,d.hp??d.thrust*cfg.u0/(cfg.eff*HP_WATTS));
}
export function workingArea(type,scale){
  return Math.PI*(ratings[type].radius*scale)**2*(type==='arneson'?.5:1);
}
export function bollardThrust(d,boat,rho=1025){
  const cfg=ratings[d.type];
  if(!cfg)return 0;
  if(d.hp===undefined)return Math.max(0,d.thrust);
  const watts=ratedHorsepower(d)*HP_WATTS*cfg.eff;
  return Math.cbrt(2*rho*workingArea(d.type,scaleOf(boat))*watts*watts*cfg.r);
}

// Actuator disc momentum balance for propellers, nozzle momentum and
// kinetic-energy flux for waterjets. Advance u is relative to the water.
// T = 2ρA v (u+r v), P = T (u+v). Solve the monotone cubic for the
// induced velocity v, starting at its exact static upper bound. This
// gives finite bollard thrust and respects T*u <= P at any positive u.
export function inducedVelocity(watts,rho,area,u,r=1){
  if(!(watts>0 && rho>0 && area>0))return 0;
  const flux=watts/(2*rho*area);
  let v=Math.cbrt(flux/r);
  if(u<=0)return v;
  for(let i=0;i<7;i++){
    const a=u+v,b=u+r*v;
    const step=(v*a*b-flux)/(a*b+v*(b+r*a));
    v-=step;
    if(Math.abs(step)<1.e-10)break;
  }
  return Math.max(v,0);
}

// Focus the default mounting choices near the transom. The new hardware
// starts with a shaft rating. Earlier types keep their original force
// values for API callers and saved projects. The editor offers both modes.
export function makeDrive(type, boat) {
  const scale = scaleOf(boat);
  const draft = boat.designDraft > 0 ? boat.designDraft : 0.535 * scale;
  const force = (boat.mass || 8500) / 8500;
  const item = {
    type, x: 0, y: 0, z: round(boat.length / 2), thrust: 0, trim: 0,
    steer: 0, bucket: 0, heading: 0, width: round(boat.beam * 0.6),
    chord: round(0.52 * scale), enabled: true
  };
  function rated(hp,options){
    const d={...item,...options,hp};
    d.thrust=Math.round(bollardThrust(d,boat));
    return d;
  }
  switch (type) {
    case 'mercury':
      return rated(300,{y:round(.59*scale),steer:32,
        legArea:round(.144*scale*scale),legSpan:round(.64*scale)});
    case 'arneson':
      return rated(600,{y:round(.80*draft),steer:25,
        legArea:round(.041*scale*scale),legSpan:round(.205*scale)});
    case 'shaft':
      return rated(220,{y:round(.18*scale),z:round(boat.length/2-1.10*scale),steer:30,trim:-19.2,
        legArea:round(.091*scale*scale),legSpan:round(.38*scale)});
    case 'stern':
      return { ...item, y: round(0.59 * scale), thrust: Math.round(14000 * force), steer: 28,
        legArea: Math.round(.15*scale*scale*1e5)/1e5, legSpan:round(.64*scale) };
    case 'jet':
      return { ...item, y: round(0.64 * draft), thrust: Math.round(15500 * force), steer: 30, roll: 0 };
    case 'electric':
      return { ...item, y: round(0.36 * draft), z: round(-0.25 * boat.length),
        thrust: Math.round(2200 * force), heading: 90 };
    case 'ducktail':
      return { ...item, y: round(0.45 * draft), trim: 4 };
    default:
      throw new Error('Unsupported drive type ' + type);
  }
}

// Batch static sections by finish, separating parts only at moving joints.
function section(parent, name) {
  const group = new T.Group();
  group.name = name;
  parent.add(group);
  return group;
}

function fabricator() {
  const batches = new Map();
  function add(parent, mat, geo, x, y, z) {
    if (geo.index) geo = geo.toNonIndexed();
    geo.deleteAttribute('uv');
    geo.translate(x, y, z);
    if (!batches.has(parent)) batches.set(parent, new Map());
    const finishes = batches.get(parent);
    if (!finishes.has(mat)) finishes.set(mat, []);
    finishes.get(mat).push(geo);
  }
  function box(p, m, x, y, z, w, h, d, radius=0) {
    const geo = radius ? new RoundedBoxGeometry(w,h,d,1,radius) : new T.BoxGeometry(w,h,d);
    add(p,m,geo,x,y,z);
  }
  // Axial primitives point along +Z.
  function tube(p, m, x, y, z, front, back, d, open=false, segments=24) {
    add(p,m,new T.CylinderGeometry(back,front,d,segments,1,open).rotateX(Math.PI/2),x,y,z);
  }
  function rim(p, m, x, y, z, r, t) {
    add(p,m,new T.TorusGeometry(r,t,6,32),x,y,z);
  }
  function rod(p, m, a, b, r) {
    const from = v(...a), to = v(...b), axis = to.clone().sub(from);
    const geo = new T.CylinderGeometry(r,r,axis.length(),8);
    geo.applyQuaternion(new T.Quaternion().setFromUnitVectors(v(0,1,0),axis.normalize()));
    add(p,m,geo,...from.lerp(to,0.5).toArray());
  }
  function finish() {
    for (const [p,finishes] of batches) {
      for (const [mat,parts] of finishes) {
        const mesh = new T.Mesh(mergeGeometries(parts),mat);
        mesh.castShadow = mesh.receiveShadow = true;
        p.add(mesh);
      }
    }
  }
  return { add, box, tube, rim, rod, finish };
}

// Swept, pitched screw blades with a twisted chord along their span.
function propeller(f, metal, parent, y, z, radius, count) {
  const rotor = section(parent,'Propeller');
  rotor.position.set(0,y,z);
  f.tube(rotor,metal,0,0,0,0.31*radius,0.24*radius,0.86*radius);
  f.tube(rotor,metal,0,0,0.50*radius,0.17*radius,0.1*radius,0.14*radius,false,6);
  const points = [], indices = [];
  for (let i=0; i<count; i++) {
    for (let j=0; j<=10; j++) {
      const t = j/10, r = radius * (0.23 + t*0.77);
      const edge = Math.sqrt(1-t*t);
      const phi = 2*Math.PI*i/count + t*t*0.61;
      for (let k=0; k<=4; k++) {
        const u = k/2-1;
        const a = phi + edge*u*0.54;
        const h = radius * (0.17*t + edge*(0.2*u - 0.055*u*u));
        const n = points.length / 3;
        points.push(r*Math.cos(a),r*Math.sin(a),h);
        if (j && k) indices.push(n-6,n-1,n,n-6,n,n-5);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  f.add(rotor,metal,geo,0,0,0);
  return rotor;
}

// Faceted outboard cowl. Each row describes a filleted section as
// [elevation, half-beam, centre aft, half-length] in mount coordinates.
function cowl(f,parent,material,rows){
  const pos=[],indices=[],n=24;
  const shape=x=>Math.sign(x)*Math.sqrt(Math.abs(x));
  for(let j=0;j<rows.length;j++){
    const [y,w,z,l]=rows[j];
    for(let i=0;i<n;i++){
      const a=i*2*Math.PI/n;
      pos.push(w*shape(Math.cos(a)),y,z+l*shape(Math.sin(a)));
      if(j){
        const k=(j-1)*n+i,b=(j-1)*n+(i+1)%n;
        indices.push(k,k+n,b,b,k+n,b+n);
      }
    }
  }
  const last=(rows.length-1)*n;
  for(let i=1;i<n-1;i++)indices.push(0,i,i+1,last,last+i+1,last+i);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setIndex(indices);geo.computeVertexNormals();
  f.add(parent,material,geo,0,0,0);
}

function powerhead(f,joint,{black,steel,rubber,red}){
  const hood=section(joint,'Mercury outboard');
  cowl(f,hood,black,[
    [.046,.143,.19,.158],[.15,.202,.225,.245],[.27,.254,.251,.302],
    [.42,.275,.267,.334],[.78,.275,.267,.334],[.94,.256,.242,.307],
    [1.035,.220,.211,.263],[1.066,.165,.20,.205]
  ]);
  cowl(f,hood,rubber,[[.383,.276,.266,.337],[.397,.278,.266,.337]]);
  cowl(f,hood,red,[[.398,.278,.266,.336],[.419,.278,.266,.336]]);
  cowl(f,hood,steel,[[.421,.277,.266,.336],[.429,.277,.266,.336]]);
  for(let i=0;i<5;i++){
    f.box(hood,rubber,0,.681+i*.037,.60,.234,.023,.019,.008);
  }
  f.box(hood,red,0,.557,.602,.175,.038,.016,.005);
  f.box(hood,rubber,0,1.04,.34,.292,.034,.137,.014);
  for(const s of sides){
    for(let i=0;i<5;i++)f.box(hood,rubber,s*.266,.802+i*.021,.215,.024,.011,.24);
    f.rod(hood,steel,[s*.173,.153,.12],[s*.175,.202,.399],.016);
    f.box(hood,red,s*.277,.502,.221,.006,.02,.336);
  }
  // Narrow continuous raised lettering on both sides, without image assets.
  const strokes={
    M:[[0,0,0,1,.5,.36,1,1,1,0]], E:[[1,0,0,0,0,1,1,1],[0,.5,.84,.5]],
    R:[[0,0,0,1,.8,1,1,.78,.8,.54,0,.54],[.43,.54,1,0]],
    C:[[1,.95,.18,.95,0,.8,0,.18,.18,0,1,0]],
    U:[[0,1,0,.16,.18,0,.82,0,1,.16,1,1]], Y:[[0,1,.5,.5,1,1],[.5,.5,.5,0]]
  };
  for(const s of sides)for(const [i,letter] of [...'MERCURY'].entries()){
    for(const pts of strokes[letter])for(let k=2;k<pts.length;k+=2){
      const point=j=>[s*.276,.59+.064*pts[j+1],.267-s*((i-3)*.052+.035*(pts[j]-.5))];
      f.rod(hood,steel,point(k-2),point(k),.0044);
    }
  }
  return hood;
}

function actuator(parent,mount,end,metal){
  const rod=new T.Mesh(new T.CylinderGeometry(.021,.021,1,10),metal);
  rod.castShadow=rod.receiveShadow=true;
  rod.name='Hydraulic ram';parent.add(rod);
  return {rod,mount:v(...mount),end:v(...end)};
}

function buildUnit(parent, d, scale, materials) {
  const { dark, rubber, steel, accent, wire, black, bronze } = materials;
  const root = section(parent,d.type);
  const fixed = section(root,'Mounting');
  fixed.scale.setScalar(scale);
  const joint = section(fixed,'Drive axis');
  const f = fabricator();
  let rotor, gate, bounds, center, rudder, hood;
  const rams=[];
  if (d.type === 'stern' || d.type === 'mercury') {
    const outboard=d.type==='mercury',paint=outboard?black:dark;
    // Sealed transom bracket, steering collar, cast leg, fin and trim rams.
    f.box(fixed,rubber,0,-0.05,0.012,0.44,0.54,0.061,0.03);
    f.box(fixed,dark,0,-0.05,0.06,0.39,0.49,0.078,0.038);
    for(const s of sides) {
      for(const row of [-0.24,-0.05,0.14]) f.tube(fixed,steel,s*0.16,row,0.1,0.015,0.015,0.02,false,6);
    }
    f.tube(fixed,rubber,0,0,0.116,0.15,0.124,0.09);
    f.rim(fixed,steel,0,0,0.138,0.137,0.009);
    joint.position.z = 0.14;
    f.box(joint,paint,0,0,0.139,0.26,0.28,0.32,0.064);
    f.box(joint,steel,0,0.037,0.154,0.263,0.013,0.298,0.006);
    f.box(joint,accent,0,0.074,0.303,0.16,0.023,0.009);
    f.box(joint,paint,0,-0.305,0.102,0.126,0.448,0.212,0.062);
    f.box(joint,paint,0,-0.276,0.22,0.34,0.022,0.52,0.009);
    f.box(joint,paint,0,-0.654,0.139,0.028,0.235,0.14,0.013);
    f.tube(joint,paint,0,-0.51,0.134,0.077,0.061,0.32);
    f.tube(joint,paint,0,-0.51,-0.091,0.012,0.077,0.13);
    f.tube(joint,rubber,0,-0.51,0.306,0.059,0.061,0.024);
    for (const s of sides) {
      f.rod(joint,paint,[s*0.145,-0.134,-0.059],[s*0.123,-0.185,0.145],0.032);
      f.rod(joint,steel,[s*0.123,-0.185,0.145],[s*0.08,-0.22,0.245],0.017);
      for(let j=0;j<4;j++) f.box(joint,rubber,s*0.063,-0.4+j*0.023,0.112,0.005,0.009,0.083);
    }
    rotor = propeller(f,steel,joint,-0.51,0.403,0.194,4);
    bounds = [0.55,1.08,0.86];
    center = [0,-0.265,0.32];
    if(outboard){
      hood=powerhead(f,joint,materials);
      bounds=[.64,1.94,.83];center=[0,.149,.213];
    }
  } else if (d.type === 'arneson') {
    // Surface drive with a ball socket through the transom, twin steering
    // rams and an overhead trim ram. The propeller rides at the surface.
    f.tube(fixed,rubber,0,0,.013,.253,.25,.034);
    f.tube(fixed,steel,0,0,.055,.244,.21,.067);
    for(let i=0;i<10;i++){
      const a=2*Math.PI*i/10;
      f.tube(fixed,dark,.195*Math.sin(a),.195*Math.cos(a),.088,.015,.015,.033,false,6);
    }
    joint.position.z=.137;
    f.add(joint,dark,new T.SphereGeometry(.162,18,12),0,0,0);
    for(let i=0;i<5;i++)f.rim(joint,rubber,0,0,.097+.029*i,.143-.012*i,.015);
    f.tube(joint,steel,0,0,.473,.101,.063,.563);
    f.tube(joint,dark,0,0,.706,.082,.08,.102);
    f.tube(joint,steel,0,0,.833,.046,.039,.192);
    f.rim(joint,bronze,0,0,.744,.077,.009);
    f.box(joint,steel,0,-.143,.67,.023,.227,.18,.011);
    f.box(joint,dark,0,.089,.502,.211,.06,.12,.015);
    for(const s of sides){
      f.box(fixed,dark,s*.29,0,.04,.081,.093,.092,.012);
      rams.push(actuator(fixed,[s*.29,0,.082],[s*.101,.023,.509],steel));
    }
    f.box(fixed,dark,0,.336,.054,.106,.161,.11,.015);
    rams.push(actuator(fixed,[0,.36,.078],[0,.115,.511],steel));
    rotor=propeller(f,bronze,joint,0,.953,.225,6);
    bounds=[.61,.64,1.26];center=[0,.03,.484];
  } else if (d.type === 'shaft') {
    // The shaft rotates around its hull exit when its installation angle
    // changes. The rudder hinges independently, aft of the propeller.
    f.tube(joint,dark,0,0,.032,.104,.081,.105);
    f.tube(joint,steel,0,0,.367,.028,.028,.675);
    f.tube(joint,bronze,0,0,.496,.047,.046,.119);
    for(const s of sides)f.rod(joint,bronze,[s*.154,.243,.465],[0,.03,.493],.016);
    rotor=propeller(f,bronze,joint,0,.731,.194,3);
    rudder=section(fixed,'Rudder');
    rudder.position.set(0,-.10,1.00);
    f.rod(rudder,steel,[0,.20,0],[0,-.318,0],.024);
    f.box(rudder,bronze,0,-.19,.059,.03,.38,.24,.014);
    bounds=[.54,.6,1.35];center=[0,.024,.54];
  } else if (d.type === 'jet') {
    // Fixed pump casing and a steerable nozzle. The concave bucket rotates
    // around its trunnions to obstruct the stream, even if the boat is paused.
    f.box(fixed,rubber,0,0,0.02,0.56,0.52,0.05,0.023);
    f.tube(fixed,dark,0,0,0.115,0.243,0.195,0.18);
    f.rim(fixed,steel,0,0,0.054,0.23,0.012);
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      f.tube(fixed,steel,0.247*Math.sin(a),0.247*Math.cos(a),0.059,0.011,0.011,0.036,false,6);
    }
    joint.position.z = 0.182;
    f.tube(joint,dark,0,0,0.159,0.19,0.153,0.328,true);
    f.tube(joint,rubber,0,0,0.047,0.178,0.174,0.08);
    f.rim(joint,steel,0,0,0.323,0.153,0.013);
    f.rim(joint,dark,0,0,0.072,0.183,0.014);
    gate = section(joint,'Reverse bucket');
    gate.position.set(0,0.098,0.162);
    for (const s of sides) {
      f.rod(joint,steel,[s*0.15,0.098,0.162],[s*0.235,0.098,0.162],0.029);
      f.rod(gate,dark,[s*0.212,0,0],[s*0.212,-0.061,0.287],0.037);
      f.rod(gate,steel,[s*0.215,0,0],[s*0.215,-0.24,0.18],0.014);
      f.box(gate,dark,s*0.206,-0.127,0.216,0.03,0.28,0.163,0.013);
    }
    const scoop = new T.CylinderGeometry(0.19,0.19,0.42,16,1,true,0,Math.PI).rotateZ(Math.PI/2).rotateX(Math.PI/2);
    f.add(gate,dark,scoop,0,-0.105,0.144);
    f.box(gate,steel,0,-0.293,0.16,0.443,0.022,0.086,0.01);
    f.box(gate,accent,0,-0.105,0.335,0.29,0.03,0.007);
    bounds = [0.66,0.87,0.95];
    center = [0,0.1,0.428];
  } else if (d.type === 'electric') {
    f.tube(joint,dark,0,0,0,0.187,0.187,0.254,true);
    for(const s of sides) {
      f.rim(joint,steel,0,0,s*0.127,0.185,0.013);
      f.rim(joint,accent,0,0,s*0.085,0.187,0.005);
    }
    f.tube(joint,dark,0,0,-0.055,0.071,0.05,0.136);
    for(let j=0;j<4;j++){
      const a = j*Math.PI/2 + Math.PI/4;
      f.rod(joint,steel,[0,0,-0.089],[0.18*Math.cos(a),0.18*Math.sin(a),-0.089],0.012);
    }
    rotor = propeller(f,steel,joint,0,0.059,0.168,5);
    bounds = [0.5,0.5,0.5];
    center = [0,0,0];
  } else {
    const w = Math.max(0.01,d.width/scale), c = Math.max(0.01,d.chord/scale);
    f.rod(fixed,steel,[-w*0.5,0,0],[w*0.5,0,0],0.024);
    f.box(joint,dark,0,0,c*0.5,w,0.031,c,0.012);
    f.box(joint,steel,0,0,c-0.01,w,0.034,0.025,0.007);
    for(const s of sides){
      f.box(joint,dark,s*w*0.495,0.025,c*0.5,0.019,0.07,c,0.006);
      f.box(joint,steel,s*w*0.32,0.025,c*0.4,0.058,0.025,c*0.72,0.01);
      f.rod(joint,steel,[s*w*0.32,0.035,c*0.62],[s*w*0.32,0.29,0.04],0.018);
      f.rod(joint,dark,[s*w*0.32,0.17,c*0.31],[s*w*0.32,0.29,0.04],0.031);
    }
    bounds = [w+0.12,0.5,c+0.115];
    center = [0,0.11,c/2];
  }
  f.finish();
  const marker = section(joint,'Selection');
  const lines = [];
  for(const x of sides) for(const y of sides) for(const z of sides) {
    const corner = v(...center).add(v(x*bounds[0],y*bounds[1],z*bounds[2]).multiplyScalar(0.5));
    for (const axis of [[x,0,0],[0,y,0],[0,0,z]]) {
      lines.push(...corner.toArray(),...corner.clone().addScaledVector(v(...axis),-0.095).toArray());
    }
  }
  const linesGeometry = new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(lines,3));
  const frame = new T.LineSegments(linesGeometry,wire);
  frame.renderOrder = 995;
  marker.add(frame);
  const arrowPoints = [0,0,0, 0,0,1.15];
  for (const s of sides) arrowPoints.push(0,0,1.15, s*0.1,0,0.98, 0,0,1.15, 0,s*0.1,0.98);
  const arrow = new T.LineSegments(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(arrowPoints,3)),wire);
  arrow.renderOrder = 996;
  fixed.add(arrow);
  root.position.set(d.x,d.y,d.z);
  if(d.type==='jet')root.rotation.z=rad(d.roll??0);
  marker.visible = arrow.visible = false;
  // Keep force application and the spray source on the same joint.
  const outlet=d.type==='jet' ? v(0,0,.323) : hasLeg(d) ? rotor.position : v();
  const area=d.type==='ducktail'?0:workingArea(d.type,scale);
  return { root, joint, rotor, gate, arrow, marker, scale, outlet, rudder, rams, area, hood };
}

function finishes() {
  const paint = (color,metalness,roughness) => new T.MeshStandardMaterial({ color,metalness,roughness,side:T.DoubleSide });
  return {
    black:paint(0x15191e,.34,.19),red:paint(0xcf262e,.17,.24),bronze:paint(0xd9a35a,.46,.27),
    dark:paint(0x263645,0.28,0.23), rubber:paint(0x0c141b,0.05,0.8),
    steel:paint(0xe4e9ef,0.37,0.2), accent:paint(0x52cec9,0.16,0.32),
    wire:new T.LineBasicMaterial({color:0x42f6ee,transparent:true,opacity:0.98,depthTest:false,depthWrite:false,toneMapped:false})
  };
}

const positiveZ = v(0,0,1),positiveY=v(0,1,0);
const sampleStations = [-0.28, 0.28];
// Strut, gearcase and lower fin. Each band carries a fraction of the
// projected side area. Rounded housings are less effective than the fin.
// [span fraction below top, height fraction, aft offset m, area fraction,
//  effective lifting fraction]. Coefficients are estimates for this leg.
const legBands=[
  [.12,.24,.105,.225,.21],
  [.36,.24,.105,.225,.21],
  [.59,.22,.105,.350,.08],
  [.775,.15,.139,.100,.65],
  [.925,.15,.139,.100,.65]
];

// Accumulate forces directly in world coordinates. update() reuses its output
// vectors so call it once per dynamics step before integrating the hull.
export class Drives {
  constructor(parentGroup) {
    this.group = section(parentGroup,'Propulsion and trim');
    this.materials = finishes();
    this.items = [];
    this.units = [];
    this.telemetry = [];
    this.selected = -1;
    this.output = {force:v(),torque:v()};
    this.groundPoints=[];
    this.axis = v();
    this.transverse = v();
    this.longitudinal = v();
    this.arm = v();
    this.deltaV = v();
    this.localPoint = v();
    this.cross = v();
    this.intakeRight=v();
    this.rimDown=v();
    this.bucketDown=v();
    this.legNormal=v();
    this.legAlong=v();
    this.invQ=new T.Quaternion();
    this.spinQ=new T.Quaternion();
    this.spin=v();
    this.wave = {h:0,vx:0,vy:0,vz:0};
  }

  _clear() {
    this.group.traverse(g => g.geometry?.dispose());
    this.group.clear();
    this.telemetry = [];
    this.items = [];
    this.units = [];
  }

  dispose() {
    this._clear();
    Object.values(this.materials).forEach(m => m.dispose());
    this.group.removeFromParent();
  }

  rebuild(items, boat) {
    this._clear();
    this.items = items;
    this.boat=boat;
    this.units = items.map(d => buildUnit(this.group,d,scaleOf(boat),this.materials));
    this.telemetry = items.map(() => ({thrust:0,streamThrust:0,shaftWatts:0,ratedHp:0,bollardN:0,appendageDrag:0,immersion:0,bucket:0,trim:0,steer:0,legSide:0,legWet:0,yawMoment:0}));
    this.select(this.selected);
  }

  select(index) {
    this.selected = index >= 0 && index < this.units.length ? index : -1;
    this.units.forEach((g,i) => {
      g.marker.visible = this.selected === i;
      g.arrow.visible = false;
    });
  }

  // Local fluid velocity at the application point includes the motion from
  // pitch, roll and yaw. A jet samples its submerged intake instead of outlet.
  _sample(body,sea) {
    const {arm,wave,deltaV} = this;
    sea.sample(body.pos.x+arm.x,body.pos.z+arm.z,wave);
    deltaV.crossVectors(body.omega,arm).add(body.v);
    deltaV.x -= wave.vx;
    deltaV.y -= wave.vy;
    deltaV.z -= wave.vz;
    return wave.h - body.pos.y - arm.y;
  }

  _apply(magnitude) {
    this.output.force.addScaledVector(this.axis,magnitude);
    this.output.torque.addScaledVector(this.cross.crossVectors(this.arm,this.axis),magnitude);
    this.stat.yawMoment-=this.cross.y*magnitude;
  }

  // Steering changes the normal of the immersed lower unit, even in
  // neutral. Apply the reaction at each wet band, independent of propeller
  // immersion. Positive steer deflects the stern to port in ahead flow.
  _leg(body,sea,d,g,t){
    const area=d.legArea??.15*g.scale*g.scale,span=d.legSpan??.64*g.scale;
    if(!d.enabled||!(area>0&&span>0))return;
    const {arm,deltaV,legNormal:n,legAlong:a,output}=this;
    const pivot=g.rudder??g.joint, surface=d.type==='arneson';
    const top=g.rudder?0:surface?.052:.132;
    n.set(1,0,0).applyQuaternion(pivot.quaternion).applyQuaternion(body.q);
    a.set(0,0,1).applyQuaternion(pivot.quaternion).applyQuaternion(body.q);
    // Finite-aspect-ratio rudder slope used as a proxy for the lower unit.
    const aspect=span*span/area,slope=6.13*aspect/(2.25+aspect);
    for(const [fraction,height,z,share,eff] of legBands){
      const station=g.rudder?.059:surface?.67:z;
      arm.set(0,-top*g.scale-fraction*span,station*g.scale)
        .applyQuaternion(pivot.quaternion).addScaledVector(pivot.position,g.scale)
        .add(g.root.position).sub(body.cg).applyQuaternion(body.q);
      const depth=this._sample(body,sea);
      const wet=clamp(.5+depth/(height*span),0,1);
      if(!wet)continue;
      t.legWet+=wet*share;
      const vn=deltaV.dot(n),along=deltaV.dot(a),speed=Math.hypot(vn,along);
      // The legacy hull resistance already absorbed drive profile drag.
      // For hp-driven hardware add a separate axial profile estimate on
      // the wet projected side area, opposing the local axial flow.
      if(d.hp!==undefined && Math.abs(along)>1.e-6){
        const cd=g.rudder?.011:surface?.016:.024;
        let drag=-.5*body.rho*cd*area*share*wet*along*Math.abs(along);
        const moment=this.cross.crossVectors(arm,a);
        if(body.inertia){
          const k=this.spin.copy(moment).applyQuaternion(this.invQ),I=body.inertia;
          const mobility=1/body.mass+k.x*k.x/I.x+k.y*k.y/I.y+k.z*k.z/I.z;
          const cap=Math.abs(along)*share/(this.loadDt*mobility*this.legCount);
          drag=clamp(drag,-cap,cap);
        }
        output.force.addScaledVector(a,drag);
        output.torque.addScaledVector(moment,drag);
        t.legSide+=drag*a.dot(this.transverse);
        t.appendageDrag+=Math.abs(drag);
        t.yawMoment-=drag*moment.y;
      }
      if(speed<1e-6||Math.abs(vn)<1e-9)continue;
      const cn=1.2*Math.tanh(slope*vn/(1.2*speed));
      let normal=-.5*body.rho*speed*speed*area*share*wet*(g.rudder?.86:surface?.61:eff)*cn;
      const moment=this.cross.crossVectors(arm,n);
      // Bound the stopping impulse for extreme user-specified hardware
      // on light craft. Use the same 60 Hz interval for paused readouts.
      if(body.inertia){
        const k=this.spin.copy(moment).applyQuaternion(this.invQ);
        const I=body.inertia;
        const mobility=1/body.mass+k.x*k.x/I.x+k.y*k.y/I.y+k.z*k.z/I.z;
        const cap=Math.abs(vn)*share/(this.loadDt*mobility*this.legCount);
        normal=clamp(normal,-cap,cap);
      }
      output.force.addScaledVector(n,normal);
      output.torque.addScaledVector(moment,normal);
      t.legSide+=normal*n.dot(this.transverse);
      t.yawMoment-=normal*moment.y;
    }
  }

  _plate(body,sea,d,g,stat) {
    // Thin plate. Four patches allow partial emergence and asymmetric loads.
    // The normal-force coefficient is an empirical incidence curve. The
    // resulting normal force opposes relative normal motion on either side.
    const {axis,arm,deltaV} = this;
    axis.set(0,1,0).applyQuaternion(g.joint.quaternion);
    if (g.marker.visible) {
      g.arrow.position.set(0,0,d.chord*0.5/g.scale).applyQuaternion(g.joint.quaternion);
      g.arrow.quaternion.setFromUnitVectors(positiveZ,axis);
    }
    axis.applyQuaternion(body.q);
    const area = 0.25 * d.width * d.chord;
    for (const a of sampleStations) for (const b of sampleStations) {
      arm.set(a*d.width,0,(0.5+b)*d.chord).applyQuaternion(g.joint.quaternion)
        .add(g.root.position).sub(body.cg).applyQuaternion(body.q);
      const wet = smoothstep(this._sample(body,sea),0,0.055*g.scale);
      stat.immersion += wet * 0.25;
      const speed = deltaV.length();
      if (!wet || speed < 1e-5 || !d.enabled) continue;
      const sinAlpha = -axis.dot(deltaV) / speed;
      const cn = clamp(2.5 * sinAlpha,-1.15,1.15);
      const normal = 0.5 * body.rho * area * wet * speed * speed * cn;
      stat.thrust += normal;
      this._apply(normal);
    }
    if (g.marker.visible && stat.thrust<0) g.arrow.rotateY(Math.PI);
  }

  // Sample the lower edges in vessel coordinates. Use the same joint,
  // steering, bucket and scale transforms as the visible equipment.
  _tip(g,x,y,z,bucket=false,pivot=g.joint){
    const p=(this.groundPoints[this.pointCount++]??=v()).set(x,y,z);
    if(bucket)p.applyQuaternion(g.gate.quaternion).add(g.gate.position);
    p.applyQuaternion(pivot.quaternion).add(pivot.position)
      .applyQuaternion(g.root.quaternion).multiplyScalar(g.scale).add(g.root.position);
  }
  _tips(g,d){
    if(d.type==='stern'||d.type==='mercury'){
      this._tip(g,0,-.771,.139);
      this._tip(g,0,-.704,.403);
      this._tip(g,0,-.58,-.06);
    }else if(d.type==='arneson'){
      this._tip(g,0,-.256,.67);
      this._tip(g,0,-.225,.953);
    }else if(d.type==='shaft'){
      this._tip(g,0,-.194,.731);
      this._tip(g,0,-.38,-.061,false,g.rudder);
      this._tip(g,0,-.38,.179,false,g.rudder);
    }else if(d.type==='electric'){
      for(const s of sides)this._tip(g,0,-.198,.127*s);
    }else if(d.type==='jet'){
      // Project gravity into each round nozzle rim. Its local bottom
      // changes with the mount, helm angle and current roll of the boat.
      const down=this.rimDown.set(0,-1,0).applyQuaternion(this.invQ);
      down.applyQuaternion(this.spinQ.copy(g.root.quaternion).invert())
          .applyQuaternion(this.spinQ.copy(g.joint.quaternion).invert());
      const gateDown=this.bucketDown.copy(down).applyQuaternion(this.spinQ.copy(g.gate.quaternion).invert());
      down.z=0;
      if(down.lengthSq()<1e-10)down.set(0,-1,0);
      down.normalize();
      this._tip(g,down.x*.19,down.y*.19,.07);
      this._tip(g,down.x*.166,down.y*.166,.323);
      for(const s of sides)this._tip(g,s*.22,-.304,.16,true);
      // The trailing surface of the half-cylinder can dip below the
      // lip on a rolled installation. Include its lowest generator.
      if(gateDown.z>0 || gateDown.y>0){
        const z=Math.max(0,gateDown.z),r=.19/Math.hypot(gateDown.y,z);
        for(const s of sides)this._tip(g,s*.21,-.105+r*gateDown.y,.144+r*z,true);
      }
    }else for(const s of sides){
      this._tip(g,s*.5*d.width/g.scale,-.018,0);
      this._tip(g,s*.5*d.width/g.scale,-.018,d.chord/g.scale);
    }
  }

  update(dt,body,sea,input={}) {
    const bottom=Number.isFinite(sea.bedHeight?.(body.pos.x,body.pos.z));
    this.pointCount=0;
    const throttle = clamp(input.throttle || 0,-1,1);
    const steering = clamp(input.steer || 0,-1,1);
    const {arm,axis,deltaV,localPoint,output} = this;
    output.force.set(0,0,0);
    output.torque.set(0,0,0);
    this.invQ.copy(body.q).invert();
    this.loadDt=dt>0?dt:1/60;
    this.legCount=0;
    for(const d of this.items)if(d.enabled&&hasLeg(d)&&d.legArea!==0)this.legCount++;
    this.transverse.set(1,0,0).applyQuaternion(body.q);
    this.longitudinal.set(0,0,1).applyQuaternion(body.q);
    for(let i=0;i<this.units.length;i++) {
      const d = this.items[i], g = this.units[i], t = this.telemetry[i];
      const plate = d.type==='ducktail', jet=d.type==='jet', motor=d.type==='electric';
      this.stat=t;
      const cfg=ratings[d.type],powered=d.hp!==undefined;
      t.bollardN=bollardThrust(d,this.boat,body.rho);
      t.ratedHp=ratedHorsepower(d);
      if(g.hood)g.hood.scale.setScalar(clamp((t.ratedHp/300)**.19,.86,1.10));
      t.appendageDrag=t.shaftWatts=t.thrust=t.streamThrust=t.immersion=t.legSide=t.legWet=t.yawMoment=0;
      t.steer = (plate || motor) ? 0 : clamp(d.steer * steering,-65,65);
      t.trim = plate ? clamp(d.trim,-30,45) :
        g.rudder ? clamp(d.trim,-35,0) :
        hasLeg(d) ? clamp(d.trim+(input.trim || 0),-20,45) : 0;
      t.bucket = jet ? (throttle < 0 ? 1 : clamp(d.bucket + (input.bucket || 0),0,1)) : 0;
      g.root.position.set(d.x,d.y,d.z);
      // The installed frame rolls about the pump shaft (+Z aft). Helm
      // rotation is local to that frame. The bucket hinges on the nozzle.
      t.roll=jet?clamp(d.roll??0,-180,180):0;
      g.root.rotation.z=rad(t.roll);
      g.root.visible = d.enabled || i===this.selected;
      // Wheel right aims the exhaust starboard, pushing the stern to port.
      const yaw = rad(motor ? -d.heading : t.steer);
      g.joint.rotation.set(rad(plate ? t.trim : -t.trim),g.rudder?0:yaw,0,'YXZ');
      if(g.rudder)g.rudder.rotation.y=yaw;
      for(const ram of g.rams){
        const line=this.cross.copy(ram.end).applyQuaternion(g.joint.quaternion)
          .add(g.joint.position).sub(ram.mount);
        ram.rod.position.copy(ram.mount).addScaledVector(line,.5);
        ram.rod.scale.y=line.length();
        ram.rod.quaternion.setFromUnitVectors(positiveY,line.normalize());
      }
      g.arrow.visible = g.marker.visible && d.enabled;
      if (g.gate) g.gate.rotation.x = (t.bucket-1)*Math.PI*0.5;
      if(bottom&&d.enabled)this._tips(g,d);
      if (plate) {
        this._plate(body,sea,d,g,t);
        continue;
      }
      const side = motor && Math.abs(Math.sin(yaw)) >= Math.SQRT1_2 - 1e-12;
      const command = !d.enabled ? 0 : side ? clamp(input.lateral || 0,-1,1) : throttle;
      t.shaftWatts=t.ratedHp*HP_WATTS*Math.abs(command);
      if (g.rotor) g.rotor.rotation.z = (g.rotor.rotation.z + dt * command * 106) % (2*Math.PI);

      // Positive demand is forward. Reversing the jet captures its stream
      // rather than reversing the impeller. A fully deployed bucket has 58%
      // reverse effectiveness, and the zero-thrust fraction is 1/1.58.
      let demand = jet ? Math.abs(command)*(1-1.58*t.bucket) : command;
      if (!jet && !motor && demand < 0) demand *= 0.72;
      axis.set(0,0,-1).applyQuaternion(g.joint.quaternion);
      if (motor) localPoint.set(0,0,0);
      else localPoint.copy(g.outlet)
        .applyQuaternion(g.joint.quaternion).add(g.joint.position);
      if(g.marker.visible) {
        g.arrow.position.copy(localPoint);
        g.arrow.quaternion.setFromUnitVectors(positiveZ,axis);
        if(demand<0 || (!demand && jet && t.bucket>1/1.58)) g.arrow.rotateY(Math.PI);
      }
      // The preview arrow already inherits the mount from its parent.
      axis.applyQuaternion(g.root.quaternion).applyQuaternion(body.q);
      localPoint.applyQuaternion(g.root.quaternion);
      if(hasLeg(d))this._leg(body,sea,d,g,t);
      localPoint.multiplyScalar(g.scale).add(g.root.position).sub(body.cg).applyQuaternion(body.q);
      if (jet) arm.set(0,-0.19*g.scale,-0.53*g.scale)
        .applyQuaternion(g.root.quaternion).add(g.root.position).sub(body.cg).applyQuaternion(body.q);
      else arm.copy(localPoint);
      const depth = this._sample(body,sea);
      const radius = (jet ? 0.095 : cfg.radius) * g.scale;
      // Smooth disk wetting and ventilation approximation at the free surface.
      // A surface propeller achieves its design immersion with the
      // shaft centre at water level. Its working area is already halved.
      t.immersion = smoothstep(depth,-radius,d.type==='arneson'?0:1.15*radius);
      if(bottom){
        const bed=sea.bedHeight(body.pos.x+arm.x,body.pos.z+arm.z);
        const gap=body.pos.y+arm.y-bed;
        t.immersion*=smoothstep(gap,jet?0:-radius,radius);
        if(this.wave.h<=bed)t.immersion=0;
      }
      const relative=deltaV.dot(axis);
      const advance=jet && powered?Math.abs(relative):Math.max(0,relative*Math.sign(demand));
      const crossFlow=side?Math.max(0,deltaV.lengthSq()-relative*relative):0;
      if(powered && t.shaftWatts>0 && t.immersion>0){
        const power=t.shaftWatts*cfg.eff;
        const induced=inducedVelocity(power,body.rho,g.area,advance,cfg.r);
        const gross=t.immersion*power/(advance+induced)/Math.sqrt(1+crossFlow/16);
        t.thrust=gross*demand/Math.abs(command);
        t.streamThrust=jet?gross:Math.abs(t.thrust);
      }
      if (jet && d.enabled && t.immersion) {
        // A running impeller still discharges at the bucket's neutral
        // position. Keep the gross flow estimate separate from net force.
        if(!powered)t.streamThrust = Math.max(0,d.thrust)*Math.abs(command)*t.immersion /
          Math.hypot(1,Math.max(0,deltaV.dot(axis))/11);
        // The intake shares the installation angle, never the helm angle.
        const sideAxis=this.intakeRight.set(1,0,0).applyQuaternion(g.root.quaternion).applyQuaternion(body.q);
        const sideSpeed = deltaV.dot(sideAxis);
        const speed = Math.hypot(sideSpeed,deltaV.dot(this.longitudinal));
        if (speed > 1e-5) {
          const area = 0.045 * g.scale * g.scale;
          const cn = clamp(-3.2*sideSpeed/speed,-1.3,1.3);
          const lateral = 0.5*body.rho*speed*speed*area*t.immersion*cn;
          output.force.addScaledVector(sideAxis,lateral);
          output.torque.addScaledVector(this.cross.crossVectors(arm,sideAxis),lateral);
          t.yawMoment-=this.cross.y*lateral;
        }
      }
      if (!demand || !t.immersion) continue;
      if(!powered){
        // Preserve the saved bollard-force response of earlier projects.
        const factor=1/Math.sqrt(1+(advance/cfg.u0)**2+crossFlow/16);
        t.thrust=t.bollardN*demand*factor*t.immersion;
        if(hasLeg(d))t.streamThrust=Math.abs(t.thrust);
      }
      arm.copy(localPoint);
      this._apply(t.thrust);
      if(g.rudder && t.thrust>0 && t.legWet && t.steer){
        // Additional wash over a fixed-shaft rudder gives steering at
        // low speed. Use the immersed projected area and cap the diverted
        // momentum at one third of the actual ahead thrust.
        const wetArea=(d.legArea??.091*g.scale*g.scale)*t.legWet;
        const wash=Math.min(.33,.56*wetArea/g.area)*t.thrust;
        axis.copy(this.legNormal);
        arm.set(0,-.19,.059).applyQuaternion(g.rudder.quaternion)
          .add(g.rudder.position).multiplyScalar(g.scale)
          .add(g.root.position).sub(body.cg).applyQuaternion(body.q);
        const load=-wash*Math.sin(2*yaw);
        this._apply(load);
        t.legSide+=load*axis.dot(this.transverse);
      }
    }
    this.groundPoints.length=this.pointCount;
    body.appendages=this.groundPoints;
    return output;
  }
}
