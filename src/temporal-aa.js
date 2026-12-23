import * as T from 'three';
import {depthGLSL,depthPlanes} from './scene-depth.js';
import {tagGLSL} from './surface-tag.js';

// Eight stratified points in sixteenths of a pixel. Each axis covers
// all eight strata with a zero mean, including at a panel offset.
const taps=[[1,-3],[-1,3],[5,1],[-3,-5],[-5,5],[-7,-1],[3,7],[7,-7]];

const vertex=/* glsl */`
varying vec2 uv0;
void main(){
  uv0=position.xy*.5+.5;
  gl_Position=vec4(position.xy,0.,1.);
}`;

// Where was this surface one exposure ago? The boat moves as one rigid body,
// the sea has its vertical speed in the tag, everything else stands still.
// Parts without a tag belong to the boat only inside its bounds.
export const motionGLSL=/* glsl */`
uniform mat4 worldMotion,boatMotion,clipToBoat;
uniform vec4 verticalMotion,worldW;
uniform vec3 boatMin,boatMax;
uniform bool crewOn;
uniform sampler2D crewMotion; // uv now minus uv one exposure ago
bool ridesBoat(vec4 clip,float tag){
  if(isCrew(tag))return true;
  if(tag<.79)return false;
  if(tag<.995)return true;
  vec4 p=clipToBoat*clip;
  vec3 q=p.xyz/p.w;
  return all(greaterThan(q,boatMin))&&all(lessThan(q,boatMax));
}
vec4 priorClip(vec4 clip,float tag){
  if(ridesBoat(clip,tag))return boatMotion*clip;
  vec4 old=worldMotion*clip;
  if(isSea(tag))old+=verticalMotion*((tag-.25)*25.*dot(worldW,clip));
  return old;
}
`;

const fragment=/* glsl */`
${depthGLSL}
${tagGLSL}
varying vec2 uv0;
uniform sampler2D sceneColour,sceneDepth,lastColour;
uniform bool reuse;
uniform vec2 jitter,lastJitter;
uniform vec3 lens; // distance from nearness, and the angle of one pixel
${motionGLSL}

// Work in HDR YCoCg, compressed so that one glint among nine pixels cannot
// outweigh the other eight. Clip along the ray from the neighbourhood mean,
// so a highlight cannot leave a coloured fringe across the hull.
vec3 toYCoCg(vec3 c){
  return vec3(.25*c.r+.5*c.g+.25*c.b,.5*(c.r-c.b),.5*c.g-.25*(c.r+c.b));
}
vec3 toRGB(vec3 c){return vec3(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z);}
const float knee=.35;
vec3 squeeze(vec3 rgb){vec3 c=toYCoCg(rgb);return c/(1.+knee*max(0.,c.x));}
vec3 expand(vec3 c){return toRGB(c/max(.02,1.-knee*c.x));}
vec3 clipHistory(vec3 h,vec3 mean,vec3 lo,vec3 hi){
  vec3 delta=h-mean;
  vec3 span=mix(mean-lo,hi-mean,step(vec3(0.),delta));
  vec3 q=abs(delta)/max(span,vec3(.00001));
  return mean+delta/max(1.,max(q.r,max(q.g,q.b)));
}
// The history keeps its distance in octaves, 0 to 48 stored as 0 to 1. Half
// floats resolve one percent of it from the dashboard to the far mountains.
float octaves(float near){return near>0.?clamp(-log2(near),0.,40.):48.;}
uniform float slack; // octaves that an 8-bit history cannot tell apart

// Catmull-Rom from five bilinear taps. A plain bilinear lookup would soften
// the picture a little more with every frame in motion.
vec4 readHistory(vec2 uv,vec2 size){
  vec2 p=uv*size,centre=floor(p-.5)+.5,f=p-centre,f2=f*f,f3=f2*f;
  vec2 w0=-.5*f3+f2-.5*f,w1=1.5*f3-2.5*f2+1.,w2=-1.5*f3+2.*f2+.5*f,w3=.5*f3-.5*f2;
  vec2 w12=w1+w2,c12=(centre+w2/w12)/size,c0=(centre-1.)/size,c3=(centre+2.)/size;
  vec4 sum=textureLod(lastColour,c12,0.)*(w12.x*w12.y);
  sum+=textureLod(lastColour,vec2(c12.x,c0.y),0.)*(w12.x*w0.y);
  sum+=textureLod(lastColour,vec2(c0.x,c12.y),0.)*(w0.x*w12.y);
  sum+=textureLod(lastColour,vec2(c3.x,c12.y),0.)*(w3.x*w12.y);
  sum+=textureLod(lastColour,vec2(c12.x,c3.y),0.)*(w12.x*w3.y);
  float total=w12.x*w12.y+w12.x*w0.y+w0.x*w12.y+w3.x*w12.y+w12.x*w3.y;
  return max(sum/total,vec4(0.));
}
void main(){
  ivec2 pixel=ivec2(gl_FragCoord.xy),size=textureSize(sceneColour,0),top=size-1;
  vec4 c=texelFetch(sceneColour,pixel,0);
  float here=nearness(textureLod(sceneDepth,uv0,0.).r);
  gl_FragColor=vec4(c.rgb,octaves(here)/48.);
  if(!reuse||isLive(c.a))return;

  // An edge moves with the surface in front of it. Take depth and tag from
  // the nearest of the five closest pixels.
  float front=here,back=here,tag=c.a;
  vec2 shift=vec2(0.);
  for(int i=0;i<4;i++){
    vec2 d=vec2(i==0?1.:i==1?-1.:0.,i==2?1.:i==3?-1.:0.);
    float n=nearness(textureLod(sceneDepth,uv0+d/vec2(size),0.).r);
    back=min(back,n);
    if(n>front*1.02){
      vec4 other=texelFetch(sceneColour,clamp(pixel+ivec2(d),ivec2(0),top),0);
      if(!isLive(other.a)){front=n;tag=other.a;shift=d/vec2(size);}
    }
  }
  // The matrices contain both projection shifts. Reproject the *centre*
  // of the output pixel and remove the previous shift for a stable
  // history lookup. Otherwise a stationary view would drift every frame.
  vec2 at=uv0+shift;
  vec4 clip=vec4((at+jitter)*2.-1.,clipDepth(windowDepth(front)),1.);
  vec4 old=priorClip(clip,tag);
  if(old.w<=.0001)return;
  vec2 uv=old.xy*(.5/old.w)+.5-lastJitter-shift;
  if(crewOn&&isCrew(tag))uv=uv0-textureLod(crewMotion,at,0.).xy;
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))return;
  float speed=length((uv-uv0)*vec2(size));
  bool water=isSea(tag);

  // Statistics of the neighbourhood, with less weight on the corners.
  vec3 curr=squeeze(c.rgb),lo=curr,hi=curr,sum=vec3(0.),squares=vec3(0.);
  float total=0.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec3 n=squeeze(texelFetch(sceneColour,clamp(pixel+ivec2(i,j),ivec2(0),top),0).rgb);
    float w=(i==0?1.:.7)*(j==0?1.:.7);
    lo=min(lo,n);hi=max(hi,n);sum+=w*n;squares+=w*n*n;total+=w;
  }
  vec3 mean=sum/total,sigma=sqrt(max(vec3(0.),squares/total-mean*mean));

  vec4 past=readHistory(uv,vec2(size));
  // Was this surface visible before? Compare distances along the view.
  float before=octaves(max(0.,old.z/old.w));
  #ifndef USE_REVERSED_DEPTH_BUFFER
    before=octaves(max(0.,.5-.5*old.z/old.w));
  #endif
  float gap=max(0.,abs(past.a*48.-before)-slack);
  float still=1.-smoothstep(.05,.70,speed);
  // At rest the jitter alone lets a subpixel silhouette come and go. Accept
  // the other side of an edge while that surface is still in sight here.
  float outside=abs(past.a*48.-clamp(past.a*48.,octaves(front),octaves(back)));
  float trust=max(1.-smoothstep(.05,.22,gap),.85*still*step(outside,.06+slack));
  if(trust<.01)return;
  vec3 history=squeeze(past.rgb);
  float width=mix(1.5,water?.95:1.15,smoothstep(.3,6.,speed));
  vec3 stable=clipHistory(history,mean,max(lo,mean-width*sigma),min(hi,mean+width*sigma));

  // Whitecaps and sun glitter are not rigid surfaces. Limit their history
  // when the brightness changes. The plume is composited later, so it leaves
  // no temporal trail.
  float change=length(history-curr)/(.05+curr.x+history.x);
  float reactive=smoothstep(.14,.8,change);
  // The sea filters its own slopes. Where a pixel covers less than a couple
  // of centimetres, ripples outrun the history and would smear.
  float footprint=lens.z*lens.x/(front+lens.y);
  float keep=water?mix(.30,.80,smoothstep(.004,.03,footprint)):isLeaf(tag)?.86:.93;
  keep*=1.-reactive*(water?.70:mix(.30,.08,still));
  keep*=1.-(water?.35:.20)*smoothstep(3.,40.,speed);
  gl_FragColor.rgb=max(vec3(0.),expand(mix(curr,stable,keep*trust)));
}`;

function makeTarget(width,height,source){
  const target=new T.WebGLRenderTarget(width,height,{
    type:source.type,format:T.RGBAFormat,colorSpace:T.LinearSRGBColorSpace,
    minFilter:T.LinearFilter,magFilter:T.LinearFilter,generateMipmaps:false,depthBuffer:false
  });
  target.texture.name='Temporal history';
  return target;
}

export class TemporalAA {
  constructor(){
    this.projection=new T.Matrix4();
    this.inverse=new T.Matrix4();
    this.jitter=new T.Vector2();
    this.lastJitter=new T.Vector2();
    this.jitterDelta=new T.Vector2();
    this.reset();
  }

  begin(camera,width,height,active){
    if(this.owner)this.end();
    if(!active||width<1||height<1){this.reset();return}
    this.owner=camera;
    this.projection.copy(camera.projectionMatrix);
    this.inverse.copy(camera.projectionMatrixInverse);
    const [x,y]=taps[this.index];
    this.index=(this.index+1)%taps.length;
    this.jitter.set(x/(16*width),y/(16*height));
    if(this.ready)this.jitterDelta.subVectors(this.lastJitter,this.jitter);
    else this.jitterDelta.set(0,0);
    // Add the desired NDC offset times clip.w to clip.xy. This keeps
    // existing asymmetric frusta and camera view offsets intact.
    const m=camera.projectionMatrix.elements;
    for(let i=0;i<16;i+=4){
      m[i]+=2*this.jitter.x*m[i+3];
      m[i+1]+=2*this.jitter.y*m[i+3];
    }
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
  end(){
    if(!this.owner)return;
    this.owner.projectionMatrix.copy(this.projection);
    this.owner.projectionMatrixInverse.copy(this.inverse);
    this.owner=null;
  }
  reset(){
    this.index=0;
    this.ready=false;
    this.jitterDelta.set(0,0);
  }

  _init(motion){
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    const tri=new T.BufferGeometry();
    tri.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    const U=value=>({value});
    this.uniforms={...motion.uniforms,sceneColour:U(null),sceneDepth:U(null),lastColour:U(null),
      reuse:U(false),jitter:U(this.jitter),lastJitter:U(this.lastJitter),slack:U(0),lens:U(new T.Vector3())};
    this.screen=new T.Mesh(tri,new T.ShaderMaterial({
      name:'Temporal resolve',uniforms:this.uniforms,vertexShader:vertex,fragmentShader:fragment,
      depthTest:false,depthWrite:false,toneMapped:false,blending:T.NoBlending
    }));
    this.screen.frustumCulled=false;
  }
  // The result holds linear colour and, in alpha, the distance of each pixel. The surface tag stays in the scene texture.
  resolve(renderer,texture,sceneDepth,motion,state){
    if(!this.owner||state.paused||state.inspect){
      this.reset();
      return texture;
    }
    if(!this.screen)this._init(motion);
    const {width,height}=texture.image;
    if(!this.history||this.history.width!==width||this.history.height!==height||
       this.history.texture.type!==texture.type){
      this.ready=false;
      this.history?.dispose();
      this.write?.dispose();
      this.history=makeTarget(width,height,texture);
      this.write=makeTarget(width,height,texture);
    }
    const u=this.uniforms;
    u.sceneColour.value=texture;
    depthPlanes(this.owner,u.lens.value);
    u.lens.value.z=2/(this.projection.elements[5]*texture.image.height);
    u.slack.value=texture.type===T.UnsignedByteType?.2:0;
    u.sceneDepth.value=sceneDepth;
    u.reuse.value=this.ready&&motion.valid;
    u.lastColour.value=u.reuse.value?this.history.texture:texture;
    const previous=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(this.write);
      renderer.render(this.screen,this.camera);
    }finally{renderer.setRenderTarget(previous)}
    const old=this.history;
    this.history=this.write;
    this.write=old;
    this.lastJitter.copy(this.jitter);
    this.ready=true;
    return this.history.texture;
  }
  dispose(){
    this.end();this.reset();
    this.history?.dispose();
    this.write?.dispose();
    this.screen?.geometry.dispose();
    this.screen?.material.dispose();
    this.screen=this.uniforms=this.history=this.write=null;
  }
}
