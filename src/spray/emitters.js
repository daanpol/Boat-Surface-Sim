// Where water leaves a hull, a propeller or a nozzle during one 60 Hz step.
// The physics on the CPU fills a short list of these. The graphics card draws
// every parcel from them, so this table is the only contract between the two.
//
// A parcel starts on  origin + t edge,  carried back along the path of its
// source to the moment inside the step when it left. Its velocity is
//   base + pace (side s + run f + rise u)
// with s, f and u drawn from their ranges and pace between slow and 1. A bond
// of 1 gives s and f the same random number: the jet under a planing hull
// turns from aft to abeam and speeds up at once. Vectors are in m/s, factors
// have no unit.
const layout=[
  ['originX','originY','originZ','clusters'],   // m, parcels per step
  ['edgeX','edgeY','edgeZ','drops'],
  ['sourceX','sourceY','sourceZ','mists'],      // velocity of the hull or outlet
  ['baseX','baseY','baseZ','family'],           // water velocity, 0 hull / 1 drives
  ['sideX','sideY','sideZ','chaos'],            // unresolved turbulence, m/s
  ['riseX','riseY','riseZ','ragged'],           // depth of the fingers, 0 to 1
  ['runX','runY','runZ','streaks'],             // depth of the gaps in the sheet, 0 to 1
  ['side0','side1','run0','run1'],
  ['rise0','rise1','slow','size'],              // slowest share of the speed, parcel radius in m
  ['area','drag','aero','life'],                // optical cross section in m², 1/s, 1/m, s
  ['lane','reach','beat','phase'],              // noise lane, wet length in m, blade period in s, its phase
  ['firstCluster','firstDrop','firstMist','bead'], // running totals, diameter of single drops in m
  ['bond','core','spareA','spareB']             // see above, share of parcels that keep to the axis
];
export const rowTexels=layout.length;
export const totalsRow=layout.findIndex(([a])=>a==='firstCluster');
export const maxEmitters=96;
const names=layout.flat(),stride=names.length;
const swizzle='xyzw';

// Read a row in GLSL by the names above. Triplets that end in X, Y, Z are
// also available as one vector, for example row_side for sideX, sideY, sideZ.
export const emitterGLSL=`
vec4 row[${rowTexels}];
void readEmitter(sampler2D table,int index){
  for(int i=0;i<${rowTexels};i++)row[i]=texelFetch(table,ivec2(i,index),0);
}
${names.map((name,i)=>`#define row_${name} row[${i>>2}].${swizzle[i&3]}`).join('\n')}
${layout.filter(([a])=>a.endsWith('X')).map(([a],i)=>`#define row_${a.slice(0,-1)} row[${i}].xyz`).join('\n')}
`;

// The caller fills one reusable source and adds it as often as needed.
export const source=()=>({
  originX:0,originY:0,originZ:0,edgeX:0,edgeY:0,edgeZ:0,sourceX:0,sourceY:0,sourceZ:0,
  baseX:0,baseY:0,baseZ:0,family:0,sideX:0,sideY:0,sideZ:0,chaos:.6,riseX:0,riseY:1,riseZ:0,ragged:.5,
  runX:0,runY:0,runZ:0,streaks:.6,side0:0,side1:1,run0:0,run1:1,rise0:0,rise1:1,slow:.6,size:.08,
  area:.02,drag:.4,aero:.05,life:3,lane:0,reach:1,beat:0,phase:0,bead:.012,bond:1,core:0,spareA:0,spareB:0
});

export class EmitterList{
  constructor(){
    this.data=new Float32Array(stride*maxEmitters);
    // Scales every count, never the total optical area. Set by the quality.
    this.density=1;
    this.clear();
  }
  clear(){this.count=this.clusters=this.drops=this.mists=this.crown=this.airtime=0}

  // Whole parcels only. The source carries its own remainder to the next step.
  add(s,clusters,drops=0,mists=0){
    if(this.count===maxEmitters||clusters+drops+mists<1)return false;
    s.clusters=clusters;s.drops=drops;s.mists=mists;
    s.firstCluster=this.clusters;s.firstDrop=this.drops;s.firstMist=this.mists;
    const at=stride*this.count++;
    for(let i=0;i<stride;i++)this.data[at+i]=s[names[i]];
    this.clusters+=clusters;this.drops+=drops;this.mists+=mists;
    // Bounds of the plume without drag. The light volume is fitted to them.
    const lift=Math.max(0,s.baseY+s.riseY*s.rise1);
    this.crown=Math.max(this.crown,lift*lift/19.6133);
    this.airtime=Math.max(this.airtime,lift/4.903325);
    return true;
  }

  // Named copy of a row, for tests and inspection.
  row(index){
    return Object.fromEntries(names.map((name,i)=>[name,this.data[stride*index+i]]));
  }
  rows(){return Array.from({length:this.count},(_,i)=>this.row(i))}
}

// Turn a rate into whole parcels without losing the fraction. One tally per
// source and kind keeps thin sources alive beside a rooster tail.
export class Tally{
  constructor(){this.reset()}
  reset(){this.rest=0}
  take(amount){
    this.rest+=amount;
    const whole=Math.floor(this.rest);
    this.rest-=whole;
    return whole;
  }
}
