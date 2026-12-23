import * as T from 'three';
import {EmitterList,maxEmitters,rowTexels} from './emitters.js';
import {kinds,stepShader,screenVertex} from './kernel.js';

// Every parcel of water in the air lives in one texel of four float textures.
// Each kind has its own ring of texels, so long lived mist is never pushed
// out by a hard landing. The CPU only knows how many were born and when.
const width=512;
export const budgets={
  performance:{density:.4,rows:{cluster:192,drop:128,mist:28,crest:20}},
  high:{density:1,rows:{cluster:464,drop:320,mist:56,crest:40}},
  ultra:{density:2,rows:{cluster:928,drop:640,mist:112,crest:80}}
};
const order=Object.keys(kinds);
const maxQueue=24;

// Bookkeeping of the rings, without graphics. Births are contiguous.
export class Rings{
  constructor(rows){
    let start=0;
    this.start=[];this.size=[];
    for(const kind of order){this.start.push(start);this.size.push(rows[kind]*width);start+=rows[kind]*width}
    this.height=start/width;
    this.reset();
  }
  reset(){this.head=order.map(()=>0);this.serial=order.map(()=>0)}
  // Returns where this step writes and advances. Never more than one ring.
  take(counts){
    const births=counts.map((n,i)=>Math.min(n,this.size[i])),step={births,head:[...this.head],serial:[...this.serial]};
    births.forEach((n,i)=>{
      this.head[i]=(this.head[i]+n)%this.size[i];
      this.serial[i]=(this.serial[i]+n)>>>0;
    });
    return step;
  }
}

const triangle=()=>{
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  return g;
};
// A full screen pass. Drawn as a bare mesh, which is all three needs.
export function screenPass(name,fragmentShader,uniforms,options={}){
  const mesh=new T.Mesh(triangle(),new T.ShaderMaterial({name,vertexShader:screenVertex,fragmentShader,uniforms,
    glslVersion:T.GLSL3,depthTest:false,depthWrite:false,toneMapped:false,blending:T.NoBlending,...options}));
  mesh.frustumCulled=false;mesh.matrixAutoUpdate=false;
  return mesh;
}
export const flatCamera=new T.OrthographicCamera(-1,1,1,-1,0,1);

// One index buffer for all layers: four corners and two triangles per parcel.
// The vertex shader derives the parcel and the corner from gl_VertexID.
export function parcelQuads(count){
  const index=new Uint32Array(6*count);
  for(let i=0,k=0,v=0;i<count;i++,v+=4){
    index[k++]=v;index[k++]=v+1;index[k++]=v+2;
    index[k++]=v+2;index[k++]=v+1;index[k++]=v+3;
  }
  const g=new T.BufferGeometry();
  g.setIndex(new T.BufferAttribute(index,1));
  return g;
}

export class Parcels{
  constructor(shared){
    this.list=new EmitterList();
    this.queue=[];this.spare=[];
    const U=value=>({value});
    const table=this.table=new T.DataTexture(new Float32Array(4*rowTexels*maxEmitters),rowTexels,maxEmitters,T.RGBAFormat,T.FloatType);
    table.name='Spray emitters';
    // The state a layer reads. Swapped after every step.
    this.state={parcelA:U(null),parcelB:U(null),parcelC:U(null),parcelD:U(null)};
    this.uniforms={...this.state,...shared,emitterTable:U(table),emitterCount:U(0),dt:U(1/60),clock:U(0),tick:U(0),
      serials:U(new T.Vector4()),poolStart:U(new T.Vector4()),poolSize:U(new T.Vector4()),
      poolHead:U(new T.Vector4()),poolBirths:U(new T.Vector4()),
      windSpeed:U(new T.Vector2()),hullPlace:U(new T.Vector4(0,0,0,1)),hullCourse:U(new T.Vector4(0,-1,0,10)),
      crestSeek:U(new T.Vector4()),crestScale:U(1)};
    this.pass=screenPass('Spray parcels',stepShader,this.uniforms);
    this.setQuality('high');
  }

  setQuality(name){
    if(name===this.quality||!budgets[name])return;
    this.quality=name;
    this.list.density=budgets[name].density;
    this.rings=new Rings(budgets[name].rows);
    this.count=width*this.rings.height;
    this.uniforms.poolStart.value.fromArray(this.rings.start);
    this.uniforms.poolSize.value.fromArray(this.rings.size);
    this.dispose();
    this.reset();
  }

  range(kind){return {first:this.rings.start[kind],count:this.rings.size[kind]}}

  reset(){
    for(const step of this.queue)this.spare.push(step);
    this.queue.length=0;
    this.list.clear();this.rings.reset();
    this.steps=0;this.born=0;
    this.blank=true;
  }

  // Close a physics step. Nothing is drawn yet. The queue keeps the order of
  // events when several steps share one frame or a trial warms up unseen.
  commit({dt,clock,wind,place,course,crest,crestCount=0,crestScale=1}){
    const {list}=this,step=this.spare.pop()??{table:new Float32Array(4*rowTexels*maxEmitters),
      wind:new T.Vector2(),place:new T.Vector4(),course:new T.Vector4(),crest:new T.Vector4()};
    Object.assign(step,this.rings.take([list.clusters,list.drops,list.mists,crestCount]),{dt,clock,crestScale,count:list.count,tick:++this.steps});
    step.table.set(list.data.subarray(0,4*rowTexels*list.count));
    step.wind.copy(wind);step.place.copy(place);step.course.copy(course);
    if(crest)step.crest.copy(crest);else step.crest.setScalar(0);
    for(const n of step.births)this.born+=n;
    this.queue.push(step);
    list.clear();
  }
  get full(){return this.queue.length>=maxQueue}

  _targets(){
    const make=()=>{
      const t=new T.WebGLRenderTarget(width,this.rings.height,{count:4,type:T.FloatType,format:T.RGBAFormat,
        minFilter:T.NearestFilter,magFilter:T.NearestFilter,depthBuffer:false,generateMipmaps:false});
      t.textures.forEach((texture,i)=>{texture.name='Spray state '+'ABCD'[i]});
      return t;
    };
    this.read=make();this.write=make();
  }

  _publish(){
    this.read.textures.forEach((t,i)=>{this.state['parcel'+'ABCD'[i]].value=t});
  }

  _wipe(renderer){
    const colour=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha();
    renderer.setClearColor(0,-1);
    for(const target of [this.read,this.write]){renderer.setRenderTarget(target);renderer.clear(true,false,false)}
    renderer.setClearColor(colour,alpha);
    this.blank=false;
  }

  // Advance the parcels by all steps since the last frame.
  flush(renderer){
    if(!this.read)this._targets();
    if(!this.blank&&!this.queue.length)return 0;
    const target=renderer.getRenderTarget(),u=this.uniforms,ran=this.queue.length;
    if(this.blank)this._wipe(renderer);
    for(const step of this.queue){
      const {data}=this.table.image;
      data.set(step.table);
      this.table.needsUpdate=true;
      u.emitterCount.value=step.count;u.dt.value=step.dt;u.clock.value=step.clock;u.tick.value=step.tick;
      u.serials.value.fromArray(step.serial);u.poolHead.value.fromArray(step.head);u.poolBirths.value.fromArray(step.births);
      u.windSpeed.value.copy(step.wind);u.hullPlace.value.copy(step.place);u.hullCourse.value.copy(step.course);
      u.crestSeek.value.copy(step.crest);u.crestScale.value=step.crestScale;
      this._publish();
      renderer.setRenderTarget(this.write);
      renderer.render(this.pass,flatCamera);
      [this.read,this.write]=[this.write,this.read];
      this.spare.push(step);
    }
    this.queue.length=0;
    this._publish();
    renderer.setRenderTarget(target);
    return ran;
  }

  dispose(){this.read?.dispose();this.write?.dispose();this.read=this.write=null}
}
