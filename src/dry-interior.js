import {Matrix4,Vector3,Vector4} from 'three';

// Dry spaces in display-model metres, measured from the keel datum, bow at -Z.
// Rows are [Z, half beam, sole, coaming/windscreen or roof]. Allow overlap
// with solid liners but leave the tunnel, foredeck and open air alone.
// The pressure shell and the visual wave can be at different phases.
const sections={
  aster:[
    [-5,.25,1.22,1.87],[-3.4,1.12,.64,1.95],[-1.02,1.63,.48,2.02],
    [-.16,1.69,.55,2.67],[1.44,1.69,.56,2.65],[3.16,1.66,.66,2.36],[4.12,1.44,.88,1.94]
  ],
  warpath:[
    [-5,.18,1.12,1.56],[-2,.84,.62,1.59],[1.36,1.08,.54,1.65],
    [1.94,1.12,.58,2.1],[2.5,1.13,.58,2.42],[3.85,1.09,.61,2.32],[4.33,1.02,.72,1.75]
  ],
  aquarama:[
    [-3.45,.32,.88,1.37],[-1.95,1.1,.38,1.48],[-1.46,1.18,.4,1.97],
    [-.14,1.2,.41,1.95],[1.4,1.13,.44,1.83],[1.8,1.08,.55,1.38]
  ],
  sport:[
    [-2.46,.38,.73,1.38],[-1.72,.87,.49,1.48],[-1.31,1.09,.42,1.45],
    [-.78,1.13,.42,1.86],[.8,1.15,.42,1.91],[2.18,1.1,.54,1.44]
  ],
  offshore:[
    [-5,.24,.99,1.41],[-2,.84,.51,1.49],[1.12,1.08,.46,1.55],
    [1.5,1.11,.48,1.9],[2.22,1.12,.48,2.06],[3.78,1.1,.54,1.94],[4.22,1.05,.64,1.56]
  ],
  cat:[
    [-.25,.84,.72,1.34],[.24,1.24,.65,1.79],[.81,1.32,.65,1.96],
    [2.4,1.3,.65,1.9],[2.91,1.16,.68,1.4]
  ],
  unlimited:[
    [-2.98,.16,.66,1.12],[-2.64,.35,.55,1.33],[-2.22,.46,.54,1.48],
    [-1.84,.47,.54,1.51],[-1.38,.42,.55,1.41],[-1.05,.26,.61,1.14]
  ],
  f1:[
    [-1.29,.14,.56,1.01],[-1.05,.32,.43,1.26],[-.72,.38,.42,1.42],
    [-.45,.4,.42,1.46],[-.12,.36,.44,1.37],[.15,.22,.52,1.06]
  ],
  b24:[
    [-.5,.04,.64,1.15],[-.14,.44,.49,1.22],[.24,.59,.44,1.47],
    [.46,.65,.44,1.45],[.72,.66,.44,1.38],[1.45,.65,.45,1.35],[1.73,.63,.54,1.26],[1.97,.46,.67,1.05]
  ],
  // The rider is exposed. Only exclude the solid central body.
  pwc:[[-1.27,.13,.42,.71],[-.56,.44,.25,.91],[.67,.38,.22,.82],[1.29,.25,.28,.59]]
};
const maxRows=Math.max(...Object.values(sections).map(rows=>rows.length));
const unit=new Vector3(1,1,1);

export class DryInterior{
  constructor(){
    this.point=new Vector3();
    this.uniforms={
      worldToDry:{value:new Matrix4()},dryBounds:{value:new Vector4()},
      dryRows:{value:Array.from({length:maxRows},()=>new Vector4())},
      dryCount:{value:0},dryRoof:{value:0}
    };
  }
  update(boat,origin,orientation){
    const id=boat.isAster?'aster':boat.fleetId,u=this.uniforms;
    u.worldToDry.value.compose(origin,orientation,unit).invert();
    if(id===this.id)return;
    this.id=id;
    const rows=Object.hasOwn(sections,id)?sections[id]:[];
    u.dryCount.value=rows.length;
    if(!rows.length)return; // Imported meshes retain their own waterline mask.
    let width=0,top=0;
    rows.forEach((row,i)=>{
      u.dryRows.value[i].fromArray(row);
      width=Math.max(width,row[1]);top=Math.max(top,row[3]);
    });
    u.dryBounds.value.set(width,top,rows[0][0],rows.at(-1)[0]);
    // Rain reaches open seating but cannot fall through a cabin roof.
    u.dryRoof.value=({aster:-.98,warpath:1.36,aquarama:-1.95,offshore:1.12,
      f1:10,unlimited:10,b24:10})[id]??-10;
  }

  // Match the fragment test for the underwater camera and sound transition.
  contains(world){
    const u=this.uniforms,rows=u.dryRows.value,n=u.dryCount.value;
    if(!n)return false;
    const p=this.point.copy(world).applyMatrix4(u.worldToDry.value);
    if(p.z<rows[0].x)return false;
    for(let i=1;i<n;i++){
      const a=rows[i-1],b=rows[i];
      if(p.z>b.x)continue;
      const t=(p.z-a.x)/(b.x-a.x);
      return Math.abs(p.x)<=a.y+(b.y-a.y)*t && p.y>=a.z+(b.z-a.z)*t && p.y<=a.w+(b.w-a.w)*t;
    }
    return false;
  }
}

// Test displaced fragments, including the edges of large sheets and streaks.
// A uniform array costs no texture units on devices at the water sampler limit.
export const dryInteriorGLSL=/* glsl */`
uniform mat4 worldToDry;
uniform vec4 dryBounds,dryRows[${maxRows}];
uniform int dryCount;
uniform float dryRoof;
bool insideBoat(vec3 pointWorld, bool rainOnly){
  if(dryCount==0)return false;
  vec3 p=(worldToDry*vec4(pointWorld,1.)).xyz;
  if(abs(p.x)>dryBounds.x || p.y>dryBounds.y || p.y<0. ||
     p.z<dryBounds.z || p.z>dryBounds.w || (rainOnly && p.z>dryRoof))return false;
  vec4 a=dryRows[0];
  for(int i=1;i<${maxRows};i++){
    if(i>=dryCount)break;
    vec4 b=dryRows[i];
    if(p.z<=b.x){
      vec3 section=mix(a.yzw,b.yzw,(p.z-a.x)/(b.x-a.x));
      return abs(p.x)<=section.x && p.y>=section.y && p.y<=section.z;
    }
    a=b;
  }
  return false;
}
bool insideBoat(vec3 pointWorld){return insideBoat(pointWorld,false);}
`;
