// One time step of the linear free surface on an N × N patch: into Fourier
// space, turn every gravity wave by its own phase, and back. The state and the
// tables are described in interaction.js. This file only knows planes of
// numbers and how to run through them fast.
//
// Elevation and potential are real, so they travel as the real and imaginary
// part of one complex field, each in its own plane. The forward transform ends
// in bit-reversed order and the inverse starts from it. No pass has to reorder
// anything. All butterflies combine whole rows. A transpose between two of
// these passes serves the second axis.
//
// The WebAssembly kernels work on four cells at a time in single precision.
// The JavaScript versions round every operation to single precision too and
// keep the same order, so both give the same bits.
import {getFFT} from './fft.js';
import {instantiate,i32,f32x4,i32x4,v128} from './wasm.js';

const F=Math.fround,TAU=2*Math.PI;
export const gravity=9.80665;
const planes=['re','im','height','potential','rise','pressure','limit'];
// Single numbers at the start of the kernel memory, one float each.
const scalars=['strength','head','perHead','ceiling','speed','perStep','slope'];
const results=64; // four lanes each of the highest and lowest cell and Σφ²

// Bit-reversed order puts wave −k at a mirrored place: 0 and 1 stay, and each
// block [m,2m) runs backwards. Rows pair up in the same way. Rows 0 and 1 are
// their own partner. A copy in the spare row N of both planes stands in.
function rowPairs(N){
  const pairs=[[0,N],[1,N]];
  for(let m=2;m<N;m*=2)for(let a=m;a<1.5*m;a++)pairs.push([a,3*m-1-a]);
  return pairs;
}

const plans=new Map();
function plan(N){
  if(plans.has(N))return plans.get(N);
  const {reversal}=getFFT(N),half=N/2,pairs=rowPairs(N);
  const fold=Int32Array.from(reversal,k=>Math.min(k,N-k));
  // Waves of one length share a record of the rotation table. At 4096² the
  // squared radius and the offsets exceed 16 bits.
  const place=new Int32Array(2*half*half+1).fill(-1),radii=[],modes=new Uint32Array(pairs.length*N);
  pairs.forEach(([a],row)=>{
    const x2=fold[a]**2;
    for(let b=0;b<N;b++){
      const radius2=x2+fold[b]**2;
      if(place[radius2]<0){place[radius2]=16*radii.length;radii.push(TAU/N*Math.sqrt(radius2))}
      modes[row*N+b]=place[radius2];
    }
  });
  let at=0;
  const take=bytes=>{const from=at;at=Math.ceil((at+bytes)/64)*64;return from};
  const o={scalars:take(4*scalars.length),results:take(results),twiddles:take(8*N),beach:take(4*N),
    rotation:take(16*radii.length),modes:take(modes.byteLength)};
  // Shift each plane by some cache lines. Equal cells of all planes would
  // otherwise compete for the same few places in the cache.
  for(const [i,name] of planes.entries())o[name]=take(4*N*(N+1)+320*(i+1));
  const p={N,half,cells:N*N,pairs,modes,offsets:o,bytes:at,wavenumbers:Float32Array.from(radii)};
  if(N<=512)plans.set(N,p);
  return p;
}

const {add,sub,mul,min,max,shuffle}=f32x4;
const wasmKernels=({N,half,offsets:o})=>{
  const row=4*N,cells=row*N,odd=Math.log2(N)&1;
  const clamp=(x,limit)=>max(f32x4.neg(limit),min(x,limit));
  const both=(at)=>[v128.load(at,o.re),v128.load(at,o.im)];
  const scalar=(f,name)=>f.let('f32x4',f32x4.load1(0,o.scalars+4*scalars.indexOf(name)));
  const vec=f=>()=>f.let('f32x4');

  // Radix-4 butterflies on four rows a quarter of a block apart. The second
  // and third row change places, which makes the order bit-reversed.
  const butterflies=(f,inverse,from,to)=>{
    const quarter=f.let('i32'),step=f.let('i32'),block=f.let('i32'),n=f.let('i32'),at=f.let('i32'),end=f.let('i32');
    const p=[0,1,2,3].map(()=>f.let('i32')),v=vec(f);
    const c=[v(),v(),v()],s=[v(),v(),v()];
    const [ar,ai,br,bi,cr,ci,dr,di,ur,ui,wr,wi]=Array.from({length:12},v);
    const store=(k,re,im)=>f.do(v128.store(p[k],re,o.re),v128.store(p[k],im,o.im));
    const read=(k,re,im)=>{const [x,y]=both(p[k]);f.set(re,x);f.set(im,y)};
    const times=(re,im,k,sign)=>sign>0? // (re + i im)(c + i s), or with −s
      [sub(mul(re,c[k]),mul(im,s[k])),add(mul(im,c[k]),mul(re,s[k]))]:
      [add(mul(re,c[k]),mul(im,s[k])),sub(mul(im,c[k]),mul(re,s[k]))];
    const rows=twiddled=>{
      f.set(p[0],i32.add(at,from));for(let k=1;k<4;k++)f.set(p[k],i32.add(p[k-1],quarter));
      f.set(end,i32.add(at,to));
      f.loop(()=>{
        read(0,ar,ai);read(1,br,bi);read(2,cr,ci);read(3,dr,di);
        if(!inverse){
          f.set(ur,add(ar,cr));f.set(ui,add(ai,ci));f.set(ar,sub(ar,cr));f.set(ai,sub(ai,ci));
          f.set(wr,add(br,dr));f.set(wi,add(bi,di));f.set(br,sub(br,dr));f.set(bi,sub(bi,di));
          store(0,add(ur,wr),add(ui,wi));
          f.set(ur,sub(ur,wr));f.set(ui,sub(ui,wi));
          f.set(cr,add(ar,bi));f.set(ci,sub(ai,br));
          f.set(dr,sub(ar,bi));f.set(di,add(ai,br));
          store(1,...(twiddled?times(ur,ui,1,-1):[ur,ui]));
          store(2,...(twiddled?times(cr,ci,0,-1):[cr,ci]));
          store(3,...(twiddled?times(dr,di,2,-1):[dr,di]));
        }else{
          if(twiddled)for(const [x,y,k] of [[br,bi,1],[cr,ci,0],[dr,di,2]]){
            const [re,im]=times(x,y,k,1);f.set(ur,re);f.set(y,im);f.set(x,ur);
          }
          f.set(ur,add(ar,br));f.set(ui,add(ai,bi));f.set(ar,sub(ar,br));f.set(ai,sub(ai,bi));
          f.set(wr,add(cr,dr));f.set(wi,add(ci,di));f.set(cr,sub(cr,dr));f.set(ci,sub(ci,di));
          store(0,add(ur,wr),add(ui,wi));store(2,sub(ur,wr),sub(ui,wi));
          store(1,sub(ar,ci),add(ai,cr));store(3,add(ar,ci),sub(ai,cr));
        }
        for(const x of p)f.set(x,i32.add(x,16));
        return i32.lt(p[0],end);
      });
    };
    const pairs=()=>{ // the one unpaired radix-2 pass of 128, 512 and 2048
      f.count(at,0,cells,2*row,()=>{
        f.set(p[0],i32.add(at,from));f.set(p[1],i32.add(p[0],row));f.set(end,i32.add(at,to));
        f.loop(()=>{
          read(0,ar,ai);read(1,br,bi);
          store(0,add(ar,br),add(ai,bi));store(1,sub(ar,br),sub(ai,bi));
          f.set(p[0],i32.add(p[0],16));f.set(p[1],i32.add(p[1],16));
          return i32.lt(p[0],end);
        });
      });
    };
    if(inverse&&odd)pairs();
    f.set(quarter,inverse?(odd?2:1)*row:cells/4);
    f.set(step,inverse?8*N/(odd?8:4):8);
    f.loop(()=>{
      f.count(block,0,cells,i32.shl(quarter,2),()=>{
        f.set(at,block);rows(false);
        f.if(i32.gt(quarter,row),()=>{
          f.set(n,step);f.set(at,i32.add(block,row));
          f.loop(()=>{
            for(let k=0;k<3;k++){
              const t=i32.mul(n,k+1);
              f.set(c[k],f32x4.load1(t,o.twiddles));f.set(s[k],f32x4.load1(t,o.twiddles+4));
            }
            rows(true);
            f.set(n,i32.add(n,step));f.set(at,i32.add(at,row));
            return i32.lt(at,i32.add(block,quarter));
          });
        });
      });
      f.set(quarter,inverse?i32.shl(quarter,2):i32.shr(quarter,2));
      f.set(step,inverse?i32.shr(step,2):i32.shl(step,2));
      return inverse?i32.le(quarter,cells/4):i32.ge(quarter,row);
    });
    if(!inverse&&odd)pairs();
  };

  return {
    forward:[['i32','i32'],(f,from,to)=>butterflies(f,false,from,to)],
    inverse:[['i32','i32'],(f,from,to)=>butterflies(f,true,from,to)],

    // In place, by tiles of 32 cells so that both sides stay in the cache.
    transpose:[['i32'],(f,plane)=>{
      const [Z,X,z,x,a,b]=Array.from({length:6},()=>f.let('i32')),v=vec(f),tile=32;
      const rowsOf=()=>[v(),v(),v(),v()],A=rowsOf(),B=rowsOf(),t=rowsOf();
      const turned=([p,q,r,s])=>{
        f.set(t[0],shuffle(p,q,0,4,1,5));f.set(t[1],shuffle(p,q,2,6,3,7));
        f.set(t[2],shuffle(r,s,0,4,1,5));f.set(t[3],shuffle(r,s,2,6,3,7));
        return [shuffle(t[0],t[2],0,1,4,5),shuffle(t[0],t[2],2,3,6,7),shuffle(t[1],t[3],0,1,4,5),shuffle(t[1],t[3],2,3,6,7)];
      };
      f.count(Z,0,N,tile,()=>f.count(X,Z,N,tile,()=>f.count(z,Z,i32.add(Z,tile),4,()=>{
        f.set(x,X);f.if(i32.lt(X,z),()=>f.set(x,z));
        f.loop(()=>{
          f.set(a,i32.add(plane,i32.shl(i32.add(i32.mul(z,N),x),2)));
          f.set(b,i32.add(plane,i32.shl(i32.add(i32.mul(x,N),z),2)));
          for(let k=0;k<4;k++){f.set(A[k],v128.load(a,k*row));f.set(B[k],v128.load(b,k*row))}
          turned(A).forEach((r,k)=>f.do(v128.store(b,r,k*row)));
          turned(B).forEach((r,k)=>f.do(v128.store(a,r,k*row)));
          f.set(x,i32.add(x,4));
          return i32.lt(x,i32.add(X,tile));
        });
      })))
    }],

    // Clip the sources, fold them in and pack both fields as one.
    pack:[['i32'],(f,bed)=>{
      const at=f.let('i32'),v=vec(f),q=v(),p=v(),wet=v();
      const strength=scalar(f,'strength'),head=scalar(f,'head'),perHead=scalar(f,'perHead');
      const run=limited=>f.count(at,0,cells,16,()=>{
        if(limited){f.set(wet,v128.load(at,o.limit));f.set(head,mul(perHead,wet));f.set(wet,f32x4.gt(wet,0))}
        f.set(q,clamp(v128.load(at,o.rise),strength));f.set(p,clamp(v128.load(at,o.pressure),head));
        f.do(v128.store(at,q,o.rise),v128.store(at,p,o.pressure));
        const re=add(v128.load(at,o.height),mul(.5,q)),im=sub(v128.load(at,o.potential),mul(.5,p));
        f.do(v128.store(at,limited?v128.and(re,wet):re,o.re),v128.store(at,limited?v128.and(im,wet):im,o.im));
      });
      f.if(bed,()=>run(true),()=>run(false));
    }],

    // Turn each oscillator together with its counterpart −k.
    rotate:[[],f=>{
      const [a,b,A,B,m,size,end,mode,k]=Array.from({length:9},()=>f.let('i32')),v=vec(f);
      const [ar,ai,br,bi,co,s,t,lo,hi,r0,r1,r2,r3,back]=Array.from({length:14},v),index=f.let('i32x4');
      const four=lanes=>{
        const mirror=x=>shuffle(x,x,...lanes);
        f.set(index,v128.load(mode,o.modes));
        [r0,r1,r2,r3].forEach((r,i)=>f.set(r,v128.load(i32x4.lane(index,i),o.rotation)));
        f.set(lo,shuffle(r0,r1,0,4,1,5));f.set(hi,shuffle(r2,r3,0,4,1,5));
        f.set(co,shuffle(lo,hi,0,1,4,5));f.set(s,shuffle(lo,hi,2,3,6,7));
        f.set(t,shuffle(shuffle(r0,r1,2,6,2,6),shuffle(r2,r3,2,6,2,6),0,1,4,5));
        f.set(ar,v128.load(A,o.re));f.set(ai,v128.load(A,o.im));
        f.set(back,v128.load(B,o.re));f.set(br,mirror(back));
        f.set(back,v128.load(B,o.im));f.set(bi,mirror(back));
        f.do(v128.store(A,add(add(mul(co,ar),mul(s,ai)),mul(t,bi)),o.re),
          v128.store(A,add(sub(mul(co,ai),mul(s,ar)),mul(t,br)),o.im));
        f.set(back,add(add(mul(co,br),mul(s,bi)),mul(t,ai)));f.do(v128.store(B,mirror(back),o.re));
        f.set(back,add(sub(mul(co,bi),mul(s,br)),mul(t,ar)));f.do(v128.store(B,mirror(back),o.im));
        f.set(mode,i32.add(mode,16));
      };
      const pair=()=>{
        f.set(A,a);f.set(B,b);
        four([0,1,3,2]);
        f.set(size,16);
        f.loop(()=>{
          f.set(A,i32.add(a,size));f.set(B,i32.sub(i32.add(b,i32.shl(size,1)),16));
          f.set(end,i32.add(A,size));
          f.loop(()=>{
            four([3,2,1,0]);
            f.set(A,i32.add(A,16));f.set(B,i32.sub(B,16));
            return i32.lt(A,end);
          });
          f.set(size,i32.shl(size,1));
          return i32.lt(size,row);
        });
      };
      f.set(mode,0);f.set(b,cells);
      f.count(a,0,2*row,row,()=>{
        f.copy(i32.add(b,o.re),i32.add(a,o.re),row);f.copy(i32.add(b,o.im),i32.add(a,o.im),row);
        pair();
      });
      f.set(m,2*row);
      f.loop(()=>{
        f.set(a,m);f.set(b,i32.sub(i32.shl(m,1),row));f.set(k,i32.add(m,i32.shr(m,1)));
        f.loop(()=>{pair();f.set(a,i32.add(a,row));f.set(b,i32.sub(b,row));return i32.lt(a,k)});
        f.set(m,i32.shl(m,1));
        return i32.lt(m,cells);
      });
    }],

    // New elevation, vertical velocity and potential, damped towards the
    // edge of the patch and limited to what the depth can carry.
    finish:[['i32'],(f,bed)=>{
      const at=f.let('i32'),x=f.let('i32'),z=f.let('i32'),v=vec(f);
      const [damp,edge,r,q,h,w,p,wet,hi,lo,energy]=Array.from({length:11},v);
      const ceiling=scalar(f,'ceiling'),speed=scalar(f,'speed'),perStep=scalar(f,'perStep');
      const run=limited=>f.count(z,0,row,4,()=>{
        f.set(edge,f32x4.load1(z,o.beach));
        f.count(x,0,row,16,()=>{
          f.set(damp,min(edge,v128.load(x,o.beach)));
          if(limited){f.set(ceiling,v128.load(at,o.limit));f.set(wet,f32x4.gt(ceiling,0))}
          f.set(r,v128.load(at,o.re));f.set(q,mul(.5,v128.load(at,o.rise)));
          f.set(h,mul(clamp(add(r,q),ceiling),damp));
          // The rise is the volume displaced by the hull, no vertical motion
          // of the water. Return only the potential-flow part.
          f.set(w,mul(clamp(mul(sub(sub(r,q),v128.load(at,o.height)),perStep),speed),damp));
          f.set(p,mul(sub(v128.load(at,o.im),mul(.5,v128.load(at,o.pressure))),damp));
          if(limited)for(const value of [h,w,p])f.set(value,v128.and(value,wet));
          f.do(v128.store(at,h,o.height),v128.store(at,w,o.rise),v128.store(at,p,o.potential));
          f.set(hi,max(hi,h));f.set(lo,min(lo,h));f.set(energy,add(energy,mul(p,p)));
          f.set(at,i32.add(at,16));
        });
      });
      f.if(bed,()=>run(true),()=>run(false));
      f.do(v128.store(0,hi,o.results),v128.store(0,lo,o.results+16),v128.store(0,energy,o.results+32));
    }],

    // Horizontal velocity from central differences of the potential. Next to a
    // dry cell there is none.
    gradient:[['i32'],(f,dry)=>{
      const at=f.let('i32'),v=vec(f),wet=v(),east=v(),south=v(),slope=scalar(f,'slope'),speed=scalar(f,'speed');
      const near=(plane,offset)=>v128.load(at,o[plane]+offset);
      const run=masked=>f.count(at,row,cells-row,16,()=>{
        f.set(east,clamp(mul(sub(near('potential',4),near('potential',-4)),slope),speed));
        f.set(south,clamp(mul(sub(near('potential',row),near('potential',-row)),slope),speed));
        if(masked){
          const water=offset=>f32x4.gt(near('limit',offset),0);
          f.set(wet,water(0));
          f.set(east,v128.and(east,v128.and(wet,v128.and(water(-4),water(4)))));
          f.set(south,v128.and(south,v128.and(wet,v128.and(water(-row),water(row)))));
        }
        f.do(v128.store(at,east,o.pressure),v128.store(at,south,o.re));
      });
      f.if(dry,()=>run(true),()=>run(false));
      for(const plane of ['pressure','re']){f.fill(o[plane],row);f.fill(o[plane]+cells-row,row)}
    }]
  };
};

// The same passes in JavaScript.
function scriptKernels({N,cells,pairs},view){
  const {re,im,height,potential,rise,pressure,limit,beach,twiddles,rotation,modes,values,extremes}=view;
  const odd=Math.log2(N)&1,clamp=(x,limit)=>Math.max(-limit,Math.min(x,limit));
  const scalar=name=>values[scalars.indexOf(name)];
  // from and to are byte offsets in a row, as in the kernels.
  function twoRows(from,to){
    for(let z=0;z<cells;z+=2*N)for(let i=z+from/4,j=i+N;i<z+to/4;i++,j++){
      const a=re[i],b=im[i],c=re[j],d=im[j];
      re[i]=a+c;im[i]=b+d;re[j]=a-c;im[j]=b-d;
    }
  }
  function forward(from,to){
    for(let q=N/4,step=1;q>=1;q/=4,step*=4){
      for(let block=0;block<N;block+=4*q)for(let n=0;n<q;n++){
        const w=2*n*step,c1=twiddles[w],s1=twiddles[w+1],c2=twiddles[2*w],s2=twiddles[2*w+1],c3=twiddles[3*w],s3=twiddles[3*w+1];
        for(let i=(block+n)*N+from/4,end=(block+n)*N+to/4,d=q*N;i<end;i++){
          const j=i+d,k=j+d,l=k+d;
          const ur=F(re[i]+re[k]),ui=F(im[i]+im[k]),ar=F(re[i]-re[k]),ai=F(im[i]-im[k]);
          const wr=F(re[j]+re[l]),wi=F(im[j]+im[l]),br=F(re[j]-re[l]),bi=F(im[j]-im[l]);
          const vr=F(ur-wr),vi=F(ui-wi),cr=F(ar+bi),ci=F(ai-br),dr=F(ar-bi),di=F(ai+br);
          re[i]=ur+wr;im[i]=ui+wi;
          if(!n){re[j]=vr;im[j]=vi;re[k]=cr;im[k]=ci;re[l]=dr;im[l]=di;continue}
          re[j]=F(vr*c2)+F(vi*s2);im[j]=F(vi*c2)-F(vr*s2);
          re[k]=F(cr*c1)+F(ci*s1);im[k]=F(ci*c1)-F(cr*s1);
          re[l]=F(dr*c3)+F(di*s3);im[l]=F(di*c3)-F(dr*s3);
        }
      }
    }
    if(odd)twoRows(from,to);
  }
  function inverse(from,to){
    if(odd)twoRows(from,to);
    for(let q=odd?2:1,step=N/(4*q);q<=N/4;q*=4,step/=4){
      for(let block=0;block<N;block+=4*q)for(let n=0;n<q;n++){
        const w=2*n*step,c1=twiddles[w],s1=twiddles[w+1],c2=twiddles[2*w],s2=twiddles[2*w+1],c3=twiddles[3*w],s3=twiddles[3*w+1];
        for(let i=(block+n)*N+from/4,end=(block+n)*N+to/4,d=q*N;i<end;i++){
          const j=i+d,k=j+d,l=k+d;
          let br=re[j],bi=im[j],cr=re[k],ci=im[k],dr=re[l],di=im[l];
          if(n){
            const x=br,y=cr,z=dr;
            br=F(F(x*c2)-F(bi*s2));bi=F(F(bi*c2)+F(x*s2));
            cr=F(F(y*c1)-F(ci*s1));ci=F(F(ci*c1)+F(y*s1));
            dr=F(F(z*c3)-F(di*s3));di=F(F(di*c3)+F(z*s3));
          }
          const ur=F(re[i]+br),ui=F(im[i]+bi),ar=F(re[i]-br),ai=F(im[i]-bi);
          const wr=F(cr+dr),wi=F(ci+di),vr=F(cr-dr),vi=F(ci-di);
          re[i]=ur+wr;im[i]=ui+wi;re[k]=ur-wr;im[k]=ui-wi;
          re[j]=ar-vi;im[j]=ai+vr;re[l]=ar+vi;im[l]=ai-vr;
        }
      }
    }
  }
  function transpose(plane){
    for(let z=0;z<N;z++)for(let x=z+1;x<N;x++){
      const i=z*N+x,j=x*N+z,t=plane[i];plane[i]=plane[j];plane[j]=t;
    }
  }
  function pack(bed){
    const strength=scalar('strength'),perHead=scalar('perHead');
    let head=scalar('head');
    for(let i=0;i<cells;i++){
      if(bed)head=F(perHead*limit[i]);
      const q=rise[i]=clamp(rise[i],strength),p=pressure[i]=clamp(pressure[i],head),wet=!bed||limit[i]>0;
      re[i]=wet?height[i]+F(.5*q):0;im[i]=wet?potential[i]-F(.5*p):0;
    }
  }
  function rotate(){
    for(const row of [0,1]){
      const at=row*N;
      re.copyWithin(cells,at,at+N);im.copyWithin(cells,at,at+N);
      turn(row,row,N);
    }
    for(let row=2;row<pairs.length;row++)turn(row,...pairs[row]);
  }
  function turn(row,a,b){
    for(let x=0,m=1;x<N;x++){
      if(x>=2*m)m*=2;
      const i=a*N+x,j=b*N+(x<2?x:3*m-1-x),r=modes[row*N+x]>>2;
      const co=rotation[r],s=rotation[r+1],t=rotation[r+2],ar=re[i],ai=im[i],br=re[j],bi=im[j];
      re[i]=F(F(co*ar)+F(s*ai))+F(t*bi);im[i]=F(F(co*ai)-F(s*ar))+F(t*br);
      re[j]=F(F(co*br)+F(s*bi))+F(t*ai);im[j]=F(F(co*bi)-F(s*br))+F(t*ar);
    }
  }
  function finish(bed){
    const speed=scalar('speed'),perStep=scalar('perStep');
    let ceiling=scalar('ceiling');
    extremes.fill(0);
    for(let z=0,i=0;z<N;z++)for(let x=0;x<N;x++,i++){
      const damp=Math.min(beach[z],beach[x]);
      if(bed)ceiling=limit[i];
      const wet=!bed||ceiling>0,q=F(.5*rise[i]);
      const h=wet?F(clamp(F(re[i]+q),ceiling)*damp):0;
      const w=wet?F(clamp(F(F(F(re[i]-q)-height[i])*perStep),speed)*damp):0;
      const p=wet?F(F(im[i]-F(.5*pressure[i]))*damp):0;
      height[i]=h;rise[i]=w;potential[i]=p;
      const lane=i&3;
      extremes[lane]=Math.max(extremes[lane],h);extremes[4+lane]=Math.min(extremes[4+lane],h);
      extremes[8+lane]=extremes[8+lane]+F(p*p);
    }
  }
  function gradient(dry){
    const slope=scalar('slope'),speed=scalar('speed');
    for(let i=N;i<cells-N;i++){
      const wet=!dry||limit[i]>0;
      pressure[i]=wet&&(!dry||(limit[i-1]>0&&limit[i+1]>0))?clamp(F(F(potential[i+1]-potential[i-1])*slope),speed):0;
      re[i]=wet&&(!dry||(limit[i-N]>0&&limit[i+N]>0))?clamp(F(F(potential[i+N]-potential[i-N])*slope),speed):0;
    }
    for(const plane of [pressure,re]){plane.fill(0,0,N);plane.fill(0,cells-N,cells)}
  }
  return {forward,inverse,transpose:offset=>transpose(offset===view.offsets.re?re:im),pack,rotate,finish,gradient};
}

export class WakeKernel{
  constructor(N,{script=false}={}){
    const p=this.plan=plan(N),{offsets:o,cells}=p;
    this.size=N;
    const run=script?null:instantiate('wake '+N,wasmKernels(p),Math.ceil(p.bytes/65536));
    const memory=run?.memory.buffer??new ArrayBuffer(p.bytes);
    const floats=(name,length)=>new Float32Array(memory,o[name],length);
    this.wasm=!!run;
    this.values=floats('scalars',scalars.length);
    this.extremes=floats('results',12);
    this.beach=floats('beach',N);
    this.rotation=floats('rotation',4*p.wavenumbers.length);
    for(const name of planes)this[name]=floats(name,name==='re'||name==='im'?cells+N:cells);
    const twiddles=this.twiddles=floats('twiddles',2*N);
    for(let i=0;i<N;i++){twiddles[2*i]=Math.cos(TAU*i/N);twiddles[2*i+1]=Math.sin(TAU*i/N)}
    this.modes=new Uint32Array(memory,o.modes,p.modes.length);
    this.modes.set(p.modes);
    this.offsets=o;
    this.run=run??scriptKernels(p,this);
    this.dt=0;this.depth=NaN;
  }

  // Phase and damping of every wave length for one step. The record of the
  // mean level stays zero. Coefficients include the normalisation.
  tune(dt,depth,cell,scale,length){
    if(this.dt===dt&&this.depth===depth&&this.cell===cell&&this.scale===scale&&this.length===length)return;
    const {half,cells,wavenumbers}=this.plan,{rotation,beach}=this;
    const g=gravity,timeScale=Math.sqrt(12/length),inv=1/cell;
    // For kh > 20 tanh rounds to one, so a change of bed depth alone
    // leaves these short-wave rotations exactly the same.
    const same=this.dt===dt&&this.cell===cell&&this.scale===scale&&this.length===length;
    const known=same?Math.min(depth,this.depth):0;
    if(!same)for(let i=0;i<=half;i++){
      const u=Math.max(0,Math.min((i/half-.66)/.32,1)),sponge=F(u*u*(3-2*u));
      const damping=sponge===1?0:Math.exp(-dt*12*timeScale*sponge);
      beach[half-i]=damping;if(i<half)beach[half+i]=damping;
    }
    for(let i=1;i<wavenumbers.length;i++){
      const k=wavenumbers[i]*inv;
      if(k*known>20)continue;
      const D=depth===Infinity?k:k*Math.tanh(k*depth);
      const omega=Math.sqrt(g*D);
      // Dissipation depends on wavelength in metres. Refining the
      // lattice must not change the damping of the existing modes.
      const k0=k*scale;
      const decay=Math.exp(-dt*timeScale*(.155+.12*k0**2+.064*k0**4));
      const b=D?decay*Math.sin(omega*dt)/omega:0;
      rotation[4*i]=decay*Math.cos(omega*dt)/cells;
      rotation[4*i+1]=.5*(D+g)*b/cells;
      rotation[4*i+2]=.5*(D-g)*b/cells;
    }
    Object.assign(this,{dt,depth,cell,scale,length});
  }

  // Advance the planes height, potential, rise and pressure by one step. The
  // results are height, potential, and vertical, east and south velocity,
  // which take the places of rise, pressure and re.
  step({ceiling,speed,bed=false,dry=false}){
    const {run,offsets:o,values,extremes:e,dt,size:N}=this;
    const set=(name,x)=>{values[scalars.indexOf(name)]=x};
    set('strength',dt*speed);set('head',dt*gravity*ceiling);set('perHead',dt*gravity);
    set('ceiling',ceiling);set('speed',speed);set('perStep',1/dt);set('slope',.5/this.cell);
    run.pack(+bed);
    this._columns('forward');this._turn();this._columns('forward');
    run.rotate();
    this._columns('inverse');this._turn();this._columns('inverse');
    run.finish(+bed);
    run.gradient(+dry);
    return {crest:Math.max(e[0],e[1],e[2],e[3]),trough:Math.min(e[4],e[5],e[6],e[7]),
      energy:e[8]+e[9]+e[10]+e[11]};
  }
  // Large patches run in strips of columns that fit the second-level cache.
  _columns(pass){
    const width=4*this.size,strip=this.size>512?512:width;
    for(let from=0;from<width;from+=strip)this.run[pass](from,from+strip);
  }
  _turn(){this.run.transpose(this.offsets.re);this.run.transpose(this.offsets.im)}
  get vertical(){return this.rise}
  get east(){return this.pressure}
  get south(){return this.re.subarray(0,this.plan.cells)}
}
