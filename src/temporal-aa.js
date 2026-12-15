import * as T from 'three';

// Eight stratified points in sixteenths of a pixel. Each axis covers
// all eight strata with a zero mean, including at a panel offset.
const taps=[[1,-3],[-1,3],[5,1],[-3,-5],[-5,5],[-7,-1],[3,7],[7,-7]];

const vertex=/* glsl */`
varying vec2 uv0;
void main(){
  uv0=position.xy*.5+.5;
  gl_Position=vec4(position.xy,0.,1.);
}`;

const fragment=/* glsl */`
varying vec2 uv0;
uniform sampler2D sceneColour,sceneDepth,lastColour,lastDepth;
uniform bool reuse;
uniform vec2 jitter,lastJitter;
uniform mat4 worldMotion,boatMotion;
uniform vec4 verticalMotion,worldW;

// Work in HDR YCoCg. Clip along the ray from the neighbourhood mean
// so e.g. a highlight cannot leave a coloured fringe across the hull.
vec3 toYCoCg(vec3 c){
  return vec3(.25*c.r+.5*c.g+.25*c.b,.5*(c.r-c.b),.5*c.g-.25*(c.r+c.b));
}
vec3 toRGB(vec3 c){return vec3(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z);}
vec3 clipHistory(vec3 h,vec3 mean,vec3 lo,vec3 hi){
  vec3 delta=h-mean;
  vec3 span=mix(mean-lo,hi-mean,step(vec3(0.),delta));
  vec3 q=abs(delta)/max(span,vec3(.00001));
  return mean+delta/max(1.,max(q.r,max(q.g,q.b)));
}
void main(){
  ivec2 pixel=ivec2(gl_FragCoord.xy),size=textureSize(sceneColour,0);
  vec4 c=texelFetch(sceneColour,pixel,0);
  // The underwater depth pass can have a different render scale.
  float z=texture2D(sceneDepth,uv0).r;
  gl_FragDepth=z;
  gl_FragColor=c;
  if(!reuse)return;

  // The matrices contain both projection shifts. Reproject the *centre*
  // of the output pixel and remove the previous shift for a stable
  // history lookup. Otherwise a stationary view would drift every frame.
  bool water=c.a>.015&&c.a<.49&&z<1.;
  bool hull=c.a>.52;
  vec4 clip=vec4((uv0+jitter)*2.-1.,z*2.-1.,1.);
  vec4 old=hull?boatMotion*clip:worldMotion*clip;
  if(water)old+=verticalMotion*((c.a-.25)*25.*dot(worldW,clip));
  if(old.w<=.0001)return;
  vec3 prior=old.xyz*(.5/old.w)+.5;
  vec2 uv=prior.xy-lastJitter;
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.)))||
     prior.z<0.||prior.z>1.00001)return;
  float speed=length((uv-uv0)*vec2(size));

  // Sample previous colour and depth as a pair. This also supplies
  // filtered history when the device cannot linearly filter RGBA32F.
  vec2 grid=uv*vec2(size)-.5,f=fract(grid);
  ivec2 origin=ivec2(floor(grid));
  vec3 history=vec3(0.);
  float coverage=0.;
  float stationary=1.-smoothstep(.05,.70,speed);
  vec2 rangeZ=vec2(z);
  if(stationary>0.){
    // At rest allow a sample on the other side of a subpixel silhouette
    // only if that surface is still present in the current neighbourhood.
    for(int i=0;i<4;i++){
      vec2 offset=i<2?vec2(1.,0.):vec2(0.,1.);
      float other=textureLod(sceneDepth,uv0+offset*(i%2==0?1.:-1.)/vec2(size),0.).r;
      rangeZ=vec2(min(rangeZ.x,other),max(rangeZ.y,other));
    }
  }
  for(int i=0;i<4;i++){
    ivec2 corner=ivec2(i%2,i/2);
    ivec2 p=clamp(origin+corner,ivec2(0),size-1);
    vec2 k=mix(1.-f,f,vec2(corner));
    float prevZ=texelFetch(lastDepth,p,0).r;
    vec4 prev=texelFetch(lastColour,p,0);
    // Compare relative eye depths using reverse window depth. At a
    // stationary silhouette, jitter itself alternates visibility. Permit
    // those subpixel samples, with the current neighbourhood as a guard.
    float diff=abs(prevZ-prior.z)/max(.000002,1.-min(prevZ,prior.z));
    float gate=1.-smoothstep(.018,.075,diff);
    if((prev.a>.52)!=hull)gate=0.;
    float outside=abs(prevZ-clamp(prevZ,rangeZ.x,rangeZ.y));
    float edge=stationary*step(outside,max(.000002,.02*(1.-prevZ)));
    float w=k.x*k.y*max(gate,.78*edge);
    history+=w*prev.rgb;
    coverage+=w;
  }
  if(coverage<.01)return;
  history=toYCoCg(history/coverage);

  vec3 curr=toYCoCg(c.rgb),lo=curr,hi=curr,sum=vec3(0.),squares=vec3(0.);
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec3 n=toYCoCg(texelFetch(sceneColour,clamp(pixel+ivec2(i,j),ivec2(0),size-1),0).rgb);
    lo=min(lo,n);hi=max(hi,n);sum+=n;squares+=n*n;
  }
  vec3 mean=sum/9.,sigma=sqrt(max(vec3(0.),squares/9.-mean*mean));
  float width=mix(1.55,1.05,smoothstep(.5,8.,speed));
  vec3 stable=clipHistory(history,mean,max(lo,mean-width*sigma),min(hi,mean+width*sigma));

  // Spray particles, whitecaps and sun glitter are not rigid surfaces.
  // Limit history when their brightness changes, especially at sea. The
  // volumetric plume is composited later, so it leaves no temporal trail.
  float change=length(history-curr)/(.07+curr.x+history.x);
  float reactive=smoothstep(.12,.72,change);
  float blend=water?.69:.89;
  blend*=1.-reactive*(water?.85:mix(.60,.17,stationary));
  blend*=1.-.33*smoothstep(3.,25.,speed);
  // Only integrate RGB. Keep the current tag for motion blur and spray.
  gl_FragColor.rgb=max(vec3(0.),mix(c.rgb,toRGB(stable),blend*min(1.,coverage)));
}`;

function makeTarget(width,height,source){
  const target=new T.WebGLRenderTarget(width,height,{
    type:source.type,format:T.RGBAFormat,colorSpace:T.LinearSRGBColorSpace,
    minFilter:source.minFilter,magFilter:source.magFilter,generateMipmaps:false,
    depthTexture:new T.DepthTexture(width,height,T.FloatType)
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

  _init(){
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    const tri=new T.BufferGeometry();
    tri.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    const U=value=>({value});
    this.uniforms={sceneColour:U(null),sceneDepth:U(null),lastColour:U(null),lastDepth:U(null),
      reuse:U(false),jitter:U(this.jitter),lastJitter:U(this.lastJitter),
      worldMotion:U(null),boatMotion:U(null),verticalMotion:U(null),worldW:U(null)};
    this.screen=new T.Mesh(tri,new T.ShaderMaterial({
      name:'Temporal resolve',uniforms:this.uniforms,vertexShader:vertex,fragmentShader:fragment,
      depthTest:true,depthFunc:T.AlwaysDepth,depthWrite:true,toneMapped:false,blending:T.NoBlending
    }));
    this.screen.frustumCulled=false;
  }
  resolve(renderer,texture,sceneDepth,motion,state){
    if(!this.owner||state.paused||state.inspect){
      this.reset();
      return texture;
    }
    if(!this.screen)this._init();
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
    u.sceneDepth.value=sceneDepth;
    u.reuse.value=this.ready&&motion.valid;
    u.lastColour.value=u.reuse.value?this.history.texture:texture;
    u.lastDepth.value=u.reuse.value?this.history.depthTexture:sceneDepth;
    u.worldMotion.value=motion.world;
    u.boatMotion.value=motion.boat;
    u.verticalMotion.value=motion.vertical;
    u.worldW.value=motion.worldW;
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
