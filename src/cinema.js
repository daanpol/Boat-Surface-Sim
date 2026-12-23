import * as T from 'three';
import {filmShader,Film} from './film.js';
import {TemporalAA} from './temporal-aa.js';
import {SpatialAA} from './spatial-aa.js';
import {RayShadows} from './ray-shadows.js';
import {prepareReflections} from './ray-reflections.js';
import {FidelityFX} from './fidelity.js';
import {renderScale,multisampleCounts} from './graphics.js';
import {AirVolume,airResolve} from './air-volume.js';

// Colour precision is the number of bits PER component. Blended particles
// and glass require EXT_float_blend in addition to colour renderability.
// Some WebGL 2 drivers expose float render targets without float filtering.
export function candidateFormats(gl){
  const fp=gl.getExtension('EXT_color_buffer_float');
  const half=fp||gl.getExtension('EXT_color_buffer_half_float');
  const choices=[];
  if(fp&&gl.getExtension('EXT_float_blend')){
    const filter=gl.getExtension('OES_texture_float_linear')?T.LinearFilter:T.NearestFilter;
    choices.push({type:T.FloatType,filter,label:'RGBA32F · 32-bit float per channel'});
  }
  if(half)choices.push({type:T.HalfFloatType,filter:T.LinearFilter,label:'RGBA16F · 16-bit float fallback'});
  choices.push({type:T.UnsignedByteType,filter:T.LinearFilter,label:'RGBA8 · 8-bit per channel fallback'});
  return choices;
}

export function colourTarget(w,h,format,withDepth=false){
  const {type,filter}=format;
  const target=new T.WebGLRenderTarget(w,h,{
    type,format:T.RGBAFormat,colorSpace:T.LinearSRGBColorSpace,
    minFilter:filter,magFilter:filter,generateMipmaps:false,
    depthTexture:withDepth?new T.DepthTexture(w,h,T.FloatType):null
  });
  return target;
}

// Validate the real colour + depth configuration before using it. A failure
// here leaves a lower precision path available instead of a black screen.
export function chooseFormat(renderer){
  const gl=renderer.getContext(),prior=renderer.getRenderTarget();
  for(const f of candidateFormats(gl)){
    const probe=colourTarget(4,4,f,true);
    try{
      renderer.setRenderTarget(probe);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE)return f;
    }finally{
      renderer.setRenderTarget(prior);
      probe.dispose();
    }
  }
  throw Error('A WebGL 2 colour and depth buffer is required.');
}

const vertex=/* glsl */`
varying vec2 tex;
void main(){
  tex=position.xy*.5+.5;
  gl_Position=vec4(position.xy,0.,1.);
}`;
const fragment=/* glsl */`
varying vec2 tex;
uniform sampler2D linearFrame,sceneDepth,sprayVolume,sprayDrops;
uniform bool sprayEnabled,dropsEnabled;
uniform vec2 spraySize;
uniform mat4 worldMotion,boatMotion;
uniform vec4 verticalMotion,worldW;
uniform vec2 pixels;
uniform float shutterScale,waterSharpness;
uniform bool inspectView,edgeFilter,encodedPass;
uniform vec2 jitterDelta;
uniform int displayCurve;
${airResolve}
// Three supplies ACES Filmic, AgX and Khronos PBR Neutral.
// Keep the exposure uniform separate from the renderer's material lighting.
#define toneMappingExposure photoScale
#include <tonemapping_pars_fragment>
#undef toneMappingExposure
${filmShader}
vec3 displayColour(vec3 linearRGB){
  vec3 c=max(linearRGB,vec3(0.));
  if(inspectView)return c;
  if(displayCurve==3)return ACESFilmicToneMapping(c);
  if(displayCurve==1)return AgXToneMapping(c);
  if(displayCurve==2)return NeutralToneMapping(c);
  return c*photoScale;
}

// A short edge-aware filter for silhouettes on devices without multisampled
// RGBA32F. Reuse these samples for water detail away from silhouettes.
float marineLuma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec3 antialias(vec4 c,vec2 stepUV){
  vec4 a=texture2D(linearFrame,tex+vec2(stepUV.x,0.));
  vec4 b=texture2D(linearFrame,tex-vec2(stepUV.x,0.));
  vec4 d=texture2D(linearFrame,tex+vec2(0.,stepUV.y));
  vec4 e=texture2D(linearFrame,tex-vec2(0.,stepUV.y));
  if(!inspectView&&max(c.a,max(max(a.a,b.a),max(d.a,e.a)))<.60){
    if(waterSharpness==0. || min(c.a,min(min(a.a,b.a),min(d.a,e.a)))<.015)return c.rgb;
    // Limit local contrast recovery in linear light. Fade it out around
    // extreme sun glints so a single bright pixel cannot leave a dark ring.
    vec3 avg=.25*(a.rgb+b.rgb+d.rgb+e.rgb);
    vec3 lo=min(c.rgb,min(min(a.rgb,b.rgb),min(d.rgb,e.rgb)));
    vec3 hi=max(c.rgb,max(max(a.rgb,b.rgb),max(d.rgb,e.rgb)));
    float contrast=marineLuma(hi-lo)/(.01+marineLuma(hi+lo));
    float gain=waterSharpness*(1.-smoothstep(.35,.8,contrast));
    vec3 limit=.12*(hi-lo);
    return max(vec3(0.),c.rgb+clamp(gain*(c.rgb-avg),-limit,limit));
  }
  if(!edgeFilter)return c.rgb;
  vec2 gradient=vec2(marineLuma(a.rgb-b.rgb),marineLuma(d.rgb-e.rgb));
  float contrast=length(gradient);
  if(contrast<.033)return c.rgb;
  vec2 along=vec2(-gradient.y,gradient.x)/contrast;
  vec2 offset=along*stepUV*.87;
  vec3 aa=.5*(texture2D(linearFrame,tex+offset).rgb+texture2D(linearFrame,tex-offset).rgb);
  vec3 avg=.25*(a.rgb+b.rgb+d.rgb+e.rgb);
  return mix(c.rgb,mix(aa,avg,.25),.57*smoothstep(.03,.20,contrast));
}
void main(){
  vec4 centre=texture2D(linearFrame,tex);
  vec2 stepUV=1./pixels;
  vec3 base=antialias(centre,stepUV);
  vec3 colour=base;
  if(shutterScale>0.){
    float z=texture2D(sceneDepth,tex).r;
    vec4 clip=vec4(tex*2.-1.,z*2.-1.,1.);
    // The alpha channel is only an internal tag. The opaque hull and
    // hardware use 1, the sea encodes vertical motion around .25, sky 0.
    float hull=smoothstep(.52,.96,centre.a);
    vec4 prior=mix(worldMotion*clip,boatMotion*clip,hull);
    if(centre.a>.015 && centre.a<.49 && z<1.){
      // A shutter integrates vertical water motion in addition to the camera.
      prior+=verticalMotion*((centre.a-.25)*25.*dot(worldW,clip));
    }
    vec2 delta=prior.w>.001?(.5*(prior.xy/prior.w-clip.xy)-jitterDelta)*shutterScale:vec2(0.);
    float span=length(delta*pixels);
    float maxTrail=min(42.,.038*pixels.y);
    if(span>.48){
      delta*=min(1.,maxTrail/span);
      int taps=int(clamp(ceil(min(span,maxTrail)*.56),2.,9.));
      vec3 sum=base;
      float weight=1.;
      // Integrate a symmetric shutter in linear light. Reject samples
      // belonging to another surface or separated by a depth discontinuity.
      float scale=max(2e-6,1.-z);
      for(int i=1;i<=9;i++){
        if(i>taps)break;
        float q=float(i)/float(taps);
        float falloff=1.-.42*q*q;
        for(int j=0;j<2;j++){
          vec2 uv=tex+delta*((float(j)-.5)*q);
          if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))continue;
          vec4 tap=texture2D(linearFrame,uv);
          float depth=texture2D(sceneDepth,uv).r;
          float surface=1.-abs(hull-smoothstep(.52,.96,tap.a));
          float gate=1.-smoothstep(.055,.34,abs(depth-z)/scale);
          float w=falloff*surface*gate;
          sum+=w*tap.rgb;weight+=w;
        }
      }
      colour=mix(base,sum/weight,smoothstep(.48,1.58,span));
    }
  }
  // Atmosphere stops at the opaque surface, often kilometres behind a
  // splash. Composite foreground droplets and mist at their own distances.
  colour=aerial(colour);
  vec4 drops=vec4(0.);
  if(dropsEnabled){
    drops=texture2D(sprayDrops,tex);
    colour=drops.rgb+(1.-drops.a)*colour;
  }
  if(sprayEnabled){
    // Depth-guided upsampling keeps a background plume off foreground
    // hull silhouettes. RGBA contains linear premultiplied light and opacity.
    float eyeZ=1.-texture2D(sceneDepth,tex).r+nearOverRange;
    vec2 grid=tex*spraySize-.5,cell=floor(grid),f=fract(grid);
    vec4 mist=vec4(0.);
    float total=0.;
    for(int i=0;i<4;i++){
      vec2 side=vec2(float(i%2),float(i/2));
      vec2 uv=(cell+side+.5)/spraySize;
      float z=1.-texture2D(sceneDepth,uv).r+nearOverRange;
      vec2 w=mix(1.-f,f,side);
      float delta=8.*abs(z-eyeZ)/max(z,eyeZ);
      float weight=(w.x*w.y+.00001)/(1.+delta*delta*delta*delta);
      total+=weight;mist+=texture2D(sprayVolume,uv)*weight;
    }
    mist/=max(total,.024);
    colour=mist.rgb+(1.-mist.a)*colour;
    // The plume and liquid overlap. Approximate a fraction of the beads
    // on the near face by mixing the two premultiplied compositing orders.
    // Opaque water and hull depth were already tested in both passes.
    colour+=.32*(mist.a*drops.rgb-drops.a*mist.rgb);
  }
  // Integrate light before compressing highlights. The following chunk is
  // the single conversion from linear display RGB to the output transfer.
  vec3 display;
  if(stock>0){
    display=developFilm(displayColour(exposeFilm(colour)));
    if(filmControls.x<1.)display=mix(displayColour(colour),display,filmControls.x);
  }else display=displayColour(colour);
  gl_FragColor=vec4(display,1.);
  if(encodedPass)gl_FragColor=sRGBTransferOETF(gl_FragColor);
  else {
    #include <colorspace_fragment>
  }
}`;

// Build two transforms from this frame's homogeneous clip space to the
// preceding exposure. Combining matrices on the CPU avoids subtracting
// large world coordinates in a fragment shader far from the origin.
export class Exposure {
  constructor(){
    this.priorVP=new T.Matrix4();this.priorHull=new T.Matrix4();
    this.world=new T.Matrix4();this.boat=new T.Matrix4();this.vertical=new T.Vector4();this.worldW=new T.Vector4();
    this.clipToWorld=new T.Matrix4();this.pose=new T.Matrix4();
    this.lastRotation=new T.Quaternion();
    this.reset();
  }
  reset(){this.valid=false;this.ready=false;this.shot=null;this.scale=0}
  continuous(camera,{time,delta,mode,shot,cover,submerged,paused,inspect}){
    const step=time-this.time;
    return this.ready && !paused && !inspect && this.mode===mode && this.cover===cover &&
      this.submerged===submerged && this.shot===shot && step>=0 && step<.26 && delta>0 && delta<.25 &&
      Math.abs(camera.quaternion.dot(this.lastRotation))>.95;
  }
  measure(camera,hull,state){
    const {time,delta,mode,shot,cover,submerged,paused,inspect,blur}=state;
    const valid=this.continuous(camera,state),step=time-this.time;
    this.scale=0;
    this.valid=valid;
    if(valid){
      this.clipToWorld.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse);
      this.world.multiplyMatrices(this.priorVP,this.clipToWorld);
      this.pose.copy(hull).invert().multiply(this.clipToWorld);
      this.boat.multiplyMatrices(this.priorVP,this.priorHull).multiply(this.pose);
      // The previous clip position needs a homogeneous world-space offset.
      this.vertical.set(0,-step,0,0).applyMatrix4(this.priorVP);
      const e=this.clipToWorld.elements;
      this.worldW.set(e[3],e[7],e[11],e[15]);
      this.scale=Math.min(2.,T.MathUtils.clamp(blur,0,2)*.01/delta);
    }
    this.priorVP.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    this.priorHull.copy(hull);
    this.lastRotation.copy(camera.quaternion);
    this.time=time;this.mode=mode;this.shot=shot;this.cover=cover;this.submerged=submerged;
    this.ready=!paused&&!inspect;
    return this.scale;
  }
}

export class Cinema {
  constructor(renderer){
    this.format=chooseFormat(renderer);
    this.formatLabel=this.format.label;
    const gl=renderer.getContext();
    this.samples=multisampleCounts(gl,this.format.type===T.FloatType?gl.RGBA32F:
      this.format.type===T.HalfFloatType?gl.RGBA16F:gl.RGBA8);
    this.output=new T.Vector2();
    this.spatial=new SpatialAA();
    this.taa=new TemporalAA();
    this.rayShadows=new RayShadows();
    this.fidelity=new FidelityFX();
    this.target=colourTarget(1,1,this.format,true);
    this.target.texture.name='Linear scene';
    this.size=new T.Vector2();
    const m=this.motion=new Exposure();
    const U=value=>({value});
    this.film=new Film();
    this.uniforms={...this.film.uniforms,linearFrame:U(this.target.texture),sceneDepth:U(this.target.depthTexture),
      worldMotion:U(m.world),boatMotion:U(m.boat),verticalMotion:U(m.vertical),worldW:U(m.worldW),
      dropsEnabled:U(false),sprayDrops:U(null),
      sprayEnabled:U(false),sprayVolume:U(null),spraySize:U(new T.Vector2()),
      airEnabled:U(false),airVolume:U(null),airSize:U(new T.Vector2()),nearOverRange:U(0),
      edgeFilter:U(true),encodedPass:U(false),jitterDelta:U(new T.Vector2()),
      pixels:U(this.size),shutterScale:U(0),waterSharpness:U(0),inspectView:U(false),displayCurve:U(3),photoScale:U(1)};
    const tri=new T.BufferGeometry();
    tri.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    this.screen=new T.Mesh(tri,new T.ShaderMaterial({name:'Linear shutter resolve',
      vertexShader:vertex,fragmentShader:fragment,uniforms:this.uniforms,
      depthTest:false,depthWrite:false,toneMapped:false,blending:T.NoBlending}));
    this.screen.frustumCulled=false;
    this.camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
    this.copy=new T.Mesh(tri,new T.ShaderMaterial({name:'Present sRGB',vertexShader:vertex,
      fragmentShader:'varying vec2 tex;uniform sampler2D imageMap;void main(){gl_FragColor=vec4(texture2D(imageMap,tex).rgb,1.);}',
      uniforms:{imageMap:U(null)},depthTest:false,depthWrite:false,toneMapped:false,blending:T.NoBlending}));
    this.copy.frustumCulled=false;
  }
  reset(){this.motion.reset();this.taa.reset()}
  supported(mode){return !mode.startsWith('msaa')||this.samples.includes(+mode.slice(4))}
  begin(renderer,camera,state,sea){
    if(sea)prepareReflections(sea,state.hullRoot,this.rayShadows);
    renderer.getDrawingBufferSize(this.output);
    const requested=state.antiAliasing??'edge';
    const mode=this.supported(requested)?requested:'fxaa';
    const n=mode.startsWith('msaa')?+mode.slice(4):0;
    const scale=state.inspect?1:renderScale(state.upscaler);
    const w=Math.max(1,Math.round(this.output.x*scale)),h=Math.max(1,Math.round(this.output.y*scale));
    const key=[mode,scale,state.rayShadows,sea?.conditions.waterReflections,state.inspect,w,h].join('/');
    if(this.lastKey!==key){
      this.reset();
      if(this.mode==='taa'&&mode!=='taa')this.taa.dispose();
      if(mode!=='fxaa'&&mode!=='smaa')this.spatial.dispose();
      if(this.scaled&&scale===1)this.fidelity.dispose();
      if(this.target.samples!==n){
        this.target.dispose();
        this.target=colourTarget(w,h,this.format,true);
        this.target.samples=n;
      }else this.target.setSize(w,h);
      this.lastKey=key;
    }
    this.size.set(w,h);this.mode=mode;this.scaled=scale<1;
    this.temporal=mode==='taa'&&!state.paused&&!state.inspect;
    this.taa.begin(camera,w,h,this.temporal);
  }
  end(camera){this.taa.end(camera)}

  // WebGL may discard the default framebuffer after presentation. Repeat
  // only the final full-screen pass from its retained textures, on demand.
  // This avoids advancing time, jitter, exposure or camera on an F1 press.
  capture(renderer,canvas){
    if(!this.lastKey||renderer.getContext().isContextLost())throw Error('No frame');
    const scene=renderer.domElement;
    renderer.render(this.uniforms.encodedPass.value?this.copy:this.screen,this.camera);
    canvas.width=scene.width;canvas.height=scene.height;
    canvas.getContext('2d',{alpha:false}).drawImage(scene,0,0);
  }
  render(renderer,sea,camera,group,state){
    const submerged=sea.uniforms.eyeDepth.value>0;
    const motionState={...state,submerged};
    const shutter=this.motion.continuous(camera,motionState)?
      .01*T.MathUtils.clamp(state.blur,0,2)*(sea.conditions.foamBlur??1):0;
    sea.uniforms.foamShutter.value=shutter;
    const previous=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(this.target);
      this.spray?.defer();
      sea.render(camera,renderer);
    }finally{
      this.spray?.restore();
      renderer.setRenderTarget(previous);
    }
    const u=this.uniforms;
    u.sceneDepth.value=submerged?sea.column.target.depthTexture:this.target.depthTexture;
    u.airEnabled.value=!state.inspect&&!submerged;
    if(u.airEnabled.value){
      this.air??=new AirVolume(this.format,sea.uniforms);
      this.air.render(renderer,camera,u.sceneDepth.value,this.size,sea);
      u.airVolume.value=this.air.target.texture;
      u.airSize.value.set(this.air.target.width,this.air.target.height);
      u.nearOverRange.value=camera.near/(camera.far-camera.near);
    }
    u.dropsEnabled.value=u.airEnabled.value&&!!this.spray?.hasDrops;
    if(u.dropsEnabled.value){
      this.spray.renderDrops(renderer,camera,u.sceneDepth.value,this.size,this.air.uniforms,
        this.motion.priorVP,shutter,state.delta,this.temporal?this.taa.jitterDelta:null);
      u.sprayDrops.value=this.spray.drops.texture;
    }
    u.sprayEnabled.value=u.airEnabled.value&&!!this.spray?.active;
    if(u.sprayEnabled.value){
      this.spray.render(renderer,camera,u.sceneDepth.value,this.size,sea.hardware);
      u.sprayVolume.value=this.spray.target.texture;
      u.spraySize.value.set(this.spray.target.width,this.spray.target.height);
    }
    u.shutterScale.value=this.motion.measure(camera,group.matrixWorld,motionState);
    const mode=this.mode;
    if(this.temporal)u.jitterDelta.value.copy(this.taa.jitterDelta);
    else u.jitterDelta.value.set(0,0);
    u.edgeFilter.value=mode==='edge'||(mode==='taa'&&!this.temporal);
    let frame=this.target.texture;
    frame=this.rayShadows.render(renderer,sea,camera,state.hullRoot,frame,u.sceneDepth.value,this.size,
      state.inspect||submerged?'off':(state.rayShadows??'off'));
    if(this.temporal)frame=this.taa.resolve(renderer,frame,u.sceneDepth.value,this.motion,motionState);
    u.linearFrame.value=frame;
    u.inspectView.value=state.inspect;
    u.waterSharpness.value=sea.profile?.sharpness??0;
    u.displayCurve.value=state.toneMap==='off'?0:state.toneMap==='neutral'?2:state.toneMap==='agx'?1:3;
    u.photoScale.value=2**T.MathUtils.clamp(state.exposure??0,-3,3);
    this.film.prepare(renderer,frame,this.size,state,u.photoScale.value);
    const spatial=mode==='fxaa'||mode==='smaa';
    u.encodedPass.value=spatial||this.scaled;
    if(!u.encodedPass.value){
      if(this.display){this.display.dispose();this.display=null}
      renderer.render(this.screen,this.camera);
      return;
    }
    // Spatial AA and FSR work on display values. Perform the sRGB transfer
    // once, then present the processed texture directly to the canvas.
    this.display??=new T.WebGLRenderTarget(1,1,{depthBuffer:false,colorSpace:T.NoColorSpace});
    this.display.setSize(this.size.x,this.size.y);
    try{
      renderer.setRenderTarget(this.display);
      renderer.render(this.screen,this.camera);
    }finally{renderer.setRenderTarget(previous)}
    let result=this.display.texture;
    if(spatial)result=this.spatial.resolve(renderer,result,mode,this.size.x,this.size.y);
    if(this.scaled)result=this.fidelity.resolve(renderer,result,this.output.x,this.output.y,state.fsrSharpness);
    this.copy.material.uniforms.imageMap.value=result;
    renderer.render(this.copy,this.camera);
  }
  dispose(){
    this.spray?.dispose();this.air?.dispose();this.target.dispose();
    this.taa.dispose();this.spatial.dispose();this.fidelity.dispose();this.rayShadows.dispose();this.film.dispose();
    this.display?.dispose();this.copy.material.dispose();
    this.screen.geometry.dispose();this.screen.material.dispose();
  }
}
