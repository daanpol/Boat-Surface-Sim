import * as T from 'three';

// Short-wave detail for the Gerstner surface. Each independent cascade
// evolves in its own wind-aligned material coordinates (+x downwind).
// One unnormalised inverse FFT carries two real fields: elevation and
// minus the divergence of a horizontal displacement of equal amplitude.
const N=128, cells=N*N, tau=2*Math.PI;
export const reversal=new Uint8Array(N);
const cos=new Float32Array(N/2), sin=new Float32Array(N/2);
for(let i=0;i<N;i++)reversal[i]=(reversal[i>>1]>>1)|((i&1)<<6);
for(let i=0;i<N/2;i++){
  cos[i]=Math.cos(tau*i/N);
  sin[i]=Math.sin(tau*i/N);
}

// Data are scattered directly to bit-reversed coordinates on both axes.
// The first pass combines contiguous rows of the spectrum. In the second
// pass each pair of rows uses a common twiddle across all columns.
export function inverse(data){
  for(let size=1;size<N;size*=2){
    const stride=N/(2*size);
    for(let i=0;i<data.length;i+=4*size){
      for(let j=i,w=0;j<i+2*size;j+=2,w+=stride){
        const k=j+2*size;
        const u=data[k]*cos[w]-data[k+1]*sin[w];
        const v=data[k]*sin[w]+data[k+1]*cos[w];
        data[k]=data[j]-u;data[k+1]=data[j+1]-v;
        data[j]+=u;data[j+1]+=v;
      }
    }
  }
  for(let size=1;size<N;size*=2){
    const stride=N/(2*size);
    for(let i=0;i<data.length;i+=4*N*size){
      for(let j=i,w=0;j<i+2*N*size;j+=2*N,w+=stride){
        const c=cos[w],s=sin[w];
        for(let l=j;l<j+2*N;l+=2){
          const k=l+2*N*size;
          const u=data[k]*c-data[k+1]*s;
          const v=data[k]*s+data[k+1]*c;
          data[k]=data[l]-u;data[k+1]=data[l+1]-v;
          data[l]+=u;data[l+1]+=v;
        }
      }
    }
  }
}

function spectrum(span,seed,minLength,maxLength,spread){
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)+.5)/4294967296;
  const bins=[];
  const low=span/maxLength,high=span/minLength;
  let variance=0;
  // Half-plane of conjugate pairs. Draw a Rayleigh amplitude and random
  // phase for each direction, retaining a few counterpropagating modes.
  for(let y=-N/2+1;y<N/2;y++)for(let x=0;x<N/2;x++){
    if(x===0&&y<=0)continue;
    const r=Math.hypot(x,y);
    if(r>high||r<low*.65)continue;
    const k=tau*r/span;
    const band=Math.exp(-((low/r)**4))*(1-T.MathUtils.smoothstep(r/high,.72,1));
    const power=(.06+(x/r)**spread)*band/r**4;
    const a=Math.sqrt(-Math.log(rand())*power);
    const phase=tau*rand();
    // Deep-water gravity waves, with surface tension at the shortest scales.
    const omega=Math.sqrt(9.80665*k+7.25e-5*k*k*k)*(rand()<.055?-1:1);
    const plus=2*(reversal[y&(N-1)]*N+reversal[x]);
    const minus=2*(reversal[(-y)&(N-1)]*N+reversal[(-x)&(N-1)]);
    bins.push(plus,minus,a,phase,omega,k*span/80);
    // Exact discrete slope variance of a conjugate pair after differencing.
    const sx=N/80*Math.sin(tau*x/N),sy=N/80*Math.sin(tau*y/N);
    variance+=2*a*a*(sx*sx+sy*sy);
  }
  const scale=23/Math.sqrt(variance);
  for(let i=2;i<bins.length;i+=6)bins[i]*=scale;
  return new Float64Array(bins);
}

function texture(){
  const tex=new T.DataTexture(new Uint8Array(cells*4),N,N);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;
  tex.generateMipmaps=true;
  return tex;
}

// Decode texture - 128 / 255. RG are dimensionless slopes. Multiply B by
// span / 80 for elevation in metres. A is signed surface compression.
// Scaling all three by the same gain preserves the derivative relationship.
function fill(data,bins,time,texture){
  data.fill(0);
  for(let i=0;i<bins.length;i+=6){
    const a=bins[i],b=bins[i+1],amp=bins[i+2];
    const phase=bins[i+3]-time*bins[i+4],k=bins[i+5];
    const re=amp*Math.cos(phase),im=amp*Math.sin(phase);
    data[a]=re-k*im;data[a+1]=im+k*re;
    data[b]=re+k*im;data[b+1]=k*re-im;
  }
  inverse(data);
  const bytes=texture.image.data;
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
  texture.needsUpdate=true;
}

export class SpectralDetail{
  constructor(){
    this.large=texture();this.medium=texture();this.fine=texture();
    this.bands=[
      spectrum(41,0xbeea2ac1,1.2,10,3.8),
      spectrum(8.3,0x632112bc,.20,1.9,2.4),
      spectrum(1.57,0xff75bb42,.04,.36,1.4)
    ];
    this.scratch=new Float32Array(cells*2);
    this.update(0);
  }
  update(time){
    if(time===this.time)return;
    this.time=time;
    fill(this.scratch,this.bands[0],time,this.large);
    fill(this.scratch,this.bands[1],time,this.medium);
    fill(this.scratch,this.bands[2],time,this.fine);
  }
  dispose(){
    this.large.dispose();this.medium.dispose();this.fine.dispose();
  }
}
