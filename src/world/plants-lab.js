// Test shores for the vegetation: 600 m of coast for each of the four regions,
// with ground, understory and trees. Developer use only, through
// KEEL.plantsLab('keys') in a build that was started by the capture tools.
//
// The waterline runs along z at x = 0, the land lies at x > 0, the boat at x < 0.
import * as T from 'three';
import {loadPlants,Plants} from './plants.js';

const {sin,cos,min,max,floor,PI,hypot}=Math;
const smooth=(a,b,x)=>{const t=min(1,max(0,(x-a)/(b-a)));return t*t*(3-2*t)};
const LENGTH=600;

function random(seed){let s=seed;return ()=>((s=Math.imul(s,1664525)+1013904223>>>0)/2**32)}
const waves=(x,z,k=1)=>sin(z*.021*k+1.3)*cos(x*.017*k-z*.009*k)+.5*sin(z*.063*k+x*.041*k);

// Height of the ground, and its colour, for each region.
const lands={
  keys:{
    line:z=>5*sin(z*.013)+2.5*sin(z*.05+1),
    height:(d,z)=>d<0?max(-3,d*(.028+.05*beach(z))-.05):beach(z)*min(1.5,d*.09)+(1-beach(z))*min(.35,d*.02-.18)+.12*waves(d,z,3)*smooth(4,20,d),
    colour:(d,h,z)=>mix(mix([.20,.165,.10],[.52,.46,.34],beach(z)),[.12,.125,.05],smooth(14,30,d)*(.5+.5*beach(z)))
  },
  seattle:{
    line:z=>6*sin(z*.011+2)+2*sin(z*.047),
    height:(d,z)=>d<0?max(-6,d*.16):min(1.3,.35+d*.28)+max(0,d-26)*.10+max(0,d-80)*.09+.5*waves(d,z,2)*smooth(20,60,d),
    colour:(d,h,z)=>mix(mix([.17,.15,.12],[.26,.20,.095],smooth(1.5,4,d)),[.075,.105,.03],smooth(.2,.75,.5+.5*waves(d*1.7,z*1.4,2))*smooth(3,8,d))
  },
  como:{
    line:z=>4*sin(z*.012)+1.5*sin(z*.06),
    height:(d,z)=>d<0?max(-14,d*1.2-1.2):d<1?1.5:1.6+max(0,d-16)*.16+max(0,d-60)*.34+2.2*waves(d,z,1.5)*smooth(40,120,d),
    colour:(d,h,z)=>d<1.4?[.33,.31,.27]:mix([.085,.115,.035],[.13,.115,.06],smooth(50,120,d))
  },
  fresh:{
    line:z=>7*sin(z*.014+1)+3*sin(z*.052),
    height:(d,z)=>d<0?max(-1.7,d*.045-.05):min(.9,d*.05)+.12*waves(d,z,3),
    colour:(d,h,z)=>mix([.075,.06,.038],[.085,.105,.035],smooth(3,14,d))
  }
};
const beach=z=>smooth(-60,-30,z)*(1-smooth(95,125,z));
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);

// Rows of planting: [species, metres between plants, from, to (distance to the
// water), lowest, highest, where along the shore (0..1), share that grows].
const plans={
  keys:[
    ['red_mangrove',2.9,-4,3,3.6,6.4,z=>1-beach(z),1],['red_mangrove',3.1,3,17,4.6,7.6,z=>1-beach(z),1],
    ['black_mangrove',3.6,15,60,6.5,10.5,z=>1-beach(z),.95],['gumbo_limbo',8,32,110,8,11.5,z=>1-.6*beach(z),.5],
    ['casuarina',5,26,36,12,19,z=>smooth(150,175,z),.9],['coconut_palm',8,5,24,8,14,beach,.75],['coconut_palm',11,24,60,8,14,beach,.6],
    ['royal_palm',17,38,48,13,19,beach,.8],['sabal_palm',9,20,70,5,10,z=>.35+.65*beach(z),.35],
    ['sea_grape',4.2,9,15,2.6,4.6,beach,.62],['sea_grape',5,18,50,3,5,()=>1,.3],['tropic_shrub',2.6,13,60,1.6,3.2,z=>.25+.75*beach(z),.42],
    ['bougainvillea',9,17,24,2,3,beach,.4],['oleander',7,20,32,2,3,beach,.4],['beach_grass',1.05,4.6,12,.55,1.05,beach,.5]
  ],
  seattle:[
    ['reeds',1.0,-1.6,.8,1.6,2.4,z=>smooth(.1,.5,sin(z*.027+.6)),.85],['bank_shrub',2.4,1.5,6,1.8,4,z=>.45+.55*sin(z*.05)**2,.62],
    ['lawn_edge',.62,1.0,8,.3,.55,z=>.6,.6],['weeping_willow',26,4,10,9,13,()=>1,.5],['lombardy_poplar',5.5,20,22,18,26,z=>smooth(100,110,z)*(1-smooth(165,175,z)),1],
    ['bigleaf_maple',11,9,34,12,20,()=>1,.55],['red_alder',8,7,30,11,17,()=>1,.35],['oak',14,14,50,11,17,()=>1,.3],['madrona',13,8,40,8,13,()=>1,.35],
    ['garden_shrub',3.2,8,45,1.3,2.8,()=>1,.35],['laurel_hedge',1.45,16,17,1.8,2.3,z=>smooth(20,22,z)*(1-smooth(70,72,z)),1],
    ['douglas_fir',9,34,210,26,46,()=>1,.62],['red_cedar',10,30,210,18,31,()=>1,.40],['bigleaf_maple',13,40,210,14,21,()=>1,.45]
  ],
  como:[
    ['plane_pollard',8.5,3.6,4.2,5.8,7.4,z=>smooth(-160,-155,z)*(1-smooth(-20,-15,z)),1],['italian_cypress',4.2,6,8,11,18,z=>smooth(20,24,z)*(1-smooth(110,114,z)),.95],
    ['italian_cypress',19,12,120,10,18,()=>1,.5],['stone_pine',24,9,60,13,18.5,()=>1,.45],['magnolia',19,6,40,9,14,()=>1,.45],['olive',6,24,70,4.6,7,()=>1,.62],
    ['lebanon_cedar',44,12,60,17,23,()=>1,.5],['plane_tree',18,8,40,15,22,()=>1,.35],['sabal_palm',14,3.5,16,4.5,7,()=>1,.3],
    ['oleander',2.6,2.4,3.4,1.8,3,z=>smooth(118,122,z)*(1-smooth(200,204,z)),.9],['laurel_hedge',1.45,9.5,10.5,1.8,2.3,z=>smooth(-150,-148,z)*(1-smooth(-40,-38,z)),1],
    ['garden_shrub',3.6,4,50,1.2,2.6,()=>1,.35],['bougainvillea',12,2.2,14,2,3,()=>1,.35],
    ['chestnut',9.5,60,300,13,20,()=>1,.85],['oak',11,60,300,12,18,()=>1,.5],['holm_oak',13,30,130,8,13,()=>1,.35],['beech',14,150,300,16,22,()=>1,.5]
  ],
  fresh:[
    ['water_lily',3.0,-17,-5,.05,.06,z=>smooth(.2,.6,sin(z*.03)),.55],['sawgrass',1.15,-5,1.5,1.3,2.1,z=>.4+.6*smooth(-.2,.4,sin(z*.041+2)),.72],
    ['reeds',1.05,-3,1,1.7,2.4,z=>smooth(.3,.7,sin(z*.033+4)),.75],['bald_cypress',9.5,-19,-3,12,19,()=>1,.50],['bald_cypress',6.5,-3,26,13,22,()=>1,.72],
    ['bank_shrub',2.7,1,12,1.6,3.6,()=>1,.5],['tropic_shrub',2.8,6,60,1.4,3,()=>1,.45],['sabal_palm',7.5,3,80,5,11,()=>1,.42],
    ['live_oak',17,9,70,9,14,()=>1,.55],['slash_pine',8,42,140,16,24,()=>1,.5],['red_mangrove',400,900,901,4,5,()=>0,0]
  ]
};

// The planting as the list that Plants takes. Also used by tools/plants/lab-page.js.
export function shoreList(region){
  const rand=random(77),land=lands[region],species=[...new Set(plans[region].map(p=>p[0]))],rows=[],kinds=[];
  for(const [name,gap,from,to,low,high,where,share] of plans[region]){
    const k=species.indexOf(name);
    for(let d=from;d<=to;d+=gap)for(let z=-LENGTH/2;z<LENGTH/2;z+=gap){
      const zz=z+(rand()-.5)*gap*.9,dd=min(to,max(from,d+(rand()-.5)*gap*.9)),keep=rand()<share*where(zz);
      const h=low+(high-low)*rand(),yaw=rand()*2*PI,tint=rand();
      if(!keep)continue;
      const x=land.line(zz)+dd;
      rows.push(x,land.height(dd,zz),zz,h,yaw,tint);kinds.push(k);
    }
  }
  return {species,data:Float32Array.from(rows),kind:Uint8Array.from(kinds)};
}

export function shoreGround(region){
  const land=lands[region],nx=150,nz=240,position=[],colour=[],index=[];
  const across=i=>i<40?-40+i:(i-40)*(i-40)*.032+(i-40)*.6;
  for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
    const d=across(i),z=(j/nz-.5)*(LENGTH+160),h=land.height(d,z),fine=1+.10*waves(d*9,z*9)+.06*sin(d*23.7+z*17.1);
    position.push(land.line(z)+d,h,z);
    colour.push(...land.colour(d,h,z).map(v=>v*fine*(h<.12?.45+.55*smooth(-.05,.12,h):1)));
    if(i&&j){const a=j*(nx+1)+i;index.push(a-nx-2,a-1,a,a-nx-2,a,a-nx-1)}
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(position,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colour,3));
  g.setIndex(index);g.computeVertexNormals();
  const m=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.95,side:T.DoubleSide}));
  m.receiveShadow=true;m.name='Test shore';
  return m;
}

// Put a shore next to the boat of the running simulator. The waterline lies
// `offset` metres to starboard. Returns the plants for measurements.
export async function testShore(keel,region,offset=60){
  const {scene,renderer,sea}=keel,list=shoreList(region);
  keel.shore?.remove();
  const kit=await loadPlants(renderer,list.species),plants=new Plants(kit,list,{sea});
  const root=new T.Group(),ground=shoreGround(region);
  root.name='Plant test shore';
  // Plants need world coordinates: move the list, not the group.
  for(let i=0;i<plants.instances.image.data.length;i+=8)plants.instances.image.data[i]+=offset;
  plants.field.move(offset,0);
  ground.position.x=offset;
  root.add(ground,plants.root);scene.add(root);
  // Choose the plants of a frame right before the sea renders its first pass.
  const draw=sea.draw;
  sea.draw=function(camera,...rest){plants.update(camera,sea);return draw.call(this,camera,...rest)};
  keel.shore={plants,kit,root,count:list.kind.length,
    remove(){sea.draw=draw;root.removeFromParent();plants.dispose();kit.dispose();ground.geometry.dispose();ground.material.dispose();keel.shore=null}};
  return keel.shore;
}
