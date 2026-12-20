import * as T from 'three';
import {getFFT} from './fft.js';
import {resolutionDefaults} from './water-resolution.js';

// Retain the original 128² exports for callers that supply their own tiles.
export const {reversal,inverse}=getFFT(128);
const tau=2*Math.PI;
function sequence(seed){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)+.5)/4294967296;
}

// Short-wave detail for the Gerstner surface. Each independent cascade
// evolves in its own wind-aligned material coordinates (+x downwind).
// One unnormalised inverse FFT carries two real fields: elevation and
// minus the divergence of a horizontal displacement of equal amplitude.
function spectrum(N,span,seed,minLength,maxLength,spread){
  const {reversal}=getFFT(N);
  const old=sequence(seed),detail=sequence(seed^0x9e3779b9);
  // Limit the shortest capillary waves to 3.2 mm. Each new octave has
  // twice the frequency range and twice the sampling stride of the last.
  // Reserve only the number of bins that fit in the sampled rectangles.
  const low=span/maxLength,base=span/minLength,high=Math.min(base*N/128,span/.0032);
  const radius=Math.floor(Math.min(high,base*2));
  let capacity=(radius+1)*(2*radius+1);
  for(let step=1;2*base*step<high;step*=2){
    const tiles=Math.ceil(Math.min(4*base,high/step));
    capacity+=2*tiles*(tiles+1);
  }
  const bins=new Float64Array(6*capacity);
  let length=0,variance=0;
  function add(x,y,r,rand,weight){
    const k=tau*r/span;
    const tail=1-T.MathUtils.smoothstep(r/high,.72,1);
    const band=Math.exp(-((low/r)**4))*(N===128?tail:
      1-T.MathUtils.smoothstep(r/base,.72,1)*(1-.42*tail));
    const power=(.06+(x/r)**spread)*band/r**4;
    const a=weight*Math.sqrt(-Math.log(rand())*power);
    const phase=tau*rand();
    // Deep-water gravity waves, with surface tension at the shortest scales.
    const omega=Math.sqrt(9.80665*k+7.25e-5*k*k*k)*(rand()<.055?-1:1);
    bins[length++]=2*(reversal[y&(N-1)]*N+reversal[x]);
    bins[length++]=2*(reversal[(-y)&(N-1)]*N+reversal[(-x)&(N-1)]);
    bins[length++]=a;bins[length++]=phase;bins[length++]=omega;bins[length++]=k*span/80;
    // Exact discrete slope variance of a conjugate pair after differencing.
    const sx=N/80*Math.sin(tau*x/N),sy=N/80*Math.sin(tau*y/N);
    variance+=2*a*a*(sx*sx+sy*sy);
  }
  // Keep the two original random streams and iteration order unchanged.
  for(let y=-radius;y<=radius;y++)for(let x=0;x<=radius;x++){
    if(x===0&&y<=0)continue;
    const r=Math.hypot(x,y);
    if(r>Math.min(high,base*2)||r<low*.65)continue;
    add(x,y,r,r<=base?old:detail,1);
  }
  // One jittered frequency per step × step tile in the half-plane, plus
  // its conjugate. Multiply amplitude by sqrt(tile area) and roll off the
  // high-frequency tail to avoid counting the next cascade twice.
  for(let step=1;2*base*step<high;step*=2){
    const min=2*base*step,max=Math.min(min*2,high);
    const end=Math.ceil(max/step)*step;
    const pick=sequence(seed^Math.imul(step,0x97229e29));
    const rand=sequence(seed^Math.imul(step,0x6a09e667));
    for(let j=-end;j<end;j+=step)for(let i=0;i<=end;i+=step){
      const x=i+Math.floor(pick()*step),y=j+Math.floor(pick()*step);
      if(x===0&&y<=0)continue;
      const r=Math.hypot(x,y);
      if(r<=min||r>max)continue;
      add(x,y,r,rand,step*(2*base/r)**.75);
    }
  }
  const scale=23/Math.sqrt(variance);
  for(let i=2;i<length;i+=6)bins[i]*=scale;
  return bins.subarray(0,length);
}

function texture(N,data=new Uint8Array(N*N*4)){
  const tex=new T.DataTexture(data,N,N);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;
  tex.generateMipmaps=true;
  return tex;
}

// The absolute simulation time is the only clock, including after a seek.
// Retain legacy trig evaluation for exact low-resolution playback.
const sine=Float32Array.from({length:8193},(_,i)=>Math.sin(i*tau/8192));

// Decode texture - 128 / 255. RG are dimensionless slopes. Multiply B by
// span / 80 for elevation in metres. A is signed surface compression.
// Scaling all three by the same gain preserves the derivative relationship.
function fill(data,bins,time,N,bytes){
  const cells=N*N;
  data.fill(0);
  for(let i=0;i<bins.length;i+=6){
    const a=bins[i],b=bins[i+1],amp=bins[i+2];
    const phase=bins[i+3]-time*bins[i+4],k=bins[i+5];
    let re,im;
    if(N>=256){
      const theta=phase*(8192/tau),j=Math.floor(theta),f=theta-j;
      const si=j&8191,ci=(j+2048)&8191;
      re=amp*(sine[ci]+f*(sine[ci+1]-sine[ci]));
      im=amp*(sine[si]+f*(sine[si+1]-sine[si]));
    }else{
      re=amp*Math.cos(phase);im=amp*Math.sin(phase);
    }
    data[a]=re-k*im;data[a+1]=im+k*re;
    data[b]=re+k*im;data[b+1]=k*re-im;
  }
  getFFT(N).inverse(data);
  const scale=.5*N/80;
  for(let y=0;y<2*cells;y+=2*N){
    const top=(y+2*N)&(2*cells-1),bottom=(y-2*N)&(2*cells-1);
    for(let x=0;x<2*N;x+=2){
      const i=y+x,j=i*2;
      const dx=data[y+((x+2)&(2*N-1))]-data[y+((x-2)&(2*N-1))];
      const dy=data[top+x]-data[bottom+x];
      bytes[j]=Math.min(255,Math.max(0,128.5+scale*dx));
      bytes[j+1]=Math.min(255,Math.max(0,128.5+scale*dy));
      bytes[j+2]=Math.min(255,Math.max(0,128.5+data[i]));
      bytes[j+3]=Math.min(255,Math.max(0,128.5+data[i+1]));
    }
  }
}

export function makeBands(size){
  const [big,mid,fine]=Array.isArray(size)?size:[size,size,size];
  return [
    spectrum(big,41,0xbeea2ac1,1.2,10,3.8),
    spectrum(mid,8.3,0x632112bc,.20,1.9,2.4),
    spectrum(fine,1.57,0xff75bb42,.04,.36,1.4)
  ];
}

// The standalone build bundles this entry into a local worker. Only
// completed, matching triples of RGBA tiles cross the thread boundary.
// Their buffers are transferred, never copied or queued per display frame.
export function startSpectralWorker(){
  let bands,scratch;
  self.onmessage=({data:{size,sizes=[size,size,size],time,arrays,speed=1}})=>{
    bands??=makeBands(sizes);
    scratch??=scratchViews(sizes);
    arrays??=sizes.map(n=>new Uint8Array(n*n*4));
    for(let i=0;i<3;i++)fill(scratch[i],bands[i],i===2?time*speed:time,sizes[i],arrays[i]);
    self.postMessage({time,arrays,speed},arrays.map(a=>a.buffer));
  };
}

// Transforms run sequentially, so the three views can share one allocation.
function scratchViews(sizes){
  const n=Math.max(...sizes),data=new Float32Array(n*n*2);
  return sizes.map(side=>data.subarray(0,side*side*2));
}

function createWorker(){
  if(typeof __KEEL_SPECTRAL_WORKER__==='undefined'||typeof Worker==='undefined')return null;
  let url;
  try{
    url=URL.createObjectURL(new Blob([__KEEL_SPECTRAL_WORKER__],{type:'text/javascript'}));
    return new Worker(url);
  }catch{return null}
  finally{if(url)URL.revokeObjectURL(url)}
}

export class SpectralDetail{
  constructor(size=resolutionDefaults.spectralResolution){
    const sizes=this.sizes=Array.isArray(size)?size:[size,size,size];
    for(const n of sizes)getFFT(n);
    this.size=size=Math.max(...sizes);
    this.ready=false;this.pending=false;
    this.worker=size>=1024?createWorker():null;
    this.background=!!this.worker;
    // One neutral tile is shared until the first three worker outputs arrive.
    const neutral=this.worker?new Uint8Array(4*size*size).fill(128):undefined;
    this.maps=sizes.map(n=>texture(n,neutral?.subarray(0,n*n*4)));
    [this.large,this.medium,this.fine]=this.maps;
    if(this.worker){
      for(const map of this.maps)map.needsUpdate=true;
      this.worker.onmessage=({data})=>this._complete(data);
      this.worker.onerror=e=>{
        e.preventDefault();
        if(this.disposed)return;
        this.worker.terminate();this.worker=null;
        this.background=this.pending=false;
        if(!this.ready)for(const map of this.maps)map.image.data=new Uint8Array(4*map.image.width**2);
        this.update(this.targetTime);
      };
      // The first draw may already have the actual simulation time.
      queueMicrotask(()=>{if(this.targetTime===undefined)this.update(0)});
    }else this.update(0);
  }

  update(time,anisotropy,{normalSpeed=this.targetSpeed??1}={}){
    this.targetSpeed=normalSpeed;
    if(this.disposed)return;
    if(this.pending&&time<this.targetTime)this.rewound=true;
    this.targetTime=time;
    if(this.pending||(time===this.time&&this.speed===normalSpeed))return;
    if(this.worker){
      const arrays=this.spare;
      this.spare=null;
      this.pending=true;
      this.worker.postMessage({size:this.size,sizes:this.sizes,time,arrays,speed:normalSpeed},arrays?.map(a=>a.buffer)??[]);
    }else{
      this.bands??=makeBands(this.sizes);
      this.scratch??=scratchViews(this.sizes);
      for(const [i,map] of this.maps.entries()){
        fill(this.scratch[i],this.bands[i],i===2?time*normalSpeed:time,this.sizes[i],map.image.data);
        map.needsUpdate=true;
      }
      this.speed=normalSpeed;this.time=time;this.ready=true;
    }
  }

  _complete({time,arrays,speed=1}){
    if(this.disposed)return;
    this.pending=false;
    if(this.rewound){
      // Never publish a tile from the previous trial after a reset.
      this.rewound=false;this.spare=arrays;
    }else{
      if(this.ready)this.spare=this.maps.map(m=>m.image.data);
      for(const [i,map] of this.maps.entries()){
        map.image.data=arrays[i];
        map.needsUpdate=true;
      }
      this.speed=speed;this.time=time;this.ready=true;
    }
    // Coalesce all frames received during the transform. A paused trial
    // converges to the exact requested time, then consumes no worker CPU.
    if(this.time!==this.targetTime||this.speed!==this.targetSpeed)this.update(this.targetTime);
  }

  dispose(){
    this.disposed=true;
    this.worker?.terminate();this.worker=this.spare=this.bands=this.scratch=null;
    this.background=this.pending=false;
    for(const map of this.maps)map.dispose();
  }
}
