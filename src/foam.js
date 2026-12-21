import {bakeLenses} from './caustics.js';
import {DataTexture,RGFormat,RGBAFormat,RepeatWrapping,LinearMipmapLinearFilter,LinearFilter} from 'three';

// Periodic turbulence and irregular bubble boundaries. Bake once per process
// so white water on the crests and on the propeller wash shares a texture.
let tile;
function generate(N) {
  let seed=970388;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const bytes=new Uint8ClampedArray(N*N*4);
  const lattice=Float32Array.from({length:256*256},()=>rand()-.5);
  const value=(x,y,n)=>{
    x*=n;y*=n;
    const i=Math.floor(x),j=Math.floor(y),mask=n-1;
    let u=x-i,v=y-j;u*=u*(3-2*u);v*=v*(3-2*v);
    const a=256*(j&mask), b=256*((j+1)&mask), c=i&mask, d=(i+1)&mask;
    return (lattice[a+c]*(1-u)+lattice[a+d]*u)*(1-v)+(lattice[b+c]*(1-u)+lattice[b+d]*u)*v;
  };
  function field(x,y){
    return .57*value(x,y,8)+.39*value(x+.19,y+.33,16)+.285*value(x-.27,y,32)
        +.21*value(x,y-.07,64)+.135*value(x+.4,y,128)+.09*value(x,y,256);
  }
  const centres=Float32Array.from({length:128*128*2},()=>.5+.91*(rand()-.5));
  function bubbles(x,y,n){
    x*=n;y*=n;
    let a=9,b=9;
    const cx=Math.floor(x),cy=Math.floor(y);
    for(let j=cy-1;j<=cy+1;j++)for(let i=cx-1;i<=cx+1;i++){
      const index=((j&(n-1))*128+(i&(n-1)))*2;
      const dx=i+centres[index]-x,dy=j+centres[index+1]-y;
      const r=dx*dx+dy*dy;
      if(r<a){b=a;a=r}else if(r<b)b=r;
    }
    const edge=(Math.sqrt(b)-Math.sqrt(a))*5.7;
    return Math.max(0,1-edge*edge);
  }
  // Pack four repeats of the ray-density map into alpha. No additional
  // sampler is available on devices with 16 fragment texture units.
  const lenses=bakeLenses();
  for(let y=0,i=0;y<N;y++)for(let x=0;x<N;x++,i+=4){
    const u=x/N,v=y/N;
    const w=value(u,v,8),q=value(u+.417,v+.511,8);
    const s=u+w*.085+value(u,v,32)*.013;
    const t=v+q*.085+value(v,u,32)*.013;
    const a=field(s,t),b=field(t-.275,.387-s);
    bytes[i]=137+258*a;
    bytes[i+1]=255*Math.max(bubbles(s,t,32),.62*bubbles(s+.1,t,64));
    bytes[i+2]=137+258*b;
    bytes[i+3]=lenses[(Math.floor(u*512)&255)+256*(Math.floor(v*512)&255)];
  }
  return new Uint8Array(bytes.buffer);
}
export function foamTexture(N=512){
  const tex=new DataTexture(N===512?(tile??=generate(N)):generate(N),N,N);
  tex.wrapS=tex.wrapT=RepeatWrapping;
  tex.minFilter=LinearMipmapLinearFilter;
  tex.magFilter=LinearFilter;
  tex.generateMipmaps=true;
  tex.needsUpdate=true;
  return tex;
}

// Feather only above the cutoff. The same gate controls fresh pixels
// and injection into the moving trail, in metres above mean water.
export const foamHeightGLSL=/* glsl */`
uniform float foamHeight;
float crestGate(float h){
  return foamHeight<=0.?1.:smoothstep(foamHeight,foamHeight+clamp(.17*foamHeight,.045,.30),h);
}
`;
// Decay with elapsed simulation time, independent of the display rate.
export function foamRetention(dt,life=.75){
  return dt>0&&dt<Math.max(3,life*8)?Math.exp(-dt/life):0;
}
export class CrestHistory {
  constructor(size=128) {
    // Only the two large cascades contribute to foam. At 4096² the
    // compact RG mask and 16-bit history save 96 MiB of CPU memory.
    const compact=size>=512;
    this.channels=compact?2:4;
    this.range=compact?65535:1;
    this.values=compact?new Uint16Array(2*size*size):new Float32Array(2*size*size);
    this.mask=new DataTexture(new Uint8Array(this.channels*size*size),size,size,compact?RGFormat:RGBAFormat);
    this.mask.wrapS=this.mask.wrapT=RepeatWrapping;
    this.mask.magFilter=LinearFilter;this.mask.minFilter=LinearMipmapLinearFilter;
    this.mask.generateMipmaps=true;
  }
  update(spectral,time,{crestLife,crestThreshold=1}={}) {
    if(spectral.ready===false)return;
    if(spectral.background)time=spectral.time;
    if(this.last===time)return;
    const dt=time-this.last;
    this.last=time;
    const retain=foamRetention(dt,crestLife),bias=(crestThreshold-1)*35;
    const a=spectral.large.image.data,b=spectral.medium.image.data;
    const out=this.mask.image.data,history=this.values;
    const range=this.range,step=this.channels;
    const n=this.mask.image.width,na=spectral.large.image.width??n,nb=spectral.medium.image.width??n;
    for(let y=0,k=0,j=0;y<n;y++){
      const ra=Math.floor(y*na/n)*na,rb=Math.floor(y*nb/n)*nb;
      for(let x=0;x<n;x++,k+=2,j+=step){
        const ia=(ra+Math.floor(x*na/n))*4+3,ib=(rb+Math.floor(x*nb/n))*4+3;
        // Compression lives in the alpha channel, centred on 128.
        const large=Math.max(history[k]/range*retain,Math.min(1,(a[ia]-167-bias)/27));
        const small=Math.max(history[k+1]/range*retain*retain,Math.min(1,(b[ib]-172-bias)/28));
        history[k]=large*range;history[k+1]=small*range;
        out[j]=255*large;out[j+1]=255*small;
      }
    }
    this.mask.needsUpdate=true;
  }
  reset(){this.last=undefined;this.values.fill(0)}
  dispose(){this.mask.dispose()}
}
