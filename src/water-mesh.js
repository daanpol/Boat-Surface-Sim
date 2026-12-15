import {BufferAttribute,BufferGeometry,Vector4} from 'three';

const horizon=8000;

// A strip connecting two squares with a and b segments per side costs
// 4(a+b) triangles. Counting in units of eight, each intermediate side
// count appears in full, the innermost and outermost count only in half.
// Keep even side counts so the coordinate axes always have actual vertices.
function layout({pitch,inner,growth,triangles}){
  const budget=triangles/8-inner*inner;
  const span=Math.log(horizon/(pitch*inner));
  // With n segments per edge, tangential spacing is 2r/n. Equating
  // radial and tangential pitch gives n² log(R/r)/2 units of budget.
  // Allow for the denser transition by trying successively smaller n.
  let best;
  for(let n=2*Math.ceil(Math.sqrt(.5*budget/span));n>=4;n-=2){
    const sides=[2*inner];
    let remaining=budget-inner;
    // The width of each band increases gently as it leaves the hull.
    for(let s=inner; (s=Math.min(s-1,Math.round(s/growth)))>n/2;){
      sides.push(2*s);
      remaining-=2*s;
    }
    const full=Math.floor((remaining-n/2)/n);
    const extra=remaining-full*n-n/2;
    if(full<Math.ceil(extra/2))continue;
    // Spend residual triangles in pairs of edge segments. An odd unit
    // is balanced by dropping two segments at the outer boundary.
    for(let i=0;i<full;i++)sides.push(i*2<extra?n+2:n);
    sides.push(n-2*(extra%2));
    let sum=0;
    for(let i=1;i<sides.length;i++)sum+=1/sides[i-1]+1/sides[i];
    const scale=span/sum;
    if(!best||Math.abs(scale-1)<Math.abs(best.scale-1))best={sides,scale};
    if(scale<=1)break;
  }
  const {sides,scale}=best;
  // Average the relative pitch of neighbouring squares in log space.
  // Normalise once so there is no anomalous last strip at the horizon.
  const radius=[pitch*inner];
  for(let i=1;i<sides.length;i++){
    radius.push(radius[i-1]*Math.exp(scale*(1/sides[i-1]+1/sides[i])));
  }
  return {sides,radius};
}

// One mesh and one draw. Outside the uniform pressure-hull grid the
// number of vertices per edge drops, leaving more samples for wave
// profiles at a distance than stretching rows to the horizon would.
export function oceanPatch(profile){
  const {inner,pitch,triangles}=profile;
  const {sides,radius}=layout(profile);
  const n=2*inner;
  const vertices=triangles/2+2*sides.at(-1)+1;
  const pos=new Float32Array(3*vertices);
  const index=new Uint32Array(3*triangles);
  let v=0,t=0;
  // The Y attribute holds the local filter pitch. Elevation is evaluated
  // in material coordinates by the water vertex shader.
  for(let z=0;z<=n;z++)for(let x=0;x<=n;x++){
    pos[3*v]=(x-inner)*pitch;
    pos[3*v+1]=pitch;
    pos[3*v+2]=(z-inner)*pitch;
    if(x<n&&z<n){
      const b=v+n+1;
      index[t++]=v;index[t++]=b;index[t++]=v+1;
      index[t++]=v+1;index[t++]=b;index[t++]=b+1;
    }
    v++;
  }
  // Walk top, right, bottom, left. Each corner belongs to both adjacent
  // strips, including the wraparound corner. No seam vertices are copied.
  let previous=new Uint32Array(4*n+1),next=new Uint32Array(4*n+1);
  for(let i=0;i<n;i++){
    previous[i]=i;
    previous[n+i]=n+i*(n+1);
    previous[2*n+i]=v-1-i;
    previous[3*n+i]=(n-i)*(n+1);
  }
  for(let k=1;k<sides.length;k++){
    const a=sides[k-1],b=sides[k],r=radius[k];
    const spacing=Math.max(2*r/b,r-radius[k-1],(radius[k+1]??r)-r);
    const base=v;
    for(let edge=0;edge<4;edge++){
      for(let j=0;j<b;j++){
        const along=r*(2*j-b)/b;
        next[edge*b+j]=v;
        pos[3*v]=edge===0?along:edge===1?r:edge===2?-along:-r;
        pos[3*v+1]=spacing;
        pos[3*v+2]=edge===0?-r:edge===1?along:edge===2?r:-along;
        v++;
      }
    }
    next[4*b]=base;
    // Zipper each pair of edges, advancing the segment whose midpoint
    // comes first in metres. This picks the shorter diagonal even near a
    // corner or when two edges have different numbers of segments.
    for(let edge=0;edge<4;edge++){
      const lo=edge*a,hi=edge*b;
      let i=0,j=0;
      while(i<a||j<b){
        index[t++]=previous[lo+i];
        if(j===b||(i<a&&radius[k-1]*(2*i+1-a)/a<r*(2*j+1-b)/b)){
          index[t++]=previous[lo+(++i)];
          index[t++]=next[hi+j];
        }else{
          index[t++]=next[hi+j+1];
          index[t++]=next[hi+(j++)];
        }
      }
    }
    const temp=previous; previous=next; next=temp;
  }
  if(t!==index.length||v!==vertices)throw Error('Water mesh budget mismatch.');
  const geo=new BufferGeometry();
  geo.setAttribute('position',new BufferAttribute(pos,3));
  geo.setIndex(new BufferAttribute(index,1));
  geo.userData.pitchLaw=new Vector4(pitch,0,inner*pitch,0);
  return geo;
}
