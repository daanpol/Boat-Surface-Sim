import * as T from 'three';

// What the glass and the sensor add to the picture: scattered light, the
// exposure of a camera operator and a trace of flare when the sun is in frame.
//
// The bloom is energy conserving. Every pixel gives a few percent of its light
// to its surroundings, with the falloff of a real lens (a narrow core, then
// roughly the inverse square of the angle). There is no threshold: a white
// deck does not glow, a sun glint a hundred times brighter does.
const vertex='varying vec2 tex;void main(){tex=.5+.5*position.xy;gl_Position=vec4(position.xy,0.,1.);}';
const levels=6;

const shrink=/* glsl */`
varying vec2 tex;
uniform sampler2D source;
uniform bool first;
float weight(vec3 c){return first?1./(1.+.25*max(c.r,max(c.g,c.b))):1.;}
void main(){
  // Thirteen taps in five overlapping boxes. The first level weighs each box
  // by its brightness, so a one-pixel glint does not flash up as a disc.
  vec2 px=1./vec2(textureSize(source,0));
  vec3 a=textureLod(source,tex+px*vec2(-2.,2.),0.).rgb,b=textureLod(source,tex+px*vec2(0.,2.),0.).rgb,c=textureLod(source,tex+px*vec2(2.,2.),0.).rgb;
  vec3 d=textureLod(source,tex+px*vec2(-2.,0.),0.).rgb,e=textureLod(source,tex,0.).rgb,f=textureLod(source,tex+px*vec2(2.,0.),0.).rgb;
  vec3 g=textureLod(source,tex+px*vec2(-2.,-2.),0.).rgb,h=textureLod(source,tex+px*vec2(0.,-2.),0.).rgb,i=textureLod(source,tex+px*vec2(2.,-2.),0.).rgb;
  vec3 j=textureLod(source,tex+px*vec2(-1.,1.),0.).rgb,k=textureLod(source,tex+px*vec2(1.,1.),0.).rgb;
  vec3 l=textureLod(source,tex+px*vec2(-1.,-1.),0.).rgb,m=textureLod(source,tex+px*vec2(1.,-1.),0.).rgb;
  vec3 b0=(j+k+l+m)*.25,b1=(a+b+d+e)*.25,b2=(b+c+e+f)*.25,b3=(d+e+g+h)*.25,b4=(e+f+h+i)*.25;
  float w0=.5*weight(b0),w1=.125*weight(b1),w2=.125*weight(b2),w3=.125*weight(b3),w4=.125*weight(b4);
  vec3 sum=(b0*w0+b1*w1+b2*w2+b3*w3+b4*w4)/(w0+w1+w2+w3+w4);
  gl_FragColor=vec4(min(max(sum,vec3(0.)),vec3(4000.)),1.);
}`;
const grow=/* glsl */`
varying vec2 tex;
uniform sampler2D source,finer;
uniform float share; // of the finer level in the result
void main(){
  vec2 px=1./vec2(textureSize(source,0));
  vec3 s=4.*textureLod(source,tex,0.).rgb;
  s+=2.*(textureLod(source,tex+vec2(px.x,0.),0.).rgb+textureLod(source,tex-vec2(px.x,0.),0.).rgb
        +textureLod(source,tex+vec2(0.,px.y),0.).rgb+textureLod(source,tex-vec2(0.,px.y),0.).rgb);
  s+=textureLod(source,tex+px,0.).rgb+textureLod(source,tex-px,0.).rgb
    +textureLod(source,tex+vec2(px.x,-px.y),0.).rgb+textureLod(source,tex+vec2(-px.x,px.y),0.).rgb;
  gl_FragColor=vec4(mix(s/16.,textureLod(finer,tex,0.).rgb,share),1.);
}`;

// Two meters, one for the boat and one for everything else. In the cockpit the
// operator lifts the dark interior a little, never more than a fill light would.
const meter=/* glsl */`
varying vec2 tex;
uniform sampler2D source,tags;
uniform bool inside;
void main(){
  vec4 sum=vec4(0.);
  for(int j=0;j<3;j++)for(int i=0;i<3;i++){
    vec2 uv=tex+(vec2(i,j)-1.)/vec2(192.,108.);
    float l=dot(max(textureLod(source,uv,0.).rgb,vec3(0.)),vec3(.2126,.7152,.0722));
    float tag=textureLod(tags,uv,0.).a,boat=inside&&tag>.79?1.:0.;
    // The upper sky and the frame edge count less, as in a broadcast meter.
    vec2 q=uv*2.-1.;
    float w=(1.-.55*dot(q*vec2(.7,1.),q*vec2(.7,1.)))*(tag<.01?.55:1.);
    float e=log2(clamp(l,.0002,24.));
    sum+=w*vec4(e*(1.-boat),1.-boat,e*boat,boat);
  }
  gl_FragColor=sum/9.;
}`;
const adapt=/* glsl */`
uniform sampler2D metered,last;
uniform float base,dt,span;
uniform bool on,cut,inside;
void main(){
  vec4 m=textureLod(metered,vec2(.5),20.),old=texelFetch(last,ivec2(0),0);
  float outer=m.y>.02?m.x/m.y:-2.,inner=m.w>.02?m.z/m.w:outer;
  // Follow the light only part of the way: dusk stays darker than noon.
  float want=clamp(.52*(-1.75-outer),-1.1,2.4)*span;
  float lift=inside?clamp(.62*(outer-inner)-.55,0.,1.25)*span:0.;
  if(!on){want=0.;lift=0.;}
  // An iris closes faster than it opens.
  if(!cut){
    want=mix(old.x,want,1.-exp(-dt*(want<old.x?2.6:1.1)));
    lift=mix(old.y,lift,1.-exp(-dt*2.));
  }
  gl_FragColor=vec4(want,lift,exp2(want)*base,exp2(want+lift)*base);
}`;

const pass=(name,fragmentShader,uniforms)=>new T.ShaderMaterial({name,uniforms,vertexShader:vertex,fragmentShader,
  depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false});
const target=(w,h,options={})=>new T.WebGLRenderTarget(w,h,{type:T.HalfFloatType,minFilter:T.LinearFilter,magFilter:T.LinearFilter,
  generateMipmaps:false,depthBuffer:false,colorSpace:T.LinearSRGBColorSpace,...options});

export class Lens{
  constructor(){
    const U=value=>({value});
    // The glare needs no alpha. 32 bits a pixel are enough for blurred light.
    const packed={format:T.RGBFormat,type:T.UnsignedInt101111Type};
    this.down=Array.from({length:levels},()=>target(1,1,packed));
    this.up=Array.from({length:levels-1},()=>target(1,1,packed));
    this.down.forEach((t,i)=>t.texture.name='Glare '+i);
    this.up.forEach((t,i)=>t.texture.name='Glare sum '+i);
    this.shrink=pass('Glare down',shrink,{source:U(null),first:U(false)});
    this.grow=pass('Glare up',grow,{source:U(null),finer:U(null),share:U(.5)});
    this.light=target(64,36,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
    this.light.texture.name='Light meter';
    this.now=target(1,1,{minFilter:T.NearestFilter,magFilter:T.NearestFilter});
    this.last=target(1,1,{minFilter:T.NearestFilter,magFilter:T.NearestFilter});
    this.now.texture.name=this.last.texture.name='Exposure';
    this.meter=pass('Light meter',meter,{source:U(null),tags:U(null),inside:U(false)});
    this.adapt=pass('Exposure',adapt,{metered:U(this.light.texture),last:U(null),base:U(1),dt:U(0),span:U(1),on:U(false),cut:U(true),inside:U(false)});
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    this.screen=new T.Mesh(geometry,this.shrink);
    this.screen.frustumCulled=false;
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    this.cut=true;
  }
  get glare(){return this.up[0].texture}
  get exposure(){return this.now.texture}
  reset(){this.cut=true}
  _draw(renderer,material,to){
    this.screen.material=material;
    renderer.setRenderTarget(to);
    renderer.render(this.screen,this.camera);
  }
  // frame: linear picture with spray and air. tags: scene texture with the
  // surface tag. A paused picture keeps the exposure it had.
  render(renderer,frame,tags,size,{base,auto,inside,dt,paused}){
    const old=renderer.getRenderTarget(),clear=renderer.autoClear;
    renderer.autoClear=false;
    try{
      let w=size.x,h=size.y,source=frame;
      const s=this.shrink.uniforms,g=this.grow.uniforms;
      for(let i=0;i<levels;i++){
        w=Math.max(2,Math.ceil(w/2));h=Math.max(2,Math.ceil(h/2));
        this.down[i].setSize(w,h);
        s.source.value=source;s.first.value=i===0;
        this._draw(renderer,this.shrink,this.down[i]);
        source=this.down[i].texture;
      }
      for(let i=levels-2;i>=0;i--){
        const d=this.down[i];
        this.up[i].setSize(d.width,d.height);
        g.source.value=source;g.finer.value=d.texture;g.share.value=i===0?.46:.42;
        this._draw(renderer,this.grow,this.up[i]);
        source=this.up[i].texture;
      }
      const a=this.adapt.uniforms;
      const changed=a.base.value!==base||a.on.value!==auto||a.inside.value!==inside;
      if(paused&&!this.cut&&!changed)return;
      const m=this.meter.uniforms;
      m.source.value=this.down[1].texture;m.tags.value=tags;m.inside.value=inside;
      this._draw(renderer,this.meter,this.light);
      const swap=this.last;this.last=this.now;this.now=swap;
      a.last.value=this.last.texture;a.base.value=base;a.on.value=auto;
      a.cut.value=this.cut||a.inside.value!==inside;a.inside.value=inside;a.dt.value=paused?0:Math.min(.1,dt);
      this._draw(renderer,this.adapt,this.now);
      this.cut=false;
    }finally{renderer.autoClear=clear;renderer.setRenderTarget(old)}
  }
  dispose(){
    for(const t of [...this.down,...this.up,this.light,this.now,this.last])t.dispose();
    for(const m of [this.shrink,this.grow,this.meter,this.adapt])m.dispose();
    this.screen.geometry.dispose();
  }
}

// Ghosts of a zoom lens on the line through the sun and the image centre, and
// the faint veil around it. sun: position in the picture (0..1) and its
// visible share.
export const flareGLSL=/* glsl */`
float ghostDisc(vec2 p,vec2 c,float r,float soft){
  vec2 d=p-c;
  // Seven aperture blades, rounded.
  float a=atan(d.y,d.x),e=cos(.448799-abs(mod(a,.897598)-.448799))/.9009;
  return 1.-smoothstep(r*(1.-soft),r,length(d)*mix(1.,e,.55));
}
vec3 lensFlare(vec2 uv,vec3 sun,vec3 tint){
  if(sun.z<=.002)return vec3(0.);
  vec2 k=vec2(aspect,1.),p=(uv-.5)*k,s=(sun.xy-.5)*k;
  float away=length(s);
  vec3 sum=vec3(0.);
  sum+=vec3(.30,.52,.42)*ghostDisc(p,-.34*s,.035,.25)*.55;
  sum+=vec3(.55,.38,.22)*ghostDisc(p,-.62*s,.085,.12)*.30;
  sum+=vec3(.22,.36,.62)*ghostDisc(p,-1.08*s,.16,.10)*.20;
  sum+=vec3(.60,.30,.18)*ghostDisc(p,.42*s,.018,.5)*.50;
  float ring=length(p+.86*s);
  sum+=vec3(.42,.34,.20)*smoothstep(.030,.0,abs(ring-.235))*.16;
  vec2 q=p-s;
  float veil=.055/(1.+26.*dot(q,q));
  return tint*sun.z*(sum*.022*smoothstep(.06,.45,away)+veil*vec3(1.,.93,.84));
}
`;
