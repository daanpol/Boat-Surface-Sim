import * as T from 'three';
import {screenPass,flatCamera} from './parcels.js';
import {stateGLSL} from './kernel.js';

// White water on the surface, in two squares of one texture:
//   near  follows the transom and is drawn afresh from stamps every picture
//   far   stays planted in the world, collects landing spray and fades slowly
// R froth, G bubbles below the surface, B crest height (near) or froth x age
// (far), A agitation. One sampler for the water, which has none to spare.
export const farSpan=320;
export const farSize=896;

// Keep what is left of the old foam. Shifts are whole texels, so nothing blurs.
const fadeShader=/* glsl */`
layout(location=0) out vec4 foam;
uniform sampler2D before;
uniform ivec2 origin,shift;
uniform vec3 keep;         // froth, bubbles, seconds passed
void main(){
  ivec2 at=ivec2(gl_FragCoord.xy)-origin+shift;
  if(any(lessThan(at,ivec2(0)))||any(greaterThanEqual(at,ivec2(${farSize})))){foam=vec4(0.);return;}
  vec4 old=texelFetch(before,at+origin,0);
  old.b+=old.r*keep.z;
  foam=vec4(old.rb*keep.x,0.,0.).xzyw+vec4(0.,old.g*keep.y,0.,0.);
}`;

// Every parcel that met the sea since the last picture leaves a round patch.
const landVertex=/* glsl */`
${stateGLSL}
uniform vec2 ticks;        // steps after the first, up to the second
uniform vec3 farRect;      // centre x and z, 1 / span
uniform vec4 farBox;       // offset and scale of the square in clip space
uniform vec3 familyGain;
out vec2 spot;
flat out vec2 load;
void main(){
  gl_Position=vec4(2.,2.,2.,1.);
  int id=gl_VertexID>>2;
  ivec2 at=ivec2(id%textureSize(parcelA,0).x,id/textureSize(parcelA,0).x);
  vec4 d=texelFetch(parcelD,at,0),c=texelFetch(parcelC,at,0);
  if(kindOf(c)==MIST||d.w<=ticks.x||d.w>ticks.y)return;
  vec4 a=texelFetch(parcelA,at,0);
  float seed=seedOf(c),r=kindOf(c)==DROP?.30:.42+.50*seed+1.2*c.x;
  vec2 q=(a.xz-farRect.xy)*farRect.z;
  if(any(greaterThan(abs(q),vec2(.49))))return;
  spot=vec2(gl_VertexID&1,(gl_VertexID>>1)&1)*2.-1.;
  // Cross section of the drops spread over the patch.
  float cover=min(1.,(kindOf(c)==DROP?9.:1.)*c.y*familyGain[familyOf(c)]*.95493/(r*r));
  load=cover*vec2(.62,.80);
  gl_Position=vec4(farBox.xy+farBox.zw*(2.*q+2.*spot*r*farRect.z),0.,1.);
}`;
const landFragment=/* glsl */`
layout(location=0) out vec4 foam;
in vec2 spot;
flat in vec2 load;
void main(){
  float r=1.-dot(spot,spot);
  if(r<=0.)discard;
  foam=vec4(load*r*r,0.,0.);
}`;

const stampVertex=/* glsl */`
in vec3 stampPlace;        // x, z, radius in m
in vec4 stampLoad;
uniform vec3 square;       // centre x and z, 1 / span
uniform vec4 box;          // offset and scale of the square in clip space
out vec2 spot;
flat out vec4 load;
void main(){
  spot=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  load=stampLoad;
  vec2 q=(stampPlace.xy-square.xy)*square.z;
  gl_Position=vec4(box.xy+box.zw*(2.*q+2.*spot*stampPlace.z*square.z),0.,1.);
}`;
const stampFragment=/* glsl */`
layout(location=0) out vec4 foam;
in vec2 spot;
flat in vec4 load;
void main(){
  float d=1.-dot(spot,spot);
  if(d<=0.)discard;
  foam=load*(d*d*(3.-2.*d));
}`;

const blend=(equation,a=T.OneFactor,b=T.OneFactor)=>({transparent:true,depthTest:false,depthWrite:false,toneMapped:false,side:T.DoubleSide,
  blending:T.CustomBlending,blendEquation:equation,blendSrc:a,blendDst:b,blendSrcAlpha:a,blendDstAlpha:b});

export class FoamMap{
  // capacity is the number of stamps in one picture.
  constructor(near,capacity){
    this.near=near;this.capacity=capacity;
    this.width=near+farSize;this.height=Math.max(near,farSize);
    const make=()=>{
      const t=new T.WebGLRenderTarget(this.width,this.height,{type:T.HalfFloatType,format:T.RGBAFormat,
        minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:false,generateMipmaps:false});
      t.texture.name='White water';
      return t;
    };
    this.read=make();this.write=make();
    const U=value=>({value}),box=(x,size)=>new T.Vector4((2*x+size)/this.width-1,size/this.height-1,size/this.width,size/this.height);
    this.uniforms={before:U(null),origin:U(new T.Vector2(near,0)),shift:U(new T.Vector2()),keep:U(new T.Vector3()),
      ticks:U(new T.Vector2()),farRect:U(new T.Vector3(0,0,1/farSpan)),farBox:U(box(near,farSize)),
      nearRect:U(new T.Vector3())};
    this.fade=screenPass('Foam history',fadeShader,this.uniforms);
    const mesh=(name,geometry,vertexShader,fragmentShader,options,extra)=>{
      const m=new T.Mesh(geometry,new T.ShaderMaterial({name,vertexShader,fragmentShader,uniforms:{...this.uniforms,...extra},glslVersion:T.GLSL3,...options}));
      m.frustumCulled=false;
      return m;
    };
    // Round stamps, once for the wash that is drawn afresh around the boat and
    // once for foam that stays behind in the world.
    const stamps=(name,count,options,rect,place)=>{
      const quad=new T.InstancedBufferGeometry(),data=new T.InstancedInterleavedBuffer(new Float32Array(7*count),7).setUsage(T.DynamicDrawUsage);
      quad.setIndex([0,1,2,2,1,3]);
      quad.setAttribute('stampPlace',new T.InterleavedBufferAttribute(data,3,0));
      quad.setAttribute('stampLoad',new T.InterleavedBufferAttribute(data,4,3));
      const m=mesh(name,quad,stampVertex,stampFragment,options,{square:rect,box:U(place)});
      return {mesh:m,data,capacity:count,count:0};
    };
    this.wash=stamps('Wake stamps',capacity,blend(T.MaxEquation),this.uniforms.nearRect,box(0,near));
    this.trail=stamps('Wake foam left behind',256,blend(T.AddEquation),this.uniforms.farRect,box(near,farSize));
    this.landing=mesh('Landing spray',new T.BufferGeometry(),landVertex,landFragment,blend(T.AddEquation));
    this.reset();
  }

  // Parcels of the spray field. Their state textures change places every step.
  watch(state,gain,quads){
    if(this.landing.geometry===quads)return;
    Object.assign(this.landing.material.uniforms,state,{familyGain:gain});
    this.landing.geometry=quads;
  }

  reset(){this.blank=true;this.wash.count=this.trail.count=0;this.lastTick=0}

  begin(){this.wash.count=this.trail.count=0}
  _put(list,x,z,radius,a,b,c,d){
    if(list.count===list.capacity)return;
    const v=list.data.array,i=7*list.count++;
    v[i]=x;v[i+1]=z;v[i+2]=radius;v[i+3]=a;v[i+4]=b;v[i+5]=c;v[i+6]=d;
  }
  stamp(x,z,radius,froth,air,crest,agitation){this._put(this.wash,x,z,radius,froth,air,crest,agitation)}
  // Adds to the foam in the world. Ages and fades from here on.
  leave(x,z,radius,froth,air){this._put(this.trail,x,z,radius,froth,air,0,0)}
  _drawStamps(renderer,list){
    if(!list.count)return;
    list.data.clearUpdateRanges();list.data.addUpdateRange(0,7*list.count);list.data.needsUpdate=true;
    list.mesh.geometry.instanceCount=list.count;
    renderer.render(list.mesh,flatCamera);
  }

  // x, z: middle of the far square. keep: share of froth and bubbles left.
  update(renderer,{x,z,dt,keepFroth,keepAir,tick,near}){
    const u=this.uniforms,texel=farSpan/farSize,rect=u.farRect.value;
    x=Math.round(x/texel)*texel;z=Math.round(z/texel)*texel;
    if(this.blank)u.keep.value.set(0,0,0);else u.keep.value.set(keepFroth,keepAir,dt);
    u.shift.value.set(Math.round((x-rect.x)/texel),Math.round((z-rect.y)/texel));
    rect.set(x,z,1/farSpan);
    const target=renderer.getRenderTarget(),automatic=renderer.autoClear;
    renderer.autoClear=false;
    u.before.value=this.blank?null:this.read.texture;
    renderer.setRenderTarget(this.write);
    if(this.blank){renderer.setClearColor(0,0);renderer.clear(true,false,false);this.write.scissorTest=false}
    const part=(x0,size,draw)=>{
      this.write.viewport.set(0,0,this.width,this.height);
      this.write.scissor.set(x0,0,size,size);this.write.scissorTest=true;
      renderer.setRenderTarget(this.write);
      draw();
    };
    part(this.near,farSize,()=>{
      if(!this.blank)renderer.render(this.fade,flatCamera);
      if(tick>this.lastTick&&this.landing.geometry.index){
        u.ticks.value.set(this.lastTick,tick);
        renderer.render(this.landing,flatCamera);
      }
      this._drawStamps(renderer,this.trail);
    });
    part(0,this.near,()=>{
      renderer.setClearColor(0,0);renderer.clear(true,false,false);
      if(!near)return;
      u.nearRect.value.copy(near);
      this._drawStamps(renderer,this.wash);
    });
    this.write.scissorTest=false;
    renderer.setRenderTarget(target);renderer.autoClear=automatic;
    [this.read,this.write]=[this.write,this.read];
    this.lastTick=tick;this.blank=false;
  }

  get texture(){return this.read.texture}

  dispose(){
    this.read.dispose();this.write.dispose();
    this.fade.geometry.dispose();this.fade.material.dispose();
    for(const {mesh} of [this.wash,this.trail]){mesh.geometry.dispose();mesh.material.dispose()}
    this.landing.material.dispose();
  }
}
