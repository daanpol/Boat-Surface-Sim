import * as T from 'three';

const {cos,sin,PI}=Math,turn=2*PI;
const {clamp,lerp}=T.MathUtils;
function stream(seed){
  let x=seed>>>0;
  return ()=>((x=Math.imul(x,1664525)+1013904223>>>0)/4294967296);
}

// Four original cutouts share one atlas: two ranks of coconut pinnae,
// a spray of small glossy leaves, and a larger, ribbed understory leaf.
const W=512,H=256;
let leaves;
function foliageAtlas(){
  if(leaves)return leaves;
  const bytes=new Uint8ClampedArray(W*H*4*4),rand=stream(97122);
  let row=0;
  function blade(x,y,u,v,r,bend,tone,power){
    const len=Math.hypot(u-x,v-y),dx=(u-x)/len,dy=(v-y)/len;
    const margin=Math.abs(bend)+r+1;
    const left=Math.max(0,Math.floor(Math.min(x,u)-margin)),right=Math.min(W-1,Math.ceil(Math.max(x,u)+margin));
    const top=Math.max(0,Math.floor(Math.min(y,v)-margin)),bottom=Math.min(H-1,Math.ceil(Math.max(y,v)+margin));
    for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
      const t=((i-x)*dx+(j-y)*dy)/len;
      if(t<=0||t>=1)continue;
      const span=4*t*(1-t);
      const side=((j-y)*dx-(i-x)*dy-bend*span)/(r*span**power);
      if(Math.abs(side)>1)continue;
      const base=4*((row*H+j)*W+i);
      const light=tone*(.76+.15*t+(side>0?.11:0)+.20*Math.max(0,1-15*Math.abs(side))+.06*rand());
      bytes[base]=255*light;
      bytes[base+1]=253*light;
      bytes[base+2]=239*light;
      bytes[base+3]=255;
    }
  }
  for(row=0;row<2;row++){
    for(const dir of [-1,1]){
      const n=row?38:49;
      for(let j=0;j<n;j++){
        const t=(j+.45*rand())/n;
        const x=45+436*t;
        const l=(18+99*sin(PI*t)**.63)*(1.05-.21*t)*(.77+.24*rand());
        const swept=Math.min(504-x,l*(.28+.5*t+.30*rand()));
        const y=128+dir*l*(row&&rand()<.11?.54:1);
        blade(x,128,swept+x,y,3.8+2.5*rand(),dir*(3+11*rand()),.68+.46*rand(),.48);
      }
    }
    blade(0,128,142,128,26,0,.79,.43);
    blade(2,128,510,128,8,0,1.28,.32);
  }
  for(const dir of [-1,1])for(let i=0;i<9;i++){
    const x=15+42*i+21*rand(),l=56+rand()*65;
    blade(x,128,x+60+rand()*60,128+dir*l,18+17*rand(),dir*12*rand(),.61+.62*rand(),.72);
  }
  blade(3,128,488,128,8,0,.84,.35);
  blade(363,128,509,128,32,1,1.05,.74);
  row=3;
  blade(4,128,507,128,114,0,1,.84);
  for(let i=0;i<W;i++)for(let j=0;j<H;j++){
    const k=4*((row*H+j)*W+i);
    const y=Math.abs(j-128);
    const rib=1+.088*sin(.68*i-.65*y)+.19*(y<2);
    for(let c=0;c<3;c++)bytes[k+c]*=rib;
  }
  leaves=new T.DataTexture(new Uint8Array(bytes.buffer),W,H*4);
  leaves.generateMipmaps=true;
  leaves.minFilter=T.LinearMipmapLinearFilter;
  leaves.magFilter=T.LinearFilter;
  leaves.needsUpdate=true;
  return leaves;
}

// Build each island once in world coordinates. Cloned tiles reuse these
// buffers and materials, including their alpha-tested shadow silhouettes.
export function islandForest({x,z,rx,rz,seed},elevation){
  const forest=new T.Group();
  forest.name='Island vegetation';
  const rand=stream(seed),range=(a,b)=>lerp(a,b,rand());
  const scale=Math.sqrt(rx*rz);
  const wood={p:[],c:[],uv:[],i:[]},leaf={p:[],c:[],uv:[],i:[]};
  const vertex=(batch,p,c,l,u=0,v=0)=>{
    batch.p.push(p.x,p.y,p.z);
    batch.c.push(c.r*l,c.g*l,c.b*l);
    batch.uv.push(u,v);
    return batch.p.length/3-1;
  };
  const quad=(m,a,b,c,d)=>m.i.push(a,b,d,b,c,d);
  const pick=values=>new T.Color(values[Math.floor(rand()*values.length)]);
  const palmTints=[0x92be40,0x78a930,0x437e2e,0x74b142,0x86b634,0xb0cb45];
  const leafTints=[0x4c8f30,0x68ab33,0x346d32,0x319147,0x7da929,0x95c243,0x22623a];
  const count=clamp(Math.round(scale*.47),2,16);
  const wind=range(-.55,.55);
  const roots=[];
  function site(cx,cz,w,d){
    const a=turn*rand(),r=Math.sqrt(rand());
    const px=cx+w*r*cos(a),pz=cz+d*r*sin(a),h=elevation(px,pz);
    return h>1 && Number.isFinite(h)?new T.Vector3(px,h,pz):null;
  }
  // Sweep a folded blade along an arch. The two sides droop separately
  // so the crown stays readable from the horizon as well as overhead.
  function frond(o,yaw,length,width,lift,drop,bend,colour,row,steps){
    const c=cos(yaw),s=sin(yaw),twist=range(-.44,.44);
    const fold=range(.28,.65),palm=row<2;
    // Reserve the central fold for palm leaves. The shorter shrub
    // leaves use that vertex budget to smooth the arch instead.
    const stride=palm?3:2;
    const start=leaf.p.length/3;
    for(let j=0;j<=steps;j++){
      const t=j/steps,l=length*(t*(1.31-.31*t)+(palm?0:.19*(1-t)));
      const r=width*(palm?Math.min(1,.26+2.7*t):1);
      const middle=o.y+t*(lift-t*drop);
      for(let k=-1;k<=1;k+=palm?1:2){
        const cross=k*r+bend*t*t;
        const height=middle+r*(twist*k*t-(palm?fold*Math.abs(k):0));
        const p=new T.Vector3(o.x+c*l-s*cross,height,o.z+s*l+c*cross);
        vertex(leaf,p,colour,(.58+.46*Math.sqrt(t))*(k?.88:1),(2+t*(W-4))/W,(row+.5+k*.49)/4);
      }
      if(j){
        const i=start+stride*j;
        for(let a=i;a<i+stride-1;a++)quad(leaf,a-stride,a-stride+1,a+1,a);
      }
    }
  }
  function trunk(p,height,lean,tilt){
    const rings=7,n=5,start=wood.p.length/3,twist=range(-.055,.055);
    const bark=pick([0x957047,0xae8d66,0x908168,0xa99a78]);
    const radius=range(.12,.19)*clamp(height/9,.78,1.25);
    let centre;
    for(let j=0;j<=rings;j++){
      const t=j/rings,offset=lean*t*(1.65-.65*t),side=twist*height*sin(PI*t);
      centre=new T.Vector3(p.x+cos(tilt)*offset-sin(tilt)*side,p.y-.27+t*height,p.z+sin(tilt)*offset+cos(tilt)*side);
      const r=radius*(1-.38*t+.96*Math.exp(-15*t)+.18*t**8);
      const band=(.51+.55*sin(.8*PI*t))*range(.72,1.20);
      for(let i=0;i<n;i++){
        const a=i*turn/n;
        vertex(wood,new T.Vector3(centre.x+r*cos(a),centre.y,centre.z+r*sin(a)),bark,band);
        if(j){
          const k=start+j*n+i,q=start+j*n+(i+1)%n;
          quad(wood,k-n,k,q,q-n);
        }
      }
    }
    return centre;
  }
  // Leave sandy clearings. Seed new clumps around established roots as
  // well as at isolated sites on the upper beach.
  for(let i=0;i<count*9 && roots.length<count;i++){
    const near=roots.length&&rand()<.52?roots[Math.floor(rand()*roots.length)]:null;
    const p=near?site(near.x,near.z,4,4):site(x,z,.94*rx,.94*rz);
    if(!p||roots.some(q=>p.distanceToSquared(q)<4))continue;
    roots.push(p);
    const height=range(5.2,13.4)*clamp(.65+scale*.018,.78,1.18);
    const tilt=rand()<.66?Math.atan2(p.z-z,p.x-x)+range(-.68,.68):wind;
    const top=trunk(p,height,height*range(.09,.42),tilt);
    const spread=clamp(.32*height,2.4,4.4);
    const n=13,rotation=rand()*turn;
    for(let j=0;j<n;j++){
      const age=j/(n-1),yaw=rotation+j*2.39996+range(-.23,.23);
      const length=spread*range(.86,1.15);
      const reach=length*(.38+.66*sin(PI*age*.92));
      const lift=length*(1.15-.96*age),drop=length*(.36+.55*age);
      const colour=j===n-1&&rand()<.5?new T.Color(0x9a7430):pick(palmTints);
      colour.multiplyScalar(1.34-.72*age);
      frond(top,yaw,reach,length*range(.14,.20),lift,drop,length*range(-.16,.16),colour,j%2,4);
    }
  }
  // Small coastal trees and ground-level rosettes overlap in loose stands.
  // Vary height and hue per clump, then vary light between adjacent leaves.
  const clusters=clamp(Math.round(scale*3.45),10,105);
  let placed=0;
  for(let i=0;i<clusters*6&&placed<clusters;i++){
    const near=roots.length&&rand()<.42?roots[Math.floor(rand()*roots.length)]:null;
    const p=near?site(near.x,near.z,5.6,5.6):site(x,z,.96*rx,.96*rz);
    if(!p)continue;
    placed++;
    const high=rand()<.65,span=high?range(1.6,2.8):range(.74,1.65);
    const row=high?2:3,base=pick(leafTints),a=rand()*turn;
    p.y-=.22*span;
    // Inside the taller shrubs, a shaded crown fills in the spaces
    // between sprays of leaves without another layer of alpha overdraw.
    if(high){
      const lo=vertex(wood,p,base,.12);
      vertex(wood,new T.Vector3(p.x,p.y+span*1.12,p.z),base,.81);
      for(let j=0;j<5;j++){
        const yaw=a+j*turn/5,r=range(.62,.85)*span;
        const pt=new T.Vector3(p.x+r*cos(yaw),p.y+range(.33,.56)*span,p.z+r*sin(yaw));
        const mid=vertex(wood,pt,base,.34),next=lo+2+(j+1)%5;
        wood.i.push(lo,mid,next,lo+1,next,mid);
      }
    }
    const shoots=high?6:7;
    for(let j=0;j<shoots;j++){
      const cover=base.clone().multiplyScalar(range(.69,1.29));
      const height=span*range(1.02,1.51)*(high?1.33:.89);
      const drop=range(.8,1.58);
      frond(p,a+j*turn/shoots,span*range(.84,1.31)*drop,span*range(.32,.57),height*1.72,height*drop,range(-.33,.33),cover,row,3);
    }
  }
  for(const m of [wood,leaf]){
    if(!m.i.length)continue;
    const geo=new T.BufferGeometry();
    geo.setIndex(m.i);
    geo.setAttribute('position',new T.Float32BufferAttribute(m.p,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(m.c,3));
    const mat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
    if(m===leaf){
      geo.setAttribute('uv',new T.Float32BufferAttribute(m.uv,2));
      mat.map=foliageAtlas();
      mat.alphaTest=.39;
    }
    geo.computeVertexNormals();
    const mesh=new T.Mesh(geo,mat);
    mesh.name=m===wood?'Palm trunks and understory':'Palm crowns and coastal shrubs';
    mesh.castShadow=mesh.receiveShadow=true;
    forest.add(mesh);
  }
  return forest;
}
