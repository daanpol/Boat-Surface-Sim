// Fixed world coordinates in a repeating 512 m patch. The long axes and
// beach outlines are intentionally different. The central channel leads
// due north from the starting point to the landing beach.
export const islands=[
  {x:-66,z:-65,rx:25,rz:19,seed:4},
  {x:4,z:-116,rx:33,rz:23,seed:7},
  {x:-95,z:8,rx:21,rz:14,seed:14},
  {x:94,z:-43,rx:14,rz:16,seed:55},
  {x:82,z:111,rx:34,rz:24,seed:19},
  {x:-116,z:158,rx:41,rz:26,seed:8},
  {x:179,z:-163,rx:31,rz:41,seed:39}
];

// At least 4 cm accuracy around the beach. Far down the shelf we can
// spend fewer bits since the original sand field usually lies above it.
export const decodeIsland=b=>b<80 ? b*.25-24 : (b-80)/16-4;
export function paintIslands(rgba,size){
  for(const {x,z,rx,rz,seed} of islands){
    const R=Math.ceil(Math.max(rx,rz)*1.3+81);
    for(let j=-R;j<=R;j++)for(let i=-R;i<=R;i++){
      const u=i/rx,v=j/rz,a=Math.atan2(v,u),r=Math.hypot(u,v);
      const bend=.117*Math.sin(3*a+seed)+.066*Math.cos(5*a+2*seed)+.042*Math.sin(8*a-seed);
      const width=(1-r+Math.min(1,r*2)*bend)*Math.min(rx,rz);
      const ripples=.16*Math.sin(.53*i+.16*j)+.10*Math.sin(.77*j-.2*i+seed);
      let h;
      if(width<0)h=.154*width-.22*Math.max(0,-width-8);
      else {
        const hill=.275+.046*Math.cos(.26*j+seed)+.028*Math.cos(.43*i-.28*j);
        h=.149*width+(hill-.149)*Math.max(0,width-5);
      }
      h+=ripples*Math.min(1,Math.abs(width)*.1);
      const k=4*(((x+i)&(size-1))+size*((z+j)&(size-1)))+3;
      rgba[k]=Math.max(rgba[k],Math.round(h< -4 ? (h+24)*4 : (h+4)*16+80));
    }
  }
}
