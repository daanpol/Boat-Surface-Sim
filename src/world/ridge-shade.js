// The shadow of the mountains over a whole valley, as one small map: how high
// the shade reaches above every point of the map. Anything lower than that,
// ground, boat, water or haze, does not see the sun.
//
// Pure apart from RidgeShade at the end, which keeps the texture up to date.
import * as T from 'three';
import {heightIn} from './mesher.js';

const DISC=.00465;                                    // half the width of the sun, radians

// heights: metres, row 0 at the smallest z, samples `cell` metres apart.
// sun: unit vector to the sun. A generator: every step costs about a
// millisecond, so that a moving sun never holds up a frame. Returns
// {ceiling, blur}: metres above y = 0 and half the width of the soft edge.
//
// Doubling: the shade over a point is the ridge right there or the shade that
// arrives from up-sun, lowered by the slope of the light. After k rounds every
// point has seen 2^k cells. Steps go in whole cells: the path may miss the true
// line by a cell, but no ridge is worn down by reading between the samples.
export function* ridgeCeiling({heights,cols,rows,cell},sun){
  const n=cols*rows,flat=Math.hypot(sun.x,sun.z)||1e-6;
  const fall=Math.max(sun.y,.004)/flat,east=sun.x/flat,south=sun.z/flat;
  let top=-Infinity;
  for(let i=0;i<n;i++)if(heights[i]>top)top=heights[i];
  // The value a map has `steps` cells up-sun, and the true length of that step.
  // Beyond the rim the last cell counts.
  const upSun=(from,steps)=>{
    const di=Math.round(east*steps),dj=Math.round(south*steps),to=new Float32Array(n);
    for(let r=0,k=0;r<rows;r++){
      const row=Math.min(rows-1,Math.max(0,r+dj))*cols;
      for(let c=0;c<cols;c++,k++)to[k]=from[row+Math.min(cols-1,Math.max(0,c+di))];
    }
    return {to,length:cell*Math.max(.5,di*east+dj*south)};
  };
  // The first cells are left out: there the slope itself decides, not its shadow.
  const {to:ceiling,length:start}=upSun(heights,2),far=new Float32Array(n).fill(start);
  for(let i=0;i<n;i++)ceiling[i]-=start*fall;
  yield;
  for(let steps=1;steps*cell*fall<top&&steps<cols+rows;steps*=2){
    const {to:other,length}=upSun(ceiling,steps),{to:away}=upSun(far,steps),drop=length*fall;
    yield;
    for(let i=0;i<n;i++){
      const h=other[i]-drop;
      if(h>ceiling[i]){ceiling[i]=h;far[i]=away[i]+length}
    }
    yield;
  }
  const blur=new Float32Array(n),spread=DISC*(1+fall*fall);
  for(let i=0;i<n;i++)blur[i]=1.5+spread*far[i];
  return {ceiling,blur};
}

// The heights of a place on one even grid. Fine tiles overwrite coarse ones,
// ground nobody can see from the course stays at the water.
export function ridgeField(tiles,n,{x,z,cols,rows,cell}){
  const heights=new Float32Array(cols*rows);
  for(const t of tiles.slice().sort((a,b)=>b.size-a.size)){
    const c0=Math.max(0,Math.ceil((t.x-x)/cell-.5)),c1=Math.min(cols-1,Math.floor((t.x+t.size-x)/cell-.5));
    const r0=Math.max(0,Math.ceil((t.z-z)/cell-.5)),r1=Math.min(rows-1,Math.floor((t.z+t.size-z)/cell-.5));
    for(let r=r0;r<=r1;r++)for(let c=c0;c<=c1;c++)
      heights[r*cols+c]=Math.max(0,heightIn(t.h,n,(x+(c+.5)*cell-t.x)/t.size,(z+(r+.5)*cell-t.z)/t.size));
  }
  return {heights,cols,rows,cell,x,z};
}

// Share of the sun's disc that a point at height y sees.
export function sunShare(y,ceiling,blur){
  const t=T.MathUtils.clamp(.5+.5*(y-ceiling)/blur,0,1);
  return t*t*(3-2*t);
}

// field: {heights,cols,rows,cell,x,z}, x and z = outer corner of the first cell.
export class RidgeShade{
  constructor(field){
    this.field=field;
    this.x=field.x;this.z=field.z;this.width=field.cols*field.cell;this.depth=field.rows*field.cell;
    this.version=0;
    this.texture=new T.DataTexture(new Float32Array(2*field.cols*field.rows).fill(-1e4),field.cols,field.rows,T.RGFormat,T.FloatType);
    this.texture.minFilter=this.texture.magFilter=T.LinearFilter;
    this.texture.name='Shadow of the mountains';
    this.sun=new T.Vector3();this.next=new T.Vector3();this.job=null;
  }
  // Call once per frame. budget: milliseconds this frame may spend.
  update(sun,budget=1.5){
    if(!this.job){
      if(this.version&&this.sun.angleTo(sun)<.005)return false;
      this.next.copy(sun);this.job=ridgeCeiling(this.field,this.next);
    }
    const until=performance.now()+(this.version?budget:Infinity);
    let step;
    do step=this.job.next();while(!step.done&&performance.now()<until);
    if(!step.done)return false;
    const {ceiling,blur}=step.value,{data}=this.texture.image;
    for(let i=0;i<ceiling.length;i++){data[2*i]=ceiling[i];data[2*i+1]=blur[i]}
    this.texture.needsUpdate=true;
    this.sun.copy(this.next);this.job=null;this.version++;
    return true;
  }
  // The same answer for the code that lights lamps or picks sounds.
  sunAt(x,y,z){
    const {field,texture:{image:{data}}}=this,{cols,rows,cell}=field;
    const u=T.MathUtils.clamp((x-this.x)/cell-.5,0,cols-1.001),v=T.MathUtils.clamp((z-this.z)/cell-.5,0,rows-1.001);
    const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,k=2*(j*cols+i);
    const at=o=>(1-b)*((1-a)*data[k+o]+a*data[k+2+o])+b*((1-a)*data[k+2*cols+o]+a*data[k+2*cols+2+o]);
    return sunShare(y,at(0),at(1));
  }
  dispose(){this.texture.dispose()}
}
