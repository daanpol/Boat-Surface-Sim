import {installStockModel} from './shipyard.js';
import * as THREE from 'three';
import {topsides,boarding,seating,lounger,fittings} from './aster-detail.js';
import {helm} from './aster-helm.js';
import {yardMaterial} from './marine-finish.js';
import {toCreasedNormals} from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Stations in metres. Columns are Z, half-breadth, keel, chine and sheer.
// The stern platform and its tapered sides belong to the sealed hull.
const lines = [
  [-6,     .022, 1.48, 1.67, 1.90],
  [-5.85,  .258,  .90, 1.38, 1.90],
  [-5.52,  .585,  .60, 1.11, 1.89],
  [-5,     .974,  .39,  .91, 1.86],
  [-4.3,  1.295,  .23,  .81, 1.81],
  [-3.4,  1.533,  .13,  .72, 1.76],
  [-2.4,  1.673,  .06,  .65, 1.72],
  [-1,    1.745,  .01,  .59, 1.68],
  [0,     1.750,  .00,  .56, 1.65],
  [2,     1.730,  .00,  .51, 1.57],
  [4.1,   1.661,  .00,  .48, 1.50],
  [4.7,   1.625,  .00,  .47, 1.47],
  [5.1,   1.591,  .00,  .46, 1.40],
  [5.30,  1.566,  .00,  .46, 1.25],
  [5.51,  1.515,  .00,  .46,  .98],
  [5.75,  1.459,  .00,  .46,  .94],
  [6,     1.380,  .00,  .46,  .94],
];
const mix = (a,b,t) => a+(b-a)*t;
const seq = (n, fn) => Array.from({length:n+1},(_,i)=>fn(i/n,i));
const blend = (a,b,t) => a.map((v,i)=>mix(v,b[i],t));
function station(z) {
  const last = lines.length - 1;
  let i = 0;
  while (i < last-1 && z > lines[i+1][0]) i++;
  const delta = k => lines[k+1][0]-lines[k][0];
  const d = delta(i), t = (z-lines[i][0])/d;
  return [1,2,3,4].map(col => {
    const slope = k => (lines[k+1][col]-lines[k][col])/delta(k);
    const tangent = k => {
      if (k===0 || k===last) return slope(k===0?0:last-1);
      const a=slope(k-1), b=slope(k);
      return a*b>0 ? 2*a*b/(a+b) : 0;
    };
    return mix(lines[i][col],lines[i+1][col],t*t*(3-2*t)) +
      d*t*(1-t)*((1-t)*tangent(i)-t*tangent(i+1));
  });
}
function frame(z, sign) {
  const [b,k,c,h] = station(z);
  const x = b*sign;
  const flare = Math.min(1, Math.max(0, (-z-1.6)/4.4))**2;
  const chine = x*(.925-.42*flare);
  return [
    [0,k,z],
    [chine*.54,mix(k,c,.49),z],
    [chine,c,z],
    [chine+.042*x,c-.007,z],
    [x*(.987-.14*flare),mix(c,h,.47),z],
    [x,mix(c,h,.90),z],
    [x*.990,mix(c,h,.97),z],
    [x*.952,h,z],
    [0,h,z]
  ];
}
const grid = lines.slice(1).flatMap(([end],i) => {
  const z = lines[i][0];
  const n = Math.ceil((end-z)/.41);
  return Array.from({length:n},(_,j)=>mix(z,end,j/n));
}).concat(6);

// Mirrored chine-to-keel panels and a deck cap. End faces share exactly
// the same edge coordinates. No fittings or overlapping solids displace water.
export function makeHull() {
  const data = [];
  for (const sign of [-1,1]) {
    const face = (a,b,c) => sign>0 ? data.push(...a,...b,...c) : data.push(...a,...c,...b);
    const frames = grid.map(z=>frame(z,sign));
    for(let i=1;i<frames.length;i++) {
      const a=frames[i-1], b=frames[i];
      for(let j=1;j<a.length;j++) {
        face(a[j-1],a[j],b[j]);
        face(b[j],b[j-1],a[j-1]);
      }
    }
    const bow=frames[0], stern=frames.at(-1);
    // Fanning from the upper centre keeps the diagonals inside the V.
    for(let j=1;j<bow.length-1;j++){
      face(bow.at(-1),bow[j],bow[j-1]);
      face(stern.at(-1),stern[j-1],stern[j]);
    }
  }
  return new Float32Array(data);
}

// Accumulate by finish to keep the full boat to one draw call per material.
export function yard(group) {
  const batches = new Map();
  function finish(color, roughness=.48, metalness=0, options={}) {
    const m = yardMaterial(color,roughness,metalness,{side:THREE.DoubleSide,...options});
    batches.set(m,{points:[],normals:[],faces:[]});
    return m;
  }
  function geometry(m,g,p=[0,0,0], rotation=[0,0,0]) {
    const data=batches.get(m);
    const geo=g.index?g.toNonIndexed():g;
    if(rotation.some(v=>v)) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    geo.translate(...p);
    const {position,normal}=geo.attributes;
    for(let i=0;i<position.array.length;i++) {
      data.points.push(position.array[i]);
      data.normals.push(normal.array[i]);
    }
    geo.dispose();
    if(geo!==g) g.dispose();
  }
  function box(m,p,size,radius=0,rot) {
    geometry(m,radius ? new RoundedBoxGeometry(...size,1,radius) : new THREE.BoxGeometry(...size),p,rot);
  }
  function tube(m,points,r,n=6) {
    const path = new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    geometry(m,new THREE.TubeGeometry(path,points.length===2?1:points.length*2,r,n,false));
  }
  function tubeLine(m,p,q,r) { tube(m,[p,q],r); }
  function cylinder(m,p,r,h,rot) {geometry(m,new THREE.CylinderGeometry(r,r,h,12),p,rot);}
  function quad(m,a,b,c,d,reverse=false) {
    const faces=batches.get(m).faces;
    // The deck inlays narrow to a point where they meet the curved bow.
    const distinct=(p,q)=>p[0]!==q[0]||p[1]!==q[1]||p[2]!==q[2];
    if(distinct(a,b) && distinct(b,c)) {
      if(reverse) faces.push(...c,...b,...a);
      else faces.push(...a,...b,...c);
    }
    if(distinct(c,d) && distinct(d,a)) {
      if(reverse) faces.push(...a,...d,...c);
      else faces.push(...c,...d,...a);
    }
  }
  function ribbon(m,edgeA,edgeB,reverse=false) {
    for(let j=1;j<edgeA.length;j++) quad(m,edgeA[j-1],edgeB[j-1],edgeB[j],edgeA[j],reverse);
  }
  function build() {
    for (const [material,{points,normals,faces}] of batches) {
      if(faces.length){
        const g=new THREE.BufferGeometry();
        g.setAttribute('position',new THREE.Float32BufferAttribute(faces,3));
        // Smooth adjacent stations while retaining the chine and deck edges.
        // This touches only the visible skin, never the displacement shell.
        geometry(material,toCreasedNormals(g,Math.PI/10));
      }
      if(!points.length) continue;
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
      g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
      const mesh=new THREE.Mesh(g,material);
      mesh.castShadow=!material.transparent;
      mesh.receiveShadow=true;
      group.add(mesh);
    }
  }
  return {finish,geometry,box,tube,tubeLine,cylinder,quad,ribbon,build};
}
export function makeVessel() {
  const group = new THREE.Group();
  group.name = 'Sport cruiser 12';
  if(installStockModel('aster',group))return {group,isAster:true,lightsAtDusk:group.lightsAtDusk,triangles:makeHull(),mass:8500,cg:[0,.86,1.425],length:12,beam:3.5,height:1.9,chineGrip:.3};
  const f=yard(group);
  const {finish,box,tube,tubeLine,cylinder,quad,ribbon,build}=f;
  const white=finish(0xf2eee6,.23,.09,{surface:'paint'});
  const navy=finish(0x0b3042,.20,.27,{surface:'paint'});
  const graphite=finish(0x242e34,.38,.16,{surface:'carbon'});
  const boot=finish(0x101c26,.51);
  const silver=finish(0xc0ced4,.17,.72,{surface:'chrome'});
  const champagne=finish(0xdbaf76,.25,.58,{surface:'alloy'});
  const black=finish(0x090f17,.33,.15,{surface:'rubber'});
  const glass=finish(0x28485b,.10,.39,{surface:'glass',transparent:true,opacity:.58,depthWrite:false});
  const cabinGlass=finish(0x102536,.13,.43,{surface:'glass'});
  const cream=finish(0xf1dfc2,.68,0,{surface:'leather'});
  const piping=finish(0xb69b77,.61);
  const saddle=finish(0x9e4e25,.51,0,{surface:'leather'});
  const teak=[0x9a6b45,0xaa7b50,0xbc8e5e,0xb48454,0x96653e].map(c=>finish(c,.5,0,{surface:'teak'}));
  const caulk=finish(0x362b24,.7);
  const instrument=finish(0x173749,.26,.14,{emissive:0x0d3a53});
  const light=finish(0xfff0cc,.4,0,{emissive:0xd9a26c});
  const navLights=[finish(0xfb4a32,.3,.2,{emissive:0xff3120}),finish(0x11df99,.3,.2,{emissive:0x10ac58})];
  const m={white,navy,graphite,boot,silver,champagne,black,cabinGlass,cream,piping,saddle,teak,caulk,instrument,light};
  const pi=Math.PI;
  const zs = grid.slice(1).flatMap((z,i)=>[grid[i],mix(grid[i],z,.5)]).concat(6);
  const at = (z,dx=0,dy=0,s=1) => {
    const [b,,,h]=station(z);
    return [s*(b+dx),h+dy,z];
  };
  function cleat(x,y,z) {
    box(silver,[x,y+.01,z],[.09,.025,.27],.012);
    for(const f of [-1,1]) cylinder(silver,[x,y+.043,z+f*.061],.021,.067);
    box(silver,[x,y+.088,z],[.048,.039,.30],.018);
  }
  function plankFloor(x,y,z,w,d,num) {
    const spacing=w/num;
    box(caulk,[x,y-.025,z],[w,.046,d],.015);
    for(let i=0;i<num;i++) box(teak[(i*7+Math.floor(i/4))%5],
      [x-w/2+spacing*(i+.5),y-.005,z],[spacing-.006,.011,d-.015]);
  }
  // Hull paint follows the shaped panels. Sheer trim and boot stripe continue
  // around the transom. Side windows are mapped onto the flared topsides.
  for(const s of [-1,1]) {
    topsides(f,m,frame,zs,s);
    // Outer coaming, broad forward deck, and lowered cockpit.
    const deckPoint=(z,ratio,offset=0)=>{
      const [b,,,h]=station(z);
      return [b*s*ratio,h+offset,z];
    };
    const cut=zs.filter(z=>z<5.49).concat(5.49);
    const inner=z=>Math.max(0, Math.min(1,(z+1.79)/.45))*.827;
    ribbon(white,cut.map(z=>deckPoint(z,.952)),cut.map(z=>deckPoint(z,inner(z))),s<0);
    const well=cut.filter(z=>z>-2);
    ribbon(white,well.map(z=>deckPoint(z,inner(z))),well.map(z=>[deckPoint(z,inner(z))[0],1.046,z]),s<0);
    const railPath = seq(42,t=>at(mix(-5.77,4.87,t),-.153,.034,s));
    tube(silver,railPath,.020);
    for(const z of [-4.94,-1.47,2.68,4.75]) cleat(...at(z,-.215,.01,s));
    // Short, low, swept bow rail with stanchions on the inwale.
    const rail=seq(27,t=>at(mix(-5.62,-1.63,t),-.205,.052+.16*Math.sin(pi*t)**.33,s));
    tube(silver,rail,.019);
    for(const i of [3,10,19,25]) tubeLine(silver,at(rail[i][2],-.201,0,s),rail[i],.014);
    box(navLights[s>0?1:0],at(-1.32,-.051,.022,s),[.055,.046,.16],.018);
    // Teak foredeck planks trimmed along the curved covering board.
    const foreZ=seq(52,u=>mix(-5.74,-1.53,u));
    const fore=(z,d,dh=.012)=>{
      const [b,,,h]=station(z);
      return [s*Math.min(d,b*.78),h+dh,z];
    };
    ribbon(caulk,foreZ.map(z=>fore(z,1.65,.006)),foreZ.map(z=>fore(z,0,.006)),s<0);
    for(let j=0;j<16;j++) {
      const w=j*.084;
      ribbon(teak[(7*j+2)%5],foreZ.map(z=>fore(z,w+.081)),foreZ.map(z=>fore(z,w+.003)),s<0);
    }
    tube(teak[1],foreZ.map(z=>fore(z,1.65,.015)),.020);
  }
  // Deck hatch, inset skylight and a central bow roller.
  box(white,[0,1.83,-4.40],[1.10,.058,1.02],.026,[.066,0,0]);
  box(black,[0,1.865,-4.40],[1.01,.035,.94],.016,[.066,0,0]);
  box(cabinGlass,[0,1.882,-4.40],[.95,.024,.88],.011,[.066,0,0]);
  for (const x of [-.34,.34]) box(silver,[x,1.926,-4.82],[.14,.025,.06],.010);
  fittings(f,m);
  for(const s of [-1,1])lounger(f,m,s*.46,1.825,-2.61,.906,1.88,.06,true);
  // Transom, boarding stairs, swim platform and nonslip teak inlays.
  box(navy,[0,.687,6.001],[2.65,.414,.034],.014);
  box(white,[0,.905,6.003],[2.70,.070,.042],.018);
  box(white,[0,.887,5.590],[2.825,.146,.850],.046);
  plankFloor(0,.965,5.736,2.664,.527,32);
  box(white,[0,1.197,5.176],[2.767,.568,.66],.083);
  plankFloor(0,1.483,5.175,2.57,.553,30);
  for(const s of [-1,1]) {
    box(white,[s*1.168,1.088,5.422],[.554,.256,.395],.06);
    plankFloor(s*1.168,1.219,5.461,.487,.306,6);
    box(white,[s*1.175,1.25,4.881],[.554,.322,.65],.055);
    plankFloor(s*1.175,1.414,4.881,.487,.57,6);
    cleat(s*1.237,.97,5.765);
  }
  boarding(f,m);
  // Cockpit sole, side shelves and rear sunbed over the engine bay.
  plankFloor(0,1.109,1.92,2.794,6.12,34);
  for(const s of [-1,1]) {
    box(white,[s*1.296,1.367,1.57],[.248,.52,5.88],.056);
    box(teak[3],[s*1.295,1.639,1.66],[.191,.035,5.43],.017);
    box(cream,[s*1.177,1.499,2.639],[.128,.223,1.48],.059);
    for(const z of [1.71,2.02,3.54,3.85]){
      cylinder(silver,[s*1.295,1.662,z],.057,.016);
      cylinder(black,[s*1.295,1.674,z],.043,.010);
    }
  }
  box(white,[0,1.372,4.123],[2.085,.572,1.867],.088);
  box(graphite,[0,1.65,4.105],[2.048,.097,1.816],.045);
  for(let i=-1;i<=1;i++)lounger(f,m,i*.679,1.774,4.113,.671,1.792,0,false);
  // Aft settee and cantilever table.
  box(white,[0,1.297,2.943],[2.247,.355,.724],.075);
  for(let i=-1;i<=1;i++) {
    const x=i*.688;
    box(cream,[x,1.5,2.945],[.681,.173,.66],.077);
    box(saddle,[x,1.764,3.25],[.685,.614,.203],.075,[.156,0,0]);
    box(cream,[x,1.779,3.181],[.649,.546,.211],.095,[.156,0,0]);
    for(let n=0;n<5;n++)tubeLine(piping,[x-.221,1.635+n*.061,3.045+n*.0096],[x+.221,1.635+n*.061,3.045+n*.0096],.004);
    box(navy,[x,1.325,2.588],[.591,.184,.023],.011);
    box(silver,[x,1.355,2.57],[.11,.018,.024],.008);
  }
  cylinder(silver,[-.42,1.41,2.066],.061,.62);
  cylinder(silver,[-.42,1.125,2.066],.128,.051);
  box(silver,[-.42,1.73,2.066],[1.047,.062,.589],.029);
  box(teak[1],[-.42,1.765,2.066],[1.021,.028,.577],.013);
  for(let j=-2;j<=2;j++)box(caulk,[-.42+j*.183,1.78,2.066],[.005,.004,.535]);
  for(const x of [-.812,-.035]) {
    cylinder(silver,[x,1.789,2.189],.06,.023);
    cylinder(graphite,[x,1.804,2.189],.049,.011);
  }
  seating(f,m);
  // Helm and companion console. Starboard wheel is tilted aft.
  // The console follows the glazing in plan so its corners stay inside glass.
  for(const s of [-1,1]) {
    const row=(y,t=0)=>seq(25,u=>{
      const x=u*1.268;
      return [s*x,y,mix(-.178-.989*Math.sqrt(1-(x/1.303)**2),-.097,t)];
    });
    const layers=[[1.065,white],[1.807,saddle],[1.958,graphite],[2.043,null]];
    for(let i=1;i<layers.length;i++) {
      const [y,m]=layers[i-1], h=layers[i][0];
      ribbon(m,row(y),row(h),s>0);
      ribbon(m,row(y,1),row(h,1),s<0);
      quad(m,row(y).at(-1),row(h).at(-1),row(h,1).at(-1),row(y,1).at(-1),s<0);
    }
    ribbon(graphite,row(2.043),row(2.043,1),s<0);
    tube(graphite,row(2.042),.014);
    tubeLine(black,[0,2.043,-.092],[1.264*s,2.043,-.092],.017);
  }
  cylinder(black,[0,2.068,-.558],.111,.05);
  cylinder(silver,[0,2.095,-.558],.094,.019);
  cylinder(instrument,[0,2.107,-.558],.085,.011);
  const updateInstruments=helm(group,f,m);
  // Raked wraparound windshield. The trailing edges taper down and aft.
  for(const s of [-1,1]) {
    const low=[], high=[];
    for(let k=0;k<=24;k++){
      const a=k*pi/48;
      low.push([s*1.514*Math.sin(a),1.908-.211*(1-Math.cos(a)),-1.535+1.182*(1-Math.cos(a))]);
      high.push([s*1.322*Math.sin(a),2.675-.163*(1-Math.cos(a)),-.586+1.195*(1-Math.cos(a))]);
    }
    for(let k=1;k<=16;k++){
      const t=k/16;
      low.push([s*(1.514-.067*t*t),1.697-.133*t,mix(-.353,2.77,t)]);
      high.push([s*(1.322+.113*t),2.512-.883*t**1.57-.26*t*(1-t),mix(.609,2.77,t)]);
    }
    const skirt=low.map(([x,y,z])=>[x*1.007,Math.min(y-.06,station(z)[3]-.043),z-.021]);
    ribbon(white,skirt,low,s<0);
    const seal=low.map((p,i)=>blend(p,high[i],.105));
    ribbon(black,low,seal,s<0);
    ribbon(glass,seal.slice(0,35),high.slice(0,35),s<0);
    ribbon(navy,seal.slice(34),high.slice(34),s<0);
    tube(black,high,.032,8);
    tube(silver,high.map(([x,y,z])=>[x,y+.023,z]),.017);
    tube(black,low,.032);
    tube(champagne,seal.map(([x,y,z])=>[x*1.009,y,z-.006]),.005,5);
    for(const i of [19,26,34,40])tubeLine(black,low[i],high[i],.022);
    tubeLine(silver,low[34],high[34],.024);
    // Offset triangular A-pillar around the wraparound glass.
    const corners=[low[25],low[27],high[26],high[25]];
    const surface=([x,y,z])=>[x+s*.021,y,z];
    quad(navy,...corners.map(surface),s<0);
    tubeLine(silver,surface(low[25]),surface(high[25]),.013);
    for(const i of [35,36,37]){
      const end=blend(low[i],high[i],.81),start=blend(low[i],high[i],.34);
      tubeLine(champagne,surface(start),surface(end),.007);
    }
    const blade=t=>{
      const [x,y,z]=blend(low[9],high[9],t);
      return [x+s*.018,y+.011,z-.018];
    };
    const hinge=blend(low[5],high[5],.081);
    const corner=blade(.541);
    cylinder(graphite,hinge,.026,.067,[1.03,0,0]);
    tube(black,[hinge,[hinge[0]+s*.077,hinge[1]+.117,hinge[2]+.057],corner],.009);
    tubeLine(black,blade(.225),blade(.827),.011);
    tubeLine(silver,[corner[0],corner[1]+.007,corner[2]-.01],blade(.7),.005);
  }
  build();
  const deckLamp=new THREE.PointLight(0xffb875,0,3.8,2);
  deckLamp.position.set(-.15,2.38,1.95);
  group.add(deckLamp);
  const lightsAtDusk=amount=>{
    cabinGlass.emissive.setRGB(.48*amount,.215*amount,.048*amount);
    instrument.emissiveIntensity=1+1.6*amount;
    deckLamp.intensity=2.1*amount;
    light.emissiveIntensity=1+2*amount;
    for(const lamp of navLights)lamp.emissiveIntensity=1+4*amount;
  };
  return {group,isAster:true,lightsAtDusk,updateInstruments,triangles:makeHull(),mass:8500,cg:[0,.86,1.425],length:12,beam:3.5,height:1.9,chineGrip:.3};
}
