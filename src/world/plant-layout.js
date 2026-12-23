// Where the plants stand and which of them have to be drawn. Pure functions on
// typed arrays, tested in Node.

const {floor,hypot,min,max,log,exp,atan2,PI,abs}=Math;
const clamp=(x,a,b)=>x<a?a:x>b?b:x;
const mixBits=n=>{n=Math.imul(n^n>>>15,0x2c1b3c6d);n=Math.imul(n^n>>>12,0x297a2d39);return (n^n>>>15)>>>0};

export const LEVELS=3,BLOCK=128,CELL=32,MIRROR=28;

// Where one level hands over to the next for a plant of height h, in metres at
// the normal lens. The shader has the same three numbers (reach in plant-shaders.js).
export const reach=h=>[40,12+7.5*h,35+14*h+70*exp(-.9*h)];
const BAND=.88;                              // a hand-over takes the last 12 percent

// Pick a variant of about the right height for every plant of the list. For a
// fallen log the height of the list means its length (size of the variant).
export function chooseVariants(kit,{species,data,kind}){
  const n=kind.length,infos=species.map(name=>kit.species.get(name)??null);
  const p={count:n};
  for(const key of ['x','y','z','scale','yaw','tint','height','crown','base'])p[key]=new Float32Array(n);
  p.variant=new Uint16Array(n);
  for(let i=0;i<n;i++){
    const info=infos[kind[i]],o=6*i;
    if(!info)throw Error('Plant '+species[kind[i]]+' is not in the loaded kit');
    const want=max(.05,data[o+3]),off=v=>abs(log(want/v.size)),best=min(...info.variants.map(off));
    const fit=info.variants.filter(v=>off(v)<best+.22),v=fit[mixBits(i)%fit.length],scale=clamp(want/v.size,.5,1.7);
    p.x[i]=data[o];p.y[i]=info.wet?max(0,data[o+1]):data[o+1];p.z[i]=data[o+2];
    p.scale[i]=scale;p.yaw[i]=((data[o+4]%(2*PI))+2*PI)%(2*PI);p.tint[i]=clamp(data[o+5],0,1);
    p.height[i]=scale*v.height;p.crown[i]=scale*v.crown;p.base[i]=scale*v.base;p.variant[i]=v.id;
  }
  return p;
}

// How the neighbours close in on a plant: the share of light from the side as
// a constant and a direction, and how high they stand. A tree in the middle of
// a wood gets light only at its top, one at the shore also from the water.
const SECTORS=8,range=15;
export function surroundings(p){
  const {count:n,x,y,z,height,crown,base}=p;
  p.stand=new Float32Array(n);p.canopy=new Float32Array(n);
  // Hashed squares of the search radius. A clash only costs a distance test.
  const mask=(1<<max(10,min(20,Math.ceil(Math.log2(n+1)))))-1,head=new Int32Array(mask+1).fill(-1),next=new Int32Array(n);
  const square=(a,b)=>(Math.imul(a,73856093)^Math.imul(b,19349663))&mask;
  for(let i=0;i<n;i++){
    if(height[i]<1.4)continue;                // grass hides nobody
    const k=square(floor(x[i]/range),floor(z[i]/range));
    next[i]=head[k];head[k]=i;
  }
  const depth=new Float32Array(SECTORS),wide=2*PI/SECTORS;
  for(let i=0;i<n;i++){
    depth.fill(0);
    const a=floor(x[i]/range),b=floor(z[i]/range);
    let tops=0,weight=0;
    for(let v=b-1;v<=b+1;v++)for(let u=a-1;u<=a+1;u++)for(let j=head[square(u,v)];j>=0;j=next[j]){
      const dx=x[j]-x[i],dz=z[j]-z[i],q=dx*dx+dz*dz;
      if(q>range*range||j===i||floor(x[j]/range)!==u||floor(z[j]/range)!==v)continue;
      const d=Math.sqrt(q);
      // A neighbour hides what stands beside its crown. Under a high crown, like
      // that of a palm, the light still comes in from the side.
      const over=y[j]+base[j]-y[i]-.6*height[i];
      const above=clamp((y[j]+height[j]-y[i]-.3*height[i])/(.6*height[i]+.5),0,1)*(over>0?max(.12,1-over*.45):1);
      if(!above)continue;
      const half=min(1.3,atan2(.75*crown[j],max(.3,d))),at=atan2(dz,dx),fade=1-(d/range)**2;
      const from=(at-half)/wide,to=(at+half)/wide;
      for(let s=floor(from);s<to;s++)depth[((s%SECTORS)+SECTORS)%SECTORS]+=1.5*above*fade*(min(to,s+1)-max(from,s));
      const w=half*fade*above;
      tops+=w*(y[j]+height[j]-y[i]);weight+=w;
    }
    let c=0,sx=0,sz=0;
    for(let s=0;s<SECTORS;s++){
      const open=exp(-depth[s]),at=(s+.5)*wide;
      c+=open/SECTORS;sx+=2*open*Math.cos(at)/SECTORS;sz+=2*open*Math.sin(at)/SECTORS;
    }
    const byte=v=>floor(clamp(v*127.5+127.5,0,255));
    p.stand[i]=floor(clamp(c,0,1)*255)+256*byte(sx)+65536*byte(sz);
    p.canopy[i]=weight?tops/weight*min(1,weight/1.2):0;
  }
  return p;
}

const spread=v=>{v&=0xffff;v=(v|v<<8)&0x00ff00ff;v=(v|v<<4)&0x0f0f0f0f;v=(v|v<<2)&0x33333333;return (v|v<<1)&0x55555555};

// Sort into blocks of 128 m and cells of 32 m, inside a cell by variant. Blocks
// follow a curve that keeps neighbours together, so that far woods need few
// draw ranges.
export function arrange(p){
  const {count:n,x,z}=p,keys=new Float64Array(n);
  let x0=Infinity,z0=Infinity;
  for(let i=0;i<n;i++){x0=min(x0,x[i]);z0=min(z0,z[i])}
  x0=floor(x0/BLOCK)*BLOCK;z0=floor(z0/BLOCK)*BLOCK;
  for(let i=0;i<n;i++){
    const u=floor((x[i]-x0)/CELL),v=floor((z[i]-z0)/CELL);
    if(u>1023||v>1023)throw Error('A coast with plants can be 32 km wide at most');
    // Cells in Morton order, the upper bits are the block. Then variant, then place in the list.
    keys[i]=((spread(u)|spread(v)<<1)*256+p.variant[i])*2**22+i;
  }
  keys.sort();
  const f=new Field(n),{packed}=f;
  const at=k=>keys[k]%2**22;
  for(let k=0,o=0;k<n;k++,o+=8){
    const i=at(k);
    packed[o]=x[i];packed[o+1]=p.y[i];packed[o+2]=z[i];packed[o+3]=p.scale[i];
    packed[o+4]=p.variant[i]*8+p.yaw[i];packed[o+5]=p.tint[i];packed[o+6]=p.stand[i];packed[o+7]=p.canopy[i];
    f.height[k]=p.height[i];
  }
  let block=null,cell=null,run=null;
  for(let k=0;k<n;k++){
    const i=at(k),id=floor(keys[k]/2**30),b=id>>4,v=p.variant[i],h=p.height[i],y=p.y[i];
    if(!block||block.id!==b)f.blocks.push(block={id:b,first:k,count:0,cells:[],box:[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity],low:Infinity,high:0});
    if(!cell||cell.id!==id)block.cells.push(cell={id,first:k,count:0,runs:[],box:[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity]});
    if(!run||run.cell!==cell||run.variant!==v)cell.runs.push(run={cell,variant:v,first:k,count:0,low:Infinity,high:0});
    const r=p.crown[i];
    for(const g of [block,cell]){
      g.count++;
      const {box}=g;
      box[0]=min(box[0],x[i]-r);box[1]=min(box[1],y);box[2]=min(box[2],z[i]-r);
      box[3]=max(box[3],x[i]+r);box[4]=max(box[4],y+h);box[5]=max(box[5],z[i]+r);
    }
    run.count++;
    for(const g of [run,block]){g.low=min(g.low,h);g.high=max(g.high,h)}
  }
  f.finish();
  return f;
}

const ball=box=>({x:(box[0]+box[3])/2,y:(box[1]+box[4])/2,z:(box[2]+box[5])/2,r:hypot(box[3]-box[0],box[4]-box[1],box[5]-box[2])/2});

export class Field{
  constructor(n){
    this.count=n;
    this.packed=new Float32Array(8*n);this.height=new Float32Array(n);
    this.blocks=[];
    this.runs=[];
  }
  finish(){
    let variants=0;
    for(const b of this.blocks){
      Object.assign(b,ball(b.box));
      for(const c of b.cells){
        Object.assign(c,ball(c.box));
        for(const r of c.runs){r.index=this.runs.length;this.runs.push(r);variants=max(variants,r.variant+1)}
      }
    }
    this.buckets=variants*LEVELS;
    // Chains of runs per bucket (variant and level), rebuilt every frame in place.
    this.head=new Int32Array(this.buckets+1);
    const links=this.runs.length*LEVELS;
    this.next=new Int32Array(links);this.test=new Uint8Array(links);
    // The same for the models close to the camera in the mirror, one level only.
    this.closeHead=new Int32Array(variants+1);this.closeNext=new Int32Array(this.runs.length);
    const spans=()=>({first:new Int32Array(this.blocks.length+1),count:new Int32Array(this.blocks.length+1),n:0});
    this.far=spans();this.mirror=spans();this.shade=spans();
  }

  // Shift the whole field, for scenes that are placed next to something.
  move(dx,dz){
    for(let i=0;i<this.count;i++){this.packed[8*i]+=dx;this.packed[8*i+2]+=dz}
    for(const b of this.blocks)for(const g of [b,...b.cells]){g.x+=dx;g.z+=dz}
  }

  // near(variant) tells whether a variant has a model for the first metres.
  // seen(x,y,z,r) and seenMirrored(...) test a sphere against the two views.
  select(eye,zoom,near,seen,seenMirrored,shadeRange=1150){
    const {head,next,test,closeHead,closeNext,far,mirror,shade}=this,near2=MIRROR/zoom;
    head.fill(-1);closeHead.fill(-1);
    far.n=mirror.n=shade.n=0;
    const join=(list,b)=>{
      const k=list.n-1;
      if(k>=0&&list.first[k]+list.count[k]===b.first)list.count[k]+=b.count;
      else{list.first[list.n]=b.first;list.count[list.n++]=b.count}
    };
    for(const b of this.blocks){
      const d=hypot(b.x-eye.x,b.y-eye.y,b.z-eye.z),inner=max(0,d-b.r)*zoom,outer=(d+b.r)*zoom,level=hypot(b.x-eye.x,b.z-eye.z)-b.r;
      if(level<shadeRange)join(shade,b);
      if(level<near2)for(const c of b.cells){
        if(hypot(c.x-eye.x,c.z-eye.z)-c.r<near2)for(const r of c.runs){closeNext[r.index]=closeHead[r.variant];closeHead[r.variant]=r.index}
      }
      if(outer>MIRROR&&seenMirrored(b.x,b.y,b.z,b.r))join(mirror,b);
      if(!seen(b.x,b.y,b.z,b.r))continue;
      if(outer>BAND*reach(b.low)[2])join(far,b);
      if(inner>=reach(b.high)[2])continue;
      for(const c of b.cells){
        const e=hypot(c.x-eye.x,c.y-eye.y,c.z-eye.z),lo=max(0,e-c.r)*zoom,hi=(e+c.r)*zoom;
        if(!seen(c.x,c.y,c.z,c.r))continue;
        for(const r of c.runs){
          const a=reach(r.low),z=reach(r.high),model=near(r.variant);
          for(let level=model?0:1;level<LEVELS;level++){
            // Visible from the start of the level below to the end of this one.
            const start=level===0||(level===1&&!model)?0:BAND*a[level-1],end=z[level];
            if(hi<start||lo>end)continue;
            const k=r.index*LEVELS+level,bucket=r.variant*LEVELS+level;
            next[k]=head[bucket];head[bucket]=k;
            test[k]=lo<(start?BAND*z[level-1]:0)||hi>a[level]?1:0;
          }
        }
      }
    }
  }

  // Plants of one variant within reach of the models in the mirror.
  close(variant,ids,used,eye,zoom){
    const {packed}=this;
    for(let k=this.closeHead[variant];k>=0;k=this.closeNext[k]){
      const r=this.runs[k];
      for(let i=r.first;i<r.first+r.count&&used<ids.length;i++)
        if(zoom*hypot(packed[8*i]-eye.x,packed[8*i+1]-eye.y,packed[8*i+2]-eye.z)<MIRROR)ids[used++]=i;
    }
    return used;
  }

  // Write the plants of one bucket behind `used`. Returns the new end.
  fill(bucket,ids,used,eye,zoom,model){
    const {packed,height}=this,level=bucket%LEVELS,first=level===0||(level===1&&!model);
    for(let k=this.head[bucket];k>=0;k=this.next[k]){
      const r=this.runs[(k-level)/LEVELS],end=r.first+r.count;
      if(!this.test[k]){for(let i=r.first;i<end&&used<ids.length;i++)ids[used++]=i;continue}
      for(let i=r.first;i<end&&used<ids.length;i++){
        const o=8*i,d=zoom*hypot(packed[o]-eye.x,packed[o+1]-eye.y,packed[o+2]-eye.z),h=height[i];
        const r=reach(h),from=first?0:BAND*r[level-1],to=r[level];
        if(d>=from&&d<=to)ids[used++]=i;
      }
    }
    return used;
  }
}
