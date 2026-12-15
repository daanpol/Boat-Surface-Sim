// A periodic map of irradiance for the alpha channel of the foam texture.
// Splat a uniform bundle of vertical rays through
// a small patch of gravity waves onto a parallel receiver. The brighter
// folds mark neighbouring rays converging, rather than foam boundaries.
// This is a fixed, representative lens. The bank shader layers it at two
// scales and moves it in world space, independently of camera motion.
let lenses;
export function bakeLenses(){
  if(lenses)return lenses;
  const n=256,samples=2*n,span=9,depth=3,eta=1/1.339,tau=2*Math.PI;
  const cos=new Float32Array(samples),sx=new Float32Array(samples**2),sz=new Float32Array(samples**2);
  for(let i=0;i<samples;i++)cos[i]=Math.cos(tau*i/samples);
  let seed=903775;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<28;i++){
    const angle=random()*tau,cycles=5+16*random();
    const x=Math.round(Math.cos(angle)*cycles),z=Math.round(Math.sin(angle)*cycles);
    const scale=.035/Math.hypot(x,z),dx=scale*x,dz=scale*z;
    const phase=Math.floor(random()*samples);
    for(let j=0,k=0;j<samples;j++){
      let p=phase+j*z;
      for(let l=0;l<samples;l++,k++,p+=x){
        const c=cos[p&(samples-1)];
        sx[k]+=dx*c;sz[k]+=dz*c;
      }
    }
  }

  const density=new Float32Array(n*n);
  for(let j=0,k=0;j<samples;j++)for(let i=0;i<samples;i++,k++){
    // Snell's law, with an incident direction of (0,-1,0) and an
    // unnormalised surface normal of (-sx,1,-sz).
    const slope2=sx[k]**2+sz[k]**2;
    const bend=(Math.sqrt(1+(1-eta*eta)*slope2)-eta)/(1+slope2);
    const scale=(depth*n/span)*bend/(eta+bend);
    const u=.5*i+sx[k]*scale,v=.5*j+sz[k]*scale;
    const x=Math.floor(u),z=Math.floor(v),a=u-x,b=v-z;
    const left=x&(n-1),right=(x+1)&(n-1),top=n*(z&(n-1)),bottom=n*((z+1)&(n-1));
    density[left+top]+=(1-a)*(1-b);
    density[right+top]+=a*(1-b);
    density[left+bottom]+=(1-a)*b;
    density[right+bottom]+=a*b;
  }
  // Four rays per texel on average. Retain up to eight times the mean
  // brightness and renormalise after clipping so the mip chain tends to 1.
  let total=0;
  for(let i=0;i<density.length;i++)total+=density[i]=Math.min(32,density[i]);
  lenses=new Uint8ClampedArray(n*n);
  const toByte=(n*n*32)/total;
  for(let i=0;i<density.length;i++)lenses[i]=density[i]*toByte;
  return lenses;
}
