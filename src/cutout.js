import {DataTexture,RGFormat,LinearFilter,Vector4} from 'three';

const samples=3;
const ascending=(a,b)=>a-b;

// Occupied part of the free surface, rasterised from the pressure shell's
// clipped edges. An even/odd fill handles tunnels, islands and concave ends
// independently of the face order and the direction of each segment.
export class WaterCutout {
  constructor(N=384){
    this.size=N;
    this.rect=new Vector4(0,0,0,0);
    this.pixels=new Uint8Array(N*N);
    const t=this.texture=new DataTexture(new Uint8Array(2*N*N),N,N,RGFormat);
    t.magFilter=t.minFilter=LinearFilter;
    t.needsUpdate=true;
    this.rows=Array.from({length:N*samples},()=>[]);
    this.coverage=new Float32Array(N);
    this.lo=new Int32Array(N);this.hi=new Int32Array(N);
    this.unmatched=new Set();
  }

  reset(){
    this.source=null;
    this.rect.set(0,0,0,0);
  }

  update(body,boat){
    // The clipped outline changes when hydro evaluates the hull. The
    // camera and visual wave clock can both advance between evaluations.
    if(body.waterlineVersion!==undefined&&this.source===body&&this.version===body.waterlineVersion&&
       this.length===boat?.length&&this.beam===boat?.beam)return;
    this.reset();
    this.source=body;this.version=body.waterlineVersion;
    this.length=boat?.length;this.beam=boat?.beam;
    const N=this.size,line=body.waterline;
    if(!line||line.length<18||line.length%6)return;
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
    for(let i=0;i<line.length;i+=3){
      x0=Math.min(x0,line[i]);x1=Math.max(x1,line[i]);
      z0=Math.min(z0,line[i+2]);z1=Math.max(z1,line[i+2]);
    }
    const extent=Math.max(x1-x0,z1-z0);
    if(!(x1>x0&&z1>z0&&Number.isFinite(extent)))return;
    // Keep pixel scale constant as the vessel turns and changes immersion.
    // The clear border lets UVs outside the tile use clamp-to-edge.
    const span=1.04*Math.max(extent,Math.hypot(boat?.length||0,boat?.beam||0));
    const cx=(x0+x1)*.5,cz=(z0+z1)*.5,k=N/span;
    const {rows,pixels,coverage,unmatched}=this;
    // Adjacent triangles may interpolate a cut in reverse order. Match their
    // endpoints to about 1/33 million of the span, and fail open on gaps.
    unmatched.clear();
    const quant=33554432/span;
    for(let i=0;i<line.length;i+=3){
      const key=Math.round((line[i]-x0)*quant)*33554432+Math.round((line[i+2]-z0)*quant);
      if(!unmatched.delete(key))unmatched.add(key);
    }
    if(unmatched.size)return;
    for(const row of rows)row.length=0;
    for(let i=0;i<line.length;i+=6){
      const ax=(line[i]-cx)*k+N*.5,bx=(line[i+3]-cx)*k+N*.5;
      const az=((line[i+2]-cz)*k+N*.5)*samples;
      const bz=((line[i+5]-cz)*k+N*.5)*samples;
      // The half-open interval counts a shared vertex just once.
      const first=Math.ceil(Math.min(az,bz)-.5),end=Math.ceil(Math.max(az,bz)-.5);
      if(end<=first)continue;
      const dx=(bx-ax)/(bz-az);
      for(let j=first;j<end;j++)rows[j].push(ax+(j+.5-az)*dx);
    }

    const radius=.016*span,pad=Math.ceil(radius*k)+1;
    const {lo:start,hi:end}=this;
    start.fill(N);end.fill(-1);
    pixels.fill(0);coverage.fill(0);
    for(let y=0;y<N;y++){
      let left=N,right=-1;
      for(let s=0;s<samples;s++){
        const row=rows[y*samples+s];
        if(row.length&1)return;
        if(!row.length)continue;
        if(row.length>2)row.sort(ascending);
        else if(row[1]<row[0]){const a=row[0];row[0]=row[1];row[1]=a}
        for(let j=0;j<row.length;j+=2){
          const a=row[j],b=row[j+1];
          const lo=Math.floor(a),hi=Math.floor(b);
          left=Math.min(left,lo);right=Math.max(right,hi);
          // Exact horizontal span coverage, supersampled along Z. The
          // fragment threshold of 0.65 keeps the edge just inside the hull.
          if(lo===hi)coverage[lo]+=b-a;
          else{
            coverage[lo]+=lo+1-a;coverage[hi]+=b-hi;
            for(let x=lo+1;x<hi;x++)coverage[x]++;
          }
        }
      }
      if(left>right)continue;
      // Expand the actual occupied rows. A rotated hull would otherwise
      // sweep much of the empty square on every frame.
      const a=Math.max(1,left-pad),b=Math.min(N-2,right+pad);
      for(let r=Math.max(1,y-pad);r<=Math.min(N-2,y+pad);r++){
        start[r]=Math.min(start[r],a);
        end[r]=Math.max(end[r],b);
      }
      for(let x=left;x<=right;x++){
        pixels[y*N+x]=Math.min(255,Math.round(coverage[x]*255/samples));
        coverage[x]=0;
      }
    }
    // Keep occupancy and a short exterior distance field in the same RG8
    // fetch. The second channel traces each actual waterline, including
    // tunnels and separate pontoons. It never feeds back into the hull.
    // The limit fits in the clear border, even when the beam is the span.
    contactBand(pixels,this.texture.image.data,N,radius*k,start,end);
    this.rect.set(cx,cz,1/span,radius);
    this.texture.needsUpdate=true;
  }

  dispose(){
    this.reset();
    this.texture.dispose();
  }
}

// Two chamfer sweeps propagate coverage out from the antialiased edge.
// A value of one at the shell falls to zero at 'radius' texels. Bound the
// sweeps by the wet footprint plus the band to leave dry water fast.
function contactBand(coverage,rg,n,radius,start,end){
  const axial=Math.round(255/radius),diagonal=Math.round(255*Math.SQRT2/radius);
  const stride=2*n;
  rg.fill(0);
  for(let z=1;z<n-1;z++){
    for(let x=start[z],i=n*z+x,j=i*2+1;x<=end[z];x++,i++,j+=2){
      const cover=coverage[i];
      rg[j-1]=cover;
      if(cover===255){rg[j]=255;continue}
      const seed=cover?255-Math.round((255-cover)*axial/255):0;
      rg[j]=Math.max(seed,rg[j-2]-axial,rg[j-stride]-axial,
        rg[j-stride-2]-diagonal,rg[j-stride+2]-diagonal);
    }
  }
  for(let z=n-2;z>=1;z--){
    for(let x=end[z],j=2*(n*z+x)+1;x>=start[z];x--,j-=2){
      if(rg[j]===255)continue;
      rg[j]=Math.max(rg[j],rg[j+2]-axial,rg[j+stride]-axial,
        rg[j+stride-2]-diagonal,rg[j+stride+2]-diagonal);
    }
  }
}
