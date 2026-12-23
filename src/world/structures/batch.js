// Everything man-made in one buffer, drawn with two calls per pass: solid parts
// and parts with holes or in the middle of a change of level.
//
// Store   growing vertex and index arrays with a table of parts
// Batch   instances of those parts: culling, levels of detail with a cross
//         fade, one list of visible instances per pass (view, mirror, sun)
import * as T from 'three';

// ---- geometry -------------------------------------------------------------------

export class Store{
  constructor(vertices=1<<16,indices=1<<18){
    this.vertices=this.indices=0;this.parts=[];this.byName=new Map();
    this.position=new Float32Array(3*vertices);this.normal=new Int16Array(2*vertices);this.uv=new Float32Array(2*vertices);
    this.tone=new Uint8Array(4*vertices);this.kind=new Uint8Array(4*vertices);this.index=new Uint32Array(indices);
  }
  room(v,i){
    if(this.vertices+v<=this.tone.length/4&&this.indices+i<=this.index.length)return;
    const grow=(key,need)=>{
      const old=this[key];
      if(old.length>=need)return;
      this[key]=new old.constructor(need);this[key].set(old);
    };
    const n=Math.max(this.tone.length/4,this.vertices+v>this.tone.length/4?Math.ceil(1.6*(this.vertices+v)):0);
    grow('position',3*n);grow('normal',2*n);grow('uv',2*n);grow('kind',4*n);grow('tone',4*n);
    if(this.indices+i>this.index.length)grow('index',Math.ceil(1.6*(this.indices+i)));
  }
  // levels: [{start,count}] index ranges, nearest first. holes: the part needs the cut-out pass.
  part(name,levels,{centre,radius,grain=radius,extras={},holes=false,casts=true}){
    const last=levels[levels.length-1];
    const part={id:this.parts.length,name,levels:[0,1,2].map(i=>levels[i]?.count?levels[i]:last),centre,radius,grain,extras,holes,casts};
    this.parts.push(part);
    if(name)this.byName.set(name,part);
    return part;
  }
  geometry(){
    const n=this.vertices,g=new T.BufferGeometry();
    const add=(name,array,size,normalized=false)=>{
      const a=new T.BufferAttribute(array.slice(0,n*size),size,normalized);
      // The copy in main memory has done its work once the card has it.
      a.onUpload(function(){this.array=null});
      g.setAttribute(name,a);
    };
    add('position',this.position,3);add('normal',this.normal,2,true);add('uv',this.uv,2);add('tone',this.tone,4,true);add('kind',this.kind,4);
    const index=new T.BufferAttribute(this.index.slice(0,this.indices),1);
    g.setIndex(index);
    g.boundingSphere=new T.Sphere(new T.Vector3(),1e6);
    g.boundingBox=new T.Box3(new T.Vector3(-1e6,-1e6,-1e6),new T.Vector3(1e6,1e6,1e6));
    return g;
  }
}

// ---- instances ------------------------------------------------------------------

export const TEXELS=6,modes={still:0,bend:1,stretch:2,float:3};
const ROW=128,DRAWS=512,LIST=128;
const drawable=(renderer)=>renderer.extensions.has('WEBGL_multi_draw');

// Levels change where the part is this many pixels across at 1440 lines.
const SWITCH=[170,46],GONE=1.6;
const FADE=.35;

const planes=new Float64Array(24),matrix=new T.Matrix4();
function setPlanes(camera){
  const m=matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).elements;
  // Left, right, bottom, top. Near and far cost more than they save.
  for(let i=0;i<4;i++){
    const row=i>>1,s=i&1?-1:1,a=m[3]+s*m[row],b=m[7]+s*m[4+row],c=m[11]+s*m[8+row],d=m[15]+s*m[12+row],l=1/Math.hypot(a,b,c);
    planes[i*4]=a*l;planes[i*4+1]=b*l;planes[i*4+2]=c*l;planes[i*4+3]=d*l;
  }
}
const seen=(x,y,z,r)=>{
  for(let i=0;i<16;i+=4)if(planes[i]*x+planes[i+1]*y+planes[i+2]*z+planes[i+3]<-r)return false;
  return true;
};

class Layer extends T.Mesh{
  // What three.js reads from a batched mesh.
  constructor(batch,geometry,material,name){
    super(geometry,material);
    this.name=name;this.isBatchedMesh=true;this.frustumCulled=false;this.matrixAutoUpdate=false;
    this.castShadow=this.receiveShadow=true;this.userData.coast=true;
    this._matricesTexture=batch.instances;this._colorsTexture=null;
    this._multiDrawStarts=new Int32Array(DRAWS);this._multiDrawCounts=new Int32Array(DRAWS);this._multiDrawInstances=new Int32Array(DRAWS);this._multiDrawCount=0;
    this.list=new Uint32Array(LIST*LIST);
    const t=this._indirectTexture=new T.DataTexture(this.list,LIST,LIST,T.RedIntegerFormat,T.UnsignedIntType);
    t.internalFormat='R32UI';t.needsUpdate=true;
    this.onBeforeRender=(renderer,scene,camera)=>batch.collect(this,camera,renderer,null);
    this.onBeforeShadow=(renderer,object,camera,shadowCamera)=>batch.collect(this,shadowCamera,renderer,camera);
  }
  raycast(){}
  dispose(){this._indirectTexture.dispose()}
}

// three.js announces the end of this path for r184 once per page. The version
// here is pinned to r180 and one call for all parts is worth it.
function hush(){
  const warn=console.warn;
  console.warn=(...a)=>{if(!String(a[0]).includes('renderMultiDrawInstances'))warn(...a);else console.warn=warn};
}
let quiet=false;

export class Batch{
  constructor(renderer,store,capacity){
    if(!drawable(renderer))console.info('Structures: this browser draws parts one by one.');
    if(!quiet){quiet=true;hush()}
    const rows=Math.ceil(capacity/ROW);
    this.capacity=rows*ROW;this.count=0;this.parts=store.parts;
    this.data=new Float32Array(this.capacity*TEXELS*4);
    this.instances=new T.DataTexture(this.data,ROW*TEXELS,rows,T.RGBAFormat,T.FloatType);
    this.instances.needsUpdate=true;this.sent=false;
    this.instances.onUpdate=()=>{this.sent=true};
    const n=this.capacity;
    this.part=new Uint16Array(n);this.x=new Float32Array(n);this.y=new Float32Array(n);this.z=new Float32Array(n);this.r=new Float32Array(n);this.grain=new Float32Array(n);
    this.level=new Int8Array(n).fill(-1);this.from=new Int8Array(n).fill(-1);this.fade=new Float32Array(n);
    this.hidden=new Uint8Array(n);
    this.bucket=new Int32Array(store.parts.length*3+1);
    this.choice=new Int8Array(n);
    this.pixels=1000;this.eye=new T.Vector3();
    this.stats={items:0,draws:0,triangles:0};
  }
  // q: quaternion x y z w. tint: linear rgb. shape: four numbers whose meaning depends on the mode.
  add(part,{x,y,z,q=[0,0,0,1],scale=1,tint=[1,1,1],seed=0,mode=0,shape=[0,0,0,0],slots=[0,0,0,0],offset=[0,0,0,0],reach=0}){
    const i=this.count++;
    if(i>=this.capacity)throw Error('Structures: too many instances');
    this.part[i]=part.id;
    const d=this.data,o=i*TEXELS*4;
    d.set([x,y,z,scale,...q,...tint,Math.min(.999,Math.max(0,seed))+mode,...shape,...slots,...offset],o);
    this.r[i]=part.radius*scale+reach+Math.hypot(offset[0],offset[1],offset[2])*scale;this.grain[i]=part.grain*scale;
    this.place(i);
    return i;
  }
  // Middle of the bounding sphere after a change of the transform.
  place(i){
    const d=this.data,o=i*TEXELS*4,[cx,cy,cz]=this.parts[this.part[i]].centre,s=d[o+3];
    const qx=d[o+4],qy=d[o+5],qz=d[o+6],qw=d[o+7],vx=cx*s,vy=cy*s,vz=cz*s;
    const tx=2*(qy*vz-qz*vy),ty=2*(qz*vx-qx*vz),tz=2*(qx*vy-qy*vx);
    this.x[i]=d[o]+vx+qw*tx+qy*tz-qz*ty;this.y[i]=d[o+1]+vy+qw*ty+qz*tx-qx*tz;this.z[i]=d[o+2]+vz+qw*tz+qx*ty-qy*tx;
  }
  move(i,x,y,z,q){
    const d=this.data,o=i*TEXELS*4;
    d[o]=x;d[o+1]=y;d[o+2]=z;
    if(q){d[o+4]=q[0];d[o+5]=q[1];d[o+6]=q[2];d[o+7]=q[3]}
    this.place(i);
    this.low=Math.min(this.low??i,i);this.high=Math.max(this.high??i,i);
  }
  layers(geometry,solid,cut,depth,cutDepth){
    this.solid=new Layer(this,geometry,solid,'Structures');
    this.cut=new Layer(this,geometry,cut,'Structures with holes');
    this.solid.customDepthMaterial=depth;this.cut.customDepthMaterial=cutDepth;
    this.cut.renderOrder=1;this.cut.isCut=true;
    return [this.solid,this.cut];
  }
  // Once per frame: which level does each part have for the eye of the viewer.
  update(camera,height,dt){
    const e=camera.matrixWorld.elements,ex=e[12],ey=e[13],ez=e[14];
    this.eye.set(ex,ey,ez);
    // Pixels across for one metre at one metre, on a picture of 1440 lines.
    const scale=1440*Math.abs(camera.projectionMatrix.elements[5]);
    this.pixels=scale;
    const step=dt/FADE,{level,from,fade,x,y,z,r,grain,count}=this;
    for(let i=0;i<count;i++){
      const dx=x[i]-ex,dy=y[i]-ey,dz=z[i]-ez,size=scale*grain[i]/Math.max(1,Math.sqrt(dx*dx+dy*dy+dz*dz)-r[i]*.6);
      let l=level[i];
      // A little slack, so that a part on the border does not flip.
      const a=l===0?.88:1.06,b=l<=1&&l>=0?.88:1.06,c=l===3?1.1:.9;
      const next=size>SWITCH[0]*a?0:size>SWITCH[1]*b?1:size>GONE*c?2:3;
      if(next!==l){
        // First sight and cuts of the camera change at once.
        from[i]=l<0||dt>.5||Math.abs(next-l)>1?-1:l;fade[i]=from[i]<0?1:0;level[i]=next;
      }else if(fade[i]<1){fade[i]=Math.min(1,fade[i]+step);if(fade[i]>=1)from[i]=-1}
    }
    if(this.high!==undefined){
      // Before the first draw the whole texture is still on its way. After that
      // send only rows with moved parts: one range may not cross a row.
      const row=ROW*TEXELS*4,t=this.instances;
      if(this.sent){
        t.clearUpdateRanges();
        for(let k=Math.floor(this.low/ROW);k<=Math.floor(this.high/ROW);k++)t.addUpdateRange(k*row,row);
      }
      t.needsUpdate=true;
      this.low=this.high=undefined;
    }
  }
  // Fill the list of one layer for the camera of this pass. viewer is set in the shadow pass.
  collect(layer,camera,renderer,viewer){
    const {part,parts,level,from,fade,x,y,z,r,hidden,bucket,choice,count,eye}=this,cut=!!layer.isCut,mirror=!viewer&&this.isMirror(camera);
    setPlanes(camera);
    bucket.fill(0);
    let total=0;
    const list=layer.list;
    // First pass: choose and count. Fading parts belong to the cut-out layer, twice.
    for(let i=0;i<count;i++){
      choice[i]=-1;
      if(hidden[i])continue;
      const p=parts[part[i]];
      let l=level[i];
      if(viewer){
        if(!p.casts||p.holes!==cut)continue;
        const dx=x[i]-eye.x,dz=z[i]-eye.z,d=dx*dx+dz*dz;
        l=d<250000?1:2;
        if(r[i]<1.2&&d>40000)continue;
      }else if(mirror){
        if(p.holes!==cut)continue;
        const dx=x[i]-eye.x,dz=z[i]-eye.z,d=Math.sqrt(dx*dx+dz*dz);
        if(this.pixels*r[i]<9*d||l>2)continue;
        l=this.pixels*r[i]>260*d?1:2;
      }else{
        if(l>2&&from[i]<0)continue;
        const moving=fade[i]<1;
        if((moving||p.holes)!==cut)continue;
        if(!seen(x[i],y[i],z[i],r[i]))continue;
        if(moving&&from[i]<3&&from[i]>=0){bucket[part[i]*3+from[i]]++;total++}
        if(l>2){choice[i]=3;continue}
        choice[i]=l;bucket[part[i]*3+l]++;total++;
        continue;
      }
      if(!seen(x[i],y[i],z[i],r[i]))continue;
      choice[i]=l;bucket[part[i]*3+l]++;total++;
    }
    total=Math.min(total,LIST*LIST-DRAWS);
    // Prefix sums, one draw per part and level in use.
    let at=0,draws=0,triangles=0;
    const starts=layer._multiDrawStarts,counts=layer._multiDrawCounts,many=layer._multiDrawInstances;
    for(let b=0;b<bucket.length-1;b++){
      const n=bucket[b];
      if(!n){bucket[b]=-1;continue}
      if(draws>=DRAWS||at+n>LIST*LIST-DRAWS){bucket[b]=-1;continue}
      const range=parts[(b/3)|0].levels[b%3];
      starts[draws]=range.start*4;counts[draws]=range.count;many[draws]=n;
      list[draws]=DRAWS+at;bucket[b]=DRAWS+at;at+=n;draws++;triangles+=range.count/3*n;
    }
    for(let i=0;i<count;i++){
      const l=choice[i];
      if(l<0)continue;
      const f=viewer||mirror?1:fade[i],q=Math.round(f*127);
      if(f<1&&from[i]>=0&&from[i]<3){
        const k=part[i]*3+from[i];
        if(bucket[k]>=0)list[bucket[k]++]=i|q<<20|1<<27;
      }
      if(l<3){
        const k=part[i]*3+l;
        if(bucket[k]>=0)list[bucket[k]++]=i|q<<20;
      }
    }
    layer._multiDrawCount=draws;
    if(draws)layer._indirectTexture.needsUpdate=true;
    if(!viewer&&!mirror){const s=cut?this.cutStats??={}:this.stats;s.items=at;s.draws=draws;s.triangles=triangles}
  }
  isMirror(){return false}
  dispose(){this.instances.dispose();this.solid?.dispose();this.cut?.dispose()}
}
