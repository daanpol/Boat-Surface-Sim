// One immutable set of bit reversal and twiddle tables per square grid.
// The caller owns the interleaved Float32 working data, so ocean cascades
// and hull radiation can share a plan without sharing their state.
const plans=new Map();
export function getFFT(N){
  if(!Number.isInteger(N)||N<128||N>4096||(N&(N-1))!==0)throw new RangeError('FFT grid must be a power of two from 128 to 4096.');
  if(plans.has(N))return plans.get(N);
  const tau=Math.PI*2;
  const reversal=N<=256?new Uint8Array(N):new Uint16Array(N);
  const cos=new Float32Array(N/2), sin=new Float32Array(N/2);
  for(let i=0;i<N;i++)reversal[i]=(reversal[i>>1]>>1)|((i&1)*(N/2));
  for(let i=0;i<N/2;i++){
    cos[i]=Math.cos(tau*i/N);
    sin[i]=Math.sin(tau*i/N);
  }

  // Data are scattered directly to bit-reversed coordinates on both axes.
  // The first pass combines contiguous rows of the spectrum. In the second
  // pass each pair of rows uses a common twiddle across all columns.
  function radix2(data){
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
  // Fuse pairs of radix-2 stages. The first butterfly rotates the odd
  // terms by 2θ. The second rotates their sums by θ and differences by
  // θ+π/2. Keep the four values in registers until both stages finish.
  // The original 128² transform uses radix-2 throughout for exact replay.
  const start=(Math.log2(N)&1)?2:1;
  function stages(d,stride){
    const block=N*stride;
    for(let offset=0;offset<d.length;offset+=block){
      // An odd number of stages (512, 2048) needs one unpaired pass.
      // Its twiddle is always 1.
      if(start===2){
        for(let base=offset;base<offset+block;base+=2*stride){
          for(let k=base;k<base+stride;k+=2){
            const l=k+stride,rx=d[l],ix=d[l+1];
            d[l]=d[k]-rx;d[l+1]=d[k+1]-ix;
            d[k]+=rx;d[k+1]+=ix;
          }
        }
      }else{
        // The entire first radix-4 stage has unit twiddles. Combine
        // four adjacent rows or columns without loading the sine table.
        for(let base=offset;base<offset+block;base+=4*stride){
          for(let k=base;k<base+stride;k+=2){
            const l=k+stride,m=l+stride,n=m+stride;
            const x0=d[k]+d[l],x1=d[k]-d[l],y0=d[k+1]+d[l+1],y1=d[k+1]-d[l+1];
            const x2=d[m]+d[n],y2=d[m+1]+d[n+1],x3=d[n+1]-d[m+1],y3=d[m]-d[n];
            d[k]=x0+x2;d[k+1]=y0+y2;
            d[l]=x1+x3;d[l+1]=y1+y3;
            d[m]=x0-x2;d[m+1]=y0-y2;
            d[n]=x1-x3;d[n+1]=y1-y3;
          }
        }
      }
      for(let size=start===2?2:4;size<N;size*=4){
        const step=N/(4*size),p=stride*size;
        for(let base=offset;base<offset+block;base+=4*p){
          for(let tile=base,w=0;tile<base+p;tile+=stride,w+=step){
            const a=cos[2*w],b=sin[2*w],t=cos[w],u=sin[w];
            for(let k=tile;k<tile+stride;k+=2){
              const l=k+p,m=l+p,n=m+p;
              const rx=d[l]*a-d[l+1]*b,ix=d[l]*b+d[l+1]*a;
              const ry=d[n]*a-d[n+1]*b,iy=d[n]*b+d[n+1]*a;
              const x0=d[k]+rx,x1=d[k]-rx,y0=d[k+1]+ix,y1=d[k+1]-ix;
              const z0=d[m]+ry,z1=d[m]-ry,w0=d[m+1]+iy,w1=d[m+1]-iy;
              const x2=z0*t-w0*u,y2=w0*t+z0*u;
              const x3=-z1*u-w1*t,y3=z1*t-w1*u;
              d[k]=x0+x2;d[k+1]=y0+y2;
              d[l]=x1+x3;d[l+1]=y1+y3;
              d[m]=x0-x2;d[m+1]=y0-y2;
              d[n]=x1-x3;d[n+1]=y1-y3;
            }
          }
        }
      }
    }
  }
  function radix4(d){
    // Complete one row at a time (32 KiB at 4096²), then stream through
    // four rows per butterfly, sharing one set of twiddles across columns.
    // No transposition or second grid-sized work buffer is required.
    stages(d,2);
    stages(d,2*N);
  }
  const plan={reversal,inverse:N===128?radix2:radix4};
  plans.set(N,plan);
  return plan;
}
