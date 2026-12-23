import {BufferAttribute,DynamicDrawUsage,InstancedBufferAttribute,InstancedBufferGeometry,Vector4} from 'three';

// The sea surface is one square patch of quads, drawn many times. A quadtree
// around the eye picks how large each copy is, so triangles are small where
// they are seen and nothing is spent behind the camera. Before a copy hands
// over to the next size, its odd vertices slide onto their even neighbours.
// The seams then match exactly and no wave ever jumps.
export const segments=16;
const finest=.02,levels=17,morph=.17,reach=2;
// Pitch over distance, measured so that a lens of 50 degrees at eye height sees
// the requested number of triangles. The upper bound keeps every patch clear of
// the slide of the next size, see the seam test.
export const pitchRatio=triangles=>Math.min(1/(4.3*segments),Math.sqrt(46/triangles));

export class SeaGrid{
  constructor(triangles){
    this.triangles=triangles;
    this.ratio=pitchRatio(triangles);
    const n=segments,pos=new Float32Array(3*(n+1)**2),index=new Uint16Array(6*n*n);
    for(let j=0,v=0,t=0;j<=n;j++)for(let i=0;i<=n;i++,v++){
      pos[3*v]=i;pos[3*v+1]=1;pos[3*v+2]=j;
      if(i===n||j===n)continue;
      const a=v,b=v+1,c=v+n+1,d=c+1;
      // Turn every second diagonal. Ridges then look the same from all sides.
      const quad=(i+j)%2?[a,c,b,b,c,d]:[a,c,d,a,d,b];
      for(const k of quad)index[t++]=k;
    }
    this.capacity=Math.ceil(46*3.2/(this.ratio**2*2*n*n))+64;
    this.tiles=new InstancedBufferAttribute(new Float32Array(4*this.capacity),4);
    this.tiles.setUsage(DynamicDrawUsage);
    const g=this.geometry=new InstancedBufferGeometry();
    g.setAttribute('position',new BufferAttribute(pos,3));
    g.setAttribute('tile',this.tiles);
    g.setIndex(new BufferAttribute(index,1));
    g.instanceCount=0;
    // Shared with the vertex shader: hull centre xz, its radius, and the
    // distance at which the hull counts as standing in front of the lens.
    this.focus=new Vector4();
    this.planes=new Float64Array(24);
  }

  // Outer distance of one size.
  range(level){return finest*2**level/this.ratio}

  // Keep the surface finer than 8 cm along the hull while it is close enough
  // to see the difference.
  _aim(eye,hull){
    const away=Math.hypot(eye.x-hull.x,eye.y,eye.z-hull.z);
    this.focus.set(hull.x,hull.z,hull.radius,Math.max(.9*.08/this.ratio,.25*away*eye.w));
  }

  // Distance that decides the size, for the closest point of a square.
  _distance(x,z,size,eye){
    const gap=(a,c)=>Math.max(0,a-c,c-a-size);
    const seen=eye.w*Math.hypot(gap(x,eye.x),eye.y,gap(z,eye.z)),f=this.focus;
    return Math.min(seen,Math.max(0,Math.hypot(gap(x,f.x),gap(z,f.y))-f.z)+f.w);
  }

  _frustum(m,anchor){
    const e=m.elements,p=this.planes;
    for(let i=0;i<6;i++){
      const s=i%2?-1:1,r=i>>1;
      for(let k=0;k<4;k++)p[4*i+k]=e[4*k+3]+s*e[4*k+r];
      // Work with coordinates relative to the anchor.
      p[4*i+3]+=p[4*i]*anchor.x+p[4*i+2]*anchor.y;
    }
  }
  _visible(x,z,size,high){
    const p=this.planes;
    // Skip the far plane, the sea ends before it.
    for(let i=0;i<20;i+=4){
      const a=p[i],b=p[i+1],c=p[i+2];
      if(a*(a>0?x+size+high:x-high)+b*(b>0?high:-high)+c*(c>0?z+size+high:z-high)+p[i+3]<0)return false;
    }
    return true;
  }

  // eye and hull are relative to the anchor. eye.w is one for a normal lens and
  // less for a long one, which shows a distant patch as large as a near one.
  // high bounds the wave crests and
  // their sideways movement. Without a matrix all directions are drawn.
  update(eye,hull,high,anchor,viewProjection){
    if(viewProjection)this._frustum(viewProjection,anchor);
    // A full list would leave holes in the sea. Coarsen the whole sea instead.
    while(!this._fill(eye,hull,high,!!viewProjection))eye.w*=1.3;
    this.tiles.clearUpdateRanges();this.tiles.addUpdateRange(0,4*this.geometry.instanceCount);this.tiles.needsUpdate=true;
    return this.geometry.instanceCount;
  }
  _fill(eye,hull,high,culled){
    this._aim(eye,hull);
    const out=this.tiles.array,n=segments;
    let count=0,full=false;
    const visit=(x,z,level)=>{
      if(full)return;
      const pitch=finest*2**level,size=n*pitch;
      if(culled&&!this._visible(x,z,size,high))return;
      if(level>0&&this._distance(x,z,size,eye)<this.range(level-1)){
        const half=size/2,right=eye.x>x+half?1:0,low=eye.z>z+half?1:0;
        // Nearest quarter first. Hidden water behind a crest is then skipped.
        visit(x+right*half,z+low*half,level-1);
        visit(x+(1-right)*half,z+low*half,level-1);
        visit(x+right*half,z+(1-low)*half,level-1);
        visit(x+(1-right)*half,z+(1-low)*half,level-1);
        return;
      }
      if(count===this.capacity){full=true;return}
      out.set([x,z,pitch,this.range(level)],4*count++);
    };
    const size=n*finest*2**(levels-1);
    const x0=Math.floor(eye.x/size+.5)*size,z0=Math.floor(eye.z/size+.5)*size;
    const roots=[];
    for(let i=-reach/2;i<reach/2;i++)for(let j=-reach/2;j<reach/2;j++)roots.push([x0+i*size,z0+j*size]);
    roots.sort((a,b)=>this._distance(...a,size,eye)-this._distance(...b,size,eye));
    for(const [x,z] of roots)visit(x,z,levels-1);
    this.geometry.instanceCount=count;
    return !full;
  }
  dispose(){this.geometry.dispose()}
}

// A geometry without tiles reads the default attribute (0,0,0,1). Its own
// position then holds x, the filter pitch and z, in world metres.
export const gridGLSL=/* glsl */`
attribute vec4 tile;
uniform vec2 anchor;
uniform vec4 gridFocus;
uniform vec4 gridEye; // position and, for a long lens, a share below one
varying float meshPitch;
vec2 seaGrid(){
  if(tile.z==0.){meshPitch=position.y;return position.xz+modelMatrix[3].xz-anchor;}
  vec2 p=tile.xy+position.xz*tile.z;
  float seen=gridEye.w*length(vec3(p-gridEye.xz,gridEye.y));
  float d=min(seen,max(0.,length(p-gridFocus.xy)-gridFocus.z)+gridFocus.w);
  float slide=clamp((d/tile.w-${(1-morph).toFixed(2)})/${morph.toFixed(2)},0.,1.);
  meshPitch=tile.z*(1.+slide);
  return p-mod(position.xz,2.)*(slide*tile.z);
}
`;
