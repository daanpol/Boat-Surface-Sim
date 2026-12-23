// The statistical wind sea below the user's Gerstner layers, from metre-long
// chop down to capillary ripples. One physical spectrum is split over periodic
// tiles, each wave length lives in exactly one of them. Everything here is pure
// and runs in Node. gpu-water.js animates the result.
const G=9.80665,TAU=2*Math.PI;
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const smooth=(x,a,b)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};

// Side of each tile in metres at 256 samples, its angle to the wind and its
// random seed. The shortest wave of a tile has 3.2 samples, the longest fits
// at least six times, so no tile shows a wave that repeats on its own. Odd
// angles keep the seams of two tiles from ever lining up.
const tiles=[
  {span:150,  turn: .00,seed:0x1f35a7},
  {span:28.8, turn: .61,seed:0x58c1e3},
  {span:5.54, turn:-.83,seed:0x2b9d47},
  {span:1.066,turn: 1.17,seed:0x73f009}
];
export const cascadeCount=tiles.length;
const samplesPerWave=3.2;
export function cascadeLayout(size=256){
  const scale=size/256;
  return tiles.map((t,i)=>({
    span:t.span*scale,turn:t.turn,seed:t.seed,
    shortest:samplesPerWave*t.span/256,
    longest:i?samplesPerWave*tiles[i-1].span/256:t.span*scale/6
  }));
}

// Mean square slope of a sea without slicks. Cox and Munk 1954, from the
// size of the sun's glitter on photographs.
export const slopeVariance=wind=>.003+.00512*wind;

// Elfouhaily et al. 1997, "A unified directional spectrum for long and short
// wind-driven waves". Returns the dimensionless curvature spectrum B(k), where
// the height spectrum is B/k³, and the upwind to crosswind contrast. In light
// air the formula is too rough, so it never exceeds the measured slopes.
const KM=370,CM=Math.sqrt(2*G/KM);
export const waveSpeed=k=>Math.sqrt(G/k*(1+(k/KM)**2));
export function windSpectrum(wind){
  const U=Math.max(wind,.2),friction=U*Math.sqrt(1e-3*(.81+.065*U));
  const age=.84,kp=G*(age/U)**2,cp=Math.sqrt(G/kp);
  const long=.5*.006*Math.sqrt(age)*cp;
  const short=.5*CM*.01*Math.max(0,friction<CM?1+Math.log(friction/CM):1+3*Math.log(friction/CM));
  const width=2*(.08*(1+4/age**3))**2,align=.13*friction/CM;
  const raw=k=>{
    const c=waveSpeed(k),r=Math.sqrt(k/kp);
    const peak=Math.exp(-1.25*(kp/k)**2)*1.7**Math.exp(-((r-1)**2)/width);
    return (long*peak*Math.exp(-age/Math.sqrt(10)*(r-1))+short*Math.exp(-.25*(k/KM-1)**2))/c;
  };
  let slope=0;
  const n=160,from=Math.log(.02),step=(Math.log(2000)-from)/n;
  for(let i=0;i<n;i++)slope+=raw(Math.exp(from+(i+.5)*step))*step;
  const calm=Math.min(1,slopeVariance(U)/slope);
  return k=>{
    const c=waveSpeed(k);
    return {B:raw(k)*calm,contrast:Math.tanh(.1733+4*(c/cp)**2.5+align*(CM/c)**2.5)};
  };
}

// Which part of the sea the tiles have to supply. The Gerstner layers carry the
// waves up to wave number `cut`. The boat feels only those, so the extra height
// is held below `room` (significant height, metres) by dropping long waves.
export function windSea({wind=0,wave=0,cut=0,spread=1,choppiness=.5}){
  if(!(wind>0)&&!(wave>0))return {wind:0,low:0,fan:1,tail:0};
  const room=.03+.30*wave+.004*wind;
  return {wind:Math.max(wind,.6*Math.sqrt(wave)),low:Math.max(.30*cut,.22/room,.3),
    fan:clamp(spread,.3,2),tail:choppiness-.5};
}

// Height variance per unit area of the wave number plane, tabulated over k:
// the mean over all directions and the contrast between along and across.
const cells=2048,first=Math.log(.01),scale=cells/(Math.log(4000)-first);
export function density(sea){
  const mean=new Float64Array(cells+1),contrast=new Float64Array(cells+1);
  const spectrum=sea.wind?windSpectrum(sea.wind):null;
  for(let i=0;i<=cells;i++){
    const k=Math.exp(first+i/scale);
    if(!spectrum){
      // A flat calm is never a perfect mirror. Old ripples from everywhere.
      mean[i]=4.5e-5*Math.exp(-((Math.log(k/7)/1.25)**2))/k**4;
      continue;
    }
    const s=spectrum(k);
    const tail=Math.exp(1.1*sea.tail*smooth(Math.log(k),0,2.5));
    mean[i]=s.B*tail*smooth(Math.log(k/sea.low),-.55,.35)/k**4;
    // Gravity waves of the tail keep more order than the original fit gives
    // them, as wave buoys and stereo photographs show.
    const order=Math.max(s.contrast,.38+.16*(1-smooth(Math.log(k/20),0,2)));
    contrast[i]=Math.tanh(Math.atanh(Math.min(.98,order))/sea.fan);
  }
  // cos is the cosine between the wave vector and the wind. Six percent of the
  // energy runs against the wind and makes the surface pulse in place instead
  // of sliding past as one sheet.
  return (k,cos)=>{
    const i=clamp(Math.round((Math.log(k)-first)*scale),0,cells);
    if(!spectrum)return mean[i]/TAU;
    const forward=.06+.88*smooth(cos,-.35,.35);
    return mean[i]*2*forward*(1+contrast[i]*(2*cos*cos-1))/TAU;
  };
}

// Gaussian random numbers of one tile in wave vector order, drawn from the
// centre outward in squares. A larger tile keeps the draws of a smaller one,
// and no draw depends on the sea, so a slider changes the waves without a jump.
const drawn=new Map();
function gaussian(seed,N){
  const id=seed+'/'+N;
  if(drawn.has(id))return drawn.get(id);
  const out=new Float32Array(2*N*N),half=N/2;
  let state=seed;
  const next=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)+.5)/4294967296;
  const put=(i,j)=>{
    const r=Math.sqrt(-2*Math.log(next())),a=TAU*next(),n=2*(((j+N)%N)*N+(i+N)%N);
    out[n]=r*Math.cos(a);out[n+1]=r*Math.sin(a);
  };
  for(let r=1;r<half;r++)for(let i=-r;i<=r;i++){
    put(i,-r);put(i,r);
    if(i>-r&&i<r){put(-r,i);put(r,i)}
  }
  drawn.set(id,out);
  return out;
}

// Random complex amplitudes of one tile at time zero, four numbers per wave
// vector: its own amplitude and that of the opposite vector. Together with the
// height variance and the slope variance along and across the wind.
const bands=96;
export function cascadeSpectrum(layer,size,sea){
  const {span,turn,seed,shortest,longest}=layer;
  const N=size,half=N/2,dk=TAU/span,noise=gaussian(seed,N),own=new Float32Array(2*N*N);
  const at=density(sea),ct=Math.cos(turn),st=Math.sin(turn);
  const top=TAU/shortest,bottom=TAU/longest,perBand=bands/Math.log(N);
  const energyAt=new Float64Array(bands+1);
  let along=0,across=0,height=0;
  for(let j=1-half;j<half;j++)for(let i=1-half;i<half;i++){
    const x=i*dk,z=j*dk,k=Math.sqrt(x*x+z*z);
    if(k<bottom*.72||k>=top*1.18)continue;
    const edge=Math.log(k/bottom),band=smooth(edge,-.30,.12)*(1-smooth(Math.log(k/top),-.12,.16));
    const u=x*ct-z*st,c=x*st+z*ct,power=at(k,u/k)*band*dk*dk;
    if(!(power>0))continue;
    const amp=.5*Math.sqrt(power),n=2*(((j+N)%N)*N+(i+N)%N),a=noise[n],b=noise[n+1];
    own[n]=a*amp;own[n+1]=b*amp;
    const energy=2*amp*amp*(a*a+b*b);
    height+=energy;along+=energy*u*u;across+=energy*c*c;
    energyAt[clamp(Math.round(edge*perBand),0,bands)]+=energy*k*k;
  }
  const data=new Float32Array(4*N*N);
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const a=2*(j*N+i),b=2*(((N-j)%N)*N+(N-i)%N);
    data[2*a]=own[a];data[2*a+1]=own[a+1];
    data[2*a+2]=own[b];data[2*a+3]=own[b+1];
  }
  return {data,along,across,height,
    ...footprint(energyAt,i=>bottom*Math.exp(i/perBand),span)};
}

// A pixel or a mip level averages the slopes over a width w. The lost share of
// the slope variance rises from 0 to 1 over a few octaves of w. Fit the two
// quarter points with a smoothstep in log2(w), so the shader knows how rough
// the part is that it cannot see.
function footprint(energy,k,span){
  const total=energy.reduce((a,b)=>a+b,0),end=Math.log2(span);
  if(!total)return {lostFrom:end-6,lostTo:end-3};
  const lost=w=>{
    let kept=0;
    for(let i=0;i<energy.length;i++){
      const x=.36*k(i)*w;
      if(x<Math.PI)kept+=energy[i]*(x<1e-4?1:(Math.sin(x)/x)**2);
    }
    return 1-kept/total;
  };
  const solve=share=>{
    let a=end-12,b=end+1;
    for(let i=0;i<20;i++){const m=.5*(a+b);if(lost(2**m)<share)a=m;else b=m}
    return .5*(a+b);
  };
  const low=solve(.25),step=(solve(.75)-low)/.3473;
  return {lostFrom:low-.3264*step,lostTo:low+.6736*step};
}

// All tiles of a sea, ready for the graphics card, with their statistics.
export const seaSpectra=(size,sea)=>
  cascadeLayout(size).map(layer=>({...layer,...cascadeSpectrum(layer,size,sea)}));
