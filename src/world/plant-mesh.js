// Turns the compact plants of assets/plants into triangles. Pure functions on
// typed arrays, so the kit can be checked in Node without a graphics card.
//
// A plant is stored as elements (see tools/blender/plants/build.py): tubes for
// wood, leaf cards for three levels of detail, and palm fronds. One vertex is
//   position  3 floats, metres from the foot
//   normal    4 bytes, xyz bent out of the crown, w = how dry the leaf is
//   uv        2 shorts, atlas position for leaves, repeats / 32 for bark
//   move      4 bytes, sway of the branch, its phase, flutter, tone (bark layer for wood)
//   open      4 bytes, light that reaches this spot: constant and direction

const {sin,cos,PI,hypot,min,max,round,floor}=Math;
const clamp=(x,a,b)=>x<a?a:x>b?b:x;

// ---------------------------------------------------------------- reading

// Columns of n values each. Everything is little endian and starts on an even byte.
class Reader{
  constructor(bytes,at){this.view=new DataView(bytes.buffer,bytes.byteOffset);this.at=at}
  take(n,type,parts=1,scale=1){
    const total=n*parts,out=new Float32Array(total),{view,at}=this,wide=type.endsWith('16');
    for(let i=0;i<total;i++)
      out[i]=scale*(type==='u8'?view.getUint8(at+i):type==='i8'?view.getInt8(at+i):type==='i16'?view.getInt16(at+2*i,true):view.getUint16(at+2*i,true));
    this.at+=wide?2*total:total;
    if(this.at&1)this.at++;
    return out;
  }
  open(n){return {c:this.take(n,'u8',1,1/255),d:this.take(n,'i8',3,1/100)}}
}

export function readPlant(bytes,entry){
  const r=new Reader(bytes,entry.offset),{unit,tubes:n,points:p,fronds:f}=entry;
  const plant={entry,tubes:[],cards:[],fronds:null};
  if(n){
    const count=r.take(n,'u8'),bark=r.take(n,'u8'),kind=r.take(n,'u8'),phase=r.take(n,'u8',1,1/255),lobes=r.take(n,'u8'),flute=r.take(n,'u8',1,1/255);
    plant.points={n:p,xyz:r.take(p,'i16',3,unit),radius:r.take(p,'u16',1,1e-4),sway:r.take(p,'u8',1,1/255),open:r.open(p)};
    for(let i=0,a=0;i<n;a+=count[i++])
      plant.tubes.push({from:a,count:count[i],bark:bark[i],level:kind[i]&3,last:kind[i]>>2,phase:phase[i],lobes:lobes[i],flute:flute[i]});
  }
  for(const m of entry.cards){
    plant.cards.push(m?{n:m,xyz:r.take(m,'i16',3,unit),q:r.take(m,'i8',4,1/127),out:r.take(m,'i8',2,1/127),size:r.take(m,'u16',1,.001),
      tile:r.take(m,'u8'),sway:r.take(m,'u8',1,1/255),phase:r.take(m,'u8',1,1/255),tone:r.take(m,'i8',1,1/40),bent:r.take(m,'u8',1,1/255),open:r.open(m)}:null);
  }
  if(f)plant.fronds={n:f,xyz:r.take(f,'i16',3,unit),d:r.take(f,'i8',3,1/127),length:r.take(f,'u16',1,.001),droop:r.take(f,'u8',1,.01),
    phase:r.take(f,'u8',1,1/255),age:r.take(f,'u8',1,1/255),width:r.take(f,'u8',1,.01),kind:r.take(f,'u8'),roll:r.take(f,'i8',1,1/40),open:r.open(f)};
  return plant;
}

// ---------------------------------------------------------------- writing

// Growing vertex and index store shared by every plant of the kit.
export class Sink{
  constructor(vertices=1<<16,indices=1<<18){
    this.vertices=this.indices=0;
    this.position=new Float32Array(3*vertices);this.normal=new Int8Array(4*vertices);this.uv=new Uint16Array(2*vertices);
    this.move=new Uint8Array(4*vertices);this.open=new Int8Array(4*vertices);this.index=new Uint32Array(indices);
  }
  room(v,i){
    const n=this.vertices+v,m=this.indices+i;
    for(const [key,need] of [['position',3*n],['normal',4*n],['uv',2*n],['move',4*n],['open',4*n],['index',m]]){
      const old=this[key];
      if(old.length>=need)continue;
      this[key]=new old.constructor(max(need,2*old.length));
      this[key].set(old);
    }
  }
  vertex(x,y,z,nx,ny,nz,dry,u,v,sway,phase,flutter,tone,c,ox,oy,oz){
    const i=this.vertices++,j=4*i,l=127/(hypot(nx,ny,nz)||1),{position:p,normal:n,uv,move:m,open:o}=this;
    p[3*i]=x;p[3*i+1]=y;p[3*i+2]=z;
    n[j]=nx*l;n[j+1]=ny*l;n[j+2]=nz*l;n[j+3]=dry*127;
    uv[2*i]=clamp(u,0,1)*65535+.5;uv[2*i+1]=clamp(v,0,1)*65535+.5;
    m[j]=clamp(sway,0,1)*255;m[j+1]=phase*255;m[j+2]=clamp(flutter,0,1)*255;m[j+3]=clamp(tone,0,1)*255;
    o[j]=clamp(c,0,1)*127;o[j+1]=clamp(ox,-1.27,1.27)*100;o[j+2]=clamp(oy,-1.27,1.27)*100;o[j+3]=clamp(oz,-1.27,1.27)*100;
    return i;
  }
  tri(a,b,c){const {index}=this;index[this.indices++]=a;index[this.indices++]=b;index[this.indices++]=c}
  quad(a,b,c,d){this.tri(a,b,c);this.tri(a,c,d)}
  trim(){
    const n=this.vertices;
    return {vertices:n,indices:this.indices,position:this.position.slice(0,3*n),normal:this.normal.slice(0,4*n),uv:this.uv.slice(0,2*n),
      move:this.move.slice(0,4*n),open:this.open.slice(0,4*n),index:this.index.slice(0,this.indices)};
  }
}

// Every n-th ring and the number of sides by thickness, for the three levels.
const RULES=[{stride:1,sides:[12,6,4,3]},{stride:2,sides:[7,4,3,3]},{stride:3,sides:[5,3,3,3]}];

// ---------------------------------------------------------------- wood

function tube(sink,plant,t,level,barks){
  const {n:N,xyz,radius,sway,open}=plant.points,rule=RULES[level],keep=[],end=t.from+t.count-1;
  for(let i=t.from;i<end;i+=rule.stride)keep.push(i);
  keep.push(end);
  const thick=max(radius[keep[0]],radius[keep[1]]),fluted=t.lobes>0&&t.flute>.15;
  const sides=fluted?t.lobes*[3,2,1][level]:rule.sides[thick>.16?0:thick>.07?1:thick>.03?2:3];
  const inside=t.level===3?-1:1;                         // a hollow end is seen from within
  const {size}=barks[t.bark],around=max(1,round(2*PI*thick*.85/size[0]))/32,ph=1.7*t.phase*6;
  sink.room(keep.length*(sides+1),keep.length*sides*6);
  let bx=0,by=0,bz=0,way=0;
  keep.forEach((i,k)=>{
    const a=keep[max(0,k-1)],b=keep[min(keep.length-1,k+1)];
    let dx=xyz[i===b?a:b],dy,dz;
    dx=xyz[b]-xyz[a];dy=xyz[b+N]-xyz[a+N];dz=xyz[b+2*N]-xyz[a+2*N];
    const l=hypot(dx,dy,dz)||1;dx/=l;dy/=l;dz/=l;
    if(!k){                                              // any direction across the stem
      if(Math.abs(dy)<.9){bx=dz;by=0;bz=-dx}else{bx=1;by=0;bz=0}
    }
    // Carry the frame along the stem without twist.
    const s=bx*dx+by*dy+bz*dz;bx-=s*dx;by-=s*dy;bz-=s*dz;
    const m=hypot(bx,by,bz)||1;bx/=m;by/=m;bz/=m;
    const cx=dy*bz-dz*by,cy=dz*bx-dx*bz,cz=dx*by-dy*bx;
    const x=xyz[i],y=xyz[i+N],z=xyz[i+2*N],r=radius[i];
    if(k)way+=hypot(x-xyz[a],y-xyz[a+N],z-xyz[a+2*N]);
    const slope=k?(radius[a]-r)/max(.02,l):0;
    const deep=fluted?t.flute*Math.exp(-max(0,y)/(3.2*t.flute+.5)):t.flute;
    for(let j=0;j<=sides;j++){
      const w=2*PI*j/sides,c=cos(w),e=sin(w);
      const wave=t.lobes?cos(t.lobes*w+ph)*deep:deep?sin(3*w+y*2)*deep:0,turn=t.lobes?t.lobes*sin(t.lobes*w+ph)*deep:0;
      const R=r*(1+wave),ux=bx*c+cx*e,uy=by*c+cy*e,uz=bz*c+cz*e,vx=cx*c-bx*e,vy=cy*c-by*e,vz=cz*c-bz*e;
      const v=sink.vertex(x+ux*R,y+uy*R,z+uz*R,inside*(ux+vx*turn+dx*slope),inside*(uy+vy*turn+dy*slope),inside*(uz+vz*turn+dz*slope),0,
        around*j/sides,way/size[1]/32,sway[i],t.phase,0,(t.bark+.5)/255,open.c[i],open.d[i],open.d[i+N],open.d[i+2*N]);
      if(k&&j){const o=v-sides-1;inside>0?sink.quad(o-1,o,v,v-1):sink.quad(o,o-1,v-1,v)}
    }
  });
}

// ---------------------------------------------------------------- leaf cards

function basis(q,i,n){
  const x=q[i],y=q[i+n],z=q[i+2*n],w=q[i+3*n],k=2/(x*x+y*y+z*z+w*w);
  return [1-k*(y*y+z*z),k*(x*y+w*z),k*(x*z-w*y), k*(x*y-w*z),1-k*(x*x+z*z),k*(y*z+w*x), k*(x*z+w*y),k*(y*z-w*x),1-k*(x*x+y*y)];
}
export function octahedral(x,z){
  const y=1-Math.abs(x)-Math.abs(z);
  if(y<0){const a=x;x=(1-Math.abs(z))*(x<0?-1:1);z=(1-Math.abs(a))*(z<0?-1:1)}
  const l=hypot(x,y,z)||1;return [x/l,y/l,z/l];
}

function cards(sink,plant,level,atlas){
  const c=plant.cards[level]??plant.cards[1];
  if(!c||(level===0&&!plant.cards[0]&&!c))return;
  const {n}=c;
  sink.room(n*5,n*12);
  for(let i=0;i<n;i++){
    const t=atlas.tiles[c.tile[i]],h=c.size[i],w=h*t.w/t.h,m=basis(c.q,i,n),o=octahedral(c.out[i],c.out[i+n]),b=c.bent[i];
    const light=[c.open.c[i],c.open.d[i],c.open.d[i+n],c.open.d[i+2*n]];
    // u, v from -1 to 1 across the card, lift out of its plane. The normal opens
    // towards the rim, so that a card shades like a rounded bough.
    const put=(u,v,lift,flutter)=>{
      const x=u*w/2,y=v*h/2,z=lift*h,X=m[0]*x+m[3]*y+m[6]*z,Y=m[1]*x+m[4]*y+m[7]*z,Z=m[2]*x+m[5]*y+m[8]*z,k=.30/h;
      return sink.vertex(c.xyz[i]+X,c.xyz[i+n]+Y,c.xyz[i+2*n]+Z,m[6]*(1-b)+o[0]*b+k*X,m[7]*(1-b)+o[1]*b+k*Y,m[8]*(1-b)+o[2]*b+k*Z,0,
        t.u0+(t.u1-t.u0)*(u+1)/2,t.v0+(t.v1-t.v0)*(v+1)/2,c.sway[i],c.phase[i],flutter,.5+.18*c.tone[i],...light);
    };
    if(level)sink.quad(put(-1,-1,0,.2),put(1,-1,0,.2),put(1,1,0,1),put(-1,1,0,1));
    else{
      // Close by a card is domed: the middle stands out, the corners fall back.
      const a=put(-1,-1,-.10,.2),b1=put(1,-1,-.10,.2),c1=put(1,1,-.12,1),d=put(-1,1,-.12,1),k=put(0,0,.09,.5);
      sink.tri(a,b1,k);sink.tri(b1,c1,k);sink.tri(c1,d,k);sink.tri(d,a,k);
    }
  }
}

// ---------------------------------------------------------------- palm fronds

const PATH=12;
const noise=x=>{const s=sin(x*127.1+11.7)*43758.5453;return s-floor(s)};

// Centre line of a frond that bends under its own weight: position, forward d,
// level across s and up u, turned by the roll of the leaf.
function frondPath(f,i){
  const n=f.n,step=f.length[i]/PATH,pts=[];
  let x=f.xyz[i],y=f.xyz[i+n],z=f.xyz[i+2*n],dx=f.d[i],dy=f.d[i+n],dz=f.d[i+2*n];
  const h=hypot(dx,dz),sx=h>.05?-dz/h:1,sz=h>.05?dx/h:0;
  for(let k=0;k<=PATH;k++){
    const t=k/PATH,l=hypot(dx,dy,dz);dx/=l;dy/=l;dz/=l;
    let ux=sz*-dy,uy=sz*dx-sx*dz,uz=sx*dy;                // across x forward
    if(uy<0){ux=-ux;uy=-uy;uz=-uz}
    const m=hypot(ux,uy,uz)||1;ux/=m;uy/=m;uz/=m;
    const r=f.roll[i]*(1-.4*t),c=cos(r),s=sin(r);
    pts.push([x,y,z,dx,dy,dz,sx*c+ux*s,uy*s,sz*c+uz*s,ux*c-sx*s,uy*c,uz*c-sz*s]);
    x+=dx*step;y+=dy*step;z+=dz*step;
    dy-=f.droop[i]*(.35+1.3*t)/PATH*1.35;
  }
  return t=>{
    const q=clamp(t,0,.9999)*PATH,j=floor(q),g=q-j,a=pts[j],b=pts[j+1];
    return a.map((v,k)=>v+(b[k]-v)*g);
  };
}

function frondInk(sink,f,i,sway,tone){
  const n=f.n,light=[f.open.c[i],f.open.d[i],f.open.d[i+n],f.open.d[i+2*n]],ph=f.phase[i],age=f.age[i];
  // Point p of the path, then a across, b up and c forward. na, nb, nc: the normal in the same frame.
  return (p,a,b,c,na,nb,nc,u,v,flutter,more=0)=>sink.vertex(
    p[0]+p[6]*a+p[9]*b+p[3]*c,p[1]+p[7]*a+p[10]*b+p[4]*c,p[2]+p[8]*a+p[11]*b+p[5]*c,
    p[6]*na+p[9]*nb+p[3]*nc,p[7]*na+p[10]*nb+p[4]*nc+.15,p[8]*na+p[11]*nb+p[5]*nc,age,u,v,sway+more,ph,flutter,tone,...light);
}

const leafletLength=t=>(.30+.70*sin(PI*min(1,.12+.80*t))**.7)*(t<.8?1:1-(t-.8)*1.9);

function feather(sink,f,i,level,atlas){
  const at=frondPath(f,i),L=f.length[i],wide=f.width[i],age=f.age[i],ph=f.phase[i];
  const put=frondInk(sink,f,i,.45,.5+.24*(noise(ph*91)-.5)),reach=.225*L*wide;
  if(level===0){
    // Single leaflets. The blade strips of the atlas have no holes to test.
    const tile=atlas.tiles[atlas.blades],w=(tile.u1-tile.u0)/8,m=44,tall=tile.v1-tile.v0;
    sink.room(m*2*5+2*(PATH+1),m*2*9+PATH*6);
    for(let k=0;k<m;k++)for(const side of [-1,1]){
      const id=i*97+k*2+(side>0),t=.055+.94*(k+.35*noise(id))/m,p=at(t),l=reach*leafletLength(t)*(.93+.12*noise(id+5));
      const sweep=(62-34*t+9*(noise(id+9)-.5))*PI/180,ahead=cos(sweep),out=sin(sweep)*side,half=.039*(1-.35*t)*wide;
      const lift=.34-.25*t+.22*(noise(id+3)-.5),na=.25*(noise(id+11)-.5),nc=.25*(noise(id+13)-.5);
      const strip=age>.5?7:age>.1&&noise(id+1)<.5?5:noise(id+7)<.05?4:floor(noise(id+2)*4),u0=tile.u0+w*(strip+.1),u1=u0+w*.8,v=q=>tile.v0+tall*(.04+.92*q);
      // The leaflet leaves the midrib upwards and hangs at its end. Its width lies along the midrib.
      const pair=(q,up,k)=>[put(p,out*l*q,up*l+half*.35*k,ahead*l*q-half*k*sin(sweep),na+side*.2*q,.9,nc,u0,v(q),q,.4*t),
        put(p,out*l*q,up*l-half*.35*k,ahead*l*q+half*k*sin(sweep),na+side*.2*q,.9,nc,u1,v(q),q,.4*t)];
      const [a,b]=pair(0,0,.75),[c,d]=pair(.46,lift*.30,1),e=put(p,out*l*.88,(lift*.2-.46-.12*noise(id+17))*l,ahead*l,na+side*.45,.8,nc,(u0+u1)/2,v(1),1,.4*t);
      if(side>0){sink.quad(a,b,d,c);sink.tri(c,d,e)}else{sink.quad(b,a,c,d);sink.tri(d,c,e)}
    }
    const u=tile.u0+w*(age>.5?5.5:3.5);
    for(let k=0;k<=PATH;k++){
      const p=at(k/PATH),r=.0049*L*(1-.85*k/PATH);
      put(p,-r,.006,0,0,1,0,u,tile.v0+tall*.1,0,.4*k/PATH);
      const v=put(p,r,.006,0,0,1,0,u,tile.v0+tall*.5,0,.4*k/PATH);
      if(k)sink.quad(v-3,v-2,v,v-1);
    }
    return;
  }
  // Two wings with the leaflets as a picture, folded like a roof.
  const tile=atlas.tiles[atlas.frond],seg=level===1?7:4,cross=level===1?2:1;
  sink.room(2*(seg+1)*(cross+1),2*seg*cross*6);
  // Across a wing: the leaflets rise a little from the midrib and then hang.
  const shape=level===1?[[0,0],[.50,.09],[.82,-.40]]:[[0,0],[.86,-.26]];
  for(const side of [-1,1])for(let k=0;k<=seg;k++){
    const t=k/seg,p=at(t);
    shape.forEach(([away,up],c)=>{
      const q=c/cross,v=put(p,side*reach*away,up*reach*(1-.25*t),0,side*(.15+.65*q),1,0,
        tile.u0+(tile.u1-tile.u0)*(.012+.976*t),tile.v0+(tile.v1-tile.v0)*(.025+.955*q),q,.4*t);
      if(k&&c){const o=v-cross-1;side>0?sink.quad(o-1,v-1,v,o):sink.quad(o,v,v-1,o-1)}
    });
  }
}

function fan(sink,f,i,level,atlas){
  const at=frondPath(f,i),L=f.length[i],age=f.age[i],stalk=.52,size=.66*L*f.width[i];
  const put=frondInk(sink,f,i,.35,.5+.24*(noise(f.phase[i]*77)-.5)),grid=[5,4,2][level];
  sink.room((grid+1)**2+8,grid*grid*6+18);
  if(level<2){
    // The leaf stalk, a flat strap is enough.
    const t=atlas.tiles[atlas.blades],u=t.u0+(t.u1-t.u0)*(age>.5?5.5:3.5)/8;
    for(let k=0;k<4;k++){
      const p=at(k/3*stalk),r=.024*(1-.4*k/3),v=t.v0+(t.v1-t.v0)*(.2+.1*k);
      put(p,-r,0,0,0,1,0,u,v,0);
      const e=put(p,r,0,0,0,1,0,u,v,0);
      if(k)sink.quad(e-3,e-2,e,e-1);
    }
  }
  const t=atlas.tiles[atlas.fan];
  for(let r=0;r<=grid;r++){
    const v=r/grid,p=at(clamp(stalk+(v-.2)*size/L*.9,0,1));
    for(let c=0;c<=grid;c++){
      const x=2*c/grid-1,out=Math.abs(x);
      // The halves fold down from the midrib and the rim hangs.
      const e=put(p,x*size/2*(1-.10*out),-size*(.20*out**1.6+.26*max(0,v-.55)*out+.10*max(0,.35-v)),0,x*.75,1,0,
        t.u0+(t.u1-t.u0)*(x+1)/2,t.v0+(t.v1-t.v0)*v,.3+.7*max(out,v),.5*v);
      if(r&&c){const o=e-grid-1;sink.quad(o-1,o,e,e-1)}
    }
  }
}

// ---------------------------------------------------------------- whole plants

// Atlas rectangles, v0 at the foot of the card. The image keeps its first row at
// v = 0, so v runs down. One texel stays unused at every edge.
export function atlasOf(head,layout){
  const tiles=Object.keys(head.tiles).map(name=>{
    const {cell:[x,y,w,h]}=layout.tiles[name],W=layout.columns,H=layout.rows,e=1/layout.cell;
    return {name,w,h,u0:(x+e)/W,u1:(x+w-e)/W,v0:(y+h-e)/H,v1:(y+e)/H};
  });
  const at=name=>tiles.findIndex(t=>t.name===name);
  return {tiles,blades:at('blades'),frond:at('coco_side'),fan:at('fan_leaf')};
}

// Does this plant have a richer model for the first metres?
export const hasNear=plant=>!!plant.cards[0]||!!plant.fronds;

// One plant at one level. Leaves and wood go to different stores because they
// are drawn with different programs. Returns their index ranges.
export function expand(plant,level,leaf,bark,atlas,barks){
  const a=leaf.indices,b=bark.indices,f=plant.fronds;
  cards(leaf,plant,level,atlas);
  for(let i=0;f&&i<f.n;i++){
    // The far level drops some leaves in the thick of the head.
    if(level===2&&i%3===1&&f.age[i]<.1)continue;
    (f.kind[i]?fan:feather)(leaf,f,i,level,atlas);
  }
  for(const t of plant.tubes)if(t.last>=level)tube(bark,plant,t,level,barks);
  return {leaf:[a,leaf.indices-a],bark:[b,bark.indices-b]};
}
