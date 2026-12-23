// The measures of reference.py for renders with a known crank speed. Written
// in JavaScript so that a tuner can call them thousands of times.
const RATE=48000;

export function fft(re,im){
  const n=re.length;
  for(let i=1,j=0;i<n;i++){
    let b=n>>1;
    for(;j&b;b>>=1)j^=b;
    j^=b;
    if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]]}
  }
  for(let l=2;l<=n;l<<=1){
    const h=l>>1,a=-2*Math.PI/l,cr=Math.cos(a),ci=Math.sin(a);
    for(let i=0;i<n;i+=l){
      let wr=1,wi=0;
      for(let k=i;k<i+h;k++){
        const m=k+h,tr=re[m]*wr-im[m]*wi,ti=re[m]*wi+im[m]*wr;
        re[m]=re[k]-tr;im[m]=im[k]-ti;re[k]+=tr;im[k]+=ti;
        const t=wr*cr-wi*ci;wi=wr*ci+wi*cr;wr=t;
      }
    }
  }
}
const windows=new Map();
const hann=n=>{if(!windows.has(n))windows.set(n,Float64Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/n)));return windows.get(n)};

// Mean power spectrum, one value per bin.
export function power(x,n=8192){
  const w=hann(n),p=new Float64Array(n/2),re=new Float64Array(n),im=new Float64Array(n);
  let count=0;
  for(let a=0;a+n<=x.length;a+=n/2){
    for(let i=0;i<n;i++){re[i]=x[a+i]*w[i];im[i]=0}
    fft(re,im);
    for(let k=0;k<n/2;k++)p[k]+=re[k]*re[k]+im[k]*im[k];
    count++;
  }
  for(let k=0;k<n/2;k++)p[k]/=count*n*n*.375*.5;
  return p;
}
export const CENTRES=[31.5,63,125,250,500,1000,2000,4000,8000,16000];
// Octave levels in dB of the total, and the total.
export function octaves(x){
  const n=x.length>65536?16384:8192,p=power(x,n),df=RATE/n;
  const band=CENTRES.map(f=>{
    let s=0;
    for(let k=Math.max(1,Math.ceil(f/Math.SQRT2/df));k<Math.min(n/2,f*Math.SQRT2/df);k++)s+=p[k];
    return s;
  });
  let total=0;
  for(let k=Math.ceil(20/df);k<n/2;k++)total+=p[k];
  return {bands:band.map(v=>10*Math.log10(v/total+1e-12)),level:10*Math.log10(total+1e-30)+120};
}

// Second order band edges, forward and backward for zero phase.
function sweep(x,b,a){
  const y=new Float64Array(x.length);
  let p=0,q=0,r=0,s=0;
  for(let i=0;i<x.length;i++){const v=b[0]*x[i]+b[1]*p+b[2]*q-a[0]*r-a[1]*s;q=p;p=x[i];s=r;r=v;y[i]=v}
  return y;
}
function edge(x,hz,high){
  const w=2*Math.PI*hz/RATE,c=Math.cos(w),al=Math.sin(w)/1.4142,n=1+al;
  const b=high?[(1+c)/2/n,-(1+c)/n,(1+c)/2/n]:[(1-c)/2/n,(1-c)/n,(1-c)/2/n],a=[-2*c/n,(1-al)/n];
  return sweep(sweep(x,b,a).reverse(),b,a).reverse();
}
export const band=(x,lo,hi)=>edge(edge(x,lo,true),hi,false);

// Position of each engine cycle, then the likeness of neighbours per band.
export function likeness(x,hz,turns=2,bands=[[60,400],[400,1500],[1500,6000]]){
  const N=2048*(hz<30?4:1),L=RATE*turns/hz,count=Math.floor(x.length/L)-1;
  return bands.map(([lo,hi])=>{
    const y=band(x,lo,hi),values=[];
    let last,lastE;
    for(let c=0;c<count;c++){
      const now=new Float64Array(N);
      let mean=0,e=0;
      for(let i=0;i<N;i++){const at=(c+i/N)*L,k=at|0,f=at-k;now[i]=y[k]+f*(y[k+1]-y[k]);mean+=now[i]}
      mean/=N;
      for(let i=0;i<N;i++){now[i]-=mean;e+=now[i]*now[i]}
      if(last){let s=0;for(let i=0;i<N;i++)s+=now[i]*last[i];values.push(s/Math.sqrt(e*lastE+1e-30))}
      last=now;lastE=e;
    }
    values.sort((a,b)=>a-b);
    return values[values.length>>1]??0;
  });
}

// Tonal to noise ratio per band and the levels of the half orders.
export function orders(x,hz,bands=[[40,200],[200,800],[800,2500],[2500,8000],[8000,18000]],step=.5,revs=24){
  let per=256;
  while(per*hz<2.2*18000)per*=2;
  const n=per*revs>32768?65536:per*revs>16384?32768:16384,turns=n/per;   // turns per block
  const w=hann(n),p=new Float64Array(n/2),re=new Float64Array(n),im=new Float64Array(n),rate=RATE/hz/per;
  let count=0;
  for(let a=0;(a+n)*rate<x.length-1;a+=n/2){
    for(let i=0;i<n;i++){const at=(a+i)*rate,k=at|0,f=at-k;re[i]=(x[k]+f*(x[k+1]-x[k]))*w[i];im[i]=0}
    fft(re,im);
    for(let k=0;k<n/2;k++)p[k]+=re[k]*re[k]+im[k]*im[k];
    count++;
  }
  const line=o=>{const c=Math.round(o*turns);let m=0;for(let k=c-1;k<=c+1;k++)m=Math.max(m,p[k]||0);return 10*Math.log10(m/Math.max(1,count)+1e-30)};
  const half=[];
  for(let o=.5;o<=24;o+=.5)half.push(line(o));
  const top=Math.max(...half);
  const gapAt=Math.floor(step*turns/2);
  const hnr=bands.map(([lo,hi])=>{
    let tone=0,gap=0,lines=0,cells=0;
    for(let m=Math.max(1,Math.ceil(lo/hz/step));m<hi/hz/step;m++){
      const c=Math.round(m*step*turns);
      if(c+gapAt+1>=n/2)break;
      tone+=p[c-1]+p[c]+p[c+1];gap+=p[c+gapAt-1]+p[c+gapAt]+p[c+gapAt+1];cells+=3;lines++;
    }
    if(!lines)return NaN;
    gap/=cells;
    const noise=gap*step*turns*lines;
    return 10*Math.log10(Math.max(tone-3*gap*lines,noise*1e-3)/noise);
  });
  return {half:half.map(v=>v-top),hnr};
}
export function crest(x,block=4800){
  const values=[];
  for(let a=0;a+block<=x.length;a+=block){
    let p=0,e=0;
    for(let i=a;i<a+block;i++){const v=x[i];if(Math.abs(v)>p)p=Math.abs(v);e+=v*v}
    values.push(20*Math.log10(p/Math.sqrt(e/block+1e-30)));
  }
  values.sort((a,b)=>a-b);
  return values[values.length>>1];
}
export function measure(x,rpm,turns=2){
  const hz=rpm/60,o=octaves(x),h=orders(x,hz);
  return {level:o.level,bands:o.bands,likeness:likeness(x,hz,turns),hnr:h.hnr,half:h.half,crest:crest(x)};
}
const f=(v,n=0,w=4)=>(Number.isFinite(v)?v.toFixed(n):'-').padStart(w);
export function show(name,m){
  return name.padEnd(22)+f(m.level,1,6)+' dB | octaves'+m.bands.map(v=>f(v)).join('')+' | like'+m.likeness.map(v=>f(v,2,6)).join('')+
    ' | tone/noise'+m.hnr.map(v=>f(v)).join('')+' | crest'+f(m.crest,1,5)+
    '\n'+' '.repeat(22)+'orders '+[.5,1,1.5,2,2.5,3,3.5,4,4.5,5,6,7,8,10,12,16,20,24].map(o=>o+':'+f(m.half[2*o-1],0,1)).join(' ');
}
