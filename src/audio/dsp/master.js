// Audio thread. From sound pressure to the loudspeaker. A slow ear brings the
// 80 dB between a boat at rest and full power into the range of a living
// room, blows stand out of it, and a limiter with a look ahead keeps the true
// peak below -1 dBFS.
export function master(K){
  const {log10,max,min,abs,exp}=Math;
  const rate=K.rate,N=K.block,tmp=K.fresh();

  // Level of the scene before the user's volumes, weighted like BS.1770.
  K.Ear=class{
    constructor(){
      this.high=new K.Svf(62,.6);this.shelf=0;this.k=K.pole(1500);
      this.fast=1e-9;this.level=-70;this.db=null;
      this.range=1;
    }
    listen(l,r){
      const x=tmp;
      for(let i=0;i<N;i++)x[i]=.7071*(l[i]+r[i]);
      this.high.high(x);
      let sum=0,low=this.shelf;const k=this.k;
      for(let i=0;i<N;i++){low+=k*(x[i]-low);const y=low+1.58*(x[i]-low);sum+=y*y}
      this.shelf=abs(low)>1e-15?low:0;
      this.fast+=(sum/N-this.fast)*K.ease(.12);
      this.level=10*log10(this.fast+1e-9);
      return this.level;
    }
    // Gain in dB. Loud scenes come down within a third of a second, the ear
    // opens again over about two seconds.
    adapt(){
      const top=-9;                    // full power at the helm, dB re 120 dB SPL
      const over=this.level-top,slope=over>0?.22:.3*this.range;
      const want=-17.2+over*slope-this.level;
      // At the start the ear is half closed and finds its place quickly.
      if(this.db===null){this.db=-8;this.age=0}
      this.age+=N/rate;
      const k=this.age<.7?K.ease(.09):want<this.db?K.ease(.34):K.ease(1.9);
      this.db+=(min(want,44)-this.db)*k;
      return this.db;
    }
  };

  // Look-ahead limiter. The gain is the smallest one needed inside the next
  // 1.5 ms, smoothed over the same time, so it never clicks and never misses.
  K.Limiter=class{
    constructor(top=-1.15){
      this.top=K.gain(top);this.len=Math.round(.0015*rate);
      const M=this.mask=511;
      this.l=new Float32Array(M+1);this.r=new Float32Array(M+1);
      this.need=new Float32Array(M+1).fill(1);
      this.box=new Float32Array(M+1).fill(1);
      this.sum=this.len;this.at=0;this.hold=1;this.opening=1-exp(-1/(rate*.11));
      this.low=1;this.lowAt=0;this.least=1;
    }
    process(L,R){
      const {l,r,need,box,mask:M,len,top,opening}=this;
      let {at,sum,hold}=this,least=1;
      for(let i=0;i<N;i++){
        l[at&M]=L[i];r[at&M]=R[i];
        // Peak between samples from an eight point half band kernel, centred
        // four samples back.
        const a=abs(this.half(l,at,M)),b=abs(this.half(r,at,M));
        const p=max(a,b,abs(l[(at-4)&M]),abs(r[(at-4)&M]),abs(l[(at-3)&M]),abs(r[(at-3)&M]));
        need[at&M]=p>top?top/p:1;
        // Smallest need of the window. Rescan only when the smallest leaves.
        if(need[at&M]<=this.low){this.low=need[at&M];this.lowAt=at}
        else if(at-this.lowAt>len){
          this.low=1;
          for(let j=at-len;j<=at;j++)if(need[j&M]<=this.low){this.low=need[j&M];this.lowAt=j}
        }
        hold=min(this.low,hold+(1-hold)*opening);
        sum+=hold-box[(at-len)&M];box[at&M]=hold;
        const g=min(1,sum/len);
        const j=(at-len-4)&M;
        L[i]=l[j]*g;R[i]=r[j]*g;
        if(g<least)least=g;
        at++;
      }
      this.at=at;this.sum=sum;this.hold=hold;this.least=least;
      if((at&0xffff)<N){let s=0;for(let j=at-len;j<at;j++)s+=box[j&M];this.sum=s}
    }
    half(b,at,M){
      return .6165*(b[(at-4)&M]+b[(at-3)&M])-.1605*(b[(at-5)&M]+b[(at-2)&M])
        +.0555*(b[(at-6)&M]+b[(at-1)&M])-.0115*(b[(at-7)&M]+b[at&M]);
    }
  };
}
