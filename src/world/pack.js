// Reader of the world containers written by tools/geo/lib/pack.py. Pure, so
// Node tests read the same files as the page.
//
// A pack is 'KWP1', the length of the header, a JSON header and gzip'd
// sections. Every section is unpacked on demand.
const inflate=async bytes=>new Uint8Array(await new Response(
  new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

export function openPack(bytes){
  if(String.fromCharCode(...bytes.subarray(0,4))!=='KWP1')throw Error('Not a world pack');
  const size=new DataView(bytes.buffer,bytes.byteOffset).getUint32(4,true);
  const head=JSON.parse(new TextDecoder().decode(bytes.subarray(8,8+size)));
  const body=8+size;
  return {
    ...head,
    has:name=>name in head.sections,
    async read(name){
      const s=head.sections[name];
      if(!s)throw Error('Missing section '+name);
      return inflate(bytes.subarray(body+s.at,body+s.at+s.size));
    },
    async json(name){return JSON.parse(new TextDecoder().decode(await this.read(name)))}
  };
}

// Heights in whole centimetres, coarse to fine. Each sample is predicted
// from four neighbours of the level above. Keep the integer arithmetic
// identical to the writer: a rounding difference would grow down the levels.
export function decodeHeights(planes,{n,step,slope=0},offset=0){
  let top=1;
  while(top<n-1)top*=2;
  const total=n*n,h=new Int32Array(total);
  let at=offset;
  const next=()=>{
    const z=planes[at]|planes[at+total]<<8;
    at++;
    return z&1?-((z+1)>>1):z>>1;
  };
  for(let r=0;r<n;r+=top)for(let c=0;c<n;c+=top)h[r*n+c]=next()*step;
  for(let s=top>>1;s;s>>=1){
    for(const [r0,c0] of [[s,s],[0,s],[s,0]]){
      const diagonal=r0===c0;
      for(let r=r0;r<n;r+=2*s){
        const up=Math.abs(r-s)*n,down=(r+s<n?r+s:Math.abs(r-s))*n,row=r*n;
        for(let c=c0;c<n;c+=2*s){
          const left=Math.abs(c-s),right=c+s<n?c+s:left;
          const p=(diagonal?h[up+left]+h[up+right]+h[down+left]+h[down+right]:
            h[up+c]+h[down+c]+h[row+left]+h[row+right])+2>>2;
          h[row+c]=p+next()*(step+(Math.abs(p)*slope>>10));
        }
      }
    }
  }
  const out=new Float32Array(total);
  for(let i=0;i<total;i++)out[i]=h[i]/100;
  return out;
}

// Bilinear height at a point of a square grid whose samples sit on cell
// centres. Outside the square the edge value continues.
export function sampleGrid({x,z,span,n},data,px,pz){
  const u=Math.min(n-1,Math.max(0,((px-x)/span+.5)*n-.5));
  const v=Math.min(n-1,Math.max(0,((pz-z)/span+.5)*n-.5));
  const i=Math.min(n-2,Math.floor(u)),j=Math.min(n-2,Math.floor(v)),a=u-i,b=v-j,k=j*n+i;
  return (1-b)*((1-a)*data[k]+a*data[k+1])+b*((1-a)*data[k+n]+a*data[k+n+1]);
}
